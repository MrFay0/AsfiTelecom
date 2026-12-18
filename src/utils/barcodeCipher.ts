import type { OfflineSaleRecord, Product } from '../types';

const HUNDRED_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

function indexToBlockLetters(blockIndex: number): string {
  if (blockIndex < 26) {
    return String.fromCharCode(65 + blockIndex);
  }
  const first = Math.floor(blockIndex / 26) - 1;
  const second = blockIndex % 26;
  return `${String.fromCharCode(65 + Math.min(25, Math.max(0, first)))}${String.fromCharCode(65 + second)}`;
}

function blockLettersToIndex(letters: string): number {
  if (letters.length === 1) {
    return letters.charCodeAt(0) - 65;
  }
  if (letters.length === 2) {
    return (letters.charCodeAt(0) - 65 + 1) * 26 + (letters.charCodeAt(1) - 65);
  }
  return -1;
}

/**
 * Encodes a selling price (BDT) into the Asfi Telecom 3-character price cipher:
 * - 1st char (500-step blocks): A = 0-499, B = 500-999, C = 1000-1499, D = 1500-1999, E = 2000-2499...
 * - 2nd char (100-step): A = 0, B = 100, C = 200, D = 300, E = 400
 * - 3rd char (10-step): 0 = 0, 1 = 10, ..., 9 = 90
 * Examples: 750 -> BC5, 1620 -> DB2
 */
export function encodePriceCode(sellingPrice: number): string {
  const safe = Number.isFinite(sellingPrice) && sellingPrice >= 0 ? sellingPrice : 0;
  const snappedTens = Math.floor(safe / 10) * 10;
  const blockIdx = Math.floor(snappedTens / 500);
  const remainderAfter500 = snappedTens % 500;
  const hundredIdx = Math.min(4, Math.floor(remainderAfter500 / 100));
  const tensDigit = Math.min(9, Math.floor((remainderAfter500 % 100) / 10));

  return `${indexToBlockLetters(blockIdx)}${HUNDRED_LETTERS[hundredIdx]}${tensDigit}`;
}

export function decodePriceCode(rawCode: string): {
  valid: boolean;
  amount: number;
  normalized: string;
  breakdown: string;
} {
  const normalized = rawCode.trim().toUpperCase();
  const match = normalized.match(/^([A-Z]{1,2})([A-E])([0-9])$/);
  if (!match) {
    return { valid: false, amount: 0, normalized, breakdown: '' };
  }

  const [, blockLetters, hundredLetter, tensStr] = match;
  const blockIdx = blockLettersToIndex(blockLetters);
  const hundredIdx = HUNDRED_LETTERS.indexOf(hundredLetter as (typeof HUNDRED_LETTERS)[number]);
  const tensDigit = Number(tensStr);

  if (blockIdx < 0 || hundredIdx < 0 || !Number.isInteger(tensDigit)) {
    return { valid: false, amount: 0, normalized, breakdown: '' };
  }

  const blockVal = blockIdx * 500;
  const hundredVal = hundredIdx * 100;
  const tensVal = tensDigit * 10;
  const amount = blockVal + hundredVal + tensVal;

  return {
    valid: true,
    amount,
    normalized,
    breakdown: `${blockLetters} (${blockVal}) + ${hundredLetter} (${hundredVal}) + ${tensDigit} (${tensVal}) = ৳${amount.toLocaleString('en-US')}`,
  };
}

export function generateProductSku(existingSkus?: Iterable<string>): string {
  const taken = new Set<string>();
  if (existingSkus) {
    for (const s of existingSkus) {
      if (s) taken.add(s.trim().toUpperCase());
    }
  }
  const chars = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 25; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    const candidate = `AT-${code}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
  return `AT-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

export function getEffectiveProductSku(product: Product): string {
  if (product.sku && /^[A-Z0-9\-]{4,24}$/.test(product.sku.trim().toUpperCase())) {
    return product.sku.trim().toUpperCase();
  }
  // Deterministic fallback SKU from document ID
  let hash = 0;
  for (let i = 0; i < product.id.length; i += 1) {
    hash = (hash * 31 + product.id.charCodeAt(i)) >>> 0;
  }
  const code = hash.toString(36).toUpperCase().padStart(6, '0').slice(-6);
  return `AT-${code}`;
}

export function getEffectivePriceCode(product: Product): string {
  if (product.priceCode && /^[A-Z]{1,2}[A-E][0-9]$/.test(product.priceCode)) {
    return product.priceCode;
  }
  return encodePriceCode(product.price);
}

/**
 * Compresses an uploaded/camera image in-browser to a lightweight JPEG data URL
 * strictly under 38,000 chars so it stores safely in Firestore product docs & offline cache.
 */
export async function compressImageFileToDataUrl(
  file: File,
  options?: { maxDimension?: number; maxLength?: number }
): Promise<{ dataUrl: string; approxKb: number }> {
  const maxDim = options?.maxDimension ?? 300;
  const maxLen = options?.maxLength ?? 36000;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });

    const scaleAttempts = [1, 0.78, 0.6];
    const qualityAttempts = [0.74, 0.58, 0.44, 0.34];

    for (const scaleFactor of scaleAttempts) {
      const targetMax = Math.round(maxDim * scaleFactor);
      const ratio = Math.min(1, targetMax / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(48, Math.round((img.width || targetMax) * ratio));
      const h = Math.max(48, Math.round((img.height || targetMax) * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const quality of qualityAttempts) {
        const candidate = canvas.toDataURL('image/jpeg', quality);
        if (candidate.length <= maxLen) {
          return {
            dataUrl: candidate,
            approxKb: Math.max(1, Math.round((candidate.length * 0.75) / 1024)),
          };
        }
      }
    }

    // Final tiny guaranteed fallback
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = 140;
    fallbackCanvas.height = 140;
    const fCtx = fallbackCanvas.getContext('2d');
    if (fCtx) {
      fCtx.fillStyle = '#FFFFFF';
      fCtx.fillRect(0, 0, 140, 140);
      fCtx.drawImage(img, 0, 0, 140, 140);
    }
    const finalUrl = fallbackCanvas.toDataURL('image/jpeg', 0.4);
    return {
      dataUrl: finalUrl.slice(0, maxLen),
      approxKb: Math.max(1, Math.round((finalUrl.length * 0.75) / 1024)),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// --- Offline POS Catalog Cache & Sale Queue Persistence ---

const OFFLINE_CATALOG_KEY = 'asfi_offline_pos_catalog_v1';
const OFFLINE_SALES_QUEUE_KEY = 'asfi_offline_pos_queue_v1';

export function saveOfflineCatalogSnapshot(products: Product[]): void {
  try {
    const compact = products
      .filter((p) => !p.isPreviewOnly)
      .map((p) => ({
        ...p,
        sku: getEffectiveProductSku(p),
        priceCode: getEffectivePriceCode(p),
      }));
    localStorage.setItem(OFFLINE_CATALOG_KEY, JSON.stringify(compact));
  } catch {
    // ignore quota issues cleanly
  }
}

export function loadOfflineCatalogSnapshot(): Product[] {
  try {
    const raw = localStorage.getItem(OFFLINE_CATALOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Product[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function loadOfflineSalesQueue(): OfflineSaleRecord[] {
  try {
    const raw = localStorage.getItem(OFFLINE_SALES_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineSaleRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineSalesQueue(records: OfflineSaleRecord[]): void {
  try {
    localStorage.setItem(OFFLINE_SALES_QUEUE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage errors
  }
}

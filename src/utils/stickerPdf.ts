import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { formatBDT } from '../types';
import { encodePriceCode } from './barcodeCipher';

export interface StickerPrintItem {
  id: string;
  name: string;
  sku: string;
  price: number;
  priceCode?: string;
  copies: number;
}

export type StickerGridLayout = 'a4_24' | 'a4_30';

/**
 * Renders a single high-DPI sticker card onto a canvas so Bengali/English names,
 * Taka symbol (৳), Code 128 bars, and 3-char cipher code print crisply in PDF.
 * Layout matches specification strictly:
 * - Top: Product Name
 * - Middle: Scannable Barcode + 3-Char Cipher Code (+ optional SKU)
 * - Bottom: Selling Price
 */
export function renderStickerToDataUrl(params: {
  name: string;
  sku: string;
  price: number;
  priceCode?: string;
  showSku: boolean;
  compact?: boolean;
}): string {
  const { name, sku, price, showSku, compact = false } = params;
  const priceCode = params.priceCode || encodePriceCode(price);

  // High resolution offscreen canvas (roughly 63mm x 33mm proportion -> 630 x 330 or 630 x 272)
  const width = 640;
  const height = compact ? 276 : 336;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Pure white sticker card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle inner margin frame
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, width - 16, height - 16);

  // 1. TOP: Product Name (bold crisp, ellipsis if long)
  ctx.fillStyle = '#0B1F3A';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleFontSize = compact ? 24 : 27;
  ctx.font = `700 ${titleFontSize}px "Plus Jakarta Sans", "Hind Siliguri", system-ui, sans-serif`;

  const cleanName = (name || 'Product').trim();
  const maxTextWidth = width - 48;
  let displayTitle = cleanName;
  if (ctx.measureText(displayTitle).width > maxTextWidth) {
    while (displayTitle.length > 4 && ctx.measureText(`${displayTitle}...`).width > maxTextWidth) {
      displayTitle = displayTitle.slice(0, -1);
    }
    displayTitle = `${displayTitle.trim()}...`;
  }
  ctx.fillText(displayTitle, width / 2, compact ? 34 : 40);

  // Subtle hairline under title
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(28, compact ? 58 : 68);
  ctx.lineTo(width - 28, compact ? 58 : 68);
  ctx.stroke();

  // 2. MIDDLE: Code 128 Barcode + 3-Char Price Code
  const barcodeCanvas = document.createElement('canvas');
  const barcodeValue = sku || priceCode || 'AT-000001';
  try {
    JsBarcode(barcodeCanvas, barcodeValue, {
      format: 'CODE128',
      displayValue: false,
      margin: 6,
      width: 3.2,
      height: compact ? 84 : 108,
      background: '#FFFFFF',
      lineColor: '#000000',
    });
  } catch {
    // Fallback safe alphanumeric barcode
    JsBarcode(barcodeCanvas, 'AT-000001', {
      format: 'CODE128',
      displayValue: false,
      margin: 6,
      width: 3,
      height: compact ? 84 : 108,
      background: '#FFFFFF',
      lineColor: '#000000',
    });
  }

  const barTargetH = compact ? 92 : 118;
  const barRatio = barcodeCanvas.width / Math.max(1, barcodeCanvas.height);
  const barTargetW = Math.min(width - 72, Math.round(barTargetH * barRatio));
  const barX = Math.round((width - barTargetW) / 2);
  const barY = compact ? 66 : 78;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barcodeCanvas, barX, barY, barTargetW, barTargetH);
  ctx.imageSmoothingEnabled = true;

  // Middle code label directly underneath barcode bars: Cipher (e.g. BC5) + SKU
  const codeLineY = barY + barTargetH + (compact ? 22 : 26);
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${compact ? 23 : 26}px "JetBrains Mono", ui-monospace, monospace`;
  const middleLabel = showSku ? `${priceCode}  ·  ${barcodeValue}` : priceCode;
  ctx.fillText(middleLabel, width / 2, codeLineY);

  // Subtle hairline above bottom price
  const bottomRuleY = height - (compact ? 58 : 68);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(28, bottomRuleY);
  ctx.lineTo(width - 28, bottomRuleY);
  ctx.stroke();

  // 3. BOTTOM: Selling Price (bold BDT)
  ctx.fillStyle = '#0B1F3A';
  ctx.font = `800 ${compact ? 30 : 34}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(formatBDT(price), width / 2, height - (compact ? 30 : 36));

  return canvas.toDataURL('image/png');
}

export function generateStickerPdf(params: {
  items: StickerPrintItem[];
  layout: StickerGridLayout;
  showSku: boolean;
  shopName?: string;
}): { totalStickers: number; totalPages: number } {
  const { items, layout, showSku, shopName = 'Asfi Telecom' } = params;

  const flatStickers: { imgData: string; item: StickerPrintItem }[] = [];
  const compact = layout === 'a4_30';

  for (const item of items) {
    const count = Math.max(0, Math.min(300, Math.round(item.copies || 0)));
    if (count === 0) continue;
    const imgData = renderStickerToDataUrl({
      name: item.name,
      sku: item.sku,
      price: item.price,
      priceCode: item.priceCode,
      showSku,
      compact,
    });
    for (let i = 0; i < count; i += 1) {
      flatStickers.push({ imgData, item });
    }
  }

  if (flatStickers.length === 0) {
    return { totalStickers: 0, totalPages: 0 };
  }

  // A4 dimensions in mm: 210 x 297
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const cols = 3;
  const rows = layout === 'a4_30' ? 10 : 8;
  const perPage = cols * rows;

  const marginX = 9;
  const marginTop = 14;
  const marginBottom = 9;
  const gapX = 2.5;
  const gapY = layout === 'a4_30' ? 1.8 : 2.5;

  const printableW = 210 - marginX * 2;
  const printableH = 297 - marginTop - marginBottom;

  const cellW = (printableW - gapX * (cols - 1)) / cols;
  const cellH = (printableH - gapY * (rows - 1)) / rows;

  const totalPages = Math.ceil(flatStickers.length / perPage);
  const dateStamp = new Date().toISOString().slice(0, 10);

  for (let p = 0; p < totalPages; p += 1) {
    if (p > 0) doc.addPage();

    // Header strip on top margin
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${shopName} — Cuttable Barcode Stickers (${rows * cols}/page) · ${dateStamp}`,
      marginX,
      9
    );
    doc.setFont('helvetica', 'normal');
    doc.text(`Page ${p + 1} / ${totalPages}`, 210 - marginX, 9, { align: 'right' });

    const pageSlice = flatStickers.slice(p * perPage, (p + 1) * perPage);
    pageSlice.forEach((entry, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = marginX + col * (cellW + gapX);
      const y = marginTop + row * (cellH + gapY);

      // Draw sticker graphic slightly inset inside scissor guide box
      const pad = 0.8;
      doc.addImage(entry.imgData, 'PNG', x + pad, y + pad, cellW - pad * 2, cellH - pad * 2);

      // Dashed scissor cut guide outline
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([1.4, 1.4], 0);
      doc.rect(x, y, cellW, cellH);
    });
    doc.setLineDashPattern([], 0);
  }

  const filename = `asfitelecom-barcodes-${dateStamp}-${flatStickers.length}pcs.pdf`;
  doc.save(filename);
  return { totalStickers: flatStickers.length, totalPages };
}

import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { encodePriceCode } from './barcodeCipher';

export interface StickerPrintItem {
  id: string;
  name: string;
  sku: string;
  price: number;
  priceCode?: string;
  copies: number;
}

export type StickerGridLayout = 'a4_24' | 'a4_30' | 'a4_40';

/**
 * Renders a single high-DPI sticker card onto a canvas so Bengali/English names,
 * Code 128 bars, and 3-char cipher code (+ optional SKU) print crisply in PDF.
 * Selling price in BDT is intentionally omitted from the sticker.
 * Layout:
 * - Top: Product Name
 * - Middle: Scannable Code 128 Barcode
 * - Bottom: 3-Char Cipher Code (+ optional SKU)
 */
export function renderStickerToDataUrl(params: {
  name: string;
  sku: string;
  price: number;
  priceCode?: string;
  showSku: boolean;
  compact?: boolean;
  layout?: StickerGridLayout;
}): string {
  const { name, sku, price, showSku, compact = false, layout } = params;
  const resolvedLayout: StickerGridLayout = layout ?? (compact ? 'a4_30' : 'a4_24');
  const priceCode = params.priceCode || encodePriceCode(price);

  // Match canvas aspect ratio to physical A4 cell dimensions to avoid barcode stretching
  const width = resolvedLayout === 'a4_40' ? 560 : 640;
  const height = resolvedLayout === 'a4_40' ? 310 : resolvedLayout === 'a4_30' ? 266 : 332;
  const isDense = resolvedLayout === 'a4_40' || resolvedLayout === 'a4_30';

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
  const titleFontSize = resolvedLayout === 'a4_40' ? 24 : isDense ? 24 : 27;
  ctx.font = `700 ${titleFontSize}px "Plus Jakarta Sans", "Hind Siliguri", system-ui, sans-serif`;

  const cleanName = (name || 'Product').trim();
  const maxTextWidth = width - 40;
  let displayTitle = cleanName;
  if (ctx.measureText(displayTitle).width > maxTextWidth) {
    while (displayTitle.length > 4 && ctx.measureText(`${displayTitle}...`).width > maxTextWidth) {
      displayTitle = displayTitle.slice(0, -1);
    }
    displayTitle = `${displayTitle.trim()}...`;
  }
  const titleY = resolvedLayout === 'a4_40' ? 36 : isDense ? 32 : 38;
  ctx.fillText(displayTitle, width / 2, titleY);

  // Subtle hairline under title
  const topRuleY = resolvedLayout === 'a4_40' ? 60 : isDense ? 54 : 64;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(24, topRuleY);
  ctx.lineTo(width - 24, topRuleY);
  ctx.stroke();

  // 2. MIDDLE: Scannable Code 128 Barcode (taller bars + wide quiet zone for effortless scanning)
  const barcodeCanvas = document.createElement('canvas');
  const barcodeValue = sku || priceCode || 'AT-000001';
  const rawBarHeight = resolvedLayout === 'a4_40' ? 140 : isDense ? 118 : 156;
  try {
    JsBarcode(barcodeCanvas, barcodeValue, {
      format: 'CODE128',
      displayValue: false,
      margin: 10,
      width: resolvedLayout === 'a4_40' ? 3 : 3.4,
      height: rawBarHeight,
      background: '#FFFFFF',
      lineColor: '#000000',
    });
  } catch {
    JsBarcode(barcodeCanvas, 'AT-000001', {
      format: 'CODE128',
      displayValue: false,
      margin: 10,
      width: 3,
      height: rawBarHeight,
      background: '#FFFFFF',
      lineColor: '#000000',
    });
  }

  const barY = topRuleY + (resolvedLayout === 'a4_40' ? 14 : 12);
  const codeReserveH = resolvedLayout === 'a4_40' ? 54 : isDense ? 46 : 58;
  const barTargetH = Math.max(88, height - barY - codeReserveH);
  const barRatio = barcodeCanvas.width / Math.max(1, barcodeCanvas.height);
  const barTargetW = Math.min(width - 56, Math.round(barTargetH * barRatio));
  const barX = Math.round((width - barTargetW) / 2);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barcodeCanvas, barX, barY, barTargetW, barTargetH);
  ctx.imageSmoothingEnabled = true;

  // 3. BOTTOM: Cipher Code (+ optional SKU) — no BDT price printed
  const codeLineY = height - (resolvedLayout === 'a4_40' ? 28 : isDense ? 24 : 30);
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${resolvedLayout === 'a4_40' ? 23 : isDense ? 22 : 25}px "JetBrains Mono", ui-monospace, monospace`;
  const bottomLabel = showSku ? `${priceCode}  ·  ${barcodeValue}` : priceCode;
  ctx.fillText(bottomLabel, width / 2, codeLineY);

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

  for (const item of items) {
    const count = Math.max(0, Math.min(300, Math.round(item.copies || 0)));
    if (count === 0) continue;
    const imgData = renderStickerToDataUrl({
      name: item.name,
      sku: item.sku,
      price: item.price,
      priceCode: item.priceCode,
      showSku,
      layout,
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

  const cols = layout === 'a4_40' ? 4 : 3;
  const rows = layout === 'a4_24' ? 8 : 10;
  const perPage = cols * rows;

  const marginX = layout === 'a4_40' ? 7 : 9;
  const marginTop = layout === 'a4_40' ? 13 : 14;
  const marginBottom = layout === 'a4_40' ? 7 : 9;
  const gapX = layout === 'a4_40' ? 2.0 : 2.5;
  const gapY = layout === 'a4_40' ? 1.6 : layout === 'a4_30' ? 1.8 : 2.5;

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
      `${shopName} — Cuttable Barcode Stickers (${perPage}/page, ${cols}×${rows}) · ${dateStamp}`,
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
      const pad = layout === 'a4_40' ? 0.6 : 0.8;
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

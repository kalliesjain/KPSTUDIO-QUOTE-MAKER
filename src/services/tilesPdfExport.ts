import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Quotation, ShowroomInfo, TileQuoteItem, TilesPdfExportOptions } from '../types';
import { getActiveTemplateLogos } from './templateLogos';
import {
  calculateTileItemTotals,
  createDefaultTileDetails,
  DEFAULT_TILE_TECHNICAL_SPECS,
  DEFAULT_TILE_TERMS
} from '../utils/tilePresets';

function formatTilesTimestamp(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}-${mm}-${yyyy} ${hh}:${min}`;
}

function formatPlainTwoDec(n: number): string {
  return (Number(n) || 0).toFixed(2);
}

function formatIndianTwoDec(n: number): string {
  return (Number(n) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function inferImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  const lower = dataUrl.toLowerCase();
  if (lower.startsWith('data:image/jpeg') || lower.startsWith('data:image/jpg') || lower.includes('.jpg') || lower.includes('.jpeg')) {
    return 'JPEG';
  }
  if (lower.startsWith('data:image/webp') || lower.includes('.webp')) {
    return 'WEBP';
  }
  return 'PNG';
}

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  if (typeof fetch !== 'function' || typeof FileReader === 'undefined') return null;

  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;

    return await new Promise<string | null>(resolve => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function preloadTileImages(items: TileQuoteItem[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  await Promise.all(
    items.map(async item => {
      if (!item.imageUrl) return;
      if (item.imageUrl.startsWith('data:image/')) {
        map.set(item.id, item.imageUrl);
        return;
      }
      const fetched = await fetchImageAsDataUrl(item.imageUrl);
      if (fetched) map.set(item.id, fetched);
    })
  );
  return map;
}

function resolveDefaultOptions(quote: Quotation, override?: Partial<TilesPdfExportOptions>): TilesPdfExportOptions {
  const details = quote.tileDetails || createDefaultTileDetails();
  const isSelectionOnly = details.quoteMode === 'selection_only';
  const showName = details.hideDesignNameInExport !== true;
  const showBrand = details.hideBrandInExport !== true;
  return {
    showSerialNumberColumn: true,
    showImageColumn: true,
    showTileNameColumn: showName,
    showBrandColumn: showBrand,
    showFinishColumn: true,
    showSizeColumn: true,
    showAreaColumn: true,
    showMrpColumn: true,
    showOfferRateColumn: true,
    showQtyAndSqftColumns: !isSelectionOnly,
    showTotalColumn: !isSelectionOnly,
    includeHeaderFooterLogos: true,
    includeGrandTotalRow: !isSelectionOnly,
    showTopBanner: details.showTopBanner !== false,
    brandHeader: details.brandHeader || 'QUTONE | Luxuria SURAT',
    ...(override || {})
  };
}

function drawDefaultArchitecturalBanner(
  doc: any,
  x: number,
  y: number,
  w: number,
  h: number,
  brandLabel: string
): void {
  doc.setDrawColor(214, 211, 206);
  doc.setLineWidth(0.25);
  doc.setFillColor(248, 247, 244);
  doc.rect(x, y, w, h, 'FD');

  doc.setFillColor(226, 232, 240);
  doc.rect(x + w * 0.48, y + 1.5, w * 0.16, h - 3, 'F');
  doc.setFillColor(203, 213, 225);
  doc.rect(x + w * 0.65, y + 1.5, w * 0.17, h - 3, 'F');
  doc.setFillColor(30, 58, 95);
  doc.rect(x + w * 0.83, y + 1.5, w * 0.155, h - 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(30, 58, 95);
  doc.text('Beyond', x + 4, y + 6.5);
  doc.text('Boundaries,', x + 4, y + 11.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text('Beneath your feet', x + 4, y + 15.5);
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 139);
  doc.text('Your Canvas of Creativity', x + 4, y + 19);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text('Experience the brilliance', x + w * 0.64, y + 10.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(255, 255, 255);
  doc.text((brandLabel || 'KP STUDIO').toUpperCase(), x + w * 0.907, y + 11, {
    align: 'center',
    maxWidth: w * 0.14
  });
}

function drawTilesTopHeader(
  doc: any,
  quote: Quotation,
  showroom: ShowroomInfo,
  opts: TilesPdfExportOptions,
  pageWidth: number,
  margin: number
): number {
  const rightMargin = pageWidth - margin;
  const printableW = pageWidth - margin * 2;
  const details = quote.tileDetails || createDefaultTileDetails();
  const logos = getActiveTemplateLogos(showroom);
  const hideBrand = !opts.showBrandColumn;
  const isSelectionOnly = !opts.showQtyAndSqftColumns && !opts.showTotalColumn;
  const brandHeader = hideBrand
    ? 'KP STUDIO | LUXURY SURFACES SURAT'
    : (opts.brandHeader || details.brandHeader || 'QUTONE | Luxuria SURAT').trim();

  // Top Header Row (matching Bathware KP Studio navy aesthetic)
  if (opts.includeHeaderFooterLogos && logos.headerCompany) {
    try {
      const props = doc.getImageProperties(logos.headerCompany);
      const scale = Math.min(18 / props.width, 14 / props.height);
      const dw = props.width * scale;
      const dh = props.height * scale;
      doc.addImage(logos.headerCompany, 'PNG', margin, 8.5, dw, dh, 'tiles_head_kp', 'FAST');
    } catch {}
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(30, 58, 95);
  doc.text((showroom.name || 'KP STUDIO').toUpperCase(), margin + 17, 13.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text(brandHeader, margin + 17, 17.5);

  // Right-side Quote/Selection Pill + Date
  const pillW = isSelectionOnly ? 54 : 44;
  const dateColW = 33;
  const dateColX = rightMargin - dateColW;
  const pillX = dateColX - pillW - 2;

  doc.setFillColor(30, 58, 95);
  doc.rect(pillX, 9.5, pillW, 5.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(255, 255, 255);
  doc.text(isSelectionOnly ? 'Selection Sheet (Rates)' : 'Tiles Selection Sheet', pillX + pillW / 2, 13.1, { align: 'center' });

  doc.setFillColor(30, 58, 95);
  doc.rect(dateColX, 9.5, dateColW, 5.2, 'F');
  doc.text('DATE', dateColX + dateColW / 2, 13.1, { align: 'center' });
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.2);
  doc.rect(dateColX, 14.7, dateColW, 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text(formatTilesTimestamp(quote.updatedAt || quote.createdAt), dateColX + dateColW / 2, 18.2, { align: 'center' });

  doc.setDrawColor(30, 58, 95);
  doc.setLineWidth(0.45);
  doc.line(margin, 23.5, rightMargin, 23.5);

  // Clean bordered client metadata grid
  const metaY = 26;
  const labelW = 28;
  const rowH = 5.1;
  const rows = [
    {
      label: 'Client Name',
      val: quote.customer?.name?.trim() || '-',
      rightText: `Contact No: ${quote.customer?.phone?.trim() || '-'}`
    },
    {
      label: 'Address',
      val: quote.customer?.projectAddress?.trim() || quote.customer?.city?.trim() || '',
      rightText: `Quote No: ${quote.quoteNumber}`
    },
    {
      label: 'Architect Name',
      val: quote.customer?.architectName?.trim() || '',
      rightText: details.architectPhone?.trim() ? `Architect No: ${details.architectPhone.trim()}` : ''
    },
    ...(quote.customer?.email?.trim() || details.reference?.trim()
      ? [
          {
            label: 'Email / Ref',
            val: [quote.customer?.email?.trim(), details.reference?.trim()].filter(Boolean).join(' • '),
            rightText: quote.salesExecutive ? `Executive: ${quote.salesExecutive}` : ''
          }
        ]
      : [])
  ];

  rows.forEach((r, idx) => {
    const ry = metaY + idx * rowH;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(margin, ry, labelW, rowH);
    doc.rect(margin + labelW, ry, printableW - labelW, rowH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(71, 85, 105);
    doc.text(r.label, margin + 2, ry + 3.5);

    doc.setFont('helvetica', r.label === 'Client Name' ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(r.val, margin + labelW + 2, ry + 3.5, { maxWidth: 85 });

    if (r.rightText) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(r.rightText, margin + labelW + 90, ry + 3.5);
    }
  });

  let curY = metaY + rows.length * rowH + 2.5;

  if (opts.showTopBanner) {
    const bannerH = 20;
    if (logos.tilesBanner) {
      try {
        doc.addImage(logos.tilesBanner, inferImageFormat(logos.tilesBanner), margin, curY, printableW, bannerH, 'tiles_top_banner', 'FAST');
      } catch {
        drawDefaultArchitecturalBanner(doc, margin, curY, printableW, bannerH, brandHeader);
      }
    } else {
      drawDefaultArchitecturalBanner(doc, margin, curY, printableW, bannerH, brandHeader);
    }
    curY += bannerH + 2;
  }

  return curY;
}

function drawTilesClosingBlock(
  doc: any,
  quote: Quotation,
  showroom: ShowroomInfo,
  opts: TilesPdfExportOptions,
  startY: number,
  pageWidth: number,
  pageHeight: number,
  margin: number
): void {
  const printableW = pageWidth - margin * 2;
  const details = quote.tileDetails || createDefaultTileDetails();
  const logos = getActiveTemplateLogos(showroom);

  let curY = startY + 3.5;
  const neededH = 60;
  if (curY + neededH > pageHeight - 10) {
    doc.addPage();
    curY = 12;
  }

  const runAutoTable: any = typeof autoTable === 'function' ? autoTable : (autoTable as any).default;

  // Salesperson Contact Strip
  runAutoTable(doc, {
    startY: curY,
    margin: { left: margin, right: margin },
    body: [
      [
        { content: 'Executive', styles: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 28 } },
        { content: (quote.salesExecutive || showroom.name || 'KP Studio Team').toUpperCase(), styles: { fontStyle: 'bold' } },
        { content: 'Contact No', styles: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 26 } },
        { content: showroom.phone || '-', styles: { fontStyle: 'bold', cellWidth: 42 } }
      ]
    ],
    theme: 'grid',
    styles: {
      fontSize: 7.2,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      cellPadding: { top: 1.4, bottom: 1.4, left: 2.2, right: 2.2 }
    }
  });

  curY = ((doc as any).lastAutoTable?.finalY || curY) + 2.5;

  const specs = details.technicalSpecs?.length
    ? details.technicalSpecs
    : showroom.tileTechnicalSpecs?.length
    ? showroom.tileTechnicalSpecs
    : DEFAULT_TILE_TECHNICAL_SPECS;

  const terms = details.termsAndConditions?.length
    ? details.termsAndConditions
    : showroom.tileTermsAndConditions?.length
    ? showroom.tileTermsAndConditions
    : DEFAULT_TILE_TERMS;

  const specRows: any[] = [
    [
      {
        content: 'Technical Specification & Terms:',
        styles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.2, halign: 'left' }
      }
    ],
    ...specs.map(s => [{ content: `• ${s}`, styles: { fontSize: 6.5, halign: 'left', textColor: [51, 65, 85] } }]),
    ...terms.map(t => [{ content: `: ${t}`, styles: { fontSize: 6.5, halign: 'left', textColor: [15, 23, 42] } }])
  ];

  runAutoTable(doc, {
    startY: curY,
    margin: { left: margin, right: margin },
    body: specRows,
    theme: 'grid',
    styles: {
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      cellPadding: { top: 1.0, bottom: 1.0, left: 2, right: 2 }
    },
    columnStyles: { 0: { cellWidth: printableW } }
  });

  curY = ((doc as any).lastAutoTable?.finalY || curY) + 3;

  if (!opts.includeHeaderFooterLogos) return;

  if (curY + 19 > pageHeight - 8) {
    doc.addPage();
    curY = 12;
  }

  const footerH = 17;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.rect(margin, curY, printableW, footerH);

  const slotW = printableW / 4;
  const drawSlotLogo = (dataUrl: string | undefined, slotIdx: number, maxW: number, maxH: number, alias: string) => {
    if (!dataUrl) return;
    try {
      const props = doc.getImageProperties(dataUrl);
      const scale = Math.min(maxW / props.width, maxH / props.height);
      const w = props.width * scale;
      const h = props.height * scale;
      const x = margin + slotIdx * slotW + (slotW - w) / 2;
      const y = curY + (footerH - h) / 2;
      doc.addImage(dataUrl, inferImageFormat(dataUrl), x, y, w, h, alias, 'FAST');
    } catch {}
  };

  if (opts.showBrandColumn) {
    drawSlotLogo(logos.footerQutone, 0, slotW - 10, 10.5, 'tiles_foot_qutone');
    drawSlotLogo(logos.footerCarysil, 1, slotW - 10, 10.5, 'tiles_foot_carysil');
  }

  if (logos.headerCompany) {
    try {
      const props = doc.getImageProperties(logos.headerCompany);
      const scale = Math.min(11 / props.width, 12.5 / props.height);
      doc.addImage(
        logos.headerCompany,
        'PNG',
        margin + slotW * 1.9,
        curY + (footerH - props.height * scale) / 2,
        props.width * scale,
        props.height * scale,
        'tiles_foot_kp',
        'FAST'
      );
    } catch {}
  }

  const addrX = margin + slotW * 2.18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.3);
  doc.setTextColor(15, 23, 42);
  doc.text((showroom.name || 'K P STUDIO').toUpperCase(), addrX, curY + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.4);
  doc.setTextColor(71, 85, 105);
  doc.text([showroom.address, showroom.city].filter(Boolean).join(', '), addrX, curY + 9, { maxWidth: slotW * 0.85 });

  drawSlotLogo(logos.footerLixil, 3, slotW - 8, 11.5, 'tiles_foot_lixil');
}

export async function generateTilesSelectionPdf(
  quote: Quotation,
  showroom: ShowroomInfo,
  options?: Partial<TilesPdfExportOptions>
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 9;
  const printableW = pageWidth - margin * 2; // 192mm

  const details = quote.tileDetails || createDefaultTileDetails();
  const opts = resolveDefaultOptions(quote, options);

  const rawItems = quote.tileItems || [];
  const items =
    opts.selectedSizes && opts.selectedSizes.length > 0
      ? rawItems.filter(it => opts.selectedSizes!.includes((it.size || '').toUpperCase().trim()))
      : rawItems;

  const loadedImages = opts.showImageColumn ? await preloadTileImages(items) : new Map<string, string>();
  const tableStartY = drawTilesTopHeader(doc, quote, showroom, opts, pageWidth, margin);

  // Build visible columns dynamically and normalize weights to exactly 192mm
  type ColKey = 'sr' | 'image' | 'name' | 'finish' | 'size' | 'pack' | 'area' | 'mrp' | 'offer' | 'box' | 'sqft' | 'total';
  interface ColDef { key: ColKey; header: string; weight: number; align?: 'left' | 'center' | 'right' }

  const rawCols: ColDef[] = [];
  if (opts.showSerialNumberColumn) rawCols.push({ key: 'sr', header: 'Sr.', weight: 8 });
  if (opts.showImageColumn) rawCols.push({ key: 'image', header: 'IMAGE', weight: 26 });
  if (opts.showTileNameColumn) rawCols.push({ key: 'name', header: 'TILE NAME', weight: 32, align: 'left' });
  if (opts.showFinishColumn) rawCols.push({ key: 'finish', header: opts.showBrandColumn ? 'FINISH / BRAND' : 'FINISH', weight: 17 });
  if (opts.showSizeColumn) rawCols.push({ key: 'size', header: 'SIZE', weight: 19 });
  if (opts.showSizeColumn && !opts.showQtyAndSqftColumns) rawCols.push({ key: 'pack', header: 'PACK / SQ.FT', weight: 18 });
  if (opts.showAreaColumn) rawCols.push({ key: 'area', header: 'AREA OF APPLICATION', weight: 28 });
  if (opts.showMrpColumn) rawCols.push({ key: 'mrp', header: 'MRP', weight: 14 });
  if (opts.showOfferRateColumn) rawCols.push({ key: 'offer', header: 'OFFER\nRATE', weight: 16 });
  if (opts.showQtyAndSqftColumns) {
    rawCols.push({ key: 'box', header: 'TOTAL\nBOX', weight: 13 });
    rawCols.push({ key: 'sqft', header: 'TOTAL\nSQFT', weight: 15 });
  }
  if (opts.showTotalColumn) rawCols.push({ key: 'total', header: 'TOTAL', weight: 20 });

  if (rawCols.length === 0) {
    rawCols.push({ key: 'sr', header: 'Sr.', weight: 12 }, { key: 'size', header: 'SIZE', weight: 80 });
  }

  const totalWeight = rawCols.reduce((s, c) => s + c.weight, 0);
  const columns = rawCols.map(c => ({ ...c, width: Number(((c.weight / totalWeight) * printableW).toFixed(2)) }));
  const imgColIdx = columns.findIndex(c => c.key === 'image');

  let itemsSubtotal = 0;
  const rowImageMap = new Map<number, string>();
  const bodyRows: any[] = [];

  items.forEach((item, idx) => {
    const calc = calculateTileItemTotals(item);
    itemsSubtotal += calc.lineTotal;

    if (loadedImages.has(item.id)) {
      rowImageMap.set(idx, loadedImages.get(item.id)!);
    }

    const finishText =
      opts.showBrandColumn && item.brand
        ? `${(item.finish || '-').toUpperCase()}\n(${item.brand.toUpperCase()})`
        : (item.finish || '-').toUpperCase();
    const packText =
      item.pricingUnit === 'sqft' && item.sqftPerBox > 0
        ? `${item.sqftPerBox} Sq.Ft`
        : item.pricingUnit === 'bag'
        ? 'Per Bag'
        : 'Per Pc';

    const cellByKey: Record<ColKey, any> = {
      sr: String(idx + 1),
      image: { content: '', styles: { minCellHeight: 16.5 } },
      name: { content: (item.designName || '').trim() || '-', styles: { fontStyle: 'bold' as const, halign: 'left' as const, fontSize: 6.8 } },
      finish: finishText,
      size: (item.size || '-').toUpperCase(),
      pack: packText,
      area: (item.areaOfApplication || '-').toUpperCase(),
      mrp: formatPlainTwoDec(item.mrp),
      offer: formatPlainTwoDec(item.offerPrice),
      box: formatPlainTwoDec(item.boxesOrQty),
      sqft: calc.totalSqftDisplay,
      total: formatPlainTwoDec(calc.lineTotal)
    };

    bodyRows.push(columns.map(c => cellByKey[c.key]));
  });

  if (opts.includeGrandTotalRow && opts.showTotalColumn) {
    const labelSpan = columns.length - 1;
    bodyRows.push([
      { content: 'SUBTOTAL', colSpan: labelSpan, styles: { halign: 'right' as const, fontSize: 7.2, fontStyle: 'bold' as const } },
      { content: formatPlainTwoDec(itemsSubtotal), styles: { fontStyle: 'bold' as const, halign: 'center' as const } }
    ]);

    let chargesSum = 0;
    (details.extraCharges || []).forEach(charge => {
      const amt = Number(charge.amount) || 0;
      if (!charge.label && amt === 0) return;
      chargesSum += amt;
      bodyRows.push([
        {
          content: (charge.label || 'EXTRA CHARGE').toUpperCase(),
          colSpan: labelSpan,
          styles: { halign: 'right' as const, fontSize: 7.1, cellPadding: { top: 1.4, bottom: 1.4, left: 2, right: 3 } }
        },
        { content: formatPlainTwoDec(amt), styles: { halign: 'center' as const, fontSize: 7.2 } }
      ]);
    });

    if (quote.extraLumpSumDiscount > 0) {
      bodyRows.push([
        {
          content: 'EXTRA DISCOUNT',
          colSpan: labelSpan,
          styles: { halign: 'right' as const, fontSize: 7.1 }
        },
        { content: `-${formatPlainTwoDec(quote.extraLumpSumDiscount)}`, styles: { halign: 'center' as const, fontSize: 7.2 } }
      ]);
    }

    const grandTotal = Math.max(0, itemsSubtotal + chargesSum - (quote.extraLumpSumDiscount || 0));
    bodyRows.push([
      {
        content: 'TOTAL',
        colSpan: labelSpan,
        styles: {
          halign: 'right' as const,
          fontStyle: 'bold' as const,
          fontSize: 8,
          fillColor: [235, 241, 247] as [number, number, number],
          textColor: [30, 58, 95] as [number, number, number]
        }
      },
      {
        content: formatIndianTwoDec(grandTotal),
        styles: {
          halign: 'center' as const,
          fontStyle: 'bold' as const,
          fontSize: 8.1,
          fillColor: [235, 241, 247] as [number, number, number],
          textColor: [30, 58, 95] as [number, number, number]
        }
      }
    ]);
  } else if (!opts.showQtyAndSqftColumns && !opts.showTotalColumn) {
    bodyRows.push([
      {
        content: 'NOTE: TILE SELECTION & RATE PROPOSAL ONLY — Final Box Quantities & Total Invoice will be confirmed after site measurement.',
        colSpan: columns.length,
        styles: {
          halign: 'center' as const,
          fontStyle: 'bold' as const,
          fontSize: 7.1,
          textColor: [30, 58, 95] as [number, number, number],
          fillColor: [235, 241, 247] as [number, number, number],
          cellPadding: { top: 2, bottom: 2, left: 3, right: 3 }
        }
      }
    ]);
  }

  const columnStyles: Record<number, { cellWidth: number; halign?: 'left' | 'center' | 'right' }> = {};
  columns.forEach((col, i) => {
    columnStyles[i] = { cellWidth: col.width, ...(col.align ? { halign: col.align } : {}) };
  });

  const runAutoTable: any = typeof autoTable === 'function' ? autoTable : (autoTable as any).default;

  runAutoTable(doc, {
    startY: tableStartY,
    margin: { top: 12, left: margin, right: margin, bottom: 10 },
    head: [columns.map(c => c.header)],
    body: bodyRows,
    theme: 'grid',
    rowPageBreak: 'avoid',
    styles: {
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
      valign: 'middle',
      halign: 'center',
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 6.7,
      halign: 'center',
      valign: 'middle',
      cellPadding: { top: 1.8, bottom: 1.8, left: 0.8, right: 0.8 },
      lineColor: [30, 58, 95],
      lineWidth: 0.22
    },
    bodyStyles: {
      fontSize: 7,
      cellPadding: { top: 1.3, bottom: 1.3, left: 1.2, right: 1.2 },
      minCellHeight: 6
    },
    columnStyles,
    willDrawCell: (data: any) => {
      if (data.section === 'body' && data.row.index >= items.length) {
        data.cell.styles.minCellHeight = 6.2;
      }
    },
    didDrawCell: (data: any) => {
      if (imgColIdx < 0) return;
      if (data.section !== 'body' || data.column.index !== imgColIdx) return;
      if (data.row.index >= items.length) return;

      const imgData = rowImageMap.get(data.row.index);
      const cell = data.cell;
      const maxW = cell.width - 2.6;
      const maxH = cell.height - 2.2;

      if (imgData) {
        try {
          const props = doc.getImageProperties(imgData);
          const scale = Math.min(maxW / props.width, maxH / props.height);
          const w = props.width * scale;
          const h = props.height * scale;
          doc.addImage(
            imgData,
            inferImageFormat(imgData),
            cell.x + (cell.width - w) / 2,
            cell.y + (cell.height - h) / 2,
            w,
            h,
            `tile_${data.row.index}`,
            'FAST'
          );
          return;
        } catch {}
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.4);
      doc.setTextColor(148, 163, 184);
      doc.text('NO IMG', cell.x + cell.width / 2, cell.y + cell.height / 2 + 1, { align: 'center' });
    }
  });

  const finalY = (doc as any).lastAutoTable?.finalY || tableStartY + 30;
  drawTilesClosingBlock(doc, quote, showroom, opts, finalY, pageWidth, pageHeight, margin);

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 4, { align: 'right' });
  }

  return doc;
}

export async function exportTilesQuotationToPdf(
  quote: Quotation,
  showroom: ShowroomInfo,
  options?: Partial<TilesPdfExportOptions>
): Promise<void> {
  const doc = await generateTilesSelectionPdf(quote, showroom, options);
  const safeName = (quote.customer?.name || quote.quoteNumber || 'TILES')
    .trim()
    .replace(/[\/\\:*?"<>|]/g, '_');
  doc.save(`TILES_SELECTION_SHEET_${safeName}.pdf`);
}

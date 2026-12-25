import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Quotation, ShowroomInfo, PdfExportOptions, QuoteSection, QuoteItem } from '../types';
import { normalizeQuote, calculateSectionTotals, calculateQuoteTotals, getAllQuoteItems, getEffectiveItemDiscount } from '../utils/quoteUtils';
import { getCachedSkuPhoto, fetchSkuPhoto } from './productPhotoService';
import { getActiveTemplateLogos } from './templateLogos';

/**
 * Roman numerals helper for bathroom options (Bathroom option -I, -II, -III...)
 */
const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];

export function cleanSectionName(name?: string): string {
  if (!name) return '';
  return name
    .replace(/\s*\(\s*copy(\s+\d+)?\s*\)/gi, '')
    .replace(/\s*-\s*copy(\s+\d+)?/gi, '')
    .trim();
}

export function getBathroomOptionLabel(idx: number, customName?: string): string {
  const roman = ROMAN_NUMERALS[idx] || `${idx + 1}`;
  const cleaned = cleanSectionName(customName);
  const defaultGeneric = `Bathroom ${idx + 1}`;
  const isGeneric =
    !cleaned ||
    cleaned.toLowerCase() === defaultGeneric.toLowerCase() ||
    cleaned.toLowerCase() === `bathroom option -${roman.toLowerCase()}`;

  if (isGeneric) {
    return `Bathroom option -${roman}`;
  }
  return `Bathroom option -${roman} (${cleaned})`;
}

/**
 * Formats a date string into Indian business standard DD/MM/YYYY
 */
export function formatQuoteDate(dateString?: string): string {
  try {
    const d = dateString ? new Date(dateString) : new Date();
    if (isNaN(d.getTime())) return new Date().toLocaleDateString('en-IN');
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return new Date().toLocaleDateString('en-IN');
  }
}

/**
 * Preloads all image URLs for items in the quote into base64 DataURLs
 */
export async function preloadQuoteImages(quote: Quotation): Promise<Map<string, string>> {
  const imageMap = new Map<string, string>();
  const items = getAllQuoteItems(quote);

  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return imageMap;
  }

  const promises = items.map(async (item) => {
    const sku = item.product.skuCode;
    let url = item.product.imageUrl || getCachedSkuPhoto(sku);
    if (!url) {
      url = await fetchSkuPhoto(sku);
    }
    if (!url || imageMap.has(sku)) return;

    if (url.startsWith('data:image/')) {
      imageMap.set(sku, url);
      return;
    }

    try {
      const base64 = await new Promise<string | null>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'Anonymous';
        img.onload = () => {
          try {
            const natW = img.naturalWidth || 200;
            const natH = img.naturalHeight || 200;
            const scale = Math.min(240 / natW, 240 / natH, 1);
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(natW * scale));
            canvas.height = Math.max(1, Math.round(natH * scale));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/jpeg', 0.85));
              return;
            }
          } catch (e) {
            console.warn('Canvas toDataURL warning:', e);
          }
          resolve(null);
        };
        img.onerror = () => resolve(null);
        img.src = url;
      });

      if (base64) {
        imageMap.set(sku, base64);
      }
    } catch (err) {
      console.warn(`Could not load image for ${sku}`, err);
    }
  });

  await Promise.all(promises);
  return imageMap;
}

/**
 * Converts a non-negative integer into Indian English currency words (Lakhs / Crores).
 */
function numberToIndianRupeesWords(amount: number): string {
  const num = Math.max(0, Math.round(amount));
  if (num === 0) return 'Zero Rupees Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return o ? `${tens[t]} ${ones[o]}` : tens[t];
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    const parts: string[] = [];
    if (h > 0) parts.push(`${ones[h]} Hundred`);
    if (rem > 0) parts.push(twoDigits(rem));
    return parts.join(' ');
  };

  const parts: string[] = [];
  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const rest = num % 1000;

  if (crore > 0) parts.push(`${twoDigits(crore) || threeDigits(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest > 0) parts.push(threeDigits(rest));

  return `${parts.join(' ')} Rupees Only`;
}

/**
 * Draws the centered showroom masthead across the top of every page (25mm tall).
 */
function drawShowroomMasthead(
  doc: any,
  showroom: ShowroomInfo,
  pageWidth: number,
  margin: number,
  includeLogos: boolean
): void {
  const centerX = pageWidth / 2;
  const rightMargin = pageWidth - margin;

  if (includeLogos) {
    const logos = getActiveTemplateLogos(showroom);
    try {
      if (logos.headerCompany) {
        const boxW = 16;
        const boxH = 15;
        let drawW = 13.05;
        let drawH = 15;
        try {
          const props = doc.getImageProperties(logos.headerCompany);
          if (props && props.width > 0 && props.height > 0) {
            const scale = Math.min(boxW / props.width, boxH / props.height);
            drawW = props.width * scale;
            drawH = props.height * scale;
          }
        } catch {
          // Fallback to default dimensions if properties unavailable
        }
        const drawY = 5 + (boxH - drawH) / 2;
        doc.addImage(logos.headerCompany, 'PNG', margin, drawY, drawW, drawH, 'kp_header_company', 'FAST');
      }
    } catch (err) {
      console.warn('Could not add header company logo:', err);
    }

    try {
      if (logos.headerGrohe) {
        doc.addImage(logos.headerGrohe, 'PNG', rightMargin - 18, 6.5, 18, 9, 'kp_header_grohe', 'FAST');
      }
    } catch (err) {
      console.warn('Could not add header Grohe logo:', err);
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text((showroom.name || 'KP STUDIO').toUpperCase(), centerX, 11.2, { align: 'center' });

  const addrLine = [showroom.address?.trim(), showroom.city?.trim()].filter(Boolean).join(', ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);
  doc.text(addrLine || 'Surat, Gujarat', centerX, 16, {
    align: 'center',
    maxWidth: pageWidth - margin * 2 - 48
  });

  const infoParts = [
    showroom.email ? `Email: ${showroom.email}` : '',
    showroom.gstin ? `GSTIN: ${showroom.gstin}` : '',
    showroom.phone ? `Mob: ${showroom.phone}` : ''
  ].filter(Boolean);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text(infoParts.join('    |    '), centerX, 21.5, { align: 'center' });

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(margin, 24.5, rightMargin, 24.5);
}

/**
 * Draws the Page 1 QUOTATION title and two-column client/metadata block (y = 25..55mm).
 */
function drawPage1QuoteMetadata(
  doc: any,
  quote: Quotation,
  showroom: ShowroomInfo,
  pageWidth: number,
  margin: number
): void {
  const centerX = pageWidth / 2;
  const rightColX = pageWidth / 2 + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('QUOTATION', centerX, 29.5, { align: 'center' });

  // Left: PROPOSED TO
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('PROPOSED TO', margin, 34);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(quote.customer.name || 'Valued Client', margin, 38.2);

  const custAddress = [
    quote.customer.projectAddress?.trim(),
    quote.customer.city?.trim() || showroom.city?.trim() || 'Surat, Gujarat'
  ].filter(Boolean).join(', ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(custAddress, margin, 42, { maxWidth: pageWidth / 2 - margin - 2 });

  doc.setFont('helvetica', 'bold');
  doc.text('Mobile:', margin, 47.5);
  doc.setFont('helvetica', 'normal');
  doc.text(quote.customer.phone || '-', margin + 14, 47.5);

  doc.setFont('helvetica', 'bold');
  doc.text('Architect / Ref:', margin, 51.3);
  doc.setFont('helvetica', 'normal');
  doc.text(quote.customer.architectName || '-', margin + 23, 51.3);

  // Right: Quotation Metadata
  const metaRows: Array<[string, string]> = [
    ['Quotation No:', quote.quoteNumber],
    ['Date:', formatQuoteDate(quote.createdAt)],
    ['Sales Person:', quote.salesExecutive || 'KP Studio Team'],
    ['Version / Valid:', `v${quote.version || 1}  |  ${quote.validityDays || 15} Days`],
    ['Tax Mode:', quote.taxType === 'inclusive' ? 'Inclusive (18% GST)' : quote.taxType === 'exclusive' ? '18% GST Extra' : 'No Tax']
  ];

  let metaY = 34;
  metaRows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(label, rightColX, metaY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(val, rightColX + 24, metaY, { maxWidth: pageWidth - margin - (rightColX + 24) });
    metaY += 4.3;
  });
}

/**
 * Draws compact page footer with jurisdiction & page numbers on every page.
 */
function drawPageFooter(
  doc: any,
  pageNumber: number,
  totalPages: number,
  showroom: ShowroomInfo,
  pageWidth: number,
  pageHeight: number,
  margin: number
): void {
  const rightMargin = pageWidth - margin;
  const footerY = pageHeight - 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Subject to ${(showroom.city || 'Surat').split(',')[0].trim()} jurisdiction`, margin, footerY);
  doc.text(`Page ${pageNumber} of ${totalPages}`, rightMargin, footerY, { align: 'right' });
}

/**
 * Builds an executive-grade, compact A4 Portrait Quotation PDF (13-15 SKUs per page):
 * - Centered Showroom masthead (Logo, Name, Address, Email, GSTIN, Phone)
 * - Clean Customer & Quote metadata block on Page 1 only (maximizing table space on pages 2+)
 * - Continuous single flowing table across all Bathroom sections (no wasted page breaks)
 * - Compact ~13.5mm rows with proportional SKU thumbnails
 * - Section subtotals inline, plus Grand Total, Amount in Words, Terms, Partner Logos, and Signatory at document end
 */
export async function generateMasterTemplatePdf(
  rawQuote: Quotation,
  showroom: ShowroomInfo,
  options?: PdfExportOptions
): Promise<any> {
  const normalizedQuote = normalizeQuote(rawQuote);
  const opts: PdfExportOptions = {
    showMrpColumn: true,
    showDiscountColumn: true,
    showTotalMrpColumn: false,
    showQuantityColumn: true,
    showUnitOfferColumn: true,
    showOfferPriceColumn: true,
    showPriceSegmentColumn: true,
    showSerialNumberColumn: true,
    showSkuCodeColumn: true,
    showImageColumn: true,
    includeCompanyHeaderFooter: true,
    includeGrandTotalRow: true,
    orientation: 'portrait',
    ...(options || {})
  };

  const selectedSegments = (opts.selectedPriceSegments || [])
    .map(s => s.trim().toUpperCase())
    .filter(Boolean);

  const quote: Quotation =
    selectedSegments.length > 0
      ? {
          ...normalizedQuote,
          sections: normalizedQuote.sections.map(sec => ({
            ...sec,
            items: (sec.items || []).filter(item => {
              const seg = (item.product.priceSegment || 'Other').trim().toUpperCase();
              return selectedSegments.includes(seg);
            })
          }))
        }
      : normalizedQuote;

  const isLandscape = opts.orientation === 'landscape';
  const showImageCol = opts.showImageColumn !== false;
  const showOfferCol = opts.showOfferPriceColumn !== false;
  const showUnitOfferCol = opts.showUnitOfferColumn !== false && showOfferCol;
  const showSeriesCol = opts.showPriceSegmentColumn !== false;
  const includeLogos = opts.includeCompanyHeaderFooter !== false;
  const loadedImages = showImageCol ? await preloadQuoteImages(quote) : new Map<string, string>();

  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = isLandscape ? 297 : 210;
  const pageHeight = isLandscape ? 210 : 297;
  const margin = 9;
  const printableWidth = pageWidth - margin * 2; // 192mm in Portrait, 279mm in Landscape

  const validSections = quote.sections.filter(
    s => (s.items && s.items.length > 0) || (selectedSegments.length === 0 && quote.sections.length === 1)
  );
  if (selectedSegments.length > 0 && validSections.length === 0) {
    throw new Error(`No items found for series: ${selectedSegments.join(', ')}`);
  }
  const sectionsToRender = validSections.length > 0 ? validSections : quote.sections;

  interface PdfColumnDef {
    key: 'sr' | 'sku' | 'image' | 'desc' | 'seg' | 'qty' | 'mrp' | 'totalMrp' | 'disc' | 'unitOffer' | 'offer';
    header: string;
    width: number;
    halign: 'left' | 'center' | 'right';
    fontStyle?: 'bold' | 'normal';
  }

  const activeCols: PdfColumnDef[] = [];
  if (opts.showSerialNumberColumn !== false) {
    activeCols.push({ key: 'sr', header: 'SR\nNO.', width: 8.5, halign: 'center', fontStyle: 'bold' });
  }
  if (opts.showSkuCodeColumn !== false) {
    activeCols.push({ key: 'sku', header: 'ART NO.', width: 20.5, halign: 'center', fontStyle: 'bold' });
  }
  if (showImageCol) {
    activeCols.push({ key: 'image', header: 'IMAGE', width: 15.5, halign: 'center' });
  }
  const descCol: PdfColumnDef = { key: 'desc', header: 'ITEM DESCRIPTION', width: 0, halign: 'left' };
  activeCols.push(descCol);
  if (showSeriesCol) {
    activeCols.push({ key: 'seg', header: 'SERIES', width: 13, halign: 'center', fontStyle: 'bold' });
  }
  if (opts.showQuantityColumn !== false) {
    activeCols.push({ key: 'qty', header: 'QTY', width: 11, halign: 'center' });
  }
  if (opts.showMrpColumn !== false) {
    activeCols.push({ key: 'mrp', header: 'MRP', width: 16.5, halign: 'right' });
  }
  if (opts.showTotalMrpColumn === true) {
    activeCols.push({ key: 'totalMrp', header: 'TOTAL\nMRP', width: 17, halign: 'right' });
  }
  if (opts.showDiscountColumn !== false) {
    activeCols.push({ key: 'disc', header: 'DISC', width: 10.5, halign: 'center' });
  }
  if (showUnitOfferCol) {
    activeCols.push({ key: 'unitOffer', header: 'DISC.\nRATE', width: 18, halign: 'right' });
  }
  if (showOfferCol) {
    activeCols.push({ key: 'offer', header: 'AMOUNT', width: 19.5, halign: 'right', fontStyle: 'bold' });
  }

  const fixedWidth = activeCols.reduce((sum, c) => sum + c.width, 0);
  descCol.width = Math.max(40, printableWidth - fixedWidth);

  const headRow = activeCols.map(c => c.header);
  const imageColIdx = activeCols.findIndex(c => c.key === 'image');

  const columnStyles: Record<number, any> = {};
  activeCols.forEach((col, idx) => {
    columnStyles[idx] = {
      cellWidth: col.width,
      halign: col.halign,
      ...(col.fontStyle ? { fontStyle: col.fontStyle } : {})
    };
  });

  // Build ONE continuous table across all bathroom sections so items flow tightly (13-15 SKUs/page)
  const tableBody: any[] = [];
  const rowItemMap = new Map<number, QuoteItem>();
  let runningSerial = 1;

  sectionsToRender.forEach((section, sIdx) => {
    const secLabel = cleanSectionName(section.name) || getBathroomOptionLabel(sIdx, section.name);
    const secTotals = calculateSectionTotals(section, quote.defaultDiscountPercent, quote.segmentDiscounts);

    // 1. Section Header Banner Row inside continuous table
    tableBody.push([
      {
        content: secLabel.toUpperCase(),
        colSpan: activeCols.length,
        styles: {
          halign: 'center' as const,
          fontStyle: 'bold' as const,
          fontSize: 8.2,
          fillColor: [241, 245, 249] as [number, number, number],
          textColor: [15, 23, 42] as [number, number, number],
          cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 },
          minCellHeight: 6
        }
      }
    ]);

    const items = section.items || [];
    if (items.length === 0) {
      tableBody.push(
        activeCols.map((col) => {
          if (col.key === 'sr') return `${runningSerial++}`;
          if (col.key === 'desc') return 'No products specified in this bathroom section yet';
          if (col.key === 'qty' || col.key === 'offer') return '0';
          if (col.key === 'image') return '';
          return '-';
        })
      );
    } else {
      items.forEach((item) => {
        const sr = `${runningSerial++}`;
        const sku = item.product.skuCode;
        const finishSuffix =
          item.product.finish &&
          !item.product.description?.toLowerCase().includes(item.product.finish.toLowerCase())
            ? ` (${item.product.finish})`
            : '';
        const desc = `${item.product.description || 'GROHE Fitting'}${finishSuffix}`;
        const seg = item.product.priceSegment || '-';
        const mrpVal = item.product.mrp || 0;
        const qty = item.quantity || 1;
        const totalMrp = mrpVal * qty;
        const disc = getEffectiveItemDiscount(item, quote.defaultDiscountPercent, quote.segmentDiscounts);
        const unitOffer =
          item.unitPriceOverride !== undefined ? item.unitPriceOverride : Math.round(mrpVal * (1 - disc / 100));
        const lineOffer = unitOffer * qty;

        rowItemMap.set(tableBody.length, item);
        tableBody.push(
          activeCols.map((col) => {
            switch (col.key) {
              case 'sr': return sr;
              case 'sku': return sku;
              case 'image': return ''; // Rendered proportionally inside didDrawCell
              case 'desc': return desc;
              case 'seg': return seg;
              case 'qty': return `${qty} PCS`;
              case 'mrp': return mrpVal > 0 ? mrpVal.toLocaleString('en-IN') : '-';
              case 'totalMrp': return totalMrp > 0 ? totalMrp.toLocaleString('en-IN') : '-';
              case 'disc': return `${disc}%`;
              case 'unitOffer': return unitOffer > 0 ? unitOffer.toLocaleString('en-IN') : '-';
              case 'offer': return lineOffer.toLocaleString('en-IN');
            }
          })
        );
      });
    }

    // 2. Inline Section Subtotal Row
    if (showOfferCol) {
      if (activeCols.length > 1) {
        tableBody.push([
          {
            content: `${secLabel} Total Amount`,
            colSpan: activeCols.length - 1,
            styles: {
              halign: 'right' as const,
              fontStyle: 'bold' as const,
              fontSize: 7.5,
              fillColor: [248, 250, 252] as [number, number, number],
              textColor: [15, 23, 42] as [number, number, number],
              cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 },
              minCellHeight: 5.8
            }
          },
          {
            content: Math.round(secTotals.totalOffer).toLocaleString('en-IN'),
            styles: {
              halign: 'right' as const,
              fontStyle: 'bold' as const,
              fontSize: 7.8,
              fillColor: [248, 250, 252] as [number, number, number],
              textColor: [15, 23, 42] as [number, number, number],
              cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 },
              minCellHeight: 5.8
            }
          }
        ]);
      } else {
        tableBody.push([
          {
            content: `${secLabel} Total: Rs. ${Math.round(secTotals.totalOffer).toLocaleString('en-IN')}`,
            styles: {
              halign: 'right' as const,
              fontStyle: 'bold' as const,
              fontSize: 7.8,
              fillColor: [248, 250, 252] as [number, number, number],
              textColor: [15, 23, 42] as [number, number, number],
              cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 },
              minCellHeight: 5.8
            }
          }
        ]);
      }
    }
  });

  // Render Page 1 masthead + metadata immediately, and masthead on continuation pages inside didDrawPage
  drawShowroomMasthead(doc, showroom, pageWidth, margin, includeLogos);
  drawPage1QuoteMetadata(doc, quote, showroom, pageWidth, margin);

  const runAutoTable: any = typeof autoTable === 'function' ? autoTable : (autoTable as any).default;

  runAutoTable(doc, {
    startY: 56,
    margin: { top: 27, left: margin, right: margin, bottom: 11 },
    head: [headRow],
    body: tableBody,
    theme: 'grid',
    rowPageBreak: 'avoid',
    styles: {
      lineColor: [100, 116, 139],
      lineWidth: 0.2,
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 6.8,
      halign: 'center',
      valign: 'middle',
      cellPadding: { top: 1.4, bottom: 1.4, left: 0.8, right: 0.8 },
      lineColor: [71, 85, 105],
      lineWidth: 0.25
    },
    bodyStyles: {
      fontSize: 7.1,
      textColor: [15, 23, 42],
      cellPadding: { top: 1.1, right: 1.3, bottom: 1.1, left: 1.3 },
      minCellHeight: showImageCol ? 13.5 : 6.2,
      valign: 'middle'
    },
    columnStyles,
    didDrawPage: (data: any) => {
      if (data.pageNumber > 1) {
        drawShowroomMasthead(doc, showroom, pageWidth, margin, includeLogos);
      }
    },
    didDrawCell: (data: any) => {
      if (data.section !== 'body') return;
      const item = rowItemMap.get(data.row.index);
      if (!item) return;

      if (showImageCol && imageColIdx >= 0 && data.column.index === imageColIdx) {
        const sku = item.product.skuCode;
        const imgData = loadedImages.get(sku);
        const maxBox = Math.min(data.cell.width - 2.2, data.cell.height - 2, 11.5);

        if (imgData && maxBox > 2) {
          try {
            const props = doc.getImageProperties(imgData);
            const iw = props?.width || 100;
            const ih = props?.height || 100;
            const scale = Math.min(maxBox / iw, maxBox / ih);
            const drawW = iw * scale;
            const drawH = ih * scale;
            const x = data.cell.x + (data.cell.width - drawW) / 2;
            const y = data.cell.y + (data.cell.height - drawH) / 2;
            const fmt = imgData.startsWith('data:image/png') ? 'PNG' : 'JPEG';
            doc.addImage(imgData, fmt, x, y, drawW, drawH);
          } catch (err) {
            console.warn('PDF addImage error:', err);
          }
        } else if (maxBox > 2) {
          const pSize = Math.min(9.5, maxBox);
          const pX = data.cell.x + (data.cell.width - pSize) / 2;
          const pY = data.cell.y + (data.cell.height - pSize) / 2;
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.rect(pX, pY, pSize, pSize, 'FD');
          doc.setFontSize(4.8);
          doc.setTextColor(148, 163, 184);
          doc.text('IMG', pX + pSize / 2, pY + pSize / 2 + 1.5, { align: 'center' });
        }
      }
    }
  });

  // Render Closing Summary + Amount in Words + Terms + Logos + Signature at END of document ONLY
  const grandTotals = calculateQuoteTotals(quote);
  // @ts-ignore
  const lastTableY = doc.lastAutoTable?.finalY || 100;
  renderClosingDocumentBlock(
    doc,
    quote,
    sectionsToRender,
    showroom,
    grandTotals,
    lastTableY,
    pageWidth,
    pageHeight,
    margin,
    opts.includeGrandTotalRow !== false && showOfferCol,
    opts.showMrpColumn !== false || opts.showTotalMrpColumn === true,
    includeLogos
  );

  const totalPages = doc.internal.pages.length - 1;
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooter(doc, p, totalPages, showroom, pageWidth, pageHeight, margin);
  }

  return doc;
}

/**
 * Renders the clean closing section (Grand Total, Amount in Words, Terms & Conditions, Partner Logos, Signature)
 * on the remaining space of the last page or on a clean new page if space is tight.
 */
function renderClosingDocumentBlock(
  doc: any,
  quote: Quotation,
  sectionsToRender: QuoteSection[],
  showroom: ShowroomInfo,
  grandTotals: ReturnType<typeof calculateQuoteTotals>,
  afterTableY: number,
  pageWidth: number,
  pageHeight: number,
  margin: number,
  showGrandTotal: boolean,
  showSummaryMrp: boolean,
  includeLogos: boolean
): void {
  const rightMargin = pageWidth - margin;
  const printableWidth = pageWidth - margin * 2;
  const terms = (showroom.termsAndConditions || []).slice(0, 8);

  const summarySections = sectionsToRender.filter(sec => (sec.items || []).length > 0);
  const summaryRows = summarySections.map((sec, idx) => {
    const secLabel = cleanSectionName(sec.name) || getBathroomOptionLabel(idx, sec.name);
    const secTotals = calculateSectionTotals(sec, quote.defaultDiscountPercent, quote.segmentDiscounts);
    return {
      sno: String(idx + 1),
      description: secLabel.toUpperCase(),
      mrp: secTotals.totalMrp,
      net: secTotals.totalOffer
    };
  });

  const isFiltered = sectionsToRender.length !== (quote.sections || []).length;
  const summaryTotalMrp = isFiltered
    ? summaryRows.reduce((acc, r) => acc + r.mrp, 0)
    : grandTotals.totalMrp;
  const summaryGrossOffer = isFiltered
    ? summaryRows.reduce((acc, r) => acc + r.net, 0)
    : grandTotals.totalGrossOffer;
  const extraDiscount = isFiltered ? 0 : grandTotals.extraLumpSumDiscount;
  const finalPayable = isFiltered ? summaryGrossOffer : grandTotals.finalNetPayable;

  const extraRowCount = extraDiscount > 0 ? 1 : 0;
  const grandTotalHeight = showGrandTotal
    ? 18 + (summaryRows.length + extraRowCount + 2) * 6.2
    : 0;
  const termsHeight = terms.length > 0 ? 10 + terms.length * 4 : 0;
  const logosHeight = includeLogos ? 19 : 0;
  const sigHeight = 16;
  const neededHeight = grandTotalHeight + termsHeight + logosHeight + sigHeight + 8;

  let curY = afterTableY + 3;
  if (curY + neededHeight > pageHeight - 10) {
    doc.addPage();
    drawShowroomMasthead(doc, showroom, pageWidth, margin, includeLogos);
    curY = 28;
  }

  // 1. Bathroom-wise Summary Breakdown Table + Grand Total + Amount in Words Box
  if (showGrandTotal) {
    const totalLabel = `GRAND TOTAL (${quote.taxType === 'inclusive' ? 'Incl. 18% GST' : quote.taxType === 'exclusive' ? '18% GST Extra' : 'Net'})`;

    const summaryHead = showSummaryMrp
      ? [['S.No.', 'Description', 'MRP', 'Net Price']]
      : [['S.No.', 'Description', 'Net Price']];

    const summaryBody: any[] = summaryRows.map(r =>
      showSummaryMrp
        ? [r.sno, r.description, Math.round(r.mrp).toLocaleString('en-IN'), Math.round(r.net).toLocaleString('en-IN')]
        : [r.sno, r.description, Math.round(r.net).toLocaleString('en-IN')]
    );

    if (extraDiscount > 0) {
      summaryBody.push(
        showSummaryMrp
          ? ['', 'Extra Lump-Sum Discount', '-', `-${Math.round(extraDiscount).toLocaleString('en-IN')}`]
          : ['', 'Extra Lump-Sum Discount', `-${Math.round(extraDiscount).toLocaleString('en-IN')}`]
      );
    }

    const totalRowStyle = {
      fontStyle: 'bold' as const,
      fontSize: 8.5,
      fillColor: [241, 245, 249] as [number, number, number],
      textColor: [15, 23, 42] as [number, number, number]
    };

    summaryBody.push(
      showSummaryMrp
        ? [
            { content: '', styles: totalRowStyle },
            { content: totalLabel, styles: { ...totalRowStyle, halign: 'right' as const } },
            { content: `Rs. ${Math.round(summaryTotalMrp).toLocaleString('en-IN')}`, styles: { ...totalRowStyle, halign: 'right' as const } },
            { content: `Rs. ${Math.round(finalPayable).toLocaleString('en-IN')}`, styles: { ...totalRowStyle, halign: 'right' as const } }
          ]
        : [
            { content: '', styles: totalRowStyle },
            { content: totalLabel, styles: { ...totalRowStyle, halign: 'right' as const } },
            { content: `Rs. ${Math.round(finalPayable).toLocaleString('en-IN')}`, styles: { ...totalRowStyle, halign: 'right' as const } }
          ]
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('QUOTATION SUMMARY', margin, curY + 3.5);
    curY += 5;

    autoTable(doc, {
      startY: curY,
      margin: { left: margin, right: margin, top: 28, bottom: 14 },
      head: summaryHead,
      body: summaryBody,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        textColor: [15, 23, 42],
        lineColor: [148, 163, 184],
        lineWidth: 0.2,
        cellPadding: { top: 1.6, bottom: 1.6, left: 2.5, right: 2.5 },
        valign: 'middle'
      },
      headStyles: {
        fillColor: [30, 58, 95],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.8,
        halign: 'center'
      },
      columnStyles: showSummaryMrp
        ? {
            0: { cellWidth: 14, halign: 'center' },
            1: { cellWidth: 'auto', halign: 'left' },
            2: { cellWidth: 32, halign: 'right' },
            3: { cellWidth: 34, halign: 'right', fontStyle: 'bold' }
          }
        : {
            0: { cellWidth: 14, halign: 'center' },
            1: { cellWidth: 'auto', halign: 'left' },
            2: { cellWidth: 36, halign: 'right', fontStyle: 'bold' }
          },
      didDrawPage: (data: any) => {
        if (data.pageNumber > 1) {
          drawShowroomMasthead(doc, showroom, pageWidth, margin, includeLogos);
        }
      }
    });

    // @ts-ignore
    curY = (doc.lastAutoTable?.finalY || curY) + 1.5;

    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.25);
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, curY, printableWidth, 6, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text('Amount Chargeable (in words):', margin + 2, curY + 4.1);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(numberToIndianRupeesWords(finalPayable), margin + 41, curY + 4.1, {
      maxWidth: printableWidth - 55
    });
    doc.setFont('helvetica', 'bold');
    doc.text('E & O.E.', rightMargin - 2, curY + 4.1, { align: 'right' });
    curY += 8;
  }

  // 2. Terms & Conditions
  if (terms.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Terms & Conditions', margin + 2, curY + 4);
    curY += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(51, 65, 85);
    terms.forEach((term, idx) => {
      doc.text(`${idx + 1}. ${term}`, margin + 2, curY + 2.5, { maxWidth: printableWidth - 4 });
      const wrapped = doc.splitTextToSize(`${idx + 1}. ${term}`, printableWidth - 4);
      curY += wrapped.length * 3.5 + 0.6;
    });
    curY += 2;
  }

  // 3. Partner Brand Logos Strip (Bottom of Quote ONLY)
  if (includeLogos) {
    const logos = getActiveTemplateLogos(showroom);
    const boxY = curY;
    const boxH = 16;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(margin, boxY, printableWidth, boxH, 'D');

    const slotW = printableWidth / 4;
    const drawFittedLogo = (dataUrl: string | undefined, slotIdx: number, maxW: number, maxH: number) => {
      if (!dataUrl) return;
      try {
        const props = doc.getImageProperties(dataUrl);
        const iw = props?.width || 100;
        const ih = props?.height || 40;
        const scale = Math.min(maxW / iw, maxH / ih);
        const w = iw * scale;
        const h = ih * scale;
        const x = margin + slotIdx * slotW + (slotW - w) / 2;
        const y = boxY + (boxH - h) / 2;
        doc.addImage(dataUrl, 'PNG', x, y, w, h);
      } catch (e) {
        console.warn('Footer logo render notice:', e);
      }
    };

    drawFittedLogo(logos.footerLixil, 0, slotW - 6, 12);
    drawFittedLogo(logos.footerQutone, 1, slotW - 6, 11);
    drawFittedLogo(logos.footerCarysil, 2, slotW - 6, 11);
    drawFittedLogo(logos.footerAddress, 3, slotW - 4, 13);

    curY += boxH + 3;
  }

  // 4. Signature Strip
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.2);
  doc.rect(margin, curY, printableWidth, 14, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`For ${(showroom.name || 'KP Studio')}`, rightMargin - 3, curY + 4.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text('Customer Acceptance Signature', margin + 3, curY + 11.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Authorized Signatory', rightMargin - 3, curY + 11.5, { align: 'right' });
}

/**
 * Main export function called by UI buttons
 */
export async function exportQuotationToPdf(
  rawQuote: Quotation,
  showroom: ShowroomInfo,
  options?: PdfExportOptions
): Promise<void> {
  const quote = normalizeQuote(rawQuote);
  const doc = await generateMasterTemplatePdf(quote, showroom, options);

  const cleanFileName = `GROHE_SELECTION_SHEET_${quote.quoteNumber.replace(/[\/\\:]/g, '_')}.pdf`;
  doc.save(cleanFileName);
}

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Quotation, ShowroomInfo, PdfExportOptions, QuoteSection } from '../types';
import { normalizeQuote, calculateSectionTotals, calculateQuoteTotals, getAllQuoteItems } from '../utils/quoteUtils';
import { getCachedSkuPhoto, fetchSkuPhoto } from './productPhotoService';
import { TEMPLATE_LOGOS, getActiveTemplateLogos } from './templateLogos';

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
  const isGeneric = !cleaned || cleaned.toLowerCase() === defaultGeneric.toLowerCase() || cleaned.toLowerCase() === `bathroom option -${roman.toLowerCase()}`;
  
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

  // If running in browser environment, safely convert image URLs to base64 DataURLs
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
            const canvas = document.createElement('canvas');
            canvas.width = Math.min(img.naturalWidth || 200, 240);
            canvas.height = Math.min(img.naturalHeight || 200, 240);
            const ctx = canvas.getContext('2d');
            if (ctx) {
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
 * Draws the master template header on a page:
 * - Customer info block on left (Quotation for, Address, Contact Name, Contact Details)
 * - Logo 2 (KP Studio) & Logo 1 (GROHE) side-by-side at top right
 * - Subheader bar: Bathroom option -I (or -II, etc.) on left, DATE: DD/MM/YYYY on right
 */
function drawMasterHeader(
  doc: any,
  quote: Quotation,
  showroom: ShowroomInfo,
  sectionIndex: number,
  sectionName?: string,
  isContinuation: boolean = false,
  includeLogos: boolean = true
): void {
  const margin = 12; // 12mm
  const rightMargin = 285; // 297 - 12mm

  // 1. Customer Details Block (Left)
  doc.setTextColor(15, 23, 42); // #0F172A slate-900
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Quotation for:', margin, 12);
  
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(2, 44, 88); // deep navy
  doc.text(quote.customer.name || 'Valued Client', margin + 26, 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85); // slate-700
  doc.text('Address:', margin, 17.5);
  
  doc.setFont('helvetica', 'normal');
  const custAddress = [
    quote.customer.projectAddress || '',
    quote.customer.city || showroom.city || 'Surat, Gujarat'
  ].filter(Boolean).join(', ');
  doc.text(custAddress, margin + 26, 17.5, { maxWidth: 145 });

  doc.setFont('helvetica', 'bold');
  doc.text('Contact Name:', margin, 23);
  doc.setFont('helvetica', 'normal');
  const contactName = quote.customer.architectName || quote.salesExecutive || 'Showroom Executive';
  doc.text(contactName, margin + 26, 23);

  doc.setFont('helvetica', 'bold');
  doc.text('Contact Details:', margin + 85, 23);
  doc.setFont('helvetica', 'normal');
  const contactPhone = quote.customer.phone || showroom.phone || '+91 98251 12345';
  doc.text(contactPhone, margin + 110, 23);

  // Quote reference / validity subtle line
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const quoteRef = `Ref: ${quote.quoteNumber} (v${quote.version || 1}) | Validity: ${quote.validityDays || 15} Days | Sales Exec: ${quote.salesExecutive || 'Showroom Team'}`;
  doc.text(quoteRef, margin, 28.5);

  // 2. Top-Right Logos: Logo 2 (KP Studio) & Logo 1 (GROHE) side-by-side (Exact original aspect ratios)
  if (includeLogos) {
    const logos = getActiveTemplateLogos(showroom);
    try {
      if (logos.headerCompany) {
        // Logo 2 (KP Studio, 300x260 => aspect ratio 1.1538)
        const h = 24;
        const w = 27.7;
        doc.addImage(logos.headerCompany, 'PNG', 196, 6, w, h);
      }
    } catch (err) {
      console.warn('Could not add header company logo:', err);
    }

    try {
      if (logos.headerGrohe) {
        // Logo 1 (GROHE, 400x200 => aspect ratio 2.0)
        const h = 24;
        const w = 48;
        doc.addImage(logos.headerGrohe, 'PNG', 233, 6, w, h);
      }
    } catch (err) {
      console.warn('Could not add header Grohe logo:', err);
    }
  }

  // 3. Sub-header bar: "Bathroom option -I" on left, "DATE:" on right
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.3);
  doc.line(margin, 34, rightMargin, 34);

  const baseOptionLabel = getBathroomOptionLabel(sectionIndex, sectionName);
  const optionLabel = isContinuation ? `${baseOptionLabel} (Contd.)` : baseOptionLabel;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(optionLabel, margin, 39.5);

  const dateFormatted = formatQuoteDate(quote.createdAt);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(`DATE: ${dateFormatted}`, rightMargin, 39.5, { align: 'right' });

  doc.line(margin, 41.5, rightMargin, 41.5);
}

/**
 * Draws the master template footer on a page:
 * - Hairline separator line
 * - Row of 4 partner/brand logo images:
 *   1. Logo 3 (LIXIL / American Standard / GROHE / INAX)
 *   2. Logo 4 (QUTONE)
 *   3. Logo 5 (CARYSIL)
 *   4. Logo 6 (KP STUDIO Address Block)
 */
function drawMasterFooter(
  doc: any, 
  pageNumber?: number, 
  totalPages?: number, 
  showroom?: ShowroomInfo,
  includeLogos: boolean = true
): void {
  const margin = 12;
  const rightMargin = 285;
  const footerLineY = 181;

  // Hairline separator
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(0.3);
  doc.line(margin, footerLineY, rightMargin, footerLineY);

  if (includeLogos) {
    const logos = getActiveTemplateLogos(showroom);

    // 1. Logo 3: LIXIL group brands (500x180 => aspect ratio 2.778)
    try {
      if (logos.footerLixil) {
        doc.addImage(logos.footerLixil, 'PNG', 12, 184, 41.7, 15);
      }
    } catch (e) {
      console.warn('Footer Lixil logo draw notice:', e);
    }

    // 2. Logo 4: QUTONE (420x120 => aspect ratio 3.5)
    try {
      if (logos.footerQutone) {
        doc.addImage(logos.footerQutone, 'PNG', 64, 185, 45.5, 13);
      }
    } catch (e) {
      console.warn('Footer Qutone logo draw notice:', e);
    }

    // 3. Logo 5: CARYSIL (360x120 => aspect ratio 3.0)
    try {
      if (logos.footerCarysil) {
        doc.addImage(logos.footerCarysil, 'PNG', 120, 185, 39, 13);
      }
    } catch (e) {
      console.warn('Footer Carysil logo draw notice:', e);
    }

    // 4. Logo 6: KP STUDIO address block (520x130 => aspect ratio 4.0)
    try {
      if (logos.footerAddress) {
        doc.addImage(logos.footerAddress, 'PNG', 213, 183.5, 72, 18);
      }
    } catch (e) {
      console.warn('Footer Address logo draw notice:', e);
    }
  }

  // Page numbering in subtle text
  if (pageNumber && totalPages) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`Page ${pageNumber} of ${totalPages}`, rightMargin, 205.5, { align: 'right' });
  }
}

/**
 * Builds the PDF document following the real GROHE master template layout:
 * - A4 Landscape matching 9-column Excel Selection Sheet
 * - 2 Header logos (KP Studio & GROHE) side-by-side
 * - Customer Details & Date
 * - "Bathroom option -I", "-II", etc. per section with own subtotal
 * - Columns: S/R | SKU CODE | IMAGE | DESCRIPTION | MRP | QTY | TOTAL | DIS% | OFFER PRICE
 * - Product photo in IMAGE column
 * - TOTAL row at the bottom of each bathroom section
 * - 4 Footer partner logos (LIXIL, QUTONE, CARYSIL, KP STUDIO Address)
 * - Grand Total summary across all bathroom options at document end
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
    showTotalMrpColumn: true,
    showQuantityColumn: true,
    showOfferPriceColumn: true,
    showPriceSegmentColumn: true,
    showSerialNumberColumn: true,
    showSkuCodeColumn: true,
    showImageColumn: true,
    includeCompanyHeaderFooter: true,
    includeGrandTotalRow: true,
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

  const showImageCol = opts.showImageColumn !== false;
  const showOfferCol = opts.showOfferPriceColumn !== false;
  const showSeriesCol = opts.showPriceSegmentColumn !== false;
  const includeLogos = opts.includeCompanyHeaderFooter !== false;
  const loadedImages = showImageCol ? await preloadQuoteImages(quote) : new Map<string, string>();

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = 297; // A4 landscape width
  const pageHeight = 210; // A4 landscape height
  const margin = 12;
  const rightMargin = 285;
  const printableWidth = 273; // 297 - 24

  // Filter sections with items (and keep section 1 if nothing filtered out on empty quote)
  const validSections = quote.sections.filter(
    s => (s.items && s.items.length > 0) || (selectedSegments.length === 0 && quote.sections.length === 1)
  );
  if (selectedSegments.length > 0 && validSections.length === 0) {
    throw new Error(`No items found for series: ${selectedSegments.join(', ')}`);
  }
  const sectionsToRender = validSections.length > 0 ? validSections : quote.sections;

  // Build active columns dynamically based on user options while preserving full 273mm table width
  interface PdfColumnDef {
    key: 'sr' | 'sku' | 'image' | 'desc' | 'seg' | 'mrp' | 'qty' | 'totalMrp' | 'disc' | 'offer';
    header: string;
    width: number;
    halign: 'left' | 'center' | 'right';
    fontStyle?: 'bold' | 'normal';
  }

  const activeCols: PdfColumnDef[] = [];
  if (opts.showSerialNumberColumn !== false) {
    activeCols.push({ key: 'sr', header: 'S/R', width: 10, halign: 'center', fontStyle: 'bold' });
  }
  if (opts.showSkuCodeColumn !== false) {
    activeCols.push({ key: 'sku', header: 'SKU CODE', width: 26, halign: 'center', fontStyle: 'bold' });
  }
  if (showImageCol) {
    activeCols.push({ key: 'image', header: 'IMAGE', width: 28, halign: 'center' });
  }
  const descCol: PdfColumnDef = { key: 'desc', header: 'DESCRIPTION', width: 0, halign: 'left' };
  activeCols.push(descCol);
  if (showSeriesCol) {
    activeCols.push({ key: 'seg', header: 'SERIES', width: 14, halign: 'center', fontStyle: 'bold' });
  }
  if (opts.showMrpColumn !== false) {
    activeCols.push({ key: 'mrp', header: 'MRP', width: 22, halign: 'right' });
  }
  if (opts.showQuantityColumn !== false) {
    activeCols.push({ key: 'qty', header: 'QTY', width: 12, halign: 'center', fontStyle: 'bold' });
  }
  if (opts.showTotalMrpColumn !== false) {
    activeCols.push({ key: 'totalMrp', header: 'TOTAL', width: 24, halign: 'right' });
  }
  if (opts.showDiscountColumn !== false) {
    activeCols.push({ key: 'disc', header: 'DIS%', width: 16, halign: 'center' });
  }
  if (showOfferCol) {
    activeCols.push({ key: 'offer', header: 'OFFER PRICE', width: 38, halign: 'right', fontStyle: 'bold' });
  }

  const fixedWidth = activeCols.reduce((sum, c) => sum + c.width, 0);
  descCol.width = Math.max(45, printableWidth - fixedWidth);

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

  // Render Each Bathroom Section on its own page
  sectionsToRender.forEach((section, sIdx) => {
    if (sIdx > 0) {
      doc.addPage();
    }

    // Calculate Section Subtotals
    const secTotals = calculateSectionTotals(section, quote.defaultDiscountPercent);

    // Build Table Body dynamically from activeCols
    const tableBody = (section.items || []).map((item, itemIdx) => {
      const sr = `${itemIdx + 1}`;
      const sku = item.product.skuCode;
      const desc = item.product.description || 'GROHE Fitting';
      const seg = item.product.priceSegment || '-';
      const mrpVal = item.product.mrp || 0;
      const qty = item.quantity || 1;
      const totalMrp = mrpVal * qty;
      const disc = item.customDiscountPercent !== undefined ? item.customDiscountPercent : quote.defaultDiscountPercent;
      const unitOffer = item.unitPriceOverride !== undefined ? item.unitPriceOverride : Math.round(mrpVal * (1 - disc / 100));
      const lineOffer = unitOffer * qty;

      return activeCols.map((col) => {
        switch (col.key) {
          case 'sr': return sr;
          case 'sku': return sku;
          case 'image': return ''; // Handled in didDrawCell
          case 'desc': return desc;
          case 'seg': return seg;
          case 'mrp': return mrpVal > 0 ? mrpVal.toLocaleString('en-IN') : '-';
          case 'qty': return `${qty}`;
          case 'totalMrp': return totalMrp > 0 ? totalMrp.toLocaleString('en-IN') : '-';
          case 'disc': return `${disc}%`;
          case 'offer': return lineOffer.toLocaleString('en-IN');
        }
      });
    });

    if (tableBody.length === 0) {
      tableBody.push(
        activeCols.map((col) => {
          if (col.key === 'sr') return '1';
          if (col.key === 'desc') return 'No products specified in this bathroom option yet';
          if (col.key === 'qty' || col.key === 'offer') return '0';
          if (col.key === 'image') return '';
          return '-';
        })
      );
    }

    const footRows = showOfferCol
      ? [
          activeCols.length > 1
            ? [
                {
                  content: 'TOTAL',
                  colSpan: activeCols.length - 1,
                  styles: {
                    halign: 'right' as const,
                    fontStyle: 'bold' as const,
                    fontSize: 8.5,
                    fillColor: [248, 250, 252] as [number, number, number],
                    textColor: [15, 23, 42] as [number, number, number],
                    cellPadding: 2
                  }
                },
                {
                  content: `Rs. ${Math.round(secTotals.totalOffer).toLocaleString('en-IN')}`,
                  styles: {
                    halign: 'right' as const,
                    fontStyle: 'bold' as const,
                    fontSize: 9,
                    fillColor: [248, 250, 252] as [number, number, number],
                    textColor: [15, 23, 42] as [number, number, number],
                    cellPadding: 2
                  }
                }
              ]
            : [
                {
                  content: `TOTAL: Rs. ${Math.round(secTotals.totalOffer).toLocaleString('en-IN')}`,
                  styles: {
                    halign: 'right' as const,
                    fontStyle: 'bold' as const,
                    fontSize: 9,
                    fillColor: [248, 250, 252] as [number, number, number],
                    textColor: [15, 23, 42] as [number, number, number],
                    cellPadding: 2
                  }
                }
              ]
        ]
      : undefined;

    // AutoTable for Bathroom Section
    autoTable(doc, {
      startY: 43.5,
      margin: { top: 43.5, left: margin, right: margin, bottom: 30 },
      head: [headRow],
      body: tableBody,
      ...(footRows ? { foot: footRows } : {}),
      theme: 'grid',
      styles: {
        lineColor: [203, 213, 225], // slate-300 clean grid borders
        lineWidth: 0.2,
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: [11, 33, 63], // Deep Navy Blue GROHE theme #0B213F
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.5,
        halign: 'center',
        cellPadding: 2
      },
      bodyStyles: {
        fontSize: 7.2,
        textColor: [30, 41, 59],
        cellPadding: 1.8,
        minCellHeight: showImageCol ? 23.5 : 7,
        valign: 'middle'
      },
      columnStyles,
      didDrawPage: (data) => {
        // Repeat Header on EVERY page of this section (including continuation pages)
        const isContinuation = data.pageNumber > 1;
        drawMasterHeader(doc, quote, showroom, sIdx, section.name, isContinuation, includeLogos);
      },
      didDrawCell: (data) => {
        if (data.section !== 'body') return;
        const item = section.items?.[data.row.index];
        if (!item) return;

        // Custom render Image column (actual photo enlarged roughly double or neutral placeholder)
        if (showImageCol && imageColIdx >= 0 && data.column.index === imageColIdx) {
          const sku = item.product.skuCode;
          const imgData = loadedImages.get(sku);
          if (imgData) {
            try {
              const imgDimension = 21.5; // mm (doubled size for crisp display)
              const x = data.cell.x + (data.cell.width - imgDimension) / 2;
              const y = data.cell.y + (data.cell.height - imgDimension) / 2;
              doc.addImage(imgData, 'JPEG', x, y, imgDimension, imgDimension);
            } catch (err) {
              console.warn('PDF addImage error:', err);
            }
          } else {
            // Draw clean subtle camera/placeholder box
            const pWidth = 19;
            const pHeight = 19;
            const pX = data.cell.x + (data.cell.width - pWidth) / 2;
            const pY = data.cell.y + (data.cell.height - pHeight) / 2;
            doc.setFillColor(241, 245, 249);
            doc.setDrawColor(226, 232, 240);
            doc.rect(pX, pY, pWidth, pHeight, 'FD');
            doc.setFontSize(6);
            doc.setTextColor(148, 163, 184);
            doc.text('PHOTO', pX + pWidth / 2, pY + pHeight / 2 + 2, { align: 'center' });
          }
        }
      }
    });
  });

  // Calculate Overall Grand Totals
  const grandTotals = calculateQuoteTotals(quote);

  // If there are multiple bathroom sections (2+) and prices are shown, render Grand Total Summary
  if (sectionsToRender.length > 1 && opts.includeGrandTotalRow !== false && showOfferCol) {
    // Check if space remains on the last page before footer (need ~45mm)
    // @ts-ignore
    const lastFinalY = doc.lastAutoTable?.finalY || 100;
    
    if (lastFinalY + 45 > 180) {
      doc.addPage();
      // Draw header on summary page too
      drawMasterHeader(doc, quote, showroom, sectionsToRender.length, 'Summary', false, includeLogos);
      renderGrandTotalBlock(doc, quote, showroom, grandTotals, sectionsToRender, 45);
    } else {
      renderGrandTotalBlock(doc, quote, showroom, grandTotals, sectionsToRender, lastFinalY + 6);
    }
  }

  // Draw Footer on all pages
  const totalPages = doc.internal.pages.length - 1;
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawMasterFooter(doc, p, totalPages, showroom, includeLogos);
  }

  return doc;
}

/**
 * Renders the Grand Total summary table block across all bathroom options
 */
function renderGrandTotalBlock(
  doc: any,
  quote: Quotation,
  showroom: ShowroomInfo,
  grandTotals: ReturnType<typeof calculateQuoteTotals>,
  sections: QuoteSection[],
  startY: number
): void {
  const margin = 12;
  const rightMargin = 285;
  const printableWidth = 273;

  // Header Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text('OVERALL QUOTATION SUMMARY (ALL BATHROOM OPTIONS):', margin, startY + 4);

  // Summary Table Box on Left
  const summaryBoxWidth = 140;
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.3);

  const rowHeight = 5;
  const boxHeight = 10 + (sections.length * rowHeight) + 12;
  doc.rect(margin, startY + 7, summaryBoxWidth, boxHeight, 'FD');

  let curY = startY + 13;
  sections.forEach((sec, idx) => {
    const secTotals = calculateSectionTotals(sec, quote.defaultDiscountPercent);
    const label = getBathroomOptionLabel(idx, sec.name);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(label, margin + 4, curY);

    doc.setFont('helvetica', 'bold');
    doc.text(`Rs. ${Math.round(secTotals.totalOffer).toLocaleString('en-IN')}`, margin + summaryBoxWidth - 4, curY, { align: 'right' });
    curY += rowHeight;
  });

  // Divider inside summary box
  doc.setDrawColor(203, 213, 225);
  doc.line(margin + 4, curY, margin + summaryBoxWidth - 4, curY);
  curY += 5;

  // Net Grand Total
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 33, 63); // Navy GROHE
  doc.text('GRAND TOTAL (OFFER PRICE):', margin + 4, curY);
  doc.text(`Rs. ${Math.round(grandTotals.finalNetPayable).toLocaleString('en-IN')}`, margin + summaryBoxWidth - 4, curY, { align: 'right' });

  // Tax note
  curY += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  const taxNote = quote.taxType === 'inclusive' ? 'Prices inclusive of 18% GST' : '18% GST extra as applicable';
  doc.text(`(${taxNote})`, margin + summaryBoxWidth - 4, curY, { align: 'right' });

  // Signature Block on Right
  const sigX = margin + summaryBoxWidth + 12;
  const sigWidth = rightMargin - sigX;

  doc.setFillColor(255, 255, 255);
  doc.rect(sigX, startY + 7, sigWidth, boxHeight, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('TERMS & CONDITIONS:', sigX + 4, startY + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  (showroom.termsAndConditions || []).slice(0, 3).forEach((t, i) => {
    doc.text(`• ${t}`, sigX + 4, startY + 16.5 + (i * 3.8), { maxWidth: sigWidth - 8 });
  });

  // Signatures line at bottom of sig box
  const sigLineY = startY + boxHeight - 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(51, 65, 85);
  doc.text('Customer Acceptance Signature', sigX + 4, sigLineY);
  doc.text(`For ${showroom.name} (Authorized Signatory)`, rightMargin - 4, sigLineY, { align: 'right' });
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

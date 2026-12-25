import ExcelJS from 'exceljs';
import { Quotation, ShowroomInfo } from '../types';
import { normalizeQuote, calculateSectionTotals, calculateQuoteTotals, getEffectiveItemDiscount } from '../utils/quoteUtils';
import { preloadQuoteImages } from './pdfExport';

interface PreparedExcelImage {
  base64: string;
  extension: 'jpeg' | 'png';
  displayWidth: number;
  displayHeight: number;
}

const MAX_THUMB_RENDER_PX = 160;
const MAX_CELL_THUMB_PX = 56;

/**
 * Normalizes a Data URL to a compact JPEG/PNG and computes proportional
 * cell thumbnail dimensions so ExcelJS embeds it safely without bloat.
 */
async function prepareImageForExcel(dataUrl: string): Promise<PreparedExcelImage | null> {
  if (!dataUrl || typeof window === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 100;
        const natH = img.naturalHeight || 100;

        // Compute proportional display size inside the Excel cell (max 56x56 px)
        const displayScale = Math.min(MAX_CELL_THUMB_PX / natW, MAX_CELL_THUMB_PX / natH, 1);
        const displayWidth = Math.max(18, Math.round(natW * displayScale));
        const displayHeight = Math.max(18, Math.round(natH * displayScale));

        // Downscale oversized images before embedding to keep large quotes fast & small
        const renderScale = Math.min(MAX_THUMB_RENDER_PX / natW, MAX_THUMB_RENDER_PX / natH, 1);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(natW * renderScale));
        canvas.height = Math.max(1, Math.round(natH * renderScale));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        // White background avoids black transparent areas in JPEG thumbnails
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const outDataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = outDataUrl.split(',')[1];
        if (!base64) {
          resolve(null);
          return;
        }

        resolve({
          base64,
          extension: 'jpeg',
          displayWidth,
          displayHeight
        });
      } catch (err) {
        console.warn('Could not normalize thumbnail for Excel:', err);
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function exportQuotationToExcel(rawQuote: Quotation, showroom: ShowroomInfo): Promise<void> {
  const ExcelLib = (ExcelJS as any).default || ExcelJS;

  const quote = normalizeQuote(rawQuote);
  const dateStr = new Date(quote.createdAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const grandTotals = calculateQuoteTotals(quote);

  // Preload all unique SKU images once (reuses local/memory cache + Firestore photo fallback)
  const rawImageMap = await preloadQuoteImages(quote);

  const workbook = new ExcelLib.Workbook();
  workbook.creator = showroom.name || 'KP Studio';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Bathroom Quotation');

  worksheet.columns = [
    { width: 7 },  // A: S.No
    { width: 17 }, // B: SKU Code
    { width: 13 }, // C: Photo Thumbnail
    { width: 46 }, // D: Description
    { width: 13 }, // E: Price Segment
    { width: 22 }, // F: Design Collection
    { width: 16 }, // G: Country of Origin
    { width: 11 }, // H: Status
    { width: 10 }, // I: Quantity
    { width: 14 }, // J: MRP (INR)
    { width: 12 }, // K: Discount %
    { width: 16 }, // L: Offer Price (INR)
    { width: 16 }, // M: Total MRP (INR)
    { width: 20 }  // N: Total Offer Amount (INR)
  ];

  // Prepare & register each unique SKU thumbnail in the workbook once
  const embeddedImagesBySku = new Map<string, { imageId: number; width: number; height: number }>();
  const preparedEntries = await Promise.all(
    Array.from(rawImageMap.entries()).map(async ([sku, dataUrl]) => {
      const prepared = await prepareImageForExcel(dataUrl);
      return [sku.trim().toUpperCase(), prepared] as const;
    })
  );

  for (const [skuKey, prepared] of preparedEntries) {
    if (!prepared) continue;
    const imageId = workbook.addImage({
      base64: prepared.base64,
      extension: prepared.extension
    });
    embeddedImagesBySku.set(skuKey, {
      imageId,
      width: prepared.displayWidth,
      height: prepared.displayHeight
    });
  }

  // Showroom Header Block
  const titleRow = worksheet.addRow([`${(showroom.name || 'KP STUDIO').toUpperCase()} - OFFICIAL QUOTATION / ESTIMATE`]);
  titleRow.font = { bold: true, size: 14, color: { argb: 'FF0F213F' } };
  titleRow.height = 24;

  const taglineRow = worksheet.addRow([showroom.tagline || '']);
  taglineRow.font = { italic: true, size: 10, color: { argb: 'FF475569' } };

  const addressRow = worksheet.addRow([`${showroom.address || ''}, ${showroom.city || ''} | Contact: ${showroom.phone || ''}`]);
  addressRow.font = { size: 10, color: { argb: 'FF475569' } };

  worksheet.addRow([]);

  const metaRows = [
    [`Quote Number:`, `${quote.quoteNumber} (v${quote.version || 1})`, ``, `Date:`, dateStr],
    [`Customer Name:`, quote.customer.name || 'Valued Customer', ``, `Sales Exec:`, quote.salesExecutive || 'KP Studio Team'],
    [`Project Address:`, quote.customer.projectAddress || 'Surat', ``, `Contact Phone:`, quote.customer.phone || '-'],
    [`Architect / Designer:`, quote.customer.architectName || '-', ``, `GST Status:`, quote.taxType === 'inclusive' ? 'Inclusive of 18% GST' : '18% GST Extra']
  ];
  metaRows.forEach((vals) => {
    const r = worksheet.addRow(vals);
    r.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF334155' } };
    r.getCell(4).font = { bold: true, size: 10, color: { argb: 'FF334155' } };
    r.getCell(2).font = { size: 10, color: { argb: 'FF0F172A' } };
    r.getCell(5).font = { size: 10, color: { argb: 'FF0F172A' } };
  });

  worksheet.addRow([]);

  const headers = [
    'S.No',
    'SKU Code',
    'Photo',
    'Description',
    'Price Segment',
    'Design Collection',
    'Country of Origin',
    'Status',
    'Quantity',
    'MRP (INR)',
    'Discount %',
    'Offer Price (INR)',
    'Total MRP (INR)',
    'Total Offer Amount (INR)'
  ];

  const thinBorder = {
    top: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } }
  };

  const sectionSubtotalRowNumbers: number[] = [];

  quote.sections.forEach((section, sIdx) => {
    const secTotals = calculateSectionTotals(section, quote.defaultDiscountPercent, quote.segmentDiscounts);

    // Section Banner Row
    const secRow = worksheet.addRow([`SECTION ${sIdx + 1}: ${section.name.toUpperCase()} (${secTotals.unitsCount} items)`]);
    secRow.height = 22;
    worksheet.mergeCells(secRow.number, 1, secRow.number, 14);
    for (let c = 1; c <= 14; c++) {
      const cell = secRow.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }

    // Table Column Headers
    const headerRow = worksheet.addRow(headers);
    headerRow.height = 24;
    for (let c = 1; c <= 14; c++) {
      const cell = headerRow.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.font = { bold: true, size: 9.5, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: c >= 9 ? 'right' : c === 1 || c === 3 ? 'center' : 'left', wrapText: true };
      cell.border = thinBorder;
    }

    const items = section.items || [];
    const startItemRow = headerRow.number + 1;

    items.forEach((item, itemIdx) => {
      const skuKey = (item.product.skuCode || '').trim().toUpperCase();
      const thumb = embeddedImagesBySku.get(skuKey);

      const itemMrp = item.product.mrp;
      const disc = getEffectiveItemDiscount(item, quote.defaultDiscountPercent, quote.segmentDiscounts);
      const unitOffer = item.unitPriceOverride ?? Math.round(itemMrp * (1 - disc / 100));
      const lineMrp = itemMrp * item.quantity;
      const lineOffer = unitOffer * item.quantity;

      const addedRow = worksheet.addRow([
        itemIdx + 1,
        item.product.skuCode,
        thumb ? '' : '-',
        item.product.description,
        item.product.priceSegment || 'G3',
        item.product.designGroup || '-',
        item.product.countryOfOrigin || 'Germany',
        item.product.status || 'Active',
        item.quantity,
        itemMrp,
        disc,
        null, // formula filled below with exact row number
        null,
        null
      ]);

      const rNum = addedRow.number;
      addedRow.getCell(12).value = { formula: `ROUND(J${rNum}*(1-K${rNum}/100), 0)`, result: unitOffer };
      addedRow.getCell(13).value = { formula: `I${rNum}*J${rNum}`, result: lineMrp };
      addedRow.getCell(14).value = { formula: `I${rNum}*L${rNum}`, result: lineOffer };

      addedRow.height = thumb ? 50 : 22;

      for (let c = 1; c <= 14; c++) {
        const cell = addedRow.getCell(c);
        cell.font = { size: 9.5, color: { argb: 'FF1E293B' } };
        cell.border = thinBorder;
        cell.alignment = {
          vertical: 'middle',
          horizontal: c >= 9 ? 'right' : c === 1 || c === 3 || c === 5 || c === 8 ? 'center' : 'left',
          wrapText: c === 4 || c === 6
        };
      }

      // Number formatting for currency & quantity columns
      addedRow.getCell(9).numFmt = '#,##0';
      addedRow.getCell(10).numFmt = '#,##0';
      addedRow.getCell(11).numFmt = '0.##';
      addedRow.getCell(12).numFmt = '#,##0';
      addedRow.getCell(13).numFmt = '#,##0';
      addedRow.getCell(14).numFmt = '#,##0';
      addedRow.getCell(14).font = { bold: true, size: 9.5, color: { argb: 'FF0F172A' } };

      // Anchor embedded thumbnail inside Column C using oneCellAnchor with exact EMU offsets/size
      // so Excel/Sheets preserves true 1:1 image aspect ratio regardless of column width units.
      if (thumb) {
        const EMU_PER_PX = 9525;
        const colPx = 96; // Column C width 13 ≈ 96px at 96 DPI
        const rowPx = 66.67; // Row height 50pt ≈ 66.67px
        const padLeftPx = Math.max(2, Math.round((colPx - thumb.width) / 2));
        const padTopPx = Math.max(2, Math.round((rowPx - thumb.height) / 2));
        const row0 = rNum - 1;
        worksheet.addImage(thumb.imageId, {
          tl: {
            nativeCol: 2,
            nativeColOff: padLeftPx * EMU_PER_PX,
            nativeRow: row0,
            nativeRowOff: padTopPx * EMU_PER_PX
          },
          ext: {
            width: thumb.width,
            height: thumb.height
          },
          editAs: 'oneCell'
        } as any);
      }
    });

    const endItemRow = startItemRow + items.length - 1;
    const subtotalRow = worksheet.addRow([
      '',
      '',
      '',
      `SUBTOTAL: ${section.name.toUpperCase()}`,
      '',
      '',
      '',
      '',
      items.length > 0
        ? { formula: `SUM(I${startItemRow}:I${endItemRow})`, result: secTotals.unitsCount }
        : 0,
      '',
      '',
      '',
      items.length > 0
        ? { formula: `SUM(M${startItemRow}:M${endItemRow})`, result: secTotals.totalMrp }
        : 0,
      items.length > 0
        ? { formula: `SUM(N${startItemRow}:N${endItemRow})`, result: secTotals.totalOffer }
        : 0
    ]);

    subtotalRow.height = 22;
    sectionSubtotalRowNumbers.push(subtotalRow.number);

    for (let c = 1; c <= 14; c++) {
      const cell = subtotalRow.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF3ED' } };
      cell.font = { bold: true, size: 10, color: { argb: 'FF1E3A5F' } };
      cell.border = thinBorder;
      cell.alignment = { vertical: 'middle', horizontal: c >= 9 ? 'right' : 'left' };
    }
    subtotalRow.getCell(9).numFmt = '#,##0';
    subtotalRow.getCell(13).numFmt = '#,##0';
    subtotalRow.getCell(14).numFmt = '#,##0';

    worksheet.addRow([]);
  });

  // Grand Total Summary Block
  const dividerRow = worksheet.addRow(['GRAND TOTAL SUMMARY ACROSS ALL BATHROOMS']);
  dividerRow.height = 24;
  worksheet.mergeCells(dividerRow.number, 1, dividerRow.number, 14);
  for (let c = 1; c <= 14; c++) {
    const cell = dividerRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F213F' } };
    cell.font = { bold: true, size: 10.5, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  }

  const mrpSumFormula = sectionSubtotalRowNumbers.length > 0
    ? sectionSubtotalRowNumbers.map(r => `M${r}`).join('+')
    : '0';
  const grossOfferSumFormula = sectionSubtotalRowNumbers.length > 0
    ? sectionSubtotalRowNumbers.map(r => `N${r}`).join('+')
    : '0';

  const addSummaryRow = (label: string, value: any, highlight = false, numFmt = '#,##0') => {
    const row = worksheet.addRow(['', '', '', '', '', '', '', '', '', '', '', label, '', value]);
    row.height = highlight ? 24 : 20;
    row.getCell(12).font = { bold: true, size: highlight ? 11 : 10, color: { argb: highlight ? 'FF0F213F' : 'FF334155' } };
    row.getCell(12).alignment = { vertical: 'middle', horizontal: 'right' };
    row.getCell(14).font = { bold: true, size: highlight ? 11 : 10, color: { argb: highlight ? 'FF0F213F' : 'FF0F172A' } };
    row.getCell(14).alignment = { vertical: 'middle', horizontal: 'right' };
    row.getCell(14).numFmt = numFmt;
    if (highlight) {
      for (let c = 12; c <= 14; c++) {
        row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF6E9' } };
        row.getCell(c).border = thinBorder;
      }
    }
    return row;
  };

  const mrpSummaryRow = addSummaryRow(
    'Total List Price (MRP) [INR]:',
    { formula: mrpSumFormula, result: grandTotals.totalMrp }
  );

  const grossOfferSummaryRow = addSummaryRow(
    'Total Package Offer Amount [INR]:',
    { formula: grossOfferSumFormula, result: grandTotals.totalGrossOffer }
  );

  let extraDiscRowNum = -1;
  if (grandTotals.extraLumpSumDiscount > 0) {
    const extraRow = addSummaryRow('Extra Lump Sum Discount [INR]:', grandTotals.extraLumpSumDiscount);
    extraDiscRowNum = extraRow.number;
  }

  const netPayableFormula = extraDiscRowNum > 0
    ? `N${grossOfferSummaryRow.number}-N${extraDiscRowNum}`
    : `N${grossOfferSummaryRow.number}`;

  const netPayableRow = addSummaryRow(
    'FINAL NET PAYABLE (INR):',
    { formula: netPayableFormula, result: grandTotals.finalNetPayable },
    true
  );

  const savingsRow = addSummaryRow(
    'Total Customer Savings (INR):',
    { formula: `N${mrpSummaryRow.number}-N${netPayableRow.number}`, result: grandTotals.totalSavings }
  );

  addSummaryRow(
    'Overall Savings %:',
    {
      formula: `IF(N${mrpSummaryRow.number}>0, ROUND((N${savingsRow.number}/N${mrpSummaryRow.number})*100, 1), 0)`,
      result: grandTotals.overallSavingsPercent
    },
    false,
    '0.0"%"'
  );

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const fileName = `KP_Studio_Quote_${quote.quoteNumber.replace(/\//g, '_')}.xlsx`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

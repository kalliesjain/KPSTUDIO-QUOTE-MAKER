import ExcelJS from 'exceljs';
import { Quotation, ShowroomInfo, TileQuoteItem } from '../types';
import {
  calculateTileItemTotals,
  createDefaultTileDetails,
  DEFAULT_TILE_TECHNICAL_SPECS,
  DEFAULT_TILE_TERMS,
  isKitchenOrCarysilItem
} from '../utils/tilePresets';

async function fetchImageDataUrl(url: string): Promise<string | null> {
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

async function getPngDimensions(dataUrl: string): Promise<{ width: number; height: number } | null> {
  if (typeof Image === 'undefined') return null;
  return await new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function exportTilesQuotationToExcel(
  quote: Quotation,
  showroom: ShowroomInfo
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = showroom.name || 'KP Studio';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Tiles Selection Sheet');
  const details = quote.tileDetails || createDefaultTileDetails();
  const allItems: TileQuoteItem[] = quote.tileItems || [];
  const items: TileQuoteItem[] = allItems.filter(it => !isKitchenOrCarysilItem(it));
  const kitchenItems: TileQuoteItem[] = allItems.filter(it => isKitchenOrCarysilItem(it));
  const isSelectionOnly = details.quoteMode === 'selection_only';
  const showDesignName = details.hideDesignNameInExport !== true;
  const showBrand = details.hideBrandInExport !== true;

  type ExcelCol = { key: string; header: string; width: number; numFmt?: string };
  const cols: ExcelCol[] = isSelectionOnly
    ? [
        { key: 'sr', header: 'Sr.', width: 6 },
        { key: 'image', header: 'IMAGE', width: 22 },
        ...(showDesignName ? [{ key: 'name', header: 'TILE NAME', width: 26 }] : []),
        { key: 'finish', header: showBrand ? 'FINISH / BRAND' : 'FINISH', width: 18 },
        { key: 'size', header: 'SIZE', width: 15 },
        { key: 'pack', header: 'SQ.FT / BOX', width: 14 },
        { key: 'area', header: 'AREA OF APPLICATION', width: 26 },
        { key: 'mrp', header: 'MRP', width: 12, numFmt: '0.00' },
        { key: 'offer', header: 'OFFER RATE', width: 14, numFmt: '0.00' }
      ]
    : [
        { key: 'sr', header: 'Sr.', width: 6 },
        { key: 'image', header: 'IMAGE', width: 22 },
        ...(showDesignName ? [{ key: 'name', header: 'TILE NAME', width: 24 }] : []),
        { key: 'finish', header: showBrand ? 'FINISH / BRAND' : 'FINISH', width: 17 },
        { key: 'size', header: 'SIZE', width: 15 },
        { key: 'area', header: 'AREA OF APPLICATION', width: 26 },
        { key: 'mrp', header: 'MRP', width: 12, numFmt: '0.00' },
        { key: 'offer', header: 'Offer Price / Sq. Ft.', width: 15, numFmt: '0.00' },
        { key: 'box', header: 'TOTAL BOX', width: 12, numFmt: '0.00' },
        { key: 'sqft', header: 'TOTAL SQFT', width: 13 },
        { key: 'total', header: 'TOTAL', width: 15, numFmt: '0.00' }
      ];

  sheet.columns = cols.map(c => ({ width: c.width }));
  const totalCols = cols.length;
  const lastColLetter = sheet.getColumn(totalCols).letter;
  const secondLastColLetter = sheet.getColumn(Math.max(1, totalCols - 1)).letter;
  const dateStartCol = sheet.getColumn(Math.max(2, totalCols - 2)).letter;
  const headerEndCol = sheet.getColumn(Math.max(1, totalCols - 3)).letter;

  // Top Header Row
  const headerTitle = showBrand
    ? `${details.brandHeader || 'QUTONE | Luxuria SURAT'} — ${isSelectionOnly ? 'Selection Sheet (Rates Only)' : 'Selection Sheet'}`
    : `KP STUDIO — Tiles ${isSelectionOnly ? 'Selection Sheet (Rates Only)' : 'Selection Sheet'}`;
  sheet.mergeCells(`A1:${headerEndCol}1`);
  sheet.getCell('A1').value = headerTitle;
  sheet.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF008B9B' } };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(1).height = 26;

  sheet.mergeCells(`${dateStartCol}1:${lastColLetter}1`);
  sheet.getCell(`${dateStartCol}1`).value = `DATE: ${new Date(quote.updatedAt || quote.createdAt).toLocaleDateString('en-GB')}`;
  sheet.getCell(`${dateStartCol}1`).font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
  sheet.getCell(`${dateStartCol}1`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF008B9B' } };
  sheet.getCell(`${dateStartCol}1`).alignment = { vertical: 'middle', horizontal: 'center' };

  const metaRows = [
    ['Client Name', quote.customer?.name || '-', `CONTACT NO :- ${quote.customer?.phone || '-'}`],
    ['Email Id', quote.customer?.email || '', ''],
    ['Address', quote.customer?.projectAddress || quote.customer?.city || '', ''],
    ['Reference', details.reference || '', `Quote No: ${quote.quoteNumber}`],
    ['Architect Name', quote.customer?.architectName || '', `Architect Contact No: ${details.architectPhone || ''}`]
  ];

  const metaMidEnd = sheet.getColumn(Math.max(3, Math.floor(totalCols * 0.6))).letter;
  const metaRightStart = sheet.getColumn(Math.min(totalCols, Math.floor(totalCols * 0.6) + 1)).letter;

  metaRows.forEach((mr, i) => {
    const rIdx = 2 + i;
    sheet.getCell(`A${rIdx}`).value = mr[0];
    sheet.mergeCells(`A${rIdx}:B${rIdx}`);
    sheet.mergeCells(`C${rIdx}:${metaMidEnd}${rIdx}`);
    sheet.mergeCells(`${metaRightStart}${rIdx}:${lastColLetter}${rIdx}`);
    sheet.getCell(`C${rIdx}`).value = mr[1];
    sheet.getCell(`${metaRightStart}${rIdx}`).value = mr[2];
    for (let c = 1; c <= totalCols; c++) {
      const cell = sheet.getRow(rIdx).getCell(c);
      cell.font = { size: 10, bold: i === 0 && c === 3 };
      cell.border = {
        top: { style: 'thin' },
        bottom: { style: 'thin' },
        left: { style: 'thin' },
        right: { style: 'thin' }
      };
    }
  });

  // Table Headers
  const headerRowIdx = 8;
  const hRow = sheet.getRow(headerRowIdx);
  hRow.height = 28;
  cols.forEach((colDef, i) => {
    const c = hRow.getCell(i + 1);
    c.value = colDef.header;
    c.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = {
      top: { style: 'thin' },
      bottom: { style: 'thin' },
      left: { style: 'thin' },
      right: { style: 'thin' }
    };
  });

  let curRow = headerRowIdx + 1;
  let itemsSubtotal = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const calc = calculateTileItemTotals(item);
    itemsSubtotal += calc.lineTotal;

    const row = sheet.getRow(curRow);
    row.height = 64;

    const rawBrand = (item.brand || '').trim().toUpperCase();
    const displayBrand = rawBrand && rawBrand !== 'IMPORTED' && rawBrand !== 'OTHER' ? rawBrand : '';
    const finishVal = showBrand && displayBrand
      ? `${(item.finish || '-').toUpperCase()} (${displayBrand})`
      : (item.finish || '-').toUpperCase();
    const packVal =
      item.pricingUnit === 'sqft' && item.sqftPerBox > 0
        ? `${item.sqftPerBox} Sq.Ft`
        : item.pricingUnit === 'bag'
        ? 'Per Bag'
        : 'Per Pc';

    const valueMap: Record<string, any> = {
      sr: i + 1,
      image: '',
      name: (item.designName || '').trim() || '-',
      finish: finishVal,
      size: (item.size || '-').toUpperCase(),
      pack: packVal,
      area: (item.areaOfApplication || '-').toUpperCase(),
      mrp: Number(item.mrp) || 0,
      offer: Number(item.offerPrice) || 0,
      box: Number(item.boxesOrQty) || 0,
      sqft: item.pricingUnit === 'sqft' ? calc.totalSqft : calc.totalSqftDisplay || '',
      total: calc.lineTotal
    };

    cols.forEach((colDef, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      const v = valueMap[colDef.key];
      cell.value = v;
      cell.alignment = {
        vertical: 'middle',
        horizontal: colDef.key === 'name' ? 'left' : 'center',
        wrapText: true
      };
      cell.font = { size: 10, bold: colDef.key === 'name' };
      if (colDef.numFmt) {
        cell.numFmt = colDef.numFmt;
      } else if (colDef.key === 'sqft' && typeof v === 'number') {
        cell.numFmt = '0.00';
      }
      cell.border = {
        top: { style: 'thin' },
        bottom: { style: 'thin' },
        left: { style: 'thin' },
        right: { style: 'thin' }
      };
    });

    if (item.imageUrl) {
      const dataUrl = await fetchImageDataUrl(item.imageUrl);
      if (dataUrl) {
        try {
          const ext = dataUrl.includes('jpeg') || dataUrl.includes('jpg') ? 'jpeg' : 'png';
          const imgId = workbook.addImage({ base64: dataUrl, extension: ext });
          const dims = await getPngDimensions(dataUrl);
          const maxW = 135;
          const maxH = 74;
          let extW = 110;
          let extH = 70;
          if (dims) {
            const s = Math.min(maxW / dims.width, maxH / dims.height);
            extW = Math.max(16, Math.round(dims.width * s));
            extH = Math.max(16, Math.round(dims.height * s));
          }
          sheet.addImage(imgId, {
            tl: { col: 1.15, row: curRow - 1 + 0.08 },
            ext: { width: extW, height: extH },
            editAs: 'oneCell'
          });
        } catch {}
      }
    }

    curRow++;
  }

  if (isSelectionOnly) {
    sheet.mergeCells(`A${curRow}:${lastColLetter}${curRow}`);
    const noteCell = sheet.getCell(`A${curRow}`);
    noteCell.value = 'NOTE: TILE SELECTION & RATE PROPOSAL ONLY — Final Box Quantities & Total Payable will be confirmed after site measurement.';
    noteCell.font = { bold: true, size: 10, color: { argb: 'FF1E3A5F' } };
    noteCell.alignment = { horizontal: 'center', vertical: 'middle' };
    noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    curRow += 2;
  } else {
    // Subtotal
    sheet.mergeCells(`A${curRow}:${secondLastColLetter}${curRow}`);
    sheet.getCell(`${lastColLetter}${curRow}`).value = itemsSubtotal;
    sheet.getCell(`${lastColLetter}${curRow}`).numFmt = '0.00';
    sheet.getCell(`${lastColLetter}${curRow}`).font = { bold: true };
    sheet.getCell(`${lastColLetter}${curRow}`).alignment = { horizontal: 'center', vertical: 'middle' };
    curRow++;

    // Extra charges
    let chargesSum = 0;
    (details.extraCharges || []).forEach(c => {
      const amt = Number(c.amount) || 0;
      if (!c.label && amt === 0) return;
      chargesSum += amt;
      sheet.mergeCells(`A${curRow}:${secondLastColLetter}${curRow}`);
      sheet.getCell(`A${curRow}`).value = (c.label || 'EXTRA CHARGE').toUpperCase();
      sheet.getCell(`A${curRow}`).alignment = { horizontal: 'right', vertical: 'middle' };
      sheet.getCell(`${lastColLetter}${curRow}`).value = amt;
      sheet.getCell(`${lastColLetter}${curRow}`).numFmt = '0.00';
      sheet.getCell(`${lastColLetter}${curRow}`).alignment = { horizontal: 'center', vertical: 'middle' };
      curRow++;
    });

    // Grand total
    const grandTotal = Math.max(0, itemsSubtotal + chargesSum - (quote.extraLumpSumDiscount || 0));
    sheet.mergeCells(`A${curRow}:${secondLastColLetter}${curRow}`);
    sheet.getCell(`A${curRow}`).value = 'TOTAL';
    sheet.getCell(`A${curRow}`).font = { bold: true, size: 11 };
    sheet.getCell(`A${curRow}`).alignment = { horizontal: 'right', vertical: 'middle' };
    sheet.getCell(`${lastColLetter}${curRow}`).value = grandTotal;
    sheet.getCell(`${lastColLetter}${curRow}`).numFmt = '#,##0.00';
    sheet.getCell(`${lastColLetter}${curRow}`).font = { bold: true, size: 12 };
    sheet.getCell(`${lastColLetter}${curRow}`).alignment = { horizontal: 'center', vertical: 'middle' };
    curRow += 2;
  }

  // Salesperson & Terms
  sheet.getCell(`A${curRow}`).value = 'Executive';
  sheet.getCell(`B${curRow}`).value = quote.salesExecutive || 'KP Studio Team';
  sheet.getCell(`C${curRow}`).value = showroom.phone || '';
  curRow += 2;

  const specs = details.technicalSpecs?.length ? details.technicalSpecs : showroom.tileTechnicalSpecs || DEFAULT_TILE_TECHNICAL_SPECS;
  const terms = details.termsAndConditions?.length ? details.termsAndConditions : showroom.tileTermsAndConditions || DEFAULT_TILE_TERMS;

  sheet.getCell(`A${curRow}`).value = 'Technical Specification:';
  sheet.getCell(`A${curRow}`).font = { bold: true };
  curRow++;
  specs.forEach(s => {
    sheet.getCell(`A${curRow}`).value = `• ${s}`;
    curRow++;
  });
  curRow++;
  sheet.getCell(`A${curRow}`).value = 'TERMS & CONDITIONS:';
  sheet.getCell(`A${curRow}`).font = { bold: true };
  curRow++;
  terms.forEach(t => {
    sheet.getCell(`A${curRow}`).value = `: ${t}`;
    curRow++;
  });

  // Optional second worksheet for Kitchen / Carysil items (no Sq.Ft, with Disc %)
  if (kitchenItems.length > 0) {
    const kSheet = workbook.addWorksheet('Kitchen & Carysil');
    const kCols = [
      { header: 'Sr.', width: 6 },
      { header: 'IMAGE', width: 22 },
      { header: 'PRODUCT / MODEL & SKU', width: 34 },
      { header: 'CATEGORY / FINISH', width: 24 },
      { header: 'MRP (₹)', width: 14 },
      { header: 'DISC %', width: 10 },
      { header: 'OFFER RATE (₹)', width: 15 },
      { header: 'QTY (PC)', width: 10 },
      { header: 'TOTAL (₹)', width: 16 }
    ];
    kSheet.columns = kCols.map(c => ({ width: c.width }));
    kSheet.mergeCells('A1:I1');
    kSheet.getCell('A1').value = `${showroom.name} — KITCHEN & CARYSIL SELECTION`;
    kSheet.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF1E3A5F' } };
    kSheet.getCell('A2').value = `Client: ${quote.customer?.name || '-'}`;
    kSheet.getCell('E2').value = `Quote #: ${quote.quoteNumber}`;

    const khRow = kSheet.getRow(4);
    khRow.height = 24;
    kCols.forEach((colDef, i) => {
      const c = khRow.getCell(i + 1);
      c.value = colDef.header;
      c.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });

    let kRowIdx = 5;
    let kSubtotal = 0;
    for (let i = 0; i < kitchenItems.length; i++) {
      const it = kitchenItems[i];
      const calc = calculateTileItemTotals(it);
      kSubtotal += calc.lineTotal;
      const disc =
        it.discountPercent !== undefined
          ? it.discountPercent
          : it.mrp > 0
          ? Number((((it.mrp - it.offerPrice) / it.mrp) * 100).toFixed(2))
          : 0;
      const row = kSheet.getRow(kRowIdx);
      row.height = 56;
      const vals = [
        i + 1,
        '',
        it.skuCode ? `${it.designName || '-'}\n(${it.skuCode})` : it.designName || '-',
        `${(it.size || '-').toUpperCase()}\n${(it.finish || '-').toUpperCase()}`,
        Number(it.mrp) || 0,
        disc,
        Number(it.offerPrice) || 0,
        Number(it.boxesOrQty) || 0,
        calc.lineTotal
      ];
      vals.forEach((v, idx) => {
        const cell = row.getCell(idx + 1);
        cell.value = v;
        cell.alignment = { vertical: 'middle', horizontal: idx === 2 ? 'left' : 'center', wrapText: true };
        if (idx === 4 || idx === 6 || idx === 8) cell.numFmt = '#,##0.00';
        cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
      });
      if (it.imageUrl) {
        const dataUrl = await fetchImageDataUrl(it.imageUrl);
        if (dataUrl) {
          try {
            const ext = dataUrl.includes('jpeg') || dataUrl.includes('jpg') ? 'jpeg' : 'png';
            const imgId = workbook.addImage({ base64: dataUrl, extension: ext });
            kSheet.addImage(imgId, { tl: { col: 1.15, row: kRowIdx - 1 + 0.1 }, ext: { width: 95, height: 60 } });
          } catch {}
        }
      }
      kRowIdx++;
    }
    kSheet.mergeCells(`A${kRowIdx}:H${kRowIdx}`);
    kSheet.getCell(`A${kRowIdx}`).value = 'KITCHEN / CARYSIL TOTAL';
    kSheet.getCell(`A${kRowIdx}`).font = { bold: true };
    kSheet.getCell(`A${kRowIdx}`).alignment = { horizontal: 'right', vertical: 'middle' };
    kSheet.getCell(`I${kRowIdx}`).value = kSubtotal;
    kSheet.getCell(`I${kRowIdx}`).font = { bold: true };
    kSheet.getCell(`I${kRowIdx}`).numFmt = '#,##0.00';
  }

  const buf = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (quote.customer?.name || quote.quoteNumber || 'TILES').replace(/[\/\\:*?"<>|]/g, '_');
  a.href = url;
  a.download = `TILES_SELECTION_SHEET_${safeName}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

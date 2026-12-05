import { Quotation, ShowroomInfo } from '../types';
import { normalizeQuote, calculateSectionTotals, calculateQuoteTotals } from '../utils/quoteUtils';
import { getCachedSkuPhoto } from './productPhotoService';

export async function exportQuotationToExcel(rawQuote: Quotation, showroom: ShowroomInfo): Promise<void> {
  const XLSX = await import('xlsx');
  const quote = normalizeQuote(rawQuote);
  const dateStr = new Date(quote.createdAt).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric'
  });

  const grandTotals = calculateQuoteTotals(quote);

  // Build Excel rows matrix (Array of Arrays)
  const aoaData: any[][] = [
    [`${showroom.name.toUpperCase()} - OFFICIAL QUOTATION / ESTIMATE`],
    [`${showroom.tagline}`],
    [`${showroom.address}, ${showroom.city} | Contact: ${showroom.phone}`],
    [],
    [`Quote Number:`, `${quote.quoteNumber} (v${quote.version || 1})`, ``, `Date:`, dateStr],
    [`Customer Name:`, quote.customer.name || 'Valued Customer', ``, `Sales Exec:`, quote.salesExecutive || 'KP Studio Team'],
    [`Project Address:`, quote.customer.projectAddress || 'Surat', ``, `Contact Phone:`, quote.customer.phone || '-'],
    [`Architect / Designer:`, quote.customer.architectName || '-', ``, `GST Status:`, quote.taxType === 'inclusive' ? 'Inclusive of 18% GST' : '18% GST Extra'],
    []
  ];

  // Column Headers Definition
  const headers = [
    'S.No',
    'SKU Code',
    'Photo Link',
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

  const sectionSubtotalRowNumbers: number[] = [];

  // Add each bathroom section
  quote.sections.forEach((section, sIdx) => {
    const secTotals = calculateSectionTotals(section, quote.defaultDiscountPercent);

    // Section Header Row
    aoaData.push([`>>> SECTION ${sIdx + 1}: ${section.name.toUpperCase()} (${secTotals.unitsCount} items)`]);
    aoaData.push(headers);

    const items = section.items || [];
    const startItemRow = aoaData.length + 1; // 1-based Excel row of first item

    // Section Items with Live Formulas
    items.forEach((item, itemIdx) => {
      const currentRow = aoaData.length + 1; // 1-based row index in Excel
      const itemMrp = item.product.mrp;
      const disc = item.customDiscountPercent ?? quote.defaultDiscountPercent;
      const unitOffer = item.unitPriceOverride ?? Math.round(itemMrp * (1 - disc / 100));
      const lineMrp = itemMrp * item.quantity;
      const lineOffer = unitOffer * item.quantity;
      const photoUrl = item.product.imageUrl || getCachedSkuPhoto(item.product.skuCode) || '-';

      // Excel Columns:
      // I: Quantity (Col 9, index 8)
      // J: MRP (INR) (Col 10, index 9)
      // K: Discount % (Col 11, index 10)
      // L: Offer Price (INR) (Col 12, index 11) -> =ROUND(J*(1-K/100), 0)
      // M: Total MRP (INR) (Col 13, index 12) -> =I*J
      // N: Total Offer Amount (INR) (Col 14, index 13) -> =I*L

      aoaData.push([
        itemIdx + 1,
        item.product.skuCode,
        photoUrl,
        item.product.description,
        item.product.priceSegment || 'G3',
        item.product.designGroup || '-',
        item.product.countryOfOrigin || 'Germany',
        item.product.status || 'Active',
        item.quantity,
        itemMrp,
        disc,
        { t: 'n', f: `ROUND(J${currentRow}*(1-K${currentRow}/100), 0)`, v: unitOffer },
        { t: 'n', f: `I${currentRow}*J${currentRow}`, v: lineMrp },
        { t: 'n', f: `I${currentRow}*L${currentRow}`, v: lineOffer }
      ]);
    });

    const endItemRow = aoaData.length; // 1-based row of last item
    const subtotalRow = aoaData.length + 1;
    sectionSubtotalRowNumbers.push(subtotalRow);

    // Section Subtotal Row with Live Formulas
    if (items.length > 0) {
      aoaData.push([
        ``,
        ``,
        ``,
        `SUBTOTAL: ${section.name.toUpperCase()}`,
        ``,
        ``,
        ``,
        ``,
        { t: 'n', f: `SUM(I${startItemRow}:I${endItemRow})`, v: secTotals.unitsCount },
        ``,
        ``,
        ``,
        { t: 'n', f: `SUM(M${startItemRow}:M${endItemRow})`, v: secTotals.totalMrp },
        { t: 'n', f: `SUM(N${startItemRow}:N${endItemRow})`, v: secTotals.totalOffer }
      ]);
    } else {
      aoaData.push([
        ``,
        ``,
        ``,
        `SUBTOTAL: ${section.name.toUpperCase()}`,
        ``,
        ``,
        ``,
        ``,
        0,
        ``,
        ``,
        ``,
        0,
        0
      ]);
    }

    aoaData.push([]); // blank line between sections
  });

  // Grand Total Summary Rows with Live Dynamic Formulas
  aoaData.push([`========================================`]);
  aoaData.push([`GRAND TOTAL SUMMARY ACROSS ALL BATHROOMS`]);

  // If there are subtotal rows, build formulas summing them
  const mrpSumFormula = sectionSubtotalRowNumbers.length > 0
    ? sectionSubtotalRowNumbers.map(r => `M${r}`).join('+')
    : '0';

  const grossOfferSumFormula = sectionSubtotalRowNumbers.length > 0
    ? sectionSubtotalRowNumbers.map(r => `N${r}`).join('+')
    : '0';

  const mrpSummaryRow = aoaData.length + 1;
  aoaData.push([``, ``, ``, ``, ``, ``, ``, ``, ``, ``, ``, `Total List Price (MRP) [INR]:`, ``, { t: 'n', f: mrpSumFormula, v: grandTotals.totalMrp }]);

  const grossOfferSummaryRow = aoaData.length + 1;
  aoaData.push([``, ``, ``, ``, ``, ``, ``, ``, ``, ``, ``, `Total Package Offer Amount [INR]:`, ``, { t: 'n', f: grossOfferSumFormula, v: grandTotals.totalGrossOffer }]);

  let extraDiscRow = -1;
  if (grandTotals.extraLumpSumDiscount > 0) {
    extraDiscRow = aoaData.length + 1;
    aoaData.push([``, ``, ``, ``, ``, ``, ``, ``, ``, ``, ``, `Extra Lump Sum Discount [INR]:`, ``, grandTotals.extraLumpSumDiscount]);
  }

  const netPayableRow = aoaData.length + 1;
  const netPayableFormula = extraDiscRow > 0
    ? `N${grossOfferSummaryRow}-N${extraDiscRow}`
    : `N${grossOfferSummaryRow}`;
  aoaData.push([``, ``, ``, ``, ``, ``, ``, ``, ``, ``, ``, `FINAL NET PAYABLE (INR):`, ``, { t: 'n', f: netPayableFormula, v: grandTotals.finalNetPayable }]);

  const savingsRow = aoaData.length + 1;
  aoaData.push([``, ``, ``, ``, ``, ``, ``, ``, ``, ``, ``, `Total Customer Savings (INR):`, ``, { t: 'n', f: `N${mrpSummaryRow}-N${netPayableRow}`, v: grandTotals.totalSavings }]);

  aoaData.push([``, ``, ``, ``, ``, ``, ``, ``, ``, ``, ``, `Overall Savings %:`, ``, { t: 'n', f: `ROUND((N${savingsRow}/N${mrpSummaryRow})*100, 1)`, v: grandTotals.overallSavingsPercent }]);

  const worksheet = XLSX.utils.aoa_to_sheet(aoaData);

  // Set Column Widths
  worksheet['!cols'] = [
    { wch: 6 },  // S.No
    { wch: 16 }, // SKU
    { wch: 22 }, // Photo Link
    { wch: 48 }, // Description
    { wch: 14 }, // Segment
    { wch: 22 }, // Collection
    { wch: 16 }, // Origin
    { wch: 10 }, // Status
    { wch: 10 }, // Qty
    { wch: 14 }, // MRP
    { wch: 12 }, // Disc %
    { wch: 16 }, // Offer Price
    { wch: 16 }, // Line MRP
    { wch: 22 }  // Total Offer
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Bathroom Quotation');

  const fileName = `KP_Studio_Quote_${quote.quoteNumber.replace(/\//g, '_')}.xlsx`;
  XLSX.writeFile(workbook, fileName);
}

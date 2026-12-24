import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ClientPayment, DeliveryChallan, ShowroomInfo } from '../types';

function fmtInr(n: number): string {
  return `Rs. ${(Number(n) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export function exportPaymentStatementPdf(params: {
  customerName: string;
  customerPhone: string;
  quoteNumber?: string;
  totalOrderAmount: number;
  payments: ClientPayment[];
  showroom: ShowroomInfo;
}): void {
  const { customerName, customerPhone, quoteNumber, totalOrderAmount, payments, showroom } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 12;
  const pageWidth = doc.internal.pageSize.getWidth();
  const printableW = pageWidth - margin * 2;

  // Navy Header
  doc.setFillColor(30, 58, 95);
  doc.rect(margin, 10, printableW, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text((showroom.name || 'KP STUDIO').toUpperCase(), margin + 4, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('CLIENT PAYMENT LEDGER & RECEIPT STATEMENT', margin + 4, 24);
  doc.setFontSize(8);
  doc.text(`Generated: ${new Date().toLocaleDateString('en-IN')}`, pageWidth - margin - 4, 18, { align: 'right' });
  if (quoteNumber) {
    doc.text(`Ref Quote: #${quoteNumber}`, pageWidth - margin - 4, 24, { align: 'right' });
  }

  // Client & Summary Box
  const clearedPaid = payments
    .filter(p => p.chequeStatus === 'Cleared')
    .reduce((s, p) => s + p.amount, 0);
  const pendingCheques = payments
    .filter(p => p.chequeStatus === 'Pending')
    .reduce((s, p) => s + p.amount, 0);
  const balanceDue = Math.max(0, totalOrderAmount - clearedPaid);

  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, 32, printableW, 24, 1.5, 1.5, 'FD');
  doc.setTextColor(28, 27, 26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Client: ${customerName || 'Valued Client'}`, margin + 4, 39);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Phone: ${customerPhone || '-'}`, margin + 4, 45);
  if (showroom.phone) {
    doc.text(`Showroom: ${showroom.phone}`, margin + 4, 51);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`Order Value: ${fmtInr(totalOrderAmount)}`, pageWidth - margin - 4, 39, { align: 'right' });
  doc.setTextColor(46, 94, 66);
  doc.text(`Total Cleared Paid: ${fmtInr(clearedPaid)}`, pageWidth - margin - 4, 45, { align: 'right' });
  doc.setTextColor(balanceDue > 0 ? 155 : 46, balanceDue > 0 ? 28 : 94, balanceDue > 0 ? 28 : 66);
  doc.text(
    `Balance Due: ${fmtInr(balanceDue)}${pendingCheques > 0 ? ` (Pending Cheque: ${fmtInr(pendingCheques)})` : ''}`,
    pageWidth - margin - 4,
    51,
    { align: 'right' }
  );

  const rows = payments
    .slice()
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate))
    .map((p, i) => [
      String(i + 1),
      p.paymentDate,
      p.mode,
      p.referenceNo || '-',
      p.chequeStatus,
      p.recordedBy || '-',
      p.notes || '-',
      fmtInr(p.amount)
    ]);

  const runAutoTable: any = typeof autoTable === 'function' ? autoTable : (autoTable as any).default;
  runAutoTable(doc, {
    startY: 60,
    margin: { left: margin, right: margin },
    head: [['Sr.', 'Date', 'Mode', 'Ref / UTR', 'Status', 'Recorded By', 'Notes', 'Amount']],
    body: rows.length > 0 ? rows : [['-', '-', '-', '-', '-', '-', 'No payments recorded yet', 'Rs. 0.00']],
    theme: 'grid',
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.5, textColor: [28, 27, 26] },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 22, halign: 'center' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 28 },
      4: { cellWidth: 18, halign: 'center' },
      5: { cellWidth: 25 },
      6: { cellWidth: 34 },
      7: { cellWidth: 28, halign: 'right', fontStyle: 'bold' }
    }
  });

  const safe = (customerName || 'CLIENT').replace(/[\/\\:*?"<>|]/g, '_');
  doc.save(`PAYMENT_STATEMENT_${safe}.pdf`);
}

export function exportDeliveryChallanPdf(params: {
  challan: DeliveryChallan;
  showroom: ShowroomInfo;
}): void {
  const { challan, showroom } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 12;
  const pageWidth = doc.internal.pageSize.getWidth();
  const printableW = pageWidth - margin * 2;

  // Navy Header
  doc.setFillColor(30, 58, 95);
  doc.rect(margin, 10, printableW, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text((showroom.name || 'KP STUDIO').toUpperCase(), margin + 4, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('DELIVERY CHALLAN / SITE DISPATCH SLIP', margin + 4, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Challan #: ${challan.challanNumber}`, pageWidth - margin - 4, 18, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Dispatch Date: ${challan.dispatchDate}  •  Status: ${challan.status}`, pageWidth - margin - 4, 24, { align: 'right' });

  // Client & Dispatch Details
  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, 32, printableW, 24, 1.5, 1.5, 'FD');
  doc.setTextColor(28, 27, 26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Client: ${challan.customerName || '-'}`, margin + 4, 38.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Phone: ${challan.customerPhone || '-'}`, margin + 4, 44.5);
  doc.text(`Site Address: ${challan.siteAddress || '-'}`, margin + 4, 50.5);

  doc.text(`Vehicle No: ${challan.vehicleNo || '-'}`, pageWidth - margin - 4, 38.5, { align: 'right' });
  doc.text(`Driver: ${challan.driverName || '-'} ${challan.driverPhone ? `(${challan.driverPhone})` : ''}`, pageWidth - margin - 4, 44.5, { align: 'right' });
  doc.text(`Prepared By: ${challan.createdBy || 'Team'}`, pageWidth - margin - 4, 50.5, { align: 'right' });

  const rows = challan.items.map((it, idx) => [
    String(idx + 1),
    it.skuCode ? `${it.itemName}\n(${it.skuCode})` : it.itemName,
    [it.brand, it.sizeOrSpec].filter(Boolean).join(' • ') || '-',
    it.areaOrSection || '-',
    it.batchShade || '-',
    `${it.orderedQty} ${it.unit}`,
    `${it.dispatchedQty} ${it.unit}`
  ]);

  const runAutoTable: any = typeof autoTable === 'function' ? autoTable : (autoTable as any).default;
  runAutoTable(doc, {
    startY: 60,
    margin: { left: margin, right: margin },
    head: [['Sr.', 'Item / Model & SKU', 'Brand & Spec', 'Area / Section', 'Batch / Shade', 'Ordered', 'Dispatched']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.5, textColor: [28, 27, 26], valign: 'middle' },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 50 },
      2: { cellWidth: 36 },
      3: { cellWidth: 28 },
      4: { cellWidth: 23, halign: 'center' },
      5: { cellWidth: 20, halign: 'center' },
      6: { cellWidth: 20, halign: 'center', fontStyle: 'bold' }
    }
  });

  const endY = ((doc as any).lastAutoTable?.finalY || 90) + 8;
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('1. Please check all material quantity, shade, and condition at the time of delivery.', margin, endY);
  doc.text('2. Up to 3% breakage at the time of delivery is within acceptable tolerance. No return after delivery.', margin, endY + 4.5);

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, endY + 22, margin + 55, endY + 22);
  doc.line(pageWidth - margin - 55, endY + 22, pageWidth - margin, endY + 22);
  doc.setTextColor(28, 27, 26);
  doc.setFont('helvetica', 'bold');
  doc.text('Authorised Signatory (KP Studio)', margin, endY + 27);
  doc.text('Receiver Signature & Date', pageWidth - margin - 55, endY + 27);

  const safe = (challan.challanNumber || 'CHALLAN').replace(/[\/\\:*?"<>|]/g, '_');
  doc.save(`DELIVERY_CHALLAN_${safe}.pdf`);
}

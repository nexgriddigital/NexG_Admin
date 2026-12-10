import type { DocumentLineItem, DocumentStatus, DocumentType } from '../types';
import {
  buildPdfFilename,
  formatMoney,
  getDocumentWatermarkLabel,
} from './nexgridLogic';

export interface PrintableDocumentPayload {
  docType: DocumentType;
  docNumber: string;
  title: string;
  issueDate: string;
  dueOrValidDate: string;
  status: DocumentStatus;
  discountAmount: number;
  taxRate: number;
  paidAmount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes: string;
  customerName?: string;
  customerCompany?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerAddress?: string;
  items: DocumentLineItem[];
}

async function loadImageDataUrl(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return null;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function humanStatusLabel(status: DocumentStatus): string {
  switch (status) {
    case 'paid':
      return 'PAID';
    case 'accepted':
      return 'ACCEPTED';
    case 'partial':
      return 'PARTIAL';
    case 'overdue':
      return 'OVERDUE';
    case 'declined':
      return 'REJECTED';
    case 'draft':
      return 'DRAFT';
    case 'sent':
    default:
      return 'SENT';
  }
}

export async function downloadDocumentPdf(
  doc: PrintableDocumentPayload
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;
  const rightX = pageW - marginX;

  const watermarkLabel = getDocumentWatermarkLabel(doc.status);

  const drawStatusWatermark = () => {
    if (!watermarkLabel) return;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(54);
    pdf.setTextColor(224, 244, 234);
    pdf.text(watermarkLabel, pageW / 2 + 8, 114, {
      align: 'center',
      angle: 26,
    });
  };

  drawStatusWatermark();

  let y = 18;
  const logoDataUrl = await loadImageDataUrl(
    './src/assets/images/nexgrid_phoenix_logo_1796807467274.jpg'
  );
  if (logoDataUrl) {
    try {
      pdf.setDrawColor(226, 232, 240);
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(marginX, y - 1, 14, 14, 2, 2, 'FD');
      pdf.addImage(logoDataUrl, 'JPEG', marginX + 1, y, 12, 12);
    } catch {
      // Ignore logo decode fallback
    }
  }

  const brandX = logoDataUrl ? marginX + 17.5 : marginX;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Nexgrid Digital Solutions', brandX, y + 3.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Web Development Agency · Contract Worker Operations', brandX, y + 8);
  pdf.text('Addis Ababa, Ethiopia', brandX, y + 12);

  // Top-right Doc metadata
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(29, 78, 216);
  pdf.text(
    doc.docType === 'quote' ? 'PROPOSAL QUOTE' : 'INVOICE',
    rightX,
    y + 2,
    { align: 'right' }
  );

  pdf.setFont('courier', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(15, 23, 42);
  pdf.text(doc.docNumber, rightX, y + 7.5, { align: 'right' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(100, 116, 139);
  const dateLine = `Issued: ${doc.issueDate}${
    doc.dueOrValidDate
      ? ` · ${doc.docType === 'quote' ? 'Valid Until' : 'Due'}: ${doc.dueOrValidDate}`
      : ''
  }`;
  pdf.text(dateLine, rightX, y + 12, { align: 'right' });

  y += 19;
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.35);
  pdf.line(marginX, y, rightX, y);
  y += 7;

  // Client & Project Details
  const colMid = marginX + contentW * 0.52;
  let leftY = y;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Billed To', marginX, leftY);
  leftY += 4.5;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(15, 23, 42);
  pdf.text(doc.customerName || 'Client', marginX, leftY);
  leftY += 4.2;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(51, 65, 85);
  if (doc.customerCompany) {
    const compLines = pdf.splitTextToSize(doc.customerCompany, contentW * 0.5);
    pdf.text(compLines, marginX, leftY);
    leftY += compLines.length * 4;
  }

  pdf.setTextColor(100, 116, 139);
  const contactStr = [doc.customerPhone, doc.customerEmail]
    .filter(Boolean)
    .join(' · ');
  if (contactStr) {
    const contactLines = pdf.splitTextToSize(contactStr, contentW * 0.5);
    pdf.text(contactLines, marginX, leftY);
    leftY += contactLines.length * 4;
  }
  if (doc.customerAddress) {
    const addrLines = pdf.splitTextToSize(doc.customerAddress, contentW * 0.5);
    pdf.text(addrLines, marginX, leftY);
    leftY += addrLines.length * 4;
  }

  // Right: Project
  let projY = y;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Project', rightX, projY, { align: 'right' });
  projY += 4.5;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(15, 23, 42);
  const titleLines = pdf.splitTextToSize(
    doc.title || 'Project',
    rightX - colMid
  );
  pdf.text(titleLines, rightX, projY, { align: 'right' });
  projY += titleLines.length * 4.5;

  if (!watermarkLabel) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(
      doc.status === 'declined' || doc.status === 'overdue'
        ? 185
        : doc.status === 'paid'
          ? 4
          : 29,
      doc.status === 'declined' || doc.status === 'overdue'
        ? 28
        : doc.status === 'paid'
          ? 120
          : 78,
      doc.status === 'declined' || doc.status === 'overdue'
        ? 28
        : doc.status === 'paid'
          ? 87
          : 216
    );
    pdf.text(`Status: ${humanStatusLabel(doc.status)}`, rightX, projY, {
      align: 'right',
    });
    projY += 4.5;
  }

  y = Math.max(leftY, projY) + 5;

  // Line Items Header
  const descX = marginX + 2;
  const descMaxW = 92;
  const qtyX = marginX + 112;
  const unitX = marginX + 144;
  const totalX = rightX - 2;

  const drawTableHeader = (topY: number): number => {
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(226, 232, 240);
    pdf.rect(marginX, topY, contentW, 8, 'F');
    pdf.line(marginX, topY, rightX, topY);
    pdf.line(marginX, topY + 8, rightX, topY + 8);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text('Description', descX, topY + 5.3);
    pdf.text('Qty', qtyX, topY + 5.3, { align: 'right' });
    pdf.text('Unit Price', unitX, topY + 5.3, { align: 'right' });
    pdf.text('Line Total', totalX, topY + 5.3, { align: 'right' });
    return topY + 8;
  };

  y = drawTableHeader(y);

  for (const item of doc.items) {
    const descLines = pdf.splitTextToSize(item.description || '-', descMaxW);
    const rowH = Math.max(8, descLines.length * 4.2 + 4);
    if (y + rowH > pageH - 42) {
      pdf.addPage();
      drawStatusWatermark();
      y = drawTableHeader(18);
    }

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(30, 41, 59);
    pdf.text(descLines, descX, y + 5.2);

    pdf.setFont('courier', 'normal');
    pdf.setTextColor(71, 85, 105);
    pdf.text(String(item.quantity), qtyX, y + 5.2, { align: 'right' });
    pdf.text(formatMoney(item.unitPrice), unitX, y + 5.2, { align: 'right' });

    pdf.setFont('courier', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(formatMoney(item.quantity * item.unitPrice), totalX, y + 5.2, {
      align: 'right',
    });

    y += rowH;
    pdf.setDrawColor(241, 245, 249);
    pdf.line(marginX, y, rightX, y);
  }

  y += 8;
  if (y > pageH - 48) {
    pdf.addPage();
    drawStatusWatermark();
    y = 20;
  }

  // Notes & Totals
  const notesW = 96;
  let notesY = y;
  if (doc.notes) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(51, 65, 85);
    pdf.text('Notes & Terms', marginX, notesY);
    notesY += 4.5;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);
    const noteLines = pdf.splitTextToSize(doc.notes, notesW);
    pdf.text(noteLines, marginX, notesY);
  }

  const labelX = rightX - 64;
  let sumY = y;
  const drawSummaryRow = (
    label: string,
    val: string,
    opts?: { bold?: boolean; color?: [number, number, number] }
  ) => {
    pdf.setFont('courier', opts?.bold ? 'bold' : 'normal');
    pdf.setFontSize(opts?.bold ? 10 : 8.5);
    const c = opts?.color ?? (opts?.bold ? [15, 23, 42] : [71, 85, 105]);
    pdf.setTextColor(c[0], c[1], c[2]);
    pdf.text(label, labelX, sumY);
    pdf.text(val, rightX, sumY, { align: 'right' });
    sumY += opts?.bold ? 6 : 5;
  };

  drawSummaryRow('Subtotal', formatMoney(doc.subtotal));
  if (doc.discountAmount > 0) {
    drawSummaryRow('Discount', `-${formatMoney(doc.discountAmount)}`);
  }
  if (doc.taxRate > 0) {
    drawSummaryRow(`Tax (${doc.taxRate}%)`, `+${formatMoney(doc.taxAmount)}`);
  }
  pdf.setDrawColor(226, 232, 240);
  pdf.line(labelX, sumY - 2.5, rightX, sumY - 2.5);
  sumY += 1.5;
  drawSummaryRow('Total', formatMoney(doc.totalAmount), { bold: true });

  if (doc.docType === 'invoice') {
    drawSummaryRow('Paid', formatMoney(doc.paidAmount), {
      color: [4, 120, 87],
    });
    const balance = Math.max(0, doc.totalAmount - doc.paidAmount);
    drawSummaryRow('Balance Due', formatMoney(balance), { bold: true });
  }

  pdf.save(buildPdfFilename(doc.docNumber, doc.docType));
}

import type { ReportPdfExportPayload } from './reportsLogic';

async function loadLogoDataUrl(url: string): Promise<string | null> {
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

export async function downloadReportPdf(
  payload: ReportPdfExportPayload
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({
    orientation: payload.orientation,
    unit: 'mm',
    format: 'a4',
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageW - marginX * 2;
  const rightX = pageW - marginX;
  const bottomLimit = pageH - 16;

  let y = 16;
  const logoDataUrl = await loadLogoDataUrl(
    './src/assets/images/nexgrid_phoenix_logo_1796807467274.jpg'
  );

  if (logoDataUrl) {
    try {
      pdf.setDrawColor(226, 232, 240);
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(marginX, y - 1, 12, 12, 1.5, 1.5, 'FD');
      pdf.addImage(logoDataUrl, 'JPEG', marginX + 0.8, y - 0.2, 10.4, 10.4);
    } catch {
      // Ignore logo decode fallback
    }
  }

  const brandX = logoDataUrl ? marginX + 15 : marginX;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Nexgrid Digital Solutions', brandX, y + 3.2);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Nexgrid Admin System · Management Report', brandX, y + 7.8);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text(payload.title, rightX, y + 3.2, { align: 'right' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(payload.subtitle, rightX, y + 7.8, { align: 'right' });

  y += 14;
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.35);
  pdf.line(marginX, y, rightX, y);
  y += 5;

  // Summary Cards Strip
  if (payload.summaryCards.length > 0) {
    const gap = 3;
    const count = payload.summaryCards.length;
    const cardW = (contentW - gap * (count - 1)) / count;
    const cardH = 14;
    payload.summaryCards.forEach((card, idx) => {
      const cx = marginX + idx * (cardW + gap);
      pdf.setDrawColor(226, 232, 240);
      pdf.setFillColor(248, 250, 252);
      pdf.roundedRect(cx, y, cardW, cardH, 1.5, 1.5, 'FD');

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(100, 116, 139);
      pdf.text(card.label, cx + 3, y + 5);

      pdf.setFont('courier', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(15, 23, 42);
      const valLines = pdf.splitTextToSize(card.value, cardW - 6);
      pdf.text(valLines[0] || card.value, cx + 3, y + 10.6);
    });
    y += cardH + 6;
  }

  for (const section of payload.sections) {
    if (y + 20 > bottomLimit) {
      pdf.addPage();
      y = 16;
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text(section.heading, marginX, y);
    y += 4;

    const colCount = Math.max(1, section.headers.length);
    const colW = contentW / colCount;
    const padX = 2;

    const drawHeaderRow = (topY: number): number => {
      pdf.setFillColor(241, 245, 249);
      pdf.setDrawColor(203, 213, 225);
      pdf.rect(marginX, topY, contentW, 7.5, 'FD');

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.5);
      pdf.setTextColor(71, 85, 105);
      section.headers.forEach((header, idx) => {
        const align = section.colAligns?.[idx] === 'right' ? 'right' : 'left';
        const tx =
          align === 'right'
            ? marginX + (idx + 1) * colW - padX
            : marginX + idx * colW + padX;
        const lines = pdf.splitTextToSize(header, colW - padX * 2);
        pdf.text(lines[0] || header, tx, topY + 4.9, { align });
      });
      return topY + 7.5;
    };

    y = drawHeaderRow(y);

    if (section.rows.length === 0) {
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text('No records in selected period.', marginX + 2, y + 5.5);
      y += 9;
    } else {
      section.rows.forEach((row, rIdx) => {
        const wrappedCells = row.map((cell) =>
          pdf.splitTextToSize(cell || '-', colW - padX * 2)
        );
        const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
        const rowH = Math.max(6.5, maxLines * 3.6 + 3);

        if (y + rowH > bottomLimit) {
          pdf.addPage();
          y = 16;
          y = drawHeaderRow(y);
        }

        if (rIdx % 2 === 1) {
          pdf.setFillColor(248, 250, 252);
          pdf.rect(marginX, y, contentW, rowH, 'F');
        }

        wrappedCells.forEach((cellLines, idx) => {
          const align = section.colAligns?.[idx] === 'right' ? 'right' : 'left';
          pdf.setFont(align === 'right' ? 'courier' : 'helvetica', 'normal');
          pdf.setFontSize(7.5);
          pdf.setTextColor(30, 41, 59);
          const tx =
            align === 'right'
              ? marginX + (idx + 1) * colW - padX
              : marginX + idx * colW + padX;
          pdf.text(cellLines, tx, y + 4.4, { align });
        });

        y += rowH;
        pdf.setDrawColor(241, 245, 249);
        pdf.line(marginX, y, rightX, y);
      });
    }

    if (section.totalsRow && section.totalsRow.length > 0) {
      const wrappedTotals = section.totalsRow.map((cell) =>
        pdf.splitTextToSize(cell || '', colW - padX * 2)
      );
      const maxLines = Math.max(1, ...wrappedTotals.map((c) => c.length));
      const rowH = Math.max(7.5, maxLines * 3.6 + 3.5);
      if (y + rowH > bottomLimit) {
        pdf.addPage();
        y = 16;
      }

      pdf.setFillColor(241, 245, 249);
      pdf.setDrawColor(203, 213, 225);
      pdf.rect(marginX, y, contentW, rowH, 'FD');

      wrappedTotals.forEach((cellLines, idx) => {
        const align = section.colAligns?.[idx] === 'right' ? 'right' : 'left';
        pdf.setFont(align === 'right' ? 'courier' : 'helvetica', 'bold');
        pdf.setFontSize(7.5);
        pdf.setTextColor(15, 23, 42);
        const tx =
          align === 'right'
            ? marginX + (idx + 1) * colW - padX
            : marginX + idx * colW + padX;
        pdf.text(cellLines, tx, y + 4.8, { align });
      });
      y += rowH;
    }

    y += 7;
  }

  // Footer page numbers
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(
      `Nexgrid Admin System · Confidential Financial Report`,
      marginX,
      pageH - 7
    );
    pdf.text(`Page ${p} of ${totalPages}`, rightX, pageH - 7, {
      align: 'right',
    });
  }

  pdf.save(payload.filename);
}

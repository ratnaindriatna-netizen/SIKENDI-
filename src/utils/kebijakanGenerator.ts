import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { KebijakanDocumentData } from '../types/qr';
import { generateOfficialTemplateDocxBlob } from './officialTemplateDocxGenerator';
import { parseIndentedLine } from './formalListHelper';
import {
  formatIsoDateToSlash,
  resolveKebijakanApprovalDates,
} from './submissionValidation';

export const OFFICIAL_MHKN_LOGO_URL = '/assets/aistudio/LOGO_684a4f40_684a4f40.png';
// Exact natural aspect ratio of LOGO_684a4f40_684a4f40.png (1122 x 329 px)
const OFFICIAL_LOGO_ASPECT_HEIGHT_OVER_WIDTH = 329 / 1122;

function formatIdSlashDate(isoOrText?: string): string {
  const raw = (isoOrText ?? '').trim();
  if (!raw || raw === '-') return '';
  if (raw.toLowerCase() === 'nil') return 'Nil';
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return raw;
}

function drawVectorCheckbox(
  doc: jsPDF,
  x: number,
  y: number,
  sizeMm: number,
  checked: boolean
): void {
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.24);
  doc.rect(x, y, sizeMm, sizeMm, 'S');
  if (checked) {
    doc.setLineWidth(0.38);
    doc.line(x + sizeMm * 0.2, y + sizeMm * 0.54, x + sizeMm * 0.42, y + sizeMm * 0.78);
    doc.line(x + sizeMm * 0.42, y + sizeMm * 0.78, x + sizeMm * 0.84, y + sizeMm * 0.22);
    doc.setLineWidth(0.24);
  }
}

async function fetchOfficialLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  for (const url of [OFFICIAL_MHKN_LOGO_URL, '/assets/mayapada-logo.png']) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.size < 100) continue;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject());
        reader.onerror = () => reject();
        reader.readAsDataURL(blob);
      });
      return dataUrl;
    } catch {
      // try next candidate
    }
  }
  return null;
}

/**
 * Generates an official MHKN Kebijakan Word (.docx) Blob from structured KebijakanDocumentData.
 * Uses the exact official Mayapada Hospital Kuningan logo and A4 2.5cm template WITHOUT Kode Divisi table.
 */
export async function generateKebijakanDocxBlob(data: KebijakanDocumentData): Promise<Blob> {
  const { blob } = await generateOfficialTemplateDocxBlob({
    category: 'Kebijakan',
    unit: data.unit,
    title: data.title,
    docNumber: data.docNumber,
    kebijakanData: {
      ...data,
      includeUnitCodeTable: false,
      includeCodeReferenceTable: false,
    },
  });
  return blob;
}

/**
 * Generates a synced 1:1 A4 PDF Data URI mirroring the official MHKN Kebijakan template
 * (CONTOH_TEMPLATE_KEBIJAKAN_BESAR):
 * - Page 1: Navy Title Banner (#0B2154), 4-column Header Metadata Table with exact official logo
 *   and vector square checkboxes matching TINGKAT, KATEGORI, and SIKLUS REVIEW,
 *   and 4-column Riwayat Perubahan Table (7 rows)
 * - Page 2: DAFTAR ISI with right-aligned Hal column and live calculated page numbers
 * - Page 3+: Sections 1–8 in Times New Roman 12pt, 1.15 spacing, justified, 2.5cm margins (NO Kode Divisi table)
 * - Final Page: 5-column, 5-row APPROVAL Table (#1C3B6E header)
 */
export async function generateKebijakanPdfDataUri(data: KebijakanDocumentData): Promise<string> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 210mm
  const pageH = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 25; // 2.5cm official template margin
  const marginTop = 25;
  const marginBottom = 25;
  const contentW = pageW - marginX * 2; // 160mm
  const logoDataUrl = await fetchOfficialLogoDataUrl();

  const rawTitle = data.title.trim();
  const resolvedTitle = rawTitle || '[Judul Kebijakan belum diisi]';
  const bannerText = rawTitle
    ? rawTitle.toUpperCase()
    : 'KEBIJAKAN ... (JUDUL KEBIJAKAN BELUM DIISI)';
  const docNo = data.docNumber.trim() || 'Diisi oleh QRM';
  const revNo = data.revisionNumber?.trim() || '00';

  const rawReplacesDate = data.replacesDate?.trim() || data.replacesEffectiveDate?.trim() || '';
  const replacesDateDisplay = formatIdSlashDate(rawReplacesDate) || '[Belum diisi]';
  const lastReviewDisplay = formatIdSlashDate(data.lastReviewDate) || '[Belum diisi]';
  const replacesTitleDisplay = data.replacesTitle?.trim() || '[Belum diisi]';

  // === PAGE 1: Navy Title Banner + 4-col Header Metadata Table + 4-col Riwayat Perubahan Table ===
  let cursorY = marginTop;

  doc.setFont('times', 'bold');
  doc.setFontSize(14);
  const bannerLines = doc.splitTextToSize(bannerText, contentW - 10);
  const bannerHeight = Math.max(14, bannerLines.length * 6 + 6);
  doc.setFillColor(11, 33, 84); // #0B2154
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.rect(marginX, cursorY, contentW, bannerHeight, 'FD');
  doc.setTextColor(255, 255, 255);
  const bannerTextStartY = cursorY + (bannerHeight - (bannerLines.length - 1) * 6) / 2 + 1.8;
  doc.text(bannerLines, pageW / 2, bannerTextStartY, { align: 'center' });
  cursorY += bannerHeight + 4;

  doc.setTextColor(0, 0, 0);

  const isOneYear = data.reviewCycle?.trim() === '1 Tahun';
  const isThreeYear = !isOneYear;

  const levelOptions: Array<{ value: KebijakanDocumentData['level']; label: string }> = [
    { value: 'System', label: 'System' },
    { value: 'Organization', label: 'Organization' },
    { value: 'Division', label: 'Division' },
    { value: 'Department', label: 'Departement' },
  ];

  const categoryOptions: Array<{ value: KebijakanDocumentData['kebijakanCategory']; label: string }> = [
    { value: 'Clinical', label: 'Clinical' },
    { value: 'Manajemen', label: 'Manajemen' },
    { value: 'Regulatory', label: 'Regulatory' },
  ];

  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  const replacesRightColW = contentW * 0.49 - 5;
  const wrappedReplacesTitle = doc.splitTextToSize(replacesTitleDisplay, Math.max(25, replacesRightColW - 36));
  const row3MinHeight = Math.max(18, 11 + wrappedReplacesTitle.length * 4.2);

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2.5,
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.31 },
      1: { cellWidth: contentW * 0.2 },
      2: { cellWidth: contentW * 0.21 },
      3: { cellWidth: contentW * 0.28 },
    },
    body: [
      [
        {
          content: logoDataUrl ? '' : 'MAYAPADA HOSPITAL\nKUNINGAN',
          styles: { minCellHeight: 20, valign: 'middle', halign: 'center', fontStyle: 'bold' },
        },
        { content: `JUDUL :\n\n${resolvedTitle}`, colSpan: 2, styles: { halign: 'center' } },
        { content: `No:\n${docNo}` },
      ],
      [
        {
          content: 'KEBIJAKAN',
          styles: {
            fontStyle: 'bold',
            fontSize: 13.5,
            valign: 'middle',
            halign: 'center',
            minCellHeight: 28,
          },
        },
        // TINGKAT & KATEGORI rendered with crisp vector square checkboxes in didDrawCell
        { content: '', styles: { minCellHeight: 28 } },
        { content: '', styles: { minCellHeight: 28 } },
        {
          content: `TANGGAL TERBIT:\n${
            formatIdSlashDate(data.issueDate) || '[Belum diisi]'
          }\n\nTANGGAL EFEKTIF:\n${
            formatIdSlashDate(data.effectiveDate) || '[Belum diisi]'
          }`,
        },
      ],
      [
        { content: '', colSpan: 2, styles: { minCellHeight: row3MinHeight } },
        { content: '', colSpan: 2, styles: { minCellHeight: row3MinHeight } },
      ],
    ],
    didDrawCell: (hookData) => {
      if (logoDataUrl && hookData.row.index === 0 && hookData.column.index === 0) {
        try {
          const imgType = logoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
          const padX = 3;
          const padY = 2.5;
          const maxW = hookData.cell.width - padX * 2;
          const maxH = hookData.cell.height - padY * 2;
          let imgW = maxW;
          let imgH = imgW * OFFICIAL_LOGO_ASPECT_HEIGHT_OVER_WIDTH;
          if (imgH > maxH) {
            imgH = maxH;
            imgW = imgH / OFFICIAL_LOGO_ASPECT_HEIGHT_OVER_WIDTH;
          }
          const x = hookData.cell.x + (hookData.cell.width - imgW) / 2;
          const y = hookData.cell.y + (hookData.cell.height - imgH) / 2;
          doc.addImage(logoDataUrl, imgType, x, y, imgW, imgH);
        } catch {
          // keep text fallback
        }
      }

      // Row 2, Col 1: TINGKAT : with exact vector checkboxes matching official template
      if (hookData.row.index === 1 && hookData.column.index === 1) {
        const startX = hookData.cell.x + 2.5;
        let lineY = hookData.cell.y + 5.2;
        doc.setTextColor(0, 0, 0);
        doc.setFont('times', 'bold');
        doc.setFontSize(9.5);
        doc.text('TINGKAT :', startX, lineY);
        lineY += 2.2;
        doc.setFont('times', 'normal');
        levelOptions.forEach((opt) => {
          drawVectorCheckbox(doc, startX, lineY, 2.7, data.level === opt.value);
          doc.text(opt.label, startX + 4.1, lineY + 2.3);
          lineY += 4.6;
        });
      }

      // Row 2, Col 2: KATEGORI: with exact vector checkboxes matching official template
      if (hookData.row.index === 1 && hookData.column.index === 2) {
        const startX = hookData.cell.x + 2.5;
        let lineY = hookData.cell.y + 5.2;
        doc.setTextColor(0, 0, 0);
        doc.setFont('times', 'bold');
        doc.setFontSize(9.5);
        doc.text('KATEGORI:', startX, lineY);
        lineY += 2.2;
        doc.setFont('times', 'normal');
        categoryOptions.forEach((opt) => {
          drawVectorCheckbox(doc, startX, lineY, 2.7, data.kebijakanCategory === opt.value);
          doc.text(opt.label, startX + 4.1, lineY + 2.3);
          lineY += 4.6;
        });
      }

      // Row 3, Left merged cell (col 0..1): SIKLUS REVIEW + TANGGAL REVIEW TERAKHIR
      if (hookData.row.index === 2 && hookData.column.index === 0) {
        const startX = hookData.cell.x + 2.5;
        const firstLineY = hookData.cell.y + 5.8;
        doc.setTextColor(0, 0, 0);
        doc.setFont('times', 'bold');
        doc.setFontSize(9.5);
        doc.text('SIKLUS REVIEW', startX, firstLineY);
        const labelW = doc.getTextWidth('SIKLUS REVIEW');
        doc.setFont('times', 'normal');

        const box1X = startX + labelW + 3.5;
        drawVectorCheckbox(doc, box1X, firstLineY - 2.35, 2.7, isOneYear);
        doc.text('1 Tahun', box1X + 3.8, firstLineY);

        const box2X = box1X + 3.8 + doc.getTextWidth('1 Tahun') + 4.5;
        drawVectorCheckbox(doc, box2X, firstLineY - 2.35, 2.7, isThreeYear);
        doc.text('3 Tahun', box2X + 3.8, firstLineY);

        const secondLineY = hookData.cell.y + 13.0;
        doc.setFont('times', 'bold');
        doc.text('TANGGAL REVIEW TERAKHIR:', startX, secondLineY);
        const revLabelW = doc.getTextWidth('TANGGAL REVIEW TERAKHIR: ');
        doc.setFont('times', 'normal');
        doc.text(lastReviewDisplay, startX + revLabelW, secondLineY);
      }

      // Row 3, Right merged cell (col 2..3): MENGGANTIKAN JUDUL + TANGGAL EFEKTIF
      if (hookData.row.index === 2 && hookData.column.index === 2) {
        const startX = hookData.cell.x + 2.5;
        const firstLineY = hookData.cell.y + 5.8;
        doc.setTextColor(0, 0, 0);
        doc.setFont('times', 'bold');
        doc.setFontSize(9.5);
        doc.text('MENGGANTIKAN JUDUL:', startX, firstLineY);
        const repLabelW = doc.getTextWidth('MENGGANTIKAN JUDUL: ');
        doc.setFont('times', 'normal');
        doc.text(wrappedReplacesTitle, startX + repLabelW, firstLineY);

        const secondLineY = Math.max(
          hookData.cell.y + 13.0,
          firstLineY + wrappedReplacesTitle.length * 4.1 + 2.5
        );
        doc.setFont('times', 'bold');
        doc.text('TANGGAL EFEKTIF:', startX, secondLineY);
        const effLabelW = doc.getTextWidth('TANGGAL EFEKTIF: ');
        doc.setFont('times', 'normal');
        doc.text(replacesDateDisplay, startX + effLabelW, secondLineY);
      }
    },
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120) + 9;
  doc.setFont('times', 'normal');
  doc.setFontSize(11);
  doc.text('Riwayat Perubahan:', marginX, cursorY);
  cursorY += 3;

  const revBody =
    data.revisionHistory && data.revisionHistory.length > 0
      ? data.revisionHistory.map((r, i) => [
          String(i + 1),
          r.docNumber.trim() || docNo,
          r.revisionNumber.trim() || revNo,
          r.changeSummary.trim() || '—',
        ])
      : [['1', docNo, revNo, 'Diisi oleh Admin QR pada tahap Review QR.']];

  while (revBody.length < 7) {
    revBody.push(['', '', '', '']);
  }

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 2.4,
      minCellHeight: 8.5,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
      minCellHeight: 10,
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 34, halign: 'center' },
      2: { cellWidth: 26, halign: 'center' },
      3: { cellWidth: contentW - 74 },
    },
    head: [['No.', 'Nomor Dokumen', 'Nomor Revisi', 'Isi Perubahan']],
    body: revBody,
  });

  // === PAGE 2: Reserve DAFTAR ISI (populated after Page 3+ so page numbers are 100% accurate) ===
  doc.addPage();
  const tocPageNumber = doc.getNumberOfPages();

  // === PAGE 3+: ISI KEBIJAKAN (Sections 1-8, NO Kode Divisi table) ===
  doc.addPage();
  let y = marginTop;
  const lineHeightMm = 5.4; // Times New Roman 12pt @ 1.15 spacing

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  const sectionPageNumbers: Record<string, number> = {};

  const renderSection = (key: string, heading: string, bodyText: string, placeholder: string) => {
    ensureSpace(16);
    sectionPageNumbers[key] = doc.getNumberOfPages();
    doc.setFont('times', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text(heading, marginX, y);
    y += 6.2;

    const cleanBody = bodyText.trim();
    const isEmpty = !cleanBody;
    doc.setFont('times', isEmpty ? 'italic' : 'normal');
    doc.setFontSize(12);
    doc.setTextColor(isEmpty ? 100 : 0, isEmpty ? 116 : 0, isEmpty ? 139 : 0);

    const paragraphs = (cleanBody || placeholder).split(/\r?\n/);
    for (const para of paragraphs) {
      if (!para.trim()) {
        y += 2;
        continue;
      }
      const parsed = parseIndentedLine(para);
      const indentMm = Math.min(36, parsed.indentLevel * 6);
      const lineX = marginX + indentMm;
      const availW = Math.max(40, contentW - indentMm);
      const displayLine = parsed.marker
        ? `${parsed.marker} ${parsed.content}`.trim()
        : parsed.content.trim();
      const wrapped = doc.splitTextToSize(displayLine, availW);
      for (let i = 0; i < wrapped.length; i++) {
        ensureSpace(lineHeightMm + 1);
        const line = wrapped[i];
        const isLastLine = i === wrapped.length - 1;
        doc.text(line, lineX, y, {
          maxWidth: availW,
          align: isLastLine || wrapped.length === 1 ? 'left' : 'justify',
        });
        y += lineHeightMm;
      }
      y += 1.6;
    }
    doc.setTextColor(0, 0, 0);
    y += 3.5;
  };

  renderSection(
    '1',
    '1. PERNYATAAN KEBIJAKAN',
    data.policyStatement,
    '[Pernyataan Kebijakan belum diisi]'
  );
  renderSection('2', '2. TUJUAN', data.purpose, '[Tujuan Kebijakan belum diisi]');
  renderSection('3', '3. CAKUPAN', data.scope, '[Ruang Lingkup / Cakupan belum diisi]');
  renderSection('4', '4. DEFINISI', data.definition, '[Definisi belum diisi]');
  renderSection(
    '5',
    '5. TANGGUNG JAWAB',
    data.responsibilities ?? data.responsibility ?? '',
    '[Tanggung Jawab belum diisi]'
  );
  renderSection('6', '6. PROSEDUR', data.procedure, '[Ketentuan / Prosedur Pelaksanaan belum diisi]');
  renderSection('7', '7. REFERENSI', data.references, '—');
  renderSection('8', '8. LAMPIRAN', data.attachments, '—');

  // === FINAL PAGE: EXACT 5-COLUMN, 5-ROW APPROVAL TABLE ===
  doc.addPage();
  autoTable(doc, {
    startY: marginTop,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 10,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: 3,
      valign: 'middle',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.17 },
      1: { cellWidth: contentW * 0.25 },
      2: { cellWidth: contentW * 0.26 },
      3: { cellWidth: contentW * 0.15 },
      4: { cellWidth: contentW * 0.17 },
    },
    body: [
      [
        {
          content: 'APPROVAL:',
          styles: {
            fillColor: [28, 59, 110],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            halign: 'left',
          },
        },
        { content: '', styles: { fillColor: [28, 59, 110] } },
        { content: '', colSpan: 3, styles: { fillColor: [28, 59, 110] } },
      ],
      [
        { content: '', styles: { fontStyle: 'bold' } },
        { content: 'Name', styles: { fontStyle: 'bold' } },
        { content: 'Title', styles: { fontStyle: 'bold' } },
        { content: 'Signature', styles: { fontStyle: 'bold' } },
        { content: 'Date', styles: { fontStyle: 'bold' } },
      ],
      (() => {
        const resolvedDates = resolveKebijakanApprovalDates(data);
        return [
          { content: 'Prepared by', styles: { minCellHeight: 20 } },
          data.preparedBy.name?.trim() || '',
          data.preparedBy.title?.trim() || '',
          '',
          formatIsoDateToSlash(resolvedDates.preparedDate),
        ];
      })(),
      (() => {
        const resolvedDates = resolveKebijakanApprovalDates(data);
        return [
          { content: 'Reviewed by', styles: { minCellHeight: 20 } },
          data.reviewedBy.name?.trim() || '',
          data.reviewedBy.title?.trim() || '',
          '',
          formatIsoDateToSlash(resolvedDates.reviewedDate),
        ];
      })(),
      (() => {
        const resolvedDates = resolveKebijakanApprovalDates(data);
        return [
          { content: 'Approved by', styles: { minCellHeight: 20 } },
          data.approvedBy.name?.trim() || '',
          data.approvedBy.title?.trim() || '',
          '',
          formatIsoDateToSlash(resolvedDates.approvedDate),
        ];
      })(),
    ],
  });

  // Back-fill Page 2 DAFTAR ISI with exact section page numbers
  doc.setPage(tocPageNumber);
  doc.setTextColor(0, 0, 0);
  doc.setFont('times', 'bold');
  doc.setFontSize(13);
  doc.text('DAFTAR ISI', marginX, marginTop + 2);
  doc.setFontSize(11);
  doc.text('Hal', pageW - marginX, marginTop + 2, { align: 'right' });

  const tocRows: Array<{ key: string; label: string }> = [
    { key: '1', label: '1.  PERNYATAAN KEBIJAKAN' },
    { key: '2', label: '2.  TUJUAN' },
    { key: '3', label: '3.  CAKUPAN' },
    { key: '4', label: '4.  DEFINISI' },
    { key: '5', label: '5.  TANGGUNG JAWAB' },
    { key: '6', label: '6.  PROSEDUR' },
    { key: '7', label: '7.  REFERENSI' },
    { key: '8', label: '8.  LAMPIRAN' },
  ];
  tocRows.forEach((row, idx) => {
    const rowY = marginTop + 14 + idx * 8.5;
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.text(row.label, marginX + 4, rowY);
    doc.setFont('times', 'normal');
    doc.text(String(sectionPageNumbers[row.key] ?? 3), pageW - marginX, rowY, { align: 'right' });
  });

  // Subtle page footer on pages 2..N
  const totalPages = doc.getNumberOfPages();
  for (let p = 2; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('times', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${docNo}  |  Halaman ${p} dari ${totalPages}`, pageW - marginX, pageH - 12, {
      align: 'right',
    });
  }

  return doc.output('datauristring');
}

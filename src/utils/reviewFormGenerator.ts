import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import type { DocumentReviewRecord, HospitalDocument } from '../types/qr';
import { formatWibDateOnly } from './wibTime';
import { getRegulationFolderLabel } from './documentLogic';

export interface ReviewFormPrefill {
  docNumber?: string;
  title?: string;
  category?: string;
  unit?: string;
  effectiveDate?: string;
  version?: string;
  reviewDate?: string;
  reviewerName?: string;
  reviewerTitle?: string;
  matchesCurrentCondition?: boolean;
  matchesLatestRegulation?: boolean;
  outcome?: DocumentReviewRecord['outcome'];
  notes?: string;
  recommendation?: string;
}

const BORDER_ALL = {
  top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
};

const FONT = 'Calibri';

function buildPrefill(
  doc?: Partial<HospitalDocument> | null,
  record?: Partial<DocumentReviewRecord> | null
): ReviewFormPrefill {
  return {
    docNumber: doc?.docNumber?.trim() || '................................................',
    title: doc?.title?.trim() || '................................................................................',
    category: doc?.category
      ? getRegulationFolderLabel(doc.category)
      : 'Kebijakan / Pedoman / Panduan / SPO / Program Kerja / SK Tim / Laporan Evaluasi',
    unit: doc?.unit?.trim() || '................................................',
    effectiveDate: doc?.effectiveDate ? formatWibDateOnly(doc.effectiveDate) : '................................',
    version: doc?.version?.trim() || '..........',
    reviewDate: record?.reviewDate ? formatWibDateOnly(record.reviewDate) : '............................',
    reviewerName: record?.reviewerName || '........................................',
    reviewerTitle: record?.reviewerTitle || '........................................',
    matchesCurrentCondition: record?.matchesCurrentCondition,
    matchesLatestRegulation: record?.matchesLatestRegulation,
    outcome: record?.outcome,
    notes: record?.notes || '',
    recommendation: record?.recommendation || '',
  };
}

function cellParagraph(text: string, opts?: { bold?: boolean; size?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; color?: string; italic?: boolean; spaceAfter?: number }) {
  return new Paragraph({
    alignment: opts?.align ?? AlignmentType.LEFT,
    spacing: { before: 40, after: opts?.spaceAfter ?? 40 },
    children: [
      new TextRun({
        text,
        font: FONT,
        size: opts?.size ?? 20,
        bold: opts?.bold ?? false,
        italics: opts?.italic ?? false,
        color: opts?.color ?? '0F172A',
      }),
    ],
  });
}

/**
 * Generates the official Mayapada Hospital Kuningan "FORMULIR REVIEW DOKUMEN"
 * as an editable Microsoft Word (.docx) Blob matching the official PDF layout
 * plus all structured review evaluation fields.
 */
export async function generateReviewFormDocxBlob(
  doc?: Partial<HospitalDocument> | null,
  record?: Partial<DocumentReviewRecord> | null
): Promise<Blob> {
  const f = buildPrefill(doc, record);
  const checkBox = (checked?: boolean) => (checked ? '☑' : '☐');

  const isNoChange = f.outcome === 'tidak_perlu_perubahan';
  const isRevision = f.outcome === 'perlu_revisi';
  const isRenewal = f.outcome === 'perlu_pembaruan';

  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            rowSpan: 3,
            width: { size: 36, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BORDER_ALL,
            margins: { top: 100, bottom: 100, left: 120, right: 120 },
            children: [
              cellParagraph('Mayapada Hospital Kuningan', {
                bold: true,
                size: 21,
                align: AlignmentType.CENTER,
                color: '0B2154',
              }),
              cellParagraph('MAYAPADA HOSPITAL', {
                bold: true,
                size: 22,
                align: AlignmentType.CENTER,
                color: '0065A4',
              }),
              cellParagraph('Experience Better Care', {
                italic: true,
                size: 17,
                align: AlignmentType.CENTER,
                color: '00A63E',
              }),
              cellParagraph(
                'Jl. H. R. Rasuna Said Blok Kav C No.17, Karet Kuningan, Setiabudi, Jakarta Selatan',
                { size: 16, align: AlignmentType.CENTER, color: '334155' }
              ),
            ],
          }),
          new TableCell({
            width: { size: 46, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BORDER_ALL,
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [cellParagraph(`Tanggal : ${f.reviewDate}`, { size: 19 })],
          }),
          new TableCell({
            width: { size: 18, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BORDER_ALL,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              cellParagraph(`Revisi : ${f.version}`, {
                size: 19,
                align: AlignmentType.CENTER,
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 2,
            verticalAlign: VerticalAlign.CENTER,
            shading: { fill: 'F1F5F9', type: ShadingType.CLEAR },
            borders: BORDER_ALL,
            margins: { top: 120, bottom: 120, left: 120, right: 120 },
            children: [
              cellParagraph('FORMULIR REVIEW DOKUMEN', {
                bold: true,
                size: 24,
                align: AlignmentType.CENTER,
                color: '0B2154',
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            width: { size: 22, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BORDER_ALL,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              cellParagraph('Jenis Dokumen', {
                bold: true,
                size: 19,
                align: AlignmentType.CENTER,
              }),
            ],
          }),
          new TableCell({
            width: { size: 42, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BORDER_ALL,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              cellParagraph(f.category || '', {
                size: 18,
                align: AlignmentType.CENTER,
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 3,
            borders: BORDER_ALL,
            margins: { top: 100, bottom: 100, left: 140, right: 140 },
            children: [
              cellParagraph(`Nama / Judul Dokumen : ${f.title}`, { bold: true, size: 20 }),
              cellParagraph(`Nomor Dokumen : ${f.docNumber}   |   Unit Pemilik : ${f.unit}   |   Tanggal Efektif : ${f.effectiveDate}`, {
                size: 18,
                color: '334155',
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 3,
            borders: BORDER_ALL,
            margins: { top: 100, bottom: 120, left: 140, right: 140 },
            children: [
              cellParagraph('Pertimbangan / alasan review dokumen:', { bold: true, size: 20 }),
              cellParagraph(
                `${checkBox(isNoChange)} Dokumen masih berlaku / sesuai dengan regulasi`,
                { size: 19 }
              ),
              cellParagraph(
                `${checkBox(isRenewal)} Dokumen sudah lebih dari 3 tahun`,
                { size: 19 }
              ),
              cellParagraph(
                `${checkBox(isRevision)} Dokumen ada perubahan pada ${
                  isRevision && f.notes ? f.notes : '.......................................................... (tulis perubahan dokumen)'
                }`,
                { size: 19 }
              ),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 3,
            borders: BORDER_ALL,
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
            margins: { top: 100, bottom: 120, left: 140, right: 140 },
            children: [
              cellParagraph('Evaluasi Kesesuaian & Hasil Review Tahunan:', { bold: true, size: 20, color: '0B2154' }),
              cellParagraph(
                `1. Kesesuaian dengan kondisi operasional saat ini : ${checkBox(f.matchesCurrentCondition === true)} Sesuai   ${checkBox(f.matchesCurrentCondition === false)} Tidak Sesuai`,
                { size: 19 }
              ),
              cellParagraph(
                `2. Kesesuaian dengan regulasi / standar terbaru : ${checkBox(f.matchesLatestRegulation === true)} Sesuai   ${checkBox(f.matchesLatestRegulation === false)} Tidak Sesuai`,
                { size: 19 }
              ),
              cellParagraph(
                `3. Hasil Review : ${checkBox(isNoChange)} Tidak Memerlukan Perubahan   ${checkBox(isRevision)} Memerlukan Revisi   ${checkBox(isRenewal)} Memerlukan Pembaruan`,
                { size: 19, bold: true }
              ),
              cellParagraph(
                `4. Catatan Hasil Review : ${f.notes || '....................................................................................................................'}`,
                { size: 19 }
              ),
              cellParagraph(
                `5. Rekomendasi Tindak Lanjut : ${f.recommendation || '..........................................................................................................'}`,
                { size: 19 }
              ),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 3,
            borders: BORDER_ALL,
            margins: { top: 140, bottom: 160, left: 140, right: 140 },
            children: [
              cellParagraph(`Jakarta, ${f.reviewDate}`, { size: 19 }),
              cellParagraph('Diajukan oleh,', { size: 19, spaceAfter: 480 }),
              cellParagraph(`${f.reviewerName} (Nama terang & Jabatan: ${f.reviewerTitle})`, {
                size: 19,
                bold: true,
              }),
              cellParagraph(`${f.unit} (Unit kerja / fungsional)`, { size: 19 }),
            ],
          }),
        ],
      }),
    ],
  });

  const document = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: [headerTable],
      },
    ],
  });

  return Packer.toBlob(document);
}

/**
 * Generates the official MHKN "FORMULIR REVIEW DOKUMEN" PDF as a data URI
 * matching the official hospital review form layout.
 */
export function generateReviewFormPdfDataUri(
  doc?: Partial<HospitalDocument> | null,
  record?: Partial<DocumentReviewRecord> | null
): string {
  const f = buildPrefill(doc, record);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const left = 16;
  const width = 178;
  let y = 18;

  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.35);

  // Header grid (matches official Formulir_Review_Dokumen_f5bcd2d2.pdf)
  const leftColW = 64;
  const topRowH = 9;
  const midRowH = 12;
  const botRowH = 15;
  const headerH = topRowH + midRowH + botRowH;

  // Left logo/hospital cell
  pdf.rect(left, y, leftColW, headerH);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(11, 33, 84);
  pdf.text('Mayapada Hospital Kuningan', left + leftColW / 2, y + 7, { align: 'center' });
  pdf.setFontSize(10.5);
  pdf.setTextColor(0, 101, 164);
  pdf.text('MAYAPADA HOSPITAL', left + leftColW / 2, y + 14, { align: 'center' });
  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(8);
  pdf.setTextColor(0, 166, 62);
  pdf.text('Experience Better Care', left + leftColW / 2, y + 18.5, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(51, 65, 85);
  const addrLines = pdf.splitTextToSize(
    'Jl. H. R. Rasuna Said Blok Kav C No.17, Karet Kuningan, Setiabudi, Jakarta Selatan',
    leftColW - 6
  );
  pdf.text(addrLines, left + leftColW / 2, y + 24, { align: 'center' });

  // Top-right: Tanggal & Revisi
  const rightX = left + leftColW;
  const rightW = width - leftColW;
  const revW = 32;
  pdf.rect(rightX, y, rightW - revW, topRowH);
  pdf.rect(rightX + rightW - revW, y, revW, topRowH);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`Tanggal : ${f.reviewDate}`, rightX + 3, y + 6);
  pdf.text(`Revisi : ${f.version}`, rightX + rightW - revW + 3, y + 6);

  // Mid-right: Title
  pdf.setFillColor(241, 245, 249);
  pdf.rect(rightX, y + topRowH, rightW, midRowH, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11.5);
  pdf.setTextColor(11, 33, 84);
  pdf.text('FORMULIR REVIEW DOKUMEN', rightX + rightW / 2, y + topRowH + 7.5, { align: 'center' });

  // Bot-right: Jenis Dokumen
  const jenisLabelW = 32;
  pdf.rect(rightX, y + topRowH + midRowH, jenisLabelW, botRowH);
  pdf.rect(rightX + jenisLabelW, y + topRowH + midRowH, rightW - jenisLabelW, botRowH);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Jenis\nDokumen', rightX + jenisLabelW / 2, y + topRowH + midRowH + 6.5, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  const jenisLines = pdf.splitTextToSize(f.category || '', rightW - jenisLabelW - 6);
  pdf.text(jenisLines, rightX + jenisLabelW + (rightW - jenisLabelW) / 2, y + topRowH + midRowH + 6.5, {
    align: 'center',
  });

  y += headerH;

  // Row: Nama/Judul Dokumen & Metadata
  const metaH = 22;
  pdf.rect(left, y, width, metaH);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('Nama / Judul Dokumen :', left + 3, y + 6);
  pdf.setFont('helvetica', 'normal');
  const titleLines = pdf.splitTextToSize(f.title || '-', width - 48);
  pdf.text(titleLines.slice(0, 2), left + 44, y + 6);
  pdf.setFontSize(8.5);
  pdf.setTextColor(51, 65, 85);
  pdf.text(
    `Nomor Dokumen : ${f.docNumber}   |   Unit : ${f.unit}   |   Tgl Efektif : ${f.effectiveDate}`,
    left + 3,
    y + 17.5
  );
  y += metaH;

  // Row: Pertimbangan / Alasan Review (exact 3 checkboxes from official form)
  const reasonH = 38;
  pdf.rect(left, y, width, reasonH);
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('Pertimbangan / alasan review dokumen :', left + 3, y + 7);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);

  const drawCheck = (cx: number, cy: number, checked: boolean, label: string) => {
    pdf.rect(cx, cy - 3.2, 3.5, 3.5);
    if (checked) {
      pdf.setFont('helvetica', 'bold');
      pdf.text('v', cx + 0.8, cy - 0.3);
      pdf.setFont('helvetica', 'normal');
    }
    const wrapped = pdf.splitTextToSize(label, width - 16);
    pdf.text(wrapped.slice(0, 2), cx + 6, cy);
  };

  drawCheck(left + 4, y + 15, f.outcome === 'tidak_perlu_perubahan', 'Dokumen masih berlaku / sesuai dengan regulasi');
  drawCheck(left + 4, y + 23, f.outcome === 'perlu_pembaruan', 'Dokumen sudah lebih dari 3 tahun');
  drawCheck(
    left + 4,
    y + 31,
    f.outcome === 'perlu_revisi',
    `Dokumen ada perubahan pada ${
      f.outcome === 'perlu_revisi' && f.notes ? f.notes : '............................................... (tulis perubahan dokumen)'
    }`
  );
  y += reasonH;

  // Row: Evaluasi Kesesuaian & Hasil Review
  const evalH = 66;
  pdf.setFillColor(248, 250, 252);
  pdf.rect(left, y, width, evalH, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(11, 33, 84);
  pdf.text('Evaluasi Kesesuaian & Hasil Review Dokumen', left + 3, y + 7);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text(
    `1. Kesesuaian dengan kondisi saat ini :  [${f.matchesCurrentCondition === true ? 'v' : ' '}] Sesuai    [${f.matchesCurrentCondition === false ? 'v' : ' '}] Tidak Sesuai`,
    left + 4,
    y + 15
  );
  pdf.text(
    `2. Kesesuaian dengan regulasi terbaru :  [${f.matchesLatestRegulation === true ? 'v' : ' '}] Sesuai    [${f.matchesLatestRegulation === false ? 'v' : ' '}] Tidak Sesuai`,
    left + 4,
    y + 22
  );
  pdf.setFont('helvetica', 'bold');
  pdf.text(
    `3. Hasil Review :  [${f.outcome === 'tidak_perlu_perubahan' ? 'v' : ' '}] Tidak Memerlukan Perubahan   [${f.outcome === 'perlu_revisi' ? 'v' : ' '}] Memerlukan Revisi   [${f.outcome === 'perlu_pembaruan' ? 'v' : ' '}] Memerlukan Pembaruan`,
    left + 4,
    y + 30
  );
  pdf.setFont('helvetica', 'normal');
  const notesLines = pdf.splitTextToSize(
    `4. Catatan Hasil Review : ${f.notes || '..........................................................................................................'}`,
    width - 10
  );
  pdf.text(notesLines.slice(0, 3), left + 4, y + 38);
  const recLines = pdf.splitTextToSize(
    `5. Rekomendasi Tindak Lanjut : ${f.recommendation || '................................................................................................'}`,
    width - 10
  );
  pdf.text(recLines.slice(0, 3), left + 4, y + 52);
  y += evalH;

  // Signature block (matches attached official PDF)
  const sigH = 48;
  pdf.rect(left, y, width, sigH);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.text(`Jakarta, ${f.reviewDate}`, left + 4, y + 8);
  pdf.text('Diajukan oleh,', left + 4, y + 15);
  pdf.setFont('helvetica', 'bold');
  pdf.text(`${f.reviewerName}  (Nama terang · ${f.reviewerTitle})`, left + 4, y + 35);
  pdf.setFont('helvetica', 'normal');
  pdf.text(`${f.unit}  (Unit kerja / fungsional)`, left + 4, y + 42);

  return pdf.output('datauristring');
}

export async function downloadReviewFormDocx(
  doc?: Partial<HospitalDocument> | null,
  record?: Partial<DocumentReviewRecord> | null
): Promise<void> {
  const blob = await generateReviewFormDocxBlob(doc, record);
  const stem = doc?.title
    ? doc.title.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 50)
    : 'Template_Resmi_MHKN';
  const fileName = `Formulir_Review_Dokumen_${stem}.docx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadReviewFormPdf(
  doc?: Partial<HospitalDocument> | null,
  record?: Partial<DocumentReviewRecord> | null
): void {
  const dataUri = generateReviewFormPdfDataUri(doc, record);
  const stem = doc?.title
    ? doc.title.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 50)
    : 'Template_Resmi_MHKN';
  const fileName = `Formulir_Review_Dokumen_${stem}.pdf`;
  const a = document.createElement('a');
  a.href = dataUri;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

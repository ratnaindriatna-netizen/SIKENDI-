import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeightRule,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  convertInchesToTwip,
} from 'docx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { SpoCategoryType, SpoDocumentData, SpoLevel } from '../types/qr';
import { parseIndentedLine } from './formalListHelper';

const FONT_NAME = 'Times New Roman';
const FONT_SIZE_12PT = 24; // docx uses half-points (12pt = 24)
const FONT_SIZE_11PT = 22;
const FONT_SIZE_10PT = 20;
const FONT_SIZE_9PT = 18;
const LINE_SPACING_115 = 276; // 1.15 * 240 twips

const BORDER_COLOR = '000000';

const BLACK_CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
  bottom: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
  left: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
  right: { style: BorderStyle.SINGLE, size: 8, color: BORDER_COLOR },
};

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

const CELL_MARGINS = {
  top: 70,
  bottom: 70,
  left: 110,
  right: 110,
};

export interface SpoStampOverlayAsset {
  bytes: Uint8Array;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

export function formatSlashDate(isoDate: string): string {
  if (!isoDate) return '[../../....]';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `[${parts[2]}/${parts[1]}/${parts[0]}]`;
  }
  return `[${isoDate}]`;
}

function makeTextRun(
  text: string,
  options?: { bold?: boolean; italics?: boolean; size?: number; color?: string }
): TextRun {
  return new TextRun({
    text,
    font: FONT_NAME,
    size: options?.size ?? FONT_SIZE_12PT,
    bold: options?.bold ?? false,
    italics: options?.italics ?? false,
    color: options?.color ?? '000000',
  });
}

function splitJustifiedParagraphs(content: string): Paragraph[] {
  const cleaned = content.trim() || '-';
  const lines = cleaned.split(/\r?\n/);
  return lines.map((line) => {
    if (!line.trim()) {
      return new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { line: LINE_SPACING_115, after: 40 },
        children: [makeTextRun(' ', { size: FONT_SIZE_12PT })],
      });
    }
    const parsed = parseIndentedLine(line);
    const displayLine = parsed.marker
      ? `${parsed.marker} ${parsed.content}`.trim()
      : parsed.content.trim() || ' ';
    return new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      indent: parsed.indentLevel > 0 ? { left: parsed.indentLevel * 360 } : undefined,
      spacing: {
        line: LINE_SPACING_115,
        after: 60,
      },
      children: [makeTextRun(displayLine, { size: FONT_SIZE_12PT })],
    });
  });
}

function checkboxLine(checked: boolean, label: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: { line: LINE_SPACING_115, after: 10 },
    children: [
      makeTextRun(`${checked ? '☑' : '☐'} ${label}`, { size: FONT_SIZE_10PT }),
    ],
  });
}

/**
 * Repeating MHKN SPO Header Table (Page 1 & every subsequent page)
 * Strictly mirrors the official Mayapada Hospital Kuningan SPO reference (`SPO/MHKN/PHA/001-01`):
 * Row 1: [Logo mayapada healthcare] (23%) | Judul: <ALL CAPS TITLE> (51%, colspan 2) | No: <docNumber> (26%)
 * Row 2: STANDAR PROSEDUR OPERASIONAL (23%) | TINGKAT: checkboxes (25%) | KATEGORI: checkboxes (26%) | HALAMAN : X/Y (26%)
 */
function buildOfficialRepeatingHeaderTable(spo: SpoDocumentData, logoBytes?: Uint8Array): Table {
  const logoCellChildren: Paragraph[] = [];
  if (logoBytes && logoBytes.byteLength > 0) {
    logoCellChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 20, after: 20 },
        children: [
          new ImageRun({
            data: logoBytes,
            transformation: { width: 112, height: 33 },
            type: 'png',
          }),
        ],
      })
    );
  } else {
    logoCellChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { line: 220, after: 0 },
        children: [
          makeTextRun('mayapada hospital', { bold: true, size: FONT_SIZE_10PT, color: '0065A4' }),
        ],
      })
    );
  }

  const levelOptions: Array<{ value: SpoLevel; label: string }> = [
    { value: 'System', label: 'System' },
    { value: 'Organization', label: 'Organization' },
    { value: 'Division', label: 'Division' },
    { value: 'Department', label: 'Departement' },
  ];

  const categoryOptions: Array<{ value: SpoCategoryType; label: string }> = [
    { value: 'Clinical', label: 'Clinical' },
    { value: 'Manajemen', label: 'Manajemen' },
    { value: 'Regulatory', label: 'Regulatory' },
  ];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      // Row 1: Logo | Judul (colspan 2) | No
      new TableRow({
        tableHeader: true,
        children: [
          new TableCell({
            width: { size: 23, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: logoCellChildren,
          }),
          new TableCell({
            width: { size: 51, type: WidthType.PERCENTAGE },
            columnSpan: 2,
            verticalAlign: VerticalAlign.TOP,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115, after: 40 },
                children: [makeTextRun('Judul:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [
                  makeTextRun((spo.title || 'JUDUL STANDAR PROSEDUR OPERASIONAL').toUpperCase(), {
                    bold: false,
                    size: FONT_SIZE_11PT,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 26, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115, after: 30 },
                children: [makeTextRun('No:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun(spo.docNumber || 'Menunggu Penomoran QR', { size: FONT_SIZE_10PT })],
              }),
            ],
          }),
        ],
      }),
      // Row 2: STANDAR PROSEDUR OPERASIONAL | TINGKAT | KATEGORI | HALAMAN : X/Y
      new TableRow({
        tableHeader: true,
        children: [
          new TableCell({
            width: { size: 23, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('STANDAR', { bold: true, size: FONT_SIZE_11PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('PROSEDUR', { bold: true, size: FONT_SIZE_11PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('OPERASIONAL', { bold: true, size: FONT_SIZE_11PT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115, after: 20 },
                children: [makeTextRun('TINGKAT:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              ...levelOptions.map((opt) => checkboxLine(spo.level === opt.value, opt.label)),
            ],
          }),
          new TableCell({
            width: { size: 26, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115, after: 20 },
                children: [makeTextRun('KATEGORI:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              ...categoryOptions.map((opt) => checkboxLine(spo.spoCategory === opt.value, opt.label)),
            ],
          }),
          new TableCell({
            width: { size: 26, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [
                  makeTextRun('HALAMAN : ', { bold: true, size: FONT_SIZE_10PT }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT_NAME, bold: true, size: FONT_SIZE_10PT }),
                  makeTextRun('/', { bold: true, size: FONT_SIZE_10PT }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT_NAME, bold: true, size: FONT_SIZE_10PT }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

/**
 * Page 1 Signature & Issue/Effective Date Block matching official MHKN SPO PDF:
 * Row 1: JABATAN | DISIAPKAN OLEH: KANIT | DISETUJUI OLEH: KADEPT/KADIV | DITETAPKAN OLEH: DIREKTUR
 * Row 2: NAMA DAN TANDA TANGAN | Wet-ink box + Name/Title (x3)
 * Row 3: TANGGAL TERBIT: [DD/MM/YYYY] (colspan 2) | TANGGAL EFEKTIF: [DD/MM/YYYY] (colspan 2)
 */
function buildPageOneSignatureTable(spo: SpoDocumentData): Table {
  const preparedRole = spo.preparedBy.title?.trim() || `KANIT ${spo.unit}`;
  const approvedRole = spo.approvedBy.title?.trim() || 'KADEPT / KADIV';
  const establishedRole = 'DIREKTUR';

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 23, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('JABATAN', { bold: true, size: FONT_SIZE_10PT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('DISIAPKAN OLEH:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun(preparedRole.toUpperCase(), { size: FONT_SIZE_9PT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 26, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('DISETUJUI OLEH:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun(approvedRole.toUpperCase(), { size: FONT_SIZE_9PT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 26, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('DITETAPKAN OLEH:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun(establishedRole, { size: FONT_SIZE_9PT })],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        height: { value: 1320, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({
            width: { size: 23, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('NAMA DAN', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('TANDA TANGAN', { bold: true, size: FONT_SIZE_10PT })],
              }),
            ],
          }),
          ...[
            spo.preparedBy.name || '....................................',
            spo.approvedBy.name || '....................................',
            spo.establishedBy.name || 'dr. Sari Kusumawardani, Sp.PD, MARS',
          ].map(
            (signerName) =>
              new TableCell({
                width: { size: 25.66, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.BOTTOM,
                borders: BLACK_CELL_BORDERS,
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 720, after: 20 },
                    children: [makeTextRun(signerName, { size: FONT_SIZE_10PT })],
                  }),
                ],
              })
          ),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            width: { size: 48, type: WidthType.PERCENTAGE },
            columnSpan: 2,
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('TANGGAL TERBIT:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun(formatSlashDate(spo.issueDate), { size: FONT_SIZE_10PT })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 52, type: WidthType.PERCENTAGE },
            columnSpan: 2,
            verticalAlign: VerticalAlign.CENTER,
            borders: BLACK_CELL_BORDERS,
            margins: CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun('TANGGAL EFEKTIF:', { bold: true, size: FONT_SIZE_10PT })],
              }),
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: LINE_SPACING_115 },
                children: [makeTextRun(formatSlashDate(spo.effectiveDate), { size: FONT_SIZE_10PT })],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildRevisionHistoryTable(spo: SpoDocumentData): Table {
  const rows =
    spo.revisionHistory.length > 0
      ? spo.revisionHistory
      : [
          {
            id: 'rev-default',
            docNumber: spo.docNumber || 'Menunggu Penomoran QR',
            revisionNumber: spo.revisionNumber || '00',
            changeSummary: 'Nil',
          },
        ];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          { text: 'No', width: 9 },
          { text: 'Nomor Dokumen', width: 32 },
          { text: 'Nomor Revisi', width: 17 },
          { text: 'Isi Perubahan', width: 42 },
        ].map(
          (col) =>
            new TableCell({
              width: { size: col.width, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.CENTER,
              borders: BLACK_CELL_BORDERS,
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { line: LINE_SPACING_115 },
                  children: [makeTextRun(col.text, { bold: true, size: FONT_SIZE_11PT })],
                }),
              ],
            })
        ),
      }),
      ...rows.map(
        (row, idx) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 9, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.CENTER,
                borders: BLACK_CELL_BORDERS,
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { line: LINE_SPACING_115 },
                    children: [makeTextRun(String(idx + 1), { size: FONT_SIZE_11PT })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 32, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.CENTER,
                borders: BLACK_CELL_BORDERS,
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.LEFT,
                    spacing: { line: LINE_SPACING_115 },
                    children: [
                      makeTextRun(row.docNumber || spo.docNumber || '-', { size: FONT_SIZE_11PT }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 17, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.CENTER,
                borders: BLACK_CELL_BORDERS,
                margins: CELL_MARGINS,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { line: LINE_SPACING_115 },
                    children: [makeTextRun(row.revisionNumber || '00', { size: FONT_SIZE_11PT })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 42, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.TOP,
                borders: BLACK_CELL_BORDERS,
                margins: CELL_MARGINS,
                children: splitJustifiedParagraphs(row.changeSummary || 'Nil'),
              }),
            ],
          })
      ),
    ],
  });
}

function buildOfficialBodyFrameTable(spo: SpoDocumentData): Table {
  const sections: Array<{ heading: string; value: string }> = [
    { heading: 'DEFINISI :', value: spo.definition },
    { heading: 'TUJUAN :', value: spo.purpose },
    { heading: 'KEBIJAKAN :', value: spo.policy },
    { heading: 'PROSEDUR :', value: spo.procedure },
    { heading: 'UNIT TERKAIT :', value: spo.relatedUnits },
    { heading: 'REFERENSI :', value: spo.references.trim() || 'Nil' },
    { heading: 'DOKUMEN TERKAIT :', value: spo.relatedDocuments.trim() || 'Nil' },
  ];

  const bodyChildren: Array<Paragraph | Table> = [];
  sections.forEach((sec, idx) => {
    bodyChildren.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: {
          line: LINE_SPACING_115,
          before: idx === 0 ? 40 : 140,
          after: 40,
        },
        children: [makeTextRun(sec.heading, { bold: true, size: FONT_SIZE_12PT })],
      })
    );
    bodyChildren.push(...splitJustifiedParagraphs(sec.value));
  });

  bodyChildren.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { line: LINE_SPACING_115, before: 160, after: 80 },
      children: [makeTextRun('Riwayat Perubahan :', { bold: false, size: FONT_SIZE_12PT })],
    }),
    buildRevisionHistoryTable(spo)
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: BLACK_CELL_BORDERS,
            margins: { top: 120, bottom: 160, left: 160, right: 160 },
            children: bodyChildren,
          }),
        ],
      }),
    ],
  });
}

export async function fetchMhknLogoBytes(): Promise<Uint8Array | undefined> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return undefined;
  try {
    const res = await fetch('/assets/aistudio/LOGO_684a4f40_684a4f40.png');
    if (!res.ok) return undefined;
    const buffer = await res.arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return undefined;
  }
}

export async function fetchMhknLogoDataUrl(): Promise<string | undefined> {
  const bytes = await fetchMhknLogoBytes();
  if (!bytes) return undefined;
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

/**
 * Generates an authentic, editable Microsoft Word (.docx) file strictly matching the
 * official Mayapada Hospital Kuningan SPO PDF reference (`SPO/MHKN/PHA/001-01`):
 * - A4 paper, Times New Roman 12pt, line spacing 1.15, justified body text
 * - Exact 2-row repeating header table on every page with Logo, Judul, No, STANDAR PROSEDUR OPERASIONAL,
 *   TINGKAT checkboxes, KATEGORI checkboxes, and dynamic HALAMAN : X/Y
 * - Page 1 manual signature grid (JABATAN / NAMA DAN TANDA TANGAN / TANGGAL TERBIT / TANGGAL EFEKTIF)
 * - Clean outer bordered body frame with DEFINISI, TUJUAN, KEBIJAKAN, PROSEDUR, UNIT TERKAIT,
 *   REFERENSI, DOKUMEN TERKAIT, and Riwayat Perubahan table
 * - Optional official CC/UC stamp image cleanly placed in the bottom-right footer cell
 */
export async function generateSpoDocxBlob(
  spo: SpoDocumentData,
  logoBytes?: Uint8Array,
  stampAsset?: SpoStampOverlayAsset
): Promise<Blob> {
  const resolvedLogo = logoBytes ?? (await fetchMhknLogoBytes());
  const headerTable = buildOfficialRepeatingHeaderTable(spo, resolvedLogo);

  const footerChildren: Array<Paragraph | Table> = [];
  if (stampAsset && stampAsset.bytes.byteLength > 0) {
    const safeW = Math.max(1, stampAsset.width);
    const safeH = Math.max(1, stampAsset.height);
    const scale = Math.min(142 / safeW, 56 / safeH, 1);
    const drawW = Math.max(40, Math.round(safeW * scale));
    const drawH = Math.max(18, Math.round(safeH * scale));

    footerChildren.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          ...NO_BORDERS,
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 62, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.BOTTOM,
                borders: NO_BORDERS,
                children: [new Paragraph({ children: [] })],
              }),
              new TableCell({
                width: { size: 38, type: WidthType.PERCENTAGE },
                verticalAlign: VerticalAlign.BOTTOM,
                borders: NO_BORDERS,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 0, after: 0 },
                    children: [
                      new ImageRun({
                        data: stampAsset.bytes,
                        transformation: { width: drawW, height: drawH },
                        type: stampAsset.mimeType === 'image/jpeg' ? 'jpg' : 'png',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
  } else {
    footerChildren.push(new Paragraph({ children: [] }));
  }

  const doc = new Document({
    creator: 'QR Portal – Mayapada Hospital Kuningan (MHKN)',
    title: spo.title || 'Standar Prosedur Operasional (SPO)',
    description: `SPO ${spo.docNumber} - Unit ${spo.unit} - Mayapada Hospital Kuningan`,
    styles: {
      default: {
        document: {
          run: {
            font: FONT_NAME,
            size: FONT_SIZE_12PT,
            color: '000000',
          },
          paragraph: {
            spacing: { line: LINE_SPACING_115 },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906, // A4 210mm in twips
              height: 16838, // A4 297mm in twips
            },
            margin: {
              top: convertInchesToTwip(0.55),
              bottom: convertInchesToTwip(stampAsset ? 0.85 : 0.65),
              left: convertInchesToTwip(0.65),
              right: convertInchesToTwip(0.65),
              header: convertInchesToTwip(0.35),
              footer: convertInchesToTwip(0.28),
            },
          },
        },
        headers: {
          default: new Header({
            children: [headerTable, new Paragraph({ spacing: { after: 60 }, children: [] })],
          }),
        },
        footers: {
          default: new Footer({
            children: footerChildren,
          }),
        },
        children: [
          buildPageOneSignatureTable(spo),
          new Paragraph({ spacing: { after: 120 }, children: [] }),
          buildOfficialBodyFrameTable(spo),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

/**
 * Generates an identical, print-ready A4 PDF strictly mirroring the official
 * Mayapada Hospital Kuningan SPO reference (`SPO/MHKN/PHA/001-01`).
 */
export async function generateSpoPdfDataUri(
  spo: SpoDocumentData,
  logoDataUrl?: string
): Promise<string> {
  const resolvedLogo = logoDataUrl ?? (await fetchMhknLogoDataUrl());
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm

  // Official Repeating Header geometry (43mm tall, starting at y=10mm -> bottom at y=53mm)
  const headerTopY = 10;
  const row1H = 20;
  const row2H = 23;
  const headerTotalH = row1H + row2H; // 43mm
  const headerBottomY = headerTopY + headerTotalH; // 53mm

  const col1W = contentWidth * 0.23; // ~41.86mm
  const col2W = contentWidth * 0.25; // ~45.5mm
  const col3W = contentWidth * 0.26; // ~47.32mm
  const col4W = contentWidth - col1W - col2W - col3W; // ~47.32mm

  const fitLinesInBox = (
    text: string,
    maxW: number,
    fontStyle: 'normal' | 'bold',
    sizes: number[],
    maxLines: number
  ): { fontSize: number; lines: string[] } => {
    for (const sz of sizes) {
      pdf.setFont('times', fontStyle);
      pdf.setFontSize(sz);
      const wrapped: string[] = pdf.splitTextToSize(text, maxW);
      if (wrapped.length <= maxLines) {
        return { fontSize: sz, lines: wrapped };
      }
    }
    const smallest = sizes[sizes.length - 1];
    pdf.setFont('times', fontStyle);
    pdf.setFontSize(smallest);
    const wrapped: string[] = pdf.splitTextToSize(text, maxW);
    return { fontSize: smallest, lines: wrapped.slice(0, maxLines) };
  };

  const safeBreakLongTokens = (input: string, maxW: number): string => {
    const tokens = input.split(' ');
    const out: string[] = [];
    for (const tok of tokens) {
      if (pdf.getTextWidth(tok) <= maxW) {
        out.push(tok);
        continue;
      }
      let chunk = '';
      for (const ch of tok) {
        if (pdf.getTextWidth(chunk + ch) > maxW - 1) {
          if (chunk) out.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      if (chunk) out.push(chunk);
    }
    return out.join(' ');
  };

  const drawCheckbox = (x: number, y: number, checked: boolean, label: string) => {
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.25);
    pdf.rect(x, y - 2.6, 2.8, 2.8);
    if (checked) {
      pdf.setLineWidth(0.4);
      pdf.line(x + 0.5, y - 1.2, x + 1.2, y - 0.3);
      pdf.line(x + 1.2, y - 0.3, x + 2.4, y - 2.2);
      pdf.setLineWidth(0.25);
    }
    pdf.setFont('times', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(0, 0, 0);
    pdf.text(label, x + 4, y);
  };

  const drawRepeatingHeader = (pageNumber: number, totalPages: number) => {
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.32);

    // Outer header box
    pdf.rect(marginX, headerTopY, contentWidth, headerTotalH);

    // Row divider between Row 1 and Row 2
    const row2Y = headerTopY + row1H;
    pdf.line(marginX, row2Y, marginX + contentWidth, row2Y);

    // Column dividers
    const xCol2 = marginX + col1W;
    const xCol3 = xCol2 + col2W;
    const xCol4 = xCol3 + col3W;

    pdf.line(xCol2, headerTopY, xCol2, headerBottomY);
    pdf.line(xCol3, row2Y, xCol3, headerBottomY); // Row 1 merges Col 2 & Col 3 for Judul
    pdf.line(xCol4, headerTopY, xCol4, headerBottomY);

    // Cell (1,1): Official Mayapada Hospital full lockup logo (1122x329 -> 3.41:1 natural aspect ratio)
    if (resolvedLogo) {
      try {
        const logoDrawW = 36;
        const logoDrawH = 10.56;
        const logoX = marginX + (col1W - logoDrawW) / 2;
        const logoY = headerTopY + (row1H - logoDrawH) / 2;
        pdf.addImage(resolvedLogo, 'PNG', logoX, logoY, logoDrawW, logoDrawH);
      } catch {
        pdf.setFont('times', 'bold');
        pdf.setFontSize(9.5);
        pdf.setTextColor(0, 101, 164);
        pdf.text('mayapada hospital', marginX + col1W / 2, headerTopY + 11, { align: 'center' });
      }
    } else {
      pdf.setFont('times', 'bold');
      pdf.setFontSize(9.5);
      pdf.setTextColor(0, 101, 164);
      pdf.text('mayapada hospital', marginX + col1W / 2, headerTopY + 11, { align: 'center' });
    }

    // Cell (1,2+3): Judul: + Title centered with dynamic auto-scaling so long titles never clip
    pdf.setTextColor(0, 0, 0);
    pdf.setFont('times', 'bold');
    pdf.setFontSize(9);
    pdf.text('Judul:', xCol2 + 2.5, headerTopY + 4.3);
    const titleFitted = fitLinesInBox(
      (spo.title || 'JUDUL STANDAR PROSEDUR OPERASIONAL').toUpperCase(),
      col2W + col3W - 6,
      'normal',
      [9.8, 8.8, 7.8, 7.0],
      4
    );
    pdf.setFont('times', 'normal');
    pdf.setFontSize(titleFitted.fontSize);
    const titleStep = titleFitted.fontSize * 0.42;
    const titleBlockH = titleFitted.lines.length * titleStep;
    const titleStartY = headerTopY + 5.8 + Math.max(0, (row1H - 6.5 - titleBlockH) / 2) + titleStep * 0.72;
    titleFitted.lines.forEach((line, idx) => {
      pdf.text(line, xCol2 + (col2W + col3W) / 2, titleStartY + idx * titleStep, {
        align: 'center',
      });
    });

    // Cell (1,4): No: + Document Number with dynamic auto-scaling
    pdf.setFont('times', 'bold');
    pdf.setFontSize(9);
    pdf.text('No:', xCol4 + 2.5, headerTopY + 4.3);
    const noFitted = fitLinesInBox(
      spo.docNumber || 'Menunggu Penomoran QR',
      col4W - 4.5,
      'normal',
      [9.2, 8.2, 7.4],
      3
    );
    pdf.setFont('times', 'normal');
    pdf.setFontSize(noFitted.fontSize);
    const noStep = noFitted.fontSize * 0.43;
    noFitted.lines.forEach((line, idx) => {
      pdf.text(line, xCol4 + 2.5, headerTopY + 9.0 + idx * noStep);
    });

    // Cell (2,1): STANDAR PROSEDUR OPERASIONAL
    pdf.setFont('times', 'bold');
    pdf.setFontSize(10);
    pdf.text('STANDAR', marginX + col1W / 2, row2Y + 7.5, { align: 'center' });
    pdf.text('PROSEDUR', marginX + col1W / 2, row2Y + 12.2, { align: 'center' });
    pdf.text('OPERASIONAL', marginX + col1W / 2, row2Y + 16.9, { align: 'center' });

    // Cell (2,2): TINGKAT checkboxes
    pdf.setFont('times', 'bold');
    pdf.setFontSize(9);
    pdf.text('TINGKAT:', xCol2 + 2.5, row2Y + 4.5);
    const levels: Array<{ value: SpoLevel; label: string }> = [
      { value: 'System', label: 'System' },
      { value: 'Organization', label: 'Organization' },
      { value: 'Division', label: 'Division' },
      { value: 'Department', label: 'Departement' },
    ];
    levels.forEach((lvl, idx) => {
      drawCheckbox(xCol2 + 2.5, row2Y + 8.7 + idx * 4.1, spo.level === lvl.value, lvl.label);
    });

    // Cell (2,3): KATEGORI checkboxes
    pdf.setFont('times', 'bold');
    pdf.setFontSize(9);
    pdf.text('KATEGORI:', xCol3 + 2.5, row2Y + 4.5);
    const cats: Array<{ value: SpoCategoryType; label: string }> = [
      { value: 'Clinical', label: 'Clinical' },
      { value: 'Manajemen', label: 'Manajemen' },
      { value: 'Regulatory', label: 'Regulatory' },
    ];
    cats.forEach((cat, idx) => {
      drawCheckbox(xCol3 + 2.5, row2Y + 8.7 + idx * 4.1, spo.spoCategory === cat.value, cat.label);
    });

    // Cell (2,4): HALAMAN : X/Y
    pdf.setFont('times', 'bold');
    pdf.setFontSize(10);
    pdf.text(`HALAMAN : ${pageNumber}/${totalPages}`, xCol4 + col4W / 2, row2Y + 12.5, {
      align: 'center',
    });
  };

  // --- PAGE 1 SIGNATURE & DATES TABLE (Directly connected under header) ---
  const sigTopY = headerBottomY;
  const sigRow1H = 13.5;
  const sigRow2H = 24;
  const sigRow3H = 11;
  const sigTotalH = sigRow1H + sigRow2H + sigRow3H; // 48.5mm

  const xCol2 = marginX + col1W;
  const xCol3 = xCol2 + col2W;
  const xCol4 = xCol3 + col3W;

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.32);
  pdf.rect(marginX, sigTopY, contentWidth, sigTotalH);

  // Horizontal dividers
  pdf.line(marginX, sigTopY + sigRow1H, marginX + contentWidth, sigTopY + sigRow1H);
  pdf.line(
    marginX,
    sigTopY + sigRow1H + sigRow2H,
    marginX + contentWidth,
    sigTopY + sigRow1H + sigRow2H
  );

  // Vertical dividers (Row 1 & Row 2 use 4 columns; Row 3 uses 2 columns split at xCol3)
  pdf.line(xCol2, sigTopY, xCol2, sigTopY + sigRow1H + sigRow2H);
  pdf.line(xCol3, sigTopY, xCol3, sigTopY + sigTotalH);
  pdf.line(xCol4, sigTopY, xCol4, sigTopY + sigRow1H + sigRow2H);

  // Row 1 labels with auto-fitted wrapping so long titles never overflow cells
  pdf.setFont('times', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('JABATAN', marginX + col1W / 2, sigTopY + 7.5, { align: 'center' });

  const preparedRole = (spo.preparedBy.title?.trim() || `KANIT ${spo.unit}`).toUpperCase();
  const approvedRole = (spo.approvedBy.title?.trim() || 'KADEPT / KADIV').toUpperCase();
  const directorRole = (spo.establishedBy.title?.trim() || 'DIREKTUR').toUpperCase();

  const roleCells = [
    { heading: 'DISIAPKAN OLEH:', role: preparedRole, cx: xCol2 + col2W / 2, maxW: col2W - 3.5 },
    { heading: 'DISETUJUI OLEH:', role: approvedRole, cx: xCol3 + col3W / 2, maxW: col3W - 3.5 },
    { heading: 'DITETAPKAN OLEH:', role: directorRole, cx: xCol4 + col4W / 2, maxW: col4W - 3.5 },
  ];
  roleCells.forEach((cell) => {
    pdf.setFont('times', 'bold');
    pdf.setFontSize(8.8);
    pdf.text(cell.heading, cell.cx, sigTopY + 4.3, { align: 'center' });
    const fitted = fitLinesInBox(cell.role, cell.maxW, 'normal', [8.0, 7.2, 6.5], 2);
    pdf.setFont('times', 'normal');
    pdf.setFontSize(fitted.fontSize);
    const step = fitted.fontSize * 0.42;
    const baseY = fitted.lines.length > 1 ? sigTopY + 8.0 : sigTopY + 9.4;
    fitted.lines.forEach((ln, idx) => {
      pdf.text(ln, cell.cx, baseY + idx * step, { align: 'center' });
    });
  });

  // Row 2: NAMA DAN TANDA TANGAN + 3 signer names at bottom of wet-ink box
  const sigNameRowY = sigTopY + sigRow1H;
  pdf.setFont('times', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('NAMA DAN', marginX + col1W / 2, sigNameRowY + 10.5, { align: 'center' });
  pdf.text('TANDA TANGAN', marginX + col1W / 2, sigNameRowY + 15, { align: 'center' });

  const signers = [
    { name: spo.preparedBy.name || '......................', cx: xCol2 + col2W / 2, maxW: col2W - 3.5 },
    { name: spo.approvedBy.name || '......................', cx: xCol3 + col3W / 2, maxW: col3W - 3.5 },
    {
      name: spo.establishedBy.name || 'dr. Deasy Sugesty, MARS',
      cx: xCol4 + col4W / 2,
      maxW: col4W - 3.5,
    },
  ];
  signers.forEach((s) => {
    const fitted = fitLinesInBox(s.name, s.maxW, 'normal', [8.8, 7.8, 7.0], 2);
    pdf.setFont('times', 'normal');
    pdf.setFontSize(fitted.fontSize);
    const step = fitted.fontSize * 0.43;
    const startY = fitted.lines.length > 1 ? sigNameRowY + 17.8 : sigNameRowY + 21.2;
    fitted.lines.forEach((ln, idx) => {
      pdf.text(ln, s.cx, startY + idx * step, { align: 'center' });
    });
  });

  // Row 3: TANGGAL TERBIT | TANGGAL EFEKTIF
  const dateRowY = sigTopY + sigRow1H + sigRow2H;
  pdf.setFont('times', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('TANGGAL TERBIT:', marginX + 2.5, dateRowY + 4.6);
  pdf.setFont('times', 'normal');
  pdf.text(formatSlashDate(spo.issueDate), marginX + 2.5, dateRowY + 9.2);

  pdf.setFont('times', 'bold');
  pdf.text('TANGGAL EFEKTIF:', xCol3 + 2.5, dateRowY + 4.6);
  pdf.setFont('times', 'normal');
  pdf.text(formatSlashDate(spo.effectiveDate), xCol3 + 2.5, dateRowY + 9.2);

  // --- BODY CONTENT WITH OUTER RECTANGULAR FRAME PER PAGE ---
  const bodyBottomLimit = pageHeight - 16;
  const pageFrameStartY: Record<number, number> = {
    1: sigTopY + sigTotalH + 4,
  };

  let cursorY = pageFrameStartY[1] + 6.5;
  const textLeftX = marginX + 4.5;
  const textMaxW = contentWidth - 9;
  const lineH = 5.65; // Times New Roman 12pt * 1.15 spacing (≈ 4.23mm * 1.33 baseline)

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > bodyBottomLimit - 4) {
      pdf.addPage();
      const currentPage = pdf.getNumberOfPages();
      pageFrameStartY[currentPage] = headerBottomY + 4;
      cursorY = pageFrameStartY[currentPage] + 6.5;
    }
  };

  const renderSection = (heading: string, content: string) => {
    ensureSpace(15);
    pdf.setFont('times', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(0, 0, 0);
    pdf.text(heading, textLeftX, cursorY);
    cursorY += 5.8;

    pdf.setFont('times', 'normal');
    pdf.setFontSize(12);
    const rawLines = (content.trim() || '-').split(/\r?\n/);
    for (const rawLine of rawLines) {
      if (!rawLine.trim()) {
        cursorY += 2.6;
        continue;
      }
      const parsed = parseIndentedLine(rawLine);
      const indentMm = Math.min(36, parsed.indentLevel * 6);
      const lineX = textLeftX + indentMm;
      const availW = Math.max(40, textMaxW - indentMm);
      const displayLine = parsed.marker
        ? `${parsed.marker} ${parsed.content}`.trim()
        : parsed.content.trim();
      const safeParagraph = safeBreakLongTokens(displayLine, availW);
      const wrapped: string[] = pdf.splitTextToSize(safeParagraph, availW);
      wrapped.forEach((line, lineIdx) => {
        ensureSpace(lineH + 1);
        const isLastLineOfParagraph = lineIdx === wrapped.length - 1;
        const hasMultipleWords = line.trim().includes(' ');
        if (!isLastLineOfParagraph && hasMultipleWords) {
          pdf.text(line, lineX, cursorY, {
            align: 'justify',
            maxWidth: availW,
          });
        } else {
          pdf.text(line, lineX, cursorY);
        }
        cursorY += lineH;
      });
    }
    cursorY += 3.2;
  };

  renderSection('DEFINISI :', spo.definition);
  renderSection('TUJUAN :', spo.purpose);
  renderSection('KEBIJAKAN :', spo.policy);
  renderSection('PROSEDUR :', spo.procedure);
  renderSection('UNIT TERKAIT :', spo.relatedUnits);
  renderSection('REFERENSI :', spo.references.trim() || 'Nil');
  renderSection('DOKUMEN TERKAIT :', spo.relatedDocuments.trim() || 'Nil');

  // Revision History Table inside body frame
  ensureSpace(30);
  pdf.setFont('times', 'normal');
  pdf.setFontSize(12);
  pdf.text('Riwayat Perubahan :', textLeftX, cursorY);
  cursorY += 3.5;

  const revRows =
    spo.revisionHistory.length > 0
      ? spo.revisionHistory
      : [
          {
            id: 'rev-0',
            docNumber: spo.docNumber || 'Menunggu Penomoran QR',
            revisionNumber: spo.revisionNumber || '00',
            changeSummary: 'Nil',
          },
        ];

  autoTable(pdf, {
    startY: cursorY,
    margin: {
      left: marginX + 5.5,
      right: marginX + 5.5,
      top: headerBottomY + 8,
      bottom: 20,
    },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
    theme: 'grid',
    styles: {
      font: 'times',
      fontSize: 11,
      cellPadding: 2.8,
      lineColor: [0, 0, 0],
      lineWidth: 0.28,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 50, halign: 'left' },
      2: { cellWidth: 26, halign: 'center' },
      3: { cellWidth: contentWidth - 11 - 90, halign: 'left' },
    },
    head: [['No', 'Nomor Dokumen', 'Nomor Revisi', 'Isi Perubahan']],
    body: revRows.map((row, idx) => [
      String(idx + 1),
      row.docNumber || spo.docNumber || '-',
      row.revisionNumber || '00',
      row.changeSummary || 'Nil',
    ]),
    didDrawPage: (data) => {
      if (!pageFrameStartY[data.pageNumber]) {
        pageFrameStartY[data.pageNumber] = headerBottomY + 4;
      }
    },
  });

  // Stamp repeating header + outer body border frame on EVERY page
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    drawRepeatingHeader(p, totalPages);
    const frameTop = pageFrameStartY[p] ?? headerBottomY + 4;
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.32);
    pdf.rect(marginX, frameTop, contentWidth, bodyBottomLimit - frameTop);
  }

  return pdf.output('datauristring');
}

export function blobToBase64DataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal mengonversi berkas ke Base64.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
    reader.readAsDataURL(blob);
  });
}

export function triggerFileDownloadFromDataUrl(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function sanitizeFileSlug(docNumber: string, title: string): string {
  const base = `${docNumber}_${title}`
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return base || 'SPO_MHKN';
}

import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeightRule,
  HorizontalPositionRelativeFrom,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  SectionType,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  TextWrappingType,
  VerticalAlign,
  VerticalPositionRelativeFrom,
  WidthType,
  type ISectionOptions,
} from 'docx';
import type { DocumentCategory, HospitalUnit, KebijakanDocumentData } from '../types/qr';
import { parseIndentedLine } from './formalListHelper';
import {
  formatIsoDateToSlash,
  resolveKebijakanApprovalDates,
} from './submissionValidation';

const NAVY_BANNER_HEX = '0B2154';
const APPROVAL_NAVY_HEX = '1C3B6E';
const MHKN_BLUE_HEX = '0065A4';
const FOOTER_BADGE_RED_HEX = 'B83B3B';
const BORDER_HEX = '000000';
const MUTED_HEX = '475569';
const FONT_FAMILY = 'Times New Roman';

const DEFAULT_DIRECTOR_NAME = 'dr. Deasy Sugesty, MARS';
const DEFAULT_DIRECTOR_TITLE = 'Direktur Mayapada Hospital Kuningan';

export interface OfficialTemplateMeta {
  category: DocumentCategory;
  subcategory?: string;
  unit?: HospitalUnit | string;
  title?: string;
  docNumber?: string;
  programPicName?: string;
  kebijakanData?: KebijakanDocumentData;
  /** Optional asset overrides (used in Node verification tests where window.fetch is unavailable) */
  assetOverrides?: {
    logoBytes?: Uint8Array | null;
    healthcareLogoBytes?: Uint8Array | null;
    coverBgBytes?: Uint8Array | null;
  };
}

export interface OfficialPdfReferenceInfo {
  label: string;
  pdfUrl: string | null;
  fileName: string;
  hasOfficialPdfAttachment: boolean;
}

export function getOfficialPdfReferenceInfo(
  category: DocumentCategory,
  subcategory?: string
): OfficialPdfReferenceInfo {
  if (category === 'Kebijakan') {
    return {
      label: 'Template Kebijakan Resmi MHKN',
      pdfUrl: '/assets/aistudio/CONTOH_TEMPLATE_KEBIJAKAN_BESAR_c5cf4165.pdf',
      fileName: 'Template_Resmi_Kebijakan_MHKN.docx',
      hasOfficialPdfAttachment: true,
    };
  }
  if (category === 'Panduan') {
    return {
      label: 'Template Panduan Resmi MHKN',
      pdfUrl: '/assets/aistudio/FIX_Template_Panduan_5c2de61d.pdf',
      fileName: 'Template_Resmi_Panduan_MHKN.docx',
      hasOfficialPdfAttachment: true,
    };
  }
  if (category === 'Pedoman') {
    if (subcategory === 'Pedoman Pengorganisasian') {
      return {
        label: 'Template Pedoman Pengorganisasian Resmi MHKN',
        pdfUrl: '/assets/aistudio/FIX_Template_Pedoman_Pengorganisasian_9c1245fe.pdf',
        fileName: 'Template_Resmi_Pedoman_Pengorganisasian_MHKN.docx',
        hasOfficialPdfAttachment: true,
      };
    }
    if (subcategory === 'Pedoman Kerja') {
      return {
        label: 'Template Pedoman Kerja Resmi MHKN',
        pdfUrl: '/assets/aistudio/FIX_Template_Pedoman_Kerja_14954462.pdf',
        fileName: 'Template_Resmi_Pedoman_Kerja_MHKN.docx',
        hasOfficialPdfAttachment: true,
      };
    }
    return {
      label: 'Template Pedoman Pelayanan Resmi MHKN',
      pdfUrl: '/assets/aistudio/FIX_Template_Pedoman_Pelayanan_4b1e1e1b.pdf',
      fileName: 'Template_Resmi_Pedoman_Pelayanan_MHKN.docx',
      hasOfficialPdfAttachment: true,
    };
  }
  if (category === 'Program Kerja') {
    return {
      label: 'Template Program Kerja Resmi MHKN',
      pdfUrl: '/assets/aistudio/FIX_Template_Program_Kerja_cb0a9d03.pdf',
      fileName: 'Template_Resmi_Program_Kerja_MHKN.docx',
      hasOfficialPdfAttachment: true,
    };
  }
  if (category === 'SK') {
    return {
      label: 'Template SK Tim Resmi MHKN',
      pdfUrl: '/assets/aistudio/FIX_TEMPLATE_SK_TIM_-_Copy_089e7f02.pdf',
      fileName: 'Template_Resmi_SK_Tim_MHKN.docx',
      hasOfficialPdfAttachment: true,
    };
  }
  return {
    label: 'Template Laporan Kerja Evaluasi Standar MHKN',
    pdfUrl: null,
    fileName: 'Template_Standar_Laporan_Evaluasi_MHKN.docx',
    hasOfficialPdfAttachment: false,
  };
}

let cachedLogoBytes: Uint8Array | null | undefined;
let cachedHealthcareLogoBytes: Uint8Array | null | undefined;
let cachedCoverBgBytes: Uint8Array | null | undefined;

async function fetchBinaryAsset(urls: string[]): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return null;
  }
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 100) {
        return new Uint8Array(buf);
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function fetchMhknLogoBytes(): Promise<Uint8Array | null> {
  if (cachedLogoBytes !== undefined) return cachedLogoBytes;
  cachedLogoBytes = await fetchBinaryAsset([
    '/assets/aistudio/LOGO_684a4f40_684a4f40.png',
    '/assets/mayapada-logo.png',
  ]);
  return cachedLogoBytes;
}

async function fetchHealthcareLogoBytes(): Promise<Uint8Array | null> {
  if (cachedHealthcareLogoBytes !== undefined) return cachedHealthcareLogoBytes;
  cachedHealthcareLogoBytes = await fetchBinaryAsset([
    '/assets/aistudio/LOGO_684a4f40_684a4f40.png',
    '/assets/mayapada-logo.png',
  ]);
  return cachedHealthcareLogoBytes;
}

async function fetchCoverBgBytes(): Promise<Uint8Array | null> {
  if (cachedCoverBgBytes !== undefined) return cachedCoverBgBytes;
  cachedCoverBgBytes = await fetchBinaryAsset([
    '/assets/templates/mhkn-cover-bg.jpg',
  ]);
  return cachedCoverBgBytes;
}

const SOLID_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
  left: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
  right: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
};

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

const CELL_MARGINS_KEBIJAKAN = {
  top: 70,
  bottom: 70,
  left: 110,
  right: 110,
};

function pText(
  text: string,
  opts?: {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    size?: number;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spaceBefore?: number;
    spaceAfter?: number;
    leftIndent?: number;
    line?: number;
  }
): Paragraph {
  return new Paragraph({
    alignment: opts?.align ?? AlignmentType.LEFT,
    spacing: {
      before: opts?.spaceBefore ?? 0,
      after: opts?.spaceAfter ?? 100,
      line: opts?.line ?? 276, // 1.15 line spacing
    },
    indent: opts?.leftIndent ? { left: opts.leftIndent } : undefined,
    children: [
      new TextRun({
        text,
        font: FONT_FAMILY,
        size: opts?.size ?? 24, // 12pt
        bold: opts?.bold ?? false,
        italics: opts?.italic ?? false,
        underline: opts?.underline ? {} : undefined,
        color: opts?.color ?? '000000',
      }),
    ],
  });
}

function makeLogoParagraph(
  logoBytes: Uint8Array | null,
  align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT,
  width = 155,
  height = 46,
  imgType: 'png' | 'jpg' = 'png'
): Paragraph {
  if (logoBytes && logoBytes.byteLength > 100) {
    return new Paragraph({
      alignment: align,
      spacing: { before: 0, after: 80 },
      children: [
        new ImageRun({
          data: logoBytes,
          type: imgType,
          transformation: { width, height },
        }),
      ],
    });
  }
  return new Paragraph({
    alignment: align,
    spacing: { before: 0, after: 80 },
    children: [
      new TextRun({
        text: 'mayapada hospital',
        font: 'Arial',
        bold: true,
        size: 28,
        color: MHKN_BLUE_HEX,
      }),
      new TextRun({
        text: ' — Experience Better Care',
        font: 'Arial',
        italics: true,
        size: 18,
        color: '00A63E',
      }),
    ],
  });
}

function makeMhknHeader(logoBytes: Uint8Array | null): Header {
  return new Header({
    children: [makeLogoParagraph(logoBytes, AlignmentType.LEFT, 150, 44, 'png')],
  });
}

/**
 * Footer matching attached Panduan, Pedoman Pelayanan, Pedoman Pengorganisasian,
 * Pedoman Kerja, and Program Kerja PDFs: right-aligned document code + red square page badge.
 */
function makeMhknBadgedFooter(footerLabel: string): Footer {
  return new Footer({
    children: [
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: [8400, 672],
        borders: {
          ...NO_BORDERS,
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        },
        rows: [
          new TableRow({
            height: { value: 420, rule: HeightRule.ATLEAST },
            children: [
              new TableCell({
                width: { size: 8400, type: WidthType.DXA },
                borders: NO_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: { right: 140 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.RIGHT,
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        text: footerLabel,
                        font: FONT_FAMILY,
                        size: 20, // 10pt
                        color: '000000',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 672, type: WidthType.DXA },
                borders: NO_BORDERS,
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: FOOTER_BADGE_RED_HEX },
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 0, after: 0 },
                    children: [
                      new TextRun({
                        children: [PageNumber.CURRENT],
                        font: FONT_FAMILY,
                        size: 20,
                        bold: true,
                        color: 'FFFFFF',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function makeSimpleFooter(footerLabel: string): Footer {
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          new TextRun({
            text: `${footerLabel}  |  Halaman `,
            font: FONT_FAMILY,
            size: 18,
            color: MUTED_HEX,
          }),
          new TextRun({
            children: [PageNumber.CURRENT],
            font: FONT_FAMILY,
            size: 18,
            color: MUTED_HEX,
          }),
        ],
      }),
    ],
  });
}

/**
 * Builds the dedicated Page 1 Cover Section matching the attached MHKN cover PDFs
 * (Panduan, Pedoman Pelayanan, Pedoman Pengorganisasian, Pedoman Kerja, Program Kerja, Laporan Evaluasi):
 * - Full-bleed A4 MHKN building cover photo with white logo box top-left & semi-transparent white trapezoid banner bottom
 * - Bold Times New Roman uppercase title lines centered inside the bottom banner
 * - Zero header/footer on Page 1; body starts on Page 2 with page numbering starting at 1.
 */
function buildCoverSection(params: {
  coverBgBytes: Uint8Array | null;
  logoBytes: Uint8Array | null;
  docTitleLine: string;
  unitLine: string;
}): ISectionOptions {
  const year = new Date().getFullYear();
  const children: Paragraph[] = [];

  if (params.coverBgBytes && params.coverBgBytes.byteLength > 1000) {
    // Full-bleed A4 cover background behind text (exact 1:1 with attached MHKN templates)
    children.push(
      new Paragraph({
        spacing: { before: 0, after: 0, line: 240 },
        children: [
          new ImageRun({
            data: params.coverBgBytes,
            type: 'jpg',
            transformation: { width: 794, height: 1123 }, // Exact A4 210mm x 297mm at 96 DPI
            floating: {
              horizontalPosition: {
                relative: HorizontalPositionRelativeFrom.PAGE,
                offset: 0,
              },
              verticalPosition: {
                relative: VerticalPositionRelativeFrom.PAGE,
                offset: 0,
              },
              behindDocument: true,
              wrap: { type: TextWrappingType.NONE },
            },
          }),
        ],
      })
    );
    // Position title block accurately inside the bottom white trapezoid banner (~83% down A4 page)
    children.push(
      new Paragraph({
        spacing: { before: 12950, after: 40, line: 276 },
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: params.docTitleLine.toUpperCase(),
            font: FONT_FAMILY,
            size: 28, // 14pt bold
            bold: true,
            color: '000000',
          }),
        ],
      })
    );
  } else {
    // Clean fallback if cover image cannot be loaded in offline test context
    children.push(
      makeLogoParagraph(params.logoBytes, AlignmentType.LEFT, 185, 54, 'png'),
      pText('', { spaceBefore: 3600, spaceAfter: 100 }),
      pText(params.docTitleLine.toUpperCase(), {
        bold: true,
        size: 30,
        color: NAVY_BANNER_HEX,
        align: AlignmentType.CENTER,
        spaceAfter: 100,
      })
    );
  }

  children.push(
    pText(params.unitLine.toUpperCase(), {
      bold: true,
      size: 28,
      color: '000000',
      align: AlignmentType.CENTER,
      spaceAfter: 40,
    }),
    pText('MAYAPADA HOSPITAL KUNINGAN', {
      bold: true,
      size: 28,
      color: '000000',
      align: AlignmentType.CENTER,
      spaceAfter: 40,
    }),
    pText(`TAHUN ${year}`, {
      bold: true,
      size: 28,
      color: '000000',
      align: AlignmentType.CENTER,
      spaceAfter: 0,
    })
  );

  return {
    properties: {
      titlePage: true,
      page: {
        size: { width: 11906, height: 16838 }, // A4
        margin: { top: 400, right: 900, bottom: 400, left: 900 },
      },
    },
    headers: {
      first: new Header({ children: [new Paragraph({ children: [] })] }),
      default: new Header({ children: [new Paragraph({ children: [] })] }),
    },
    footers: {
      first: new Footer({ children: [new Paragraph({ children: [] })] }),
      default: new Footer({ children: [new Paragraph({ children: [] })] }),
    },
    children,
  };
}

/**
 * Standard MHKN SK Direktur page matching attached Panduan, Pedoman Pelayanan,
 * Pedoman Pengorganisasian, Pedoman Kerja, and SK Tim PDFs verbatim (points 6-8 + dr. Deasy Sugesty, MARS).
 */
function buildSkDirekturBlocks(params: {
  titlePlaceholder: string;
  tentangPrefix: string;
  kesatuText: string;
  docNumber?: string;
}): Paragraph[] {
  const numText = params.docNumber?.trim() || 'XXX/SK-DIR/MHKN/MM/YYYY';
  return [
    pText('KEPUTUSAN DIREKTUR', { bold: true, align: AlignmentType.CENTER, spaceAfter: 40 }),
    pText('MAYAPADA HOSPITAL KUNINGAN', { bold: true, align: AlignmentType.CENTER, spaceAfter: 40 }),
    pText(`NOMOR: ${numText}`, { bold: true, align: AlignmentType.CENTER, spaceAfter: 200 }),
    pText('TENTANG', { bold: true, align: AlignmentType.CENTER, spaceAfter: 40 }),
    pText(`${params.tentangPrefix}${params.titlePlaceholder}`, {
      bold: true,
      align: AlignmentType.CENTER,
      spaceAfter: 240,
    }),
    pText('Menimbang :', { spaceAfter: 60 }),
    pText('a. Bahwa ........', { leftIndent: 360, spaceAfter: 40 }),
    pText('b. Bahwa .....', { leftIndent: 360, spaceAfter: 40 }),
    pText('Dan seterusnya...', { spaceAfter: 180 }),
    pText('Mengingat :', { spaceAfter: 60 }),
    pText('1. Undang-undang ...', { leftIndent: 360, spaceAfter: 40 }),
    pText('2. Peraturan ...', { leftIndent: 360, spaceAfter: 40 }),
    pText('3. Keputusan Menteri ...', { leftIndent: 360, spaceAfter: 40 }),
    pText('4. Anggaran Dasar ...', { leftIndent: 360, spaceAfter: 40 }),
    pText('5. Peraturan ...', { leftIndent: 360, spaceAfter: 40 }),
    pText(
      '6. Keputusan Menteri Hukum dan Hak Asasi Manusia Republik Indonesia Nomor AHU-2436801.AH.01.01.TAHUN 2015, Tentang Pengesahan Badan Hukum Perseroan Terbatas PT. Sejahtera Inti Sentosa;',
      { leftIndent: 360, align: AlignmentType.JUSTIFIED, spaceAfter: 60 }
    ),
    pText(
      '7. Keputusan Kepala Unit Pengelolaan Modal dan Pelayanan Terpadu Satu Pintu Kota Administrasi Jakarta Selatan Nomor 81200142408310003 tentang Ijin Operasional Rumah Sakit Umum Mayapada Hospital Kuningan;',
      { leftIndent: 360, align: AlignmentType.JUSTIFIED, spaceAfter: 60 }
    ),
    pText(
      '8. Keputusan Direksi PT. SejahteraRaya AnugrahJaya Tbk No.019/CORP/HC/I/2023 tentang Pengangkatan Sebagai Direktur Mayapada Hospital Kuningan.',
      { leftIndent: 360, align: AlignmentType.JUSTIFIED, spaceAfter: 200 }
    ),
    pText('MEMUTUSKAN', { bold: true, align: AlignmentType.CENTER, spaceAfter: 120 }),
    pText('Menetapkan :', { spaceAfter: 60 }),
    pText(`KESATU   : ${params.kesatuText}`, { align: AlignmentType.JUSTIFIED, spaceAfter: 60 }),
    pText('KEDUA    : ....', { spaceAfter: 60 }),
    pText('KETIGA   : ...', { spaceAfter: 240 }),
    pText('Ditetapkan di : Jakarta Selatan', { spaceAfter: 40 }),
    pText('Pada tanggal  : ', { spaceAfter: 560 }),
    pText(DEFAULT_DIRECTOR_NAME, { bold: true, underline: true, spaceAfter: 40 }),
    pText(DEFAULT_DIRECTOR_TITLE, { bold: true, spaceAfter: 100 }),
  ];
}

function formatKebijakanDate(isoOrText?: string): string {
  const raw = (isoOrText ?? '').trim();
  if (!raw) return '—';
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return raw;
}

function splitParagraphLines(text: string | undefined, fallback: string, leftIndent = 0): Paragraph[] {
  const raw = text ?? '';
  if (!raw.trim()) {
    return [
      pText(fallback, {
        align: AlignmentType.JUSTIFIED,
        leftIndent: leftIndent || undefined,
        spaceAfter: 140,
      }),
    ];
  }
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return lines.map((rawLine, idx) => {
    const parsed = parseIndentedLine(rawLine);
    const displayLine = parsed.marker
      ? `${parsed.marker} ${parsed.content}`.trim()
      : parsed.content.trim();
    const totalIndent = leftIndent + parsed.indentLevel * 360;
    return pText(displayLine, {
      align: AlignmentType.JUSTIFIED,
      leftIndent: totalIndent || undefined,
      spaceAfter: idx === lines.length - 1 ? 160 : 60,
    });
  });
}

/**
 * Builds the Kebijakan .docx document matching CONTOH_TEMPLATE_KEBIJAKAN_BESAR_c5cf4165.pdf 1:1
 * using the exact official Mayapada Hospital Kuningan logo (1122x329 PNG, zero distortion),
 * A4 paper with 2.5 cm margins, Times New Roman, and WITHOUT the Kode Divisi table.
 */
function buildKebijakanDoc(
  meta: OfficialTemplateMeta,
  healthcareLogoBytes: Uint8Array | null
): Document {
  const kb = meta.kebijakanData;
  const resolvedTitle = kb?.title?.trim() || meta.title?.trim() || '';
  const bannerTitle = resolvedTitle
    ? resolvedTitle.toUpperCase()
    : 'KEBIJAKAN ... (isi judul dengan kebijakan terkait apa)';
  const docTitleDisplay = resolvedTitle || '[Judul Kebijakan belum diisi]';
  const docNo = kb?.docNumber?.trim() || meta.docNumber?.trim() || 'Diisi oleh QRM';

  const level = kb?.level ?? 'System';
  const kbCat = kb?.kebijakanCategory ?? 'Manajemen';
  const reviewCycle = kb?.reviewCycle ?? '3 Tahun';
  const issueDateText = kb ? formatKebijakanDate(kb.issueDate) : '01/02/2024';
  const effectiveDateText = kb ? formatKebijakanDate(kb.effectiveDate) : '01/03/2024';
  const lastReviewDateText = kb
    ? kb.lastReviewDate?.trim() && kb.lastReviewDate.trim() !== '-'
      ? formatKebijakanDate(kb.lastReviewDate)
      : '[Belum diisi]'
    : '01/02/2024';
  const replacesTitleText = kb ? kb.replacesTitle?.trim() || '[Belum diisi]' : '[Diisi jika menggantikan dokumen sebelumnya]';
  const rawReplacesDate = kb?.replacesDate?.trim() || kb?.replacesEffectiveDate?.trim() || '';
  const replacesDateText = kb
    ? rawReplacesDate
      ? formatKebijakanDate(rawReplacesDate)
      : '[Belum diisi]'
    : '01/02/2024';

  // A4 width 11906 twips - 2 * 1417 twips (2.5cm margins) = 9072 twips content width
  const CONTENT_W = 9072;

  // Top dark-navy banner box
  const titleBannerTable = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [CONTENT_W],
    rows: [
      new TableRow({
        cantSplit: true,
        height: { value: 760, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({
            width: { size: CONTENT_W, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY_BANNER_HEX },
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 100, bottom: 100, left: 140, right: 140 },
            children: [
              pText(bannerTitle, {
                bold: true,
                size: 30, // 15pt
                color: 'FFFFFF',
                align: AlignmentType.CENTER,
                spaceBefore: 20,
                spaceAfter: 20,
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Exact 4-column Header Metadata Table (31% / 20% / 21% / 28% = 9072 twips)
  const H_COL = [2812, 1814, 1905, 2541];
  const headerMetaTable = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: H_COL,
    rows: [
      new TableRow({
        cantSplit: true,
        height: { value: 1120, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({
            width: { size: H_COL[0], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              // Official PNG logo 1122x329 (aspect ratio 3.4103:1) -> 150x44px exact ratio
              makeLogoParagraph(healthcareLogoBytes, AlignmentType.CENTER, 150, 44, 'png'),
            ],
          }),
          new TableCell({
            width: { size: H_COL[1] + H_COL[2], type: WidthType.DXA },
            columnSpan: 2,
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              pText('JUDUL :', { bold: true, size: 20, spaceAfter: 80 }),
              pText(docTitleDisplay, { size: 20, align: AlignmentType.CENTER, spaceAfter: 40 }),
            ],
          }),
          new TableCell({
            width: { size: H_COL[3], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              pText('No:', { bold: true, size: 20, spaceAfter: 40 }),
              pText(docNo, { size: 20, spaceAfter: 40 }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        height: { value: 1520, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({
            width: { size: H_COL[0], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              pText('KEBIJAKAN', {
                bold: true,
                size: 28,
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            width: { size: H_COL[1], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              pText('TINGKAT :', { bold: true, size: 20, spaceAfter: 30 }),
              pText(`${level === 'System' ? '☑' : '☐'} System`, { size: 20, spaceAfter: 20 }),
              pText(`${level === 'Organization' ? '☑' : '☐'} Organization`, { size: 20, spaceAfter: 20 }),
              pText(`${level === 'Division' ? '☑' : '☐'} Division`, { size: 20, spaceAfter: 20 }),
              pText(`${level === 'Department' ? '☑' : '☐'} Departement`, { size: 20, spaceAfter: 0 }),
            ],
          }),
          new TableCell({
            width: { size: H_COL[2], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              pText('KATEGORI:', { bold: true, size: 20, spaceAfter: 30 }),
              pText(`${kbCat === 'Clinical' ? '☑' : '☐'} Clinical`, { size: 20, spaceAfter: 20 }),
              pText(`${kbCat === 'Manajemen' ? '☑' : '☐'} Manajemen`, { size: 20, spaceAfter: 20 }),
              pText(`${kbCat === 'Regulatory' ? '☑' : '☐'} Regulatory`, { size: 20, spaceAfter: 0 }),
            ],
          }),
          new TableCell({
            width: { size: H_COL[3], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              pText('TANGGAL TERBIT:', { bold: true, size: 20, spaceAfter: 20 }),
              pText(issueDateText, { size: 20, spaceAfter: 120 }),
              pText('TANGGAL EFEKTIF:', { bold: true, size: 20, spaceAfter: 20 }),
              pText(effectiveDateText, { size: 20, spaceAfter: 0 }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        height: { value: 960, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({
            width: { size: H_COL[0] + H_COL[1], type: WidthType.DXA },
            columnSpan: 2,
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 40, line: 276 },
                children: [
                  new TextRun({ text: 'SIKLUS REVIEW   ', font: FONT_FAMILY, size: 20, bold: true }),
                  new TextRun({
                    text: `${reviewCycle === '1 Tahun' ? '☑' : '☐'} 1 Tahun    ${reviewCycle === '3 Tahun' ? '☑' : '☐'} 3 Tahun`,
                    font: FONT_FAMILY,
                    size: 20,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 0, line: 276 },
                children: [
                  new TextRun({
                    text: 'TANGGAL REVIEW TERAKHIR: ',
                    font: FONT_FAMILY,
                    size: 20,
                    bold: true,
                  }),
                  new TextRun({ text: lastReviewDateText, font: FONT_FAMILY, size: 20 }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: H_COL[2] + H_COL[3], type: WidthType.DXA },
            columnSpan: 2,
            borders: SOLID_BORDERS,
            verticalAlign: VerticalAlign.TOP,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 140, line: 276 },
                children: [
                  new TextRun({
                    text: 'MENGGANTIKAN JUDUL: ',
                    font: FONT_FAMILY,
                    size: 20,
                    bold: true,
                  }),
                  new TextRun({ text: replacesTitleText, font: FONT_FAMILY, size: 20 }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 0, line: 276 },
                children: [
                  new TextRun({
                    text: 'TANGGAL EFEKTIF: ',
                    font: FONT_FAMILY,
                    size: 20,
                    bold: true,
                  }),
                  new TextRun({ text: replacesDateText, font: FONT_FAMILY, size: 20 }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Exact 4-column Riwayat Perubahan Table (9072 twips total)
  const R_COL = [816, 1905, 1452, 4899];
  const revRowsData = kb?.revisionHistory && kb.revisionHistory.length > 0 ? kb.revisionHistory : null;
  const riwayatBodyRows: TableRow[] = revRowsData
    ? [
        ...revRowsData.map(
          (row, idx) =>
            new TableRow({
              cantSplit: true,
              height: { value: 460, rule: HeightRule.ATLEAST },
              children: [
                new TableCell({
                  width: { size: R_COL[0], type: WidthType.DXA },
                  borders: SOLID_BORDERS,
                  verticalAlign: VerticalAlign.TOP,
                  margins: CELL_MARGINS_KEBIJAKAN,
                  children: [pText(String(idx + 1), { size: 20, align: AlignmentType.CENTER, spaceAfter: 0 })],
                }),
                new TableCell({
                  width: { size: R_COL[1], type: WidthType.DXA },
                  borders: SOLID_BORDERS,
                  verticalAlign: VerticalAlign.TOP,
                  margins: CELL_MARGINS_KEBIJAKAN,
                  children: [
                    pText(row.docNumber.trim() || docNo, {
                      size: 20,
                      align: AlignmentType.CENTER,
                      spaceAfter: 0,
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: R_COL[2], type: WidthType.DXA },
                  borders: SOLID_BORDERS,
                  verticalAlign: VerticalAlign.TOP,
                  margins: CELL_MARGINS_KEBIJAKAN,
                  children: [
                    pText(row.revisionNumber.trim() || '00', {
                      size: 20,
                      align: AlignmentType.CENTER,
                      spaceAfter: 0,
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: R_COL[3], type: WidthType.DXA },
                  borders: SOLID_BORDERS,
                  verticalAlign: VerticalAlign.TOP,
                  margins: CELL_MARGINS_KEBIJAKAN,
                  children: [pText(row.changeSummary.trim() || '—', { size: 20, spaceAfter: 0 })],
                }),
              ],
            })
        ),
        ...Array.from({ length: Math.max(0, 7 - revRowsData.length) }).map(
          () =>
            new TableRow({
              cantSplit: true,
              height: { value: 420, rule: HeightRule.ATLEAST },
              children: R_COL.map(
                (w) =>
                  new TableCell({
                    width: { size: w, type: WidthType.DXA },
                    borders: SOLID_BORDERS,
                    margins: CELL_MARGINS_KEBIJAKAN,
                    children: [pText(' ', { size: 20, spaceAfter: 0 })],
                  })
              ),
            })
        ),
      ]
    : [
        new TableRow({
          cantSplit: true,
          height: { value: 1180, rule: HeightRule.ATLEAST },
          children: [
            new TableCell({
              width: { size: R_COL[0], type: WidthType.DXA },
              borders: SOLID_BORDERS,
              verticalAlign: VerticalAlign.TOP,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: [pText('1', { size: 20, align: AlignmentType.CENTER, spaceAfter: 0 })],
            }),
            new TableCell({
              width: { size: R_COL[1], type: WidthType.DXA },
              borders: SOLID_BORDERS,
              verticalAlign: VerticalAlign.TOP,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: [
                pText(docNo, {
                  size: 20,
                  align: AlignmentType.CENTER,
                  spaceAfter: 0,
                }),
              ],
            }),
            new TableCell({
              width: { size: R_COL[2], type: WidthType.DXA },
              borders: SOLID_BORDERS,
              verticalAlign: VerticalAlign.TOP,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: [pText(kb?.revisionNumber || '00', { size: 20, align: AlignmentType.CENTER, spaceAfter: 0 })],
            }),
            new TableCell({
              width: { size: R_COL[3], type: WidthType.DXA },
              borders: SOLID_BORDERS,
              verticalAlign: VerticalAlign.TOP,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: kb
                ? [pText('Diisi oleh Admin QR pada tahap Review QR.', { size: 20, italic: true, color: MUTED_HEX, spaceAfter: 0 })]
                : [
                    pText(
                      '•  Jika ada kebijakan baru dibuat, maka diisi dengan → Pembuatan kebijakan terbaru',
                      { size: 20, spaceAfter: 80 }
                    ),
                    pText(
                      '•  Jika kebijakan revisi, maka diisi dengan → Isi kolom dengan perubahan yang dilakukan, pointnya apa saja',
                      { size: 20, spaceAfter: 0 }
                    ),
                  ],
            }),
          ],
        }),
        ...Array.from({ length: 6 }).map(
          () =>
            new TableRow({
              cantSplit: true,
              height: { value: 420, rule: HeightRule.ATLEAST },
              children: R_COL.map(
                (w) =>
                  new TableCell({
                    width: { size: w, type: WidthType.DXA },
                    borders: SOLID_BORDERS,
                    margins: CELL_MARGINS_KEBIJAKAN,
                    children: [pText(' ', { size: 20, spaceAfter: 0 })],
                  })
              ),
            })
        ),
      ];

  const riwayatTable = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: R_COL,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        height: { value: 520, rule: HeightRule.ATLEAST },
        children: [
          { label: 'No.', w: R_COL[0] },
          { label: 'Nomor Dokumen', w: R_COL[1] },
          { label: 'Nomor Revisi', w: R_COL[2] },
          { label: 'Isi Perubahan', w: R_COL[3] },
        ].map(
          (col) =>
            new TableCell({
              width: { size: col.w, type: WidthType.DXA },
              borders: SOLID_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: [
                pText(col.label, {
                  bold: true,
                  size: 21,
                  align: AlignmentType.CENTER,
                  spaceAfter: 0,
                }),
              ],
            })
        ),
      }),
      ...riwayatBodyRows,
    ],
  });

  // Exact 5-column 5-row APPROVAL Table (9072 twips total)
  const A_COL = [1360, 2359, 2450, 1360, 1543];
  const resolvedApprovalDates = resolveKebijakanApprovalDates(kb);
  const approvalSigners: Array<{ label: string; name: string; title: string; date: string }> = [
    {
      label: 'Prepared by',
      name: kb?.preparedBy.name?.trim() || ' ',
      title: kb?.preparedBy.title?.trim() || ' ',
      date: formatIsoDateToSlash(resolvedApprovalDates.preparedDate) || ' ',
    },
    {
      label: 'Reviewed by',
      name: kb?.reviewedBy.name?.trim() || ' ',
      title: kb?.reviewedBy.title?.trim() || ' ',
      date: formatIsoDateToSlash(resolvedApprovalDates.reviewedDate) || ' ',
    },
    {
      label: 'Approved by',
      name: kb?.approvedBy.name?.trim() || (kb ? DEFAULT_DIRECTOR_NAME : ' '),
      title: kb?.approvedBy.title?.trim() || (kb ? DEFAULT_DIRECTOR_TITLE : ' '),
      date: formatIsoDateToSlash(resolvedApprovalDates.approvedDate) || ' ',
    },
  ];

  const approvalTable = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: A_COL,
    rows: [
      new TableRow({
        cantSplit: true,
        height: { value: 380, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({
            width: { size: A_COL[0], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
            verticalAlign: VerticalAlign.CENTER,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [pText('APPROVAL:', { bold: true, size: 22, color: 'FFFFFF', spaceAfter: 0 })],
          }),
          new TableCell({
            width: { size: A_COL[1], type: WidthType.DXA },
            borders: SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
            children: [pText(' ', { size: 20, spaceAfter: 0 })],
          }),
          new TableCell({
            width: { size: A_COL[2] + A_COL[3] + A_COL[4], type: WidthType.DXA },
            columnSpan: 3,
            borders: SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
            children: [pText(' ', { size: 20, spaceAfter: 0 })],
          }),
        ],
      }),
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        height: { value: 360, rule: HeightRule.ATLEAST },
        children: ['', 'Name', 'Title', 'Signature', 'Date'].map(
          (head, i) =>
            new TableCell({
              width: { size: A_COL[i], type: WidthType.DXA },
              borders: SOLID_BORDERS,
              verticalAlign: VerticalAlign.CENTER,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: [
                pText(head || ' ', {
                  bold: true,
                  size: 21,
                  align: AlignmentType.CENTER,
                  spaceAfter: 0,
                }),
              ],
            })
        ),
      }),
      ...approvalSigners.map(
        (signer) =>
          new TableRow({
            cantSplit: true,
            height: { value: 860, rule: HeightRule.ATLEAST },
            children: [
              new TableCell({
                width: { size: A_COL[0], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [
                  pText(signer.label, { size: 21, align: AlignmentType.CENTER, spaceAfter: 0 }),
                ],
              }),
              new TableCell({
                width: { size: A_COL[1], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(signer.name, { size: 20, align: AlignmentType.CENTER, spaceAfter: 0 })],
              }),
              new TableCell({
                width: { size: A_COL[2], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(signer.title, { size: 20, align: AlignmentType.CENTER, spaceAfter: 0 })],
              }),
              new TableCell({
                width: { size: A_COL[3], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(' ', { size: 20, spaceAfter: 0 })],
              }),
              new TableCell({
                width: { size: A_COL[4], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [
                  pText(signer.date, { size: 20, align: AlignmentType.CENTER, spaceAfter: 0 }),
                ],
              }),
            ],
          })
      ),
    ],
  });

  // Page 2 Daftar Isi borderless table matching official MHKN Kebijakan template (Left title + Right Hal column)
  const TOC_COL = [7872, 1200];
  const tocEntries = [
    { label: '1.  PERNYATAAN KEBIJAKAN', page: '3' },
    { label: '2.  TUJUAN', page: '3' },
    { label: '3.  CAKUPAN', page: '3' },
    { label: '4.  DEFINISI', page: '3' },
    { label: '5.  TANGGUNG JAWAB', page: '3' },
    { label: '6.  PROSEDUR', page: '3' },
    { label: '7.  REFERENSI', page: '3' },
    { label: '8.  LAMPIRAN', page: '3' },
  ];
  const tocTable = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: TOC_COL,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: TOC_COL[0], type: WidthType.DXA },
            borders: NO_BORDERS,
            children: [pText('DAFTAR ISI', { bold: true, size: 26, spaceBefore: 80, spaceAfter: 180 })],
          }),
          new TableCell({
            width: { size: TOC_COL[1], type: WidthType.DXA },
            borders: NO_BORDERS,
            verticalAlign: VerticalAlign.BOTTOM,
            children: [
              pText('Hal', {
                bold: true,
                size: 22,
                align: AlignmentType.RIGHT,
                spaceBefore: 80,
                spaceAfter: 180,
              }),
            ],
          }),
        ],
      }),
      ...tocEntries.map(
        (entry) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: TOC_COL[0], type: WidthType.DXA },
                borders: NO_BORDERS,
                children: [
                  pText(entry.label, { bold: true, size: 22, leftIndent: 180, spaceAfter: 110 }),
                ],
              }),
              new TableCell({
                width: { size: TOC_COL[1], type: WidthType.DXA },
                borders: NO_BORDERS,
                children: [
                  pText(entry.page, {
                    size: 22,
                    align: AlignmentType.RIGHT,
                    spaceAfter: 110,
                  }),
                ],
              }),
            ],
          })
      ),
    ],
  });

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4 210x297mm per official MHKN Kebijakan template
            margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 }, // 2.5cm margins
          },
        },
        children: [
          // Page 1: Title Banner + 4-col Header Metadata Table + 4-col Riwayat Perubahan Table
          titleBannerTable,
          pText('', { spaceBefore: 100, spaceAfter: 100 }),
          headerMetaTable,
          pText('Riwayat Perubahan:', { size: 22, spaceBefore: 240, spaceAfter: 80 }),
          riwayatTable,

          // Page 2: DAFTAR ISI
          new Paragraph({ children: [new PageBreak()] }),
          tocTable,

          // Page 3: Body Content (Sections 1-8, NO Kode Divisi table)
          new Paragraph({ children: [new PageBreak()] }),
          pText('1. PERNYATAAN KEBIJAKAN', { bold: true, spaceBefore: 60, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.policyStatement,
            '[Uraikan pernyataan kebijakan resmi rumah sakit...]'
          ),
          pText('2. TUJUAN', { bold: true, spaceBefore: 100, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.purpose,
            '1. [Uraikan tujuan kebijakan pertama...]',
            240
          ),
          pText('3. CAKUPAN', { bold: true, spaceBefore: 100, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.scope,
            '[Uraikan ruang lingkup dan cakupan kebijakan...]'
          ),
          pText('4. DEFINISI', { bold: true, spaceBefore: 100, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.definition,
            '1. [Uraikan definisi operasional istilah penting...]',
            240
          ),
          pText('5. TANGGUNG JAWAB', { bold: true, spaceBefore: 100, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.responsibilities ?? kb?.responsibility,
            '1. [Uraikan peran dan tanggung jawab masing-masing pihak...]',
            240
          ),
          pText('6. PROSEDUR', { bold: true, spaceBefore: 100, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.procedure,
            '1. [Uraikan poin-poin prosedur pelaksanaan kebijakan...]',
            240
          ),
          pText('7. REFERENSI', { bold: true, spaceBefore: 140, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.references,
            kb ? '—' : '[Daftar referensi regulasi atau pedoman terkait]',
            240
          ),
          pText('8. LAMPIRAN', { bold: true, spaceBefore: 100, spaceAfter: 60 }),
          ...splitParagraphLines(
            kb?.attachments,
            kb ? '—' : '[Daftar lampiran pendukung jika ada]',
            240
          ),

          // Final Page: APPROVAL Table
          new Paragraph({ children: [new PageBreak()] }),
          approvalTable,
        ],
      },
    ],
  });
}

function buildPanduanDoc(
  meta: OfficialTemplateMeta,
  logoBytes: Uint8Array | null,
  coverBgBytes: Uint8Array | null
): Document {
  const unitName = meta.unit || 'NAMA UNIT';
  const titleText = meta.title?.trim() || 'JUDUL PANDUAN';
  return new Document({
    sections: [
      // Page 1: Full-Bleed Official Cover Page (identical to FIX_Template_Panduan)
      buildCoverSection({
        coverBgBytes,
        logoBytes,
        docTitleLine: titleText,
        unitLine: `UNIT ${unitName}`,
      }),
      // Page 2+: SK Direktur + BAB I-V with Header Logo & Red Square Page Badge starting at 1
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 },
            pageNumbers: { start: 1 },
          },
        },
        headers: { default: makeMhknHeader(logoBytes) },
        footers: { default: makeMhknBadgedFooter(`PANDUAN ${String(unitName).toUpperCase()}_00`) },
        children: [
          ...buildSkDirekturBlocks({
            titlePlaceholder: titleText.toUpperCase(),
            tentangPrefix: '',
            kesatuText: `KEPUTUSAN DIREKTUR MAYAPADA HOSPITAL KUNINGAN TENTANG ${titleText.toUpperCase()}...`,
            docNumber: meta.docNumber,
          }),
          new Paragraph({ children: [new PageBreak()] }),
          pText('BAB I DEFINISI', { bold: true, spaceAfter: 100 }),
          pText('[Tuliskan definisi operasional panduan di sini...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 180,
          }),
          pText('BAB II RUANG LINGKUP', { bold: true, spaceAfter: 100 }),
          pText('[Tuliskan ruang lingkup pelaksanaan panduan di sini...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 180,
          }),
          pText('BAB III KEBIJAKAN', { bold: true, spaceAfter: 100 }),
          pText('[Tuliskan kebijakan yang mendasari panduan di sini...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 180,
          }),
          pText('BAB IV TATA LAKSANA', { bold: true, spaceAfter: 100 }),
          pText('[Tuliskan tata laksana rinci langkah demi langkah di sini...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 180,
          }),
          pText('BAB V DOKUMENTASI', { bold: true, spaceAfter: 100 }),
          pText('[Tuliskan formulir, pencatatan, dan dokumentasi pendukung di sini...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
          }),
        ],
      },
    ],
  });
}

function buildPedomanDoc(
  meta: OfficialTemplateMeta,
  logoBytes: Uint8Array | null,
  coverBgBytes: Uint8Array | null
): Document {
  const sub = meta.subcategory || 'Pedoman Pelayanan';
  const unitName = meta.unit || 'NAMA UNIT';
  const titleText = meta.title?.trim() || `JUDUL ${sub.toUpperCase()}`;

  let chapters: Array<{ bab: string; heading: string; subItems?: string[] }> = [];
  let footerCode = `PEDOMAN PELAYANAN ${String(unitName).toUpperCase()}_01`;

  if (sub === 'Pedoman Pengorganisasian') {
    footerCode = `PEDOMAN PENGORGANISASIAN ${String(unitName).toUpperCase()}_00`;
    chapters = [
      { bab: 'BAB I', heading: 'PENDAHULUAN', subItems: ['A. Latar Belakang', 'B. Tujuan', 'C. Ruang Lingkup'] },
      { bab: 'BAB II', heading: 'GAMBARAN UMUM RS' },
      { bab: 'BAB III', heading: 'VISI, MISI, FALSAFAH, NILAI DAN TUJUAN RS' },
      { bab: 'BAB IV', heading: 'STRUKTUR ORGANISASI RS' },
      { bab: 'BAB V', heading: `STRUKTUR ORGANISASI UNIT ${String(unitName).toUpperCase()}` },
      { bab: 'BAB VI', heading: 'URAIAN JABATAN' },
      { bab: 'BAB VII', heading: 'TATA HUBUNGAN KERJA' },
      { bab: 'BAB VIII', heading: 'POLA KETENAGAAN DAN KUALIFIKASI PERSONIL' },
      { bab: 'BAB IX', heading: 'KEGIATAN ORIENTASI' },
      { bab: 'BAB X', heading: 'PERTEMUAN / RAPAT' },
      { bab: 'BAB XI', heading: 'PELAPORAN', subItems: ['1. Laporan Harian', '2. Laporan Bulanan', '3. Laporan Tahunan'] },
    ];
  } else if (sub === 'Pedoman Kerja') {
    footerCode = `PEDOMAN KERJA ${String(unitName).toUpperCase()}_01`;
    chapters = [
      { bab: 'BAB I', heading: 'PENDAHULUAN' },
      { bab: 'BAB II', heading: 'GAMBARAN UMUM RS' },
      { bab: 'BAB III', heading: 'VISI, MISI, FALSAFAH, NILAI & TUJUAN RS' },
      { bab: 'BAB IV', heading: 'STRUKTUR ORGANISASI' },
      { bab: 'BAB V', heading: `STRUKTUR ORGANISASI UNIT ${String(unitName).toUpperCase()}` },
      { bab: 'BAB VI', heading: 'URAIAN JABATAN' },
      { bab: 'BAB VII', heading: 'TATA HUBUNGAN KERJA' },
      { bab: 'BAB VIII', heading: 'PERTEMUAN / RAPAT' },
      { bab: 'BAB IX', heading: 'PELAPORAN' },
      { bab: 'BAB X', heading: 'PENUTUP' },
    ];
  } else {
    footerCode = `PEDOMAN PELAYANAN ${String(unitName).toUpperCase()}_01`;
    chapters = [
      {
        bab: 'BAB I',
        heading: 'PENDAHULUAN',
        subItems: [
          'A. Latar Belakang',
          'B. Tujuan Pedoman',
          'C. Ruang Lingkup Pelayanan',
          'D. Batasan Operasional',
          'E. Landasan Hukum',
        ],
      },
      { bab: 'BAB II', heading: 'STANDAR KETENAGAAN' },
      { bab: 'BAB III', heading: 'STANDAR FASILITAS' },
      { bab: 'BAB IV', heading: 'TATA LAKSANA PELAYANAN' },
      { bab: 'BAB V', heading: 'LOGISTIK' },
      { bab: 'BAB VI', heading: 'KESELAMATAN PASIEN' },
      { bab: 'BAB VII', heading: 'KESELAMATAN KERJA' },
      { bab: 'BAB VIII', heading: 'PENGENDALIAN MUTU' },
      { bab: 'BAB IX', heading: 'PENUTUP' },
    ];
  }

  const chapterParagraphs: Paragraph[] = [];
  for (const ch of chapters) {
    chapterParagraphs.push(pText(ch.bab, { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }));
    chapterParagraphs.push(pText(ch.heading, { bold: true, align: AlignmentType.CENTER, spaceAfter: 80 }));
    if (ch.subItems) {
      for (const item of ch.subItems) {
        chapterParagraphs.push(pText(item, { bold: true, leftIndent: 240, spaceAfter: 40 }));
        chapterParagraphs.push(pText('[Isi uraian...]', { leftIndent: 420, color: MUTED_HEX, spaceAfter: 60 }));
      }
    } else {
      chapterParagraphs.push(pText('[Isi uraian bab di sini...]', { align: AlignmentType.JUSTIFIED, color: MUTED_HEX, spaceAfter: 100 }));
    }
  }

  return new Document({
    sections: [
      // Page 1: Full-Bleed Official Cover Page (identical to FIX_Template_Pedoman_*)
      buildCoverSection({
        coverBgBytes,
        logoBytes,
        docTitleLine: titleText,
        unitLine: `UNIT ${unitName}`,
      }),
      // Page 2+: SK Direktur + Chapters with Header Logo & Red Square Page Badge starting at 1
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 },
            pageNumbers: { start: 1 },
          },
        },
        headers: { default: makeMhknHeader(logoBytes) },
        footers: { default: makeMhknBadgedFooter(footerCode) },
        children: [
          ...buildSkDirekturBlocks({
            titlePlaceholder: titleText.toUpperCase(),
            tentangPrefix: '',
            kesatuText: `KEPUTUSAN DIREKTUR MAYAPADA HOSPITAL KUNINGAN TENTANG ${titleText.toUpperCase()}...`,
            docNumber: meta.docNumber,
          }),
          new Paragraph({ children: [new PageBreak()] }),
          ...chapterParagraphs,
        ],
      },
    ],
  });
}

function buildTwoSignerTable(programPicName: string, unitLabel: string): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            children: [
              pText('Disusun / Diajukan Oleh,', { align: AlignmentType.CENTER, spaceAfter: 40 }),
              pText('Ketua Program / PIC Penanggung Jawab', { bold: true, align: AlignmentType.CENTER, spaceAfter: 600 }),
              pText(programPicName || `[Nama Ketua Program / PIC ${unitLabel}]`, {
                bold: true,
                underline: true,
                align: AlignmentType.CENTER,
                spaceAfter: 40,
              }),
              pText(`Unit ${unitLabel}`, { align: AlignmentType.CENTER, spaceAfter: 40 }),
            ],
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            children: [
              pText('Mengetahui / Menyetujui,', { align: AlignmentType.CENTER, spaceAfter: 40 }),
              pText('Direktur Mayapada Hospital Kuningan', { bold: true, align: AlignmentType.CENTER, spaceAfter: 600 }),
              pText(DEFAULT_DIRECTOR_NAME, {
                bold: true,
                underline: true,
                align: AlignmentType.CENTER,
                spaceAfter: 40,
              }),
              pText(DEFAULT_DIRECTOR_TITLE, { align: AlignmentType.CENTER, spaceAfter: 40 }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildProgramKerjaDoc(
  meta: OfficialTemplateMeta,
  logoBytes: Uint8Array | null,
  coverBgBytes: Uint8Array | null
): Document {
  const unitName = meta.unit || 'NAMA UNIT';
  const titleText = meta.title?.trim() || 'JUDUL PROGRAM KERJA';
  const picName = meta.programPicName?.trim() || `[Nama Ketua Program / PIC ${unitName}]`;

  const chapters = [
    ['BAB I', 'Pendahuluan'],
    ['BAB II', 'Latar belakang'],
    ['BAB III', 'Tujuan umum dan tujuan khusus'],
    ['BAB IV', 'Kegiatan pokok dan rincian kegiatan'],
    ['BAB V', 'Cara melaksanakan kegiatan'],
    ['BAB VI', 'Sasaran'],
    ['BAB VII', 'Jadwal pelaksanaan kegiatan'],
    ['BAB VIII', 'Evaluasi pelaksanaan kegiatan dan pelaporan'],
    ['BAB IX', 'Pencatatan, pelaporan dan evaluasi kegiatan'],
  ];

  const body: Paragraph[] = [];
  for (const [bab, heading] of chapters) {
    body.push(pText(`${bab}    ${heading}`, { bold: true, spaceBefore: 100, spaceAfter: 60 }));
    body.push(
      pText('[Tuliskan uraian bab secara lengkap di sini...]', {
        align: AlignmentType.JUSTIFIED,
        color: MUTED_HEX,
        spaceAfter: 100,
      })
    );
  }

  return new Document({
    sections: [
      // Page 1: Full-Bleed Official Cover Page (identical to FIX_Template_Program_Kerja)
      buildCoverSection({
        coverBgBytes,
        logoBytes,
        docTitleLine: titleText,
        unitLine: `UNIT ${unitName}`,
      }),
      // Page 2+: Chapters + Lembar Pengesahan with Header Logo & Red Square Page Badge starting at 1
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 },
            pageNumbers: { start: 1 },
          },
        },
        headers: { default: makeMhknHeader(logoBytes) },
        footers: { default: makeMhknBadgedFooter(`PROGRAM KERJA ${String(unitName).toUpperCase()}_00`) },
        children: [
          ...body,
          new Paragraph({ children: [new PageBreak()] }),
          pText('LEMBAR PENGESAHAN PROGRAM KERJA', {
            bold: true,
            align: AlignmentType.CENTER,
            spaceBefore: 120,
            spaceAfter: 160,
          }),
          pText('Jakarta Selatan, ..............................', { align: AlignmentType.RIGHT, spaceAfter: 240 }),
          buildTwoSignerTable(picName, String(unitName)),
        ],
      },
    ],
  });
}

function buildSkTimDoc(meta: OfficialTemplateMeta, logoBytes: Uint8Array | null): Document {
  const titleText = meta.title?.trim() || 'JUDUL DARI SK TIM';
  const docNo = meta.docNumber?.trim() || 'XXX/SK-DIR/MHKN/MM/YYYY';

  const lampiranMetaBlock = (tentangText: string): Paragraph[] => [
    pText('Lampiran  : Keputusan Direktur Mayapada Hospital Kuningan', { spaceAfter: 40 }),
    pText('Tanggal   : [DD Bulan YYYY]', { spaceAfter: 40 }),
    pText(`Nomor     : ${docNo}`, { spaceAfter: 40 }),
    pText(`Tentang   : ${tentangText}`, { spaceAfter: 200 }),
  ];

  const SK_COL = [900, 4086, 4086];
  const teamTable = new Table({
    width: { size: 9072, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: SK_COL,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        height: { value: 420, rule: HeightRule.ATLEAST },
        children: [
          { label: 'No.', w: SK_COL[0] },
          { label: 'Jabatan/Tugas', w: SK_COL[1] },
          { label: 'Nama Penanggung Jawab', w: SK_COL[2] },
        ].map(
          (col) =>
            new TableCell({
              width: { size: col.w, type: WidthType.DXA },
              borders: SOLID_BORDERS,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
              verticalAlign: VerticalAlign.CENTER,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: [
                pText(col.label, { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER, spaceAfter: 0 }),
              ],
            })
        ),
      }),
      ...[1, 2, 3, 4, 5, 6].map(
        (num) =>
          new TableRow({
            cantSplit: true,
            height: { value: 380, rule: HeightRule.ATLEAST },
            children: [
              new TableCell({
                width: { size: SK_COL[0], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(`${num}.`, { align: AlignmentType.CENTER, spaceAfter: 0 })],
              }),
              new TableCell({
                width: { size: SK_COL[1], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(num === 1 ? 'Ketua Tim / Komite' : ' ', { spaceAfter: 0 })],
              }),
              new TableCell({
                width: { size: SK_COL[2], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(num === 1 ? '[Nama Penanggung Jawab]' : ' ', { spaceAfter: 0 })],
              }),
            ],
          })
      ),
    ],
  });

  const dirSignBlock = (): Paragraph[] => [
    pText('Ditetapkan di : Jakarta Selatan', { spaceBefore: 360, spaceAfter: 40 }),
    pText('Pada tanggal  : ', { spaceAfter: 560 }),
    pText(DEFAULT_DIRECTOR_NAME, { bold: true, underline: true, spaceAfter: 40 }),
    pText(DEFAULT_DIRECTOR_TITLE, { bold: true, spaceAfter: 80 }),
  ];

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 },
          },
        },
        headers: { default: makeMhknHeader(logoBytes) },
        footers: { default: makeSimpleFooter('SK TIM MAYAPADA HOSPITAL KUNINGAN') },
        children: [
          ...buildSkDirekturBlocks({
            titlePlaceholder: titleText.toUpperCase(),
            tentangPrefix: '',
            kesatuText: `KEPUTUSAN DIREKTUR MAYAPADA HOSPITAL KUNINGAN TENTANG ${titleText.toUpperCase()}...`,
            docNumber: docNo,
          }),
          new Paragraph({ children: [new PageBreak()] }),
          ...lampiranMetaBlock(titleText),
          teamTable,
          ...dirSignBlock(),
          new Paragraph({ children: [new PageBreak()] }),
          ...lampiranMetaBlock(titleText),
          pText('A. Uraian Tugas PIC Pengumpul Data dan Penanggung Jawab Data Indikator Mutu Unit', {
            bold: true,
            underline: true,
            spaceAfter: 120,
          }),
          pText('1. [Tuliskan uraian tugas tim/PIC di sini...]', { leftIndent: 360, spaceAfter: 80 }),
          pText('2. ...', { leftIndent: 360, spaceAfter: 240 }),
          pText('B. Tanggung Jawab dan Wewenang', {
            bold: true,
            underline: true,
            spaceAfter: 120,
          }),
          pText('1. [Tuliskan tanggung jawab dan wewenang tim/PIC di sini...]', { leftIndent: 360, spaceAfter: 80 }),
          pText('2. ...', { leftIndent: 360, spaceAfter: 240 }),
          ...dirSignBlock(),
        ],
      },
    ],
  });
}

function buildLaporanEvaluasiDoc(
  meta: OfficialTemplateMeta,
  logoBytes: Uint8Array | null,
  coverBgBytes: Uint8Array | null
): Document {
  const unitName = meta.unit || 'NAMA UNIT';
  const titleText = meta.title?.trim() || 'LAPORAN EVALUASI PROGRAM';
  const picName = meta.programPicName?.trim() || `[Nama Ketua Program / PIC ${unitName}]`;

  // A4 width 11906 twips - 2 * 1417 twips = 9072 twips usable width
  const BODY_W = 9072;

  // BAB IV — Empty 3-column Kegiatan Program Kerja table
  const KEG_COL = [720, 2900, 5452];
  const kegiatanTable = new Table({
    width: { size: BODY_W, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: KEG_COL,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        height: { value: 420, rule: HeightRule.ATLEAST },
        children: [
          { label: 'NO', w: KEG_COL[0] },
          { label: 'NAMA KEGIATAN', w: KEG_COL[1] },
          { label: 'RINCIAN KEGIATAN', w: KEG_COL[2] },
        ].map(
          (col) =>
            new TableCell({
              width: { size: col.w, type: WidthType.DXA },
              borders: SOLID_BORDERS,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
              verticalAlign: VerticalAlign.CENTER,
              margins: CELL_MARGINS_KEBIJAKAN,
              children: [
                pText(col.label, {
                  bold: true,
                  size: 20,
                  color: 'FFFFFF',
                  align: AlignmentType.CENTER,
                  spaceAfter: 0,
                }),
              ],
            })
        ),
      }),
      ...[1, 2, 3, 4, 5].map(
        (num) =>
          new TableRow({
            cantSplit: true,
            height: { value: 460, rule: HeightRule.ATLEAST },
            children: [
              new TableCell({
                width: { size: KEG_COL[0], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.TOP,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(`${num}.`, { size: 20, align: AlignmentType.CENTER, spaceAfter: 0 })],
              }),
              new TableCell({
                width: { size: KEG_COL[1], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.TOP,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(' ', { size: 20, spaceAfter: 0 })],
              }),
              new TableCell({
                width: { size: KEG_COL[2], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.TOP,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(' ', { size: 20, spaceAfter: 0 })],
              }),
            ],
          })
      ),
    ],
  });

  // BAB VII — Empty 13-column Jadwal Program table (Rincian Kegiatan + 12 months JAN..DES)
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGS', 'SEP', 'OKT', 'NOV', 'DES'];
  const MONTH_W = 506; // 12 * 506 = 6072 twips
  const JADWAL_COL = [3000, ...MONTHS.map(() => MONTH_W)];
  const jadwalTable = new Table({
    width: { size: BODY_W, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: JADWAL_COL,
    rows: [
      // Header Row 1: Rincian Kegiatan (rowSpan 2) | Tahun .... (colSpan 12)
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        height: { value: 360, rule: HeightRule.ATLEAST },
        children: [
          new TableCell({
            width: { size: JADWAL_COL[0], type: WidthType.DXA },
            rowSpan: 2,
            borders: SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
            verticalAlign: VerticalAlign.CENTER,
            margins: CELL_MARGINS_KEBIJAKAN,
            children: [
              pText('Rincian Kegiatan', {
                bold: true,
                size: 18,
                color: 'FFFFFF',
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
          new TableCell({
            width: { size: MONTH_W * 12, type: WidthType.DXA },
            columnSpan: 12,
            borders: SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 40, bottom: 40, left: 60, right: 60 },
            children: [
              pText('Tahun ....', {
                bold: true,
                size: 18,
                color: 'FFFFFF',
                align: AlignmentType.CENTER,
                spaceAfter: 0,
              }),
            ],
          }),
        ],
      }),
      // Header Row 2: JAN..DES
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        height: { value: 340, rule: HeightRule.ATLEAST },
        children: MONTHS.map(
          (m) =>
            new TableCell({
              width: { size: MONTH_W, type: WidthType.DXA },
              borders: SOLID_BORDERS,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: APPROVAL_NAVY_HEX },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 30, bottom: 30, left: 20, right: 20 },
              children: [
                pText(m, {
                  bold: true,
                  size: 16,
                  color: 'FFFFFF',
                  align: AlignmentType.CENTER,
                  spaceAfter: 0,
                }),
              ],
            })
        ),
      }),
      // 5 blank rows ready for user input
      ...Array.from({ length: 5 }).map(
        (_, idx) =>
          new TableRow({
            cantSplit: true,
            height: { value: 420, rule: HeightRule.ATLEAST },
            children: [
              new TableCell({
                width: { size: JADWAL_COL[0], type: WidthType.DXA },
                borders: SOLID_BORDERS,
                verticalAlign: VerticalAlign.CENTER,
                margins: CELL_MARGINS_KEBIJAKAN,
                children: [pText(`${idx + 1}. `, { size: 18, spaceAfter: 0 })],
              }),
              ...MONTHS.map(
                () =>
                  new TableCell({
                    width: { size: MONTH_W, type: WidthType.DXA },
                    borders: SOLID_BORDERS,
                    verticalAlign: VerticalAlign.CENTER,
                    margins: { top: 30, bottom: 30, left: 20, right: 20 },
                    children: [pText(' ', { size: 16, align: AlignmentType.CENTER, spaceAfter: 0 })],
                  })
              ),
            ],
          })
      ),
    ],
  });

  return new Document({
    sections: [
      // Page 1: Full-Bleed Official Cover Page
      buildCoverSection({
        coverBgBytes,
        logoBytes,
        docTitleLine: titleText,
        unitLine: `UNIT ${unitName}`,
      }),
      // Page 2+: DAFTAR ISI + BAB I..IX + Signature Block + LAMPIRAN (100% blank ready for input)
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 },
            pageNumbers: { start: 1 },
          },
        },
        headers: { default: makeMhknHeader(logoBytes) },
        footers: { default: makeMhknBadgedFooter(`LAPORAN EVALUASI ${String(unitName).toUpperCase()}_00`) },
        children: [
          pText('DAFTAR ISI', { bold: true, size: 26, align: AlignmentType.CENTER, spaceBefore: 60, spaceAfter: 200 }),
          pText('BAB I      PENDAHULUAN', { bold: true, size: 22, spaceAfter: 80 }),
          pText('BAB II     LATAR BELAKANG', { bold: true, size: 22, spaceAfter: 80 }),
          pText('BAB III    TUJUAN PROGRAM', { bold: true, size: 22, spaceAfter: 40 }),
          pText('A. Tujuan Umum', { size: 21, leftIndent: 480, spaceAfter: 30 }),
          pText('B. Tujuan Khusus', { size: 21, leftIndent: 480, spaceAfter: 80 }),
          pText('BAB IV     KEGIATAN PROGRAM KERJA', { bold: true, size: 22, spaceAfter: 80 }),
          pText('BAB V      CARA MELAKSANAKAN KEGIATAN', { bold: true, size: 22, spaceAfter: 80 }),
          pText('BAB VI     SASARAN PROGRAM', { bold: true, size: 22, spaceAfter: 80 }),
          pText('BAB VII    JADWAL PROGRAM', { bold: true, size: 22, spaceAfter: 80 }),
          pText('BAB VIII   HASIL PELAKSANAAN KEGIATAN', { bold: true, size: 22, spaceAfter: 40 }),
          pText('A. Hasil Pelaksanaan Kegiatan', { size: 21, leftIndent: 480, spaceAfter: 30 }),
          pText('B. Analisa Masalah', { size: 21, leftIndent: 480, spaceAfter: 30 }),
          pText('C. Evaluasi Pelaksanaan Kegiatan dan Pelaporan', { size: 21, leftIndent: 480, spaceAfter: 80 }),
          pText('BAB IX     KESIMPULAN DAN REKOMENDASI', { bold: true, size: 22, spaceAfter: 40 }),
          pText('A. Kesimpulan', { size: 21, leftIndent: 480, spaceAfter: 30 }),
          pText('B. Rekomendasi', { size: 21, leftIndent: 480, spaceAfter: 80 }),
          pText('LAMPIRAN', { bold: true, size: 22, spaceAfter: 80 }),

          new Paragraph({ children: [new PageBreak()] }),

          pText('BAB I', { bold: true, align: AlignmentType.CENTER, spaceAfter: 20 }),
          pText('PENDAHULUAN', { bold: true, align: AlignmentType.CENTER, spaceAfter: 100 }),
          pText('[Tuliskan pendahuluan laporan evaluasi program di sini...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 200,
          }),

          pText('BAB II', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('LATAR BELAKANG', { bold: true, align: AlignmentType.CENTER, spaceAfter: 100 }),
          pText('[Tuliskan latar belakang pelaksanaan dan evaluasi program di sini...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 200,
          }),

          pText('BAB III', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('TUJUAN PROGRAM', { bold: true, align: AlignmentType.CENTER, spaceAfter: 100 }),
          pText('A. Tujuan Umum', { bold: true, spaceAfter: 60 }),
          pText('[Tuliskan tujuan umum program...]', {
            leftIndent: 280,
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 120,
          }),
          pText('B. Tujuan Khusus', { bold: true, spaceAfter: 60 }),
          pText('1. [Tuliskan tujuan khusus program...]', {
            leftIndent: 280,
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 200,
          }),

          pText('BAB IV', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('KEGIATAN PROGRAM KERJA', { bold: true, align: AlignmentType.CENTER, spaceAfter: 120 }),
          kegiatanTable,
          pText('', { spaceAfter: 140 }),

          pText('BAB V', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('CARA MELAKSANAKAN KEGIATAN', { bold: true, align: AlignmentType.CENTER, spaceAfter: 100 }),
          pText('[Tuliskan metode dan cara melaksanakan kegiatan program...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 200,
          }),

          pText('BAB VI', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('SASARAN PROGRAM', { bold: true, align: AlignmentType.CENTER, spaceAfter: 100 }),
          pText('[Tuliskan sasaran dan target capaian program...]', {
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 200,
          }),

          pText('BAB VII', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('JADWAL PROGRAM', { bold: true, align: AlignmentType.CENTER, spaceAfter: 120 }),
          jadwalTable,
          pText('', { spaceAfter: 140 }),

          pText('BAB VIII', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('HASIL PELAKSANAAN KEGIATAN', { bold: true, align: AlignmentType.CENTER, spaceAfter: 100 }),
          pText('A. Hasil Pelaksanaan Kegiatan', { bold: true, spaceAfter: 60 }),
          pText('[Tuliskan ringkasan hasil pelaksanaan kegiatan dan capaian indikator...]', {
            leftIndent: 280,
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 120,
          }),
          pText('B. Analisa Masalah', { bold: true, spaceAfter: 60 }),
          pText('[Tuliskan analisa kendala, gap, dan akar masalah yang ditemukan...]', {
            leftIndent: 280,
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 120,
          }),
          pText('C. Evaluasi Pelaksanaan Kegiatan dan Pelaporan', { bold: true, spaceAfter: 60 }),
          pText('[Tuliskan evaluasi pelaksanaan kegiatan serta rencana tindak lanjut pelaporan...]', {
            leftIndent: 280,
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 200,
          }),

          pText('BAB IX', { bold: true, align: AlignmentType.CENTER, spaceBefore: 120, spaceAfter: 20 }),
          pText('KESIMPULAN DAN REKOMENDASI', { bold: true, align: AlignmentType.CENTER, spaceAfter: 100 }),
          pText('A. Kesimpulan', { bold: true, spaceAfter: 60 }),
          pText('[Tuliskan kesimpulan laporan evaluasi program...]', {
            leftIndent: 280,
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 120,
          }),
          pText('B. Rekomendasi', { bold: true, spaceAfter: 60 }),
          pText('[Tuliskan rekomendasi perbaikan dan tindak lanjut...]', {
            leftIndent: 280,
            align: AlignmentType.JUSTIFIED,
            color: MUTED_HEX,
            spaceAfter: 280,
          }),

          pText('Jakarta Selatan, ..............................', { align: AlignmentType.RIGHT, spaceAfter: 220 }),
          buildTwoSignerTable(picName, String(unitName)),

          new Paragraph({ children: [new PageBreak()] }),
          pText('LAMPIRAN', { bold: true, size: 26, align: AlignmentType.CENTER, spaceBefore: 60, spaceAfter: 160 }),
          pText('[Lampirkan dokumentasi, grafik, tabel data, atau bukti pendukung kegiatan di sini...]', {
            align: AlignmentType.CENTER,
            color: MUTED_HEX,
            spaceAfter: 120,
          }),
        ],
      },
    ],
  });
}

async function packDocumentToUint8Array(doc: Document): Promise<Uint8Array> {
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') {
    const buf = await Packer.toBuffer(doc);
    return new Uint8Array(buf);
  }
  const blob = await Packer.toBlob(doc);
  const ab = await blob.arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Generates an authentic editable Microsoft Word (.docx) template Blob
 * faithfully mirroring the official Mayapada Hospital Kuningan (MHKN) templates,
 * including Page 1 Cover Pages (Pedoman, Panduan, Program Kerja, Laporan Evaluasi)
 * and exact Kebijakan tables (Header Metadata, Riwayat Perubahan, Kode Divisi, APPROVAL).
 */
export async function generateOfficialTemplateDocxBytes(
  meta: OfficialTemplateMeta
): Promise<{ bytes: Uint8Array; fileName: string }> {
  const logoBytes =
    meta.assetOverrides?.logoBytes !== undefined
      ? meta.assetOverrides.logoBytes
      : await fetchMhknLogoBytes();
  const healthcareLogoBytes =
    meta.assetOverrides?.healthcareLogoBytes !== undefined
      ? meta.assetOverrides.healthcareLogoBytes
      : await fetchHealthcareLogoBytes();
  const coverBgBytes =
    meta.assetOverrides?.coverBgBytes !== undefined
      ? meta.assetOverrides.coverBgBytes
      : await fetchCoverBgBytes();

  const ref = getOfficialPdfReferenceInfo(meta.category, meta.subcategory);

  let doc: Document;
  switch (meta.category) {
    case 'Kebijakan':
      doc = buildKebijakanDoc(meta, healthcareLogoBytes ?? logoBytes);
      break;
    case 'Panduan':
      doc = buildPanduanDoc(meta, logoBytes, coverBgBytes);
      break;
    case 'Pedoman':
      doc = buildPedomanDoc(meta, logoBytes, coverBgBytes);
      break;
    case 'Program Kerja':
      doc = buildProgramKerjaDoc(meta, logoBytes, coverBgBytes);
      break;
    case 'SK':
      doc = buildSkTimDoc(meta, logoBytes);
      break;
    case 'Laporan Evaluasi':
    default:
      doc = buildLaporanEvaluasiDoc(meta, logoBytes, coverBgBytes);
      break;
  }

  const bytes = await packDocumentToUint8Array(doc);
  return { bytes, fileName: ref.fileName };
}

export async function generateOfficialTemplateDocxBlob(
  meta: OfficialTemplateMeta
): Promise<{ blob: Blob; fileName: string }> {
  const { bytes, fileName } = await generateOfficialTemplateDocxBytes(meta);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  return { blob, fileName };
}

export async function downloadOfficialTemplateDocx(meta: OfficialTemplateMeta): Promise<string> {
  const { blob, fileName } = await generateOfficialTemplateDocxBlob(meta);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return fileName;
}

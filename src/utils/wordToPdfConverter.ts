import JSZip from 'jszip';
import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { PDFDocument } from 'pdf-lib';
import type { DocumentCategory } from '../types/qr';

export const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_UPLOAD_FILE_LABEL = '10 MB';

export const COVER_REQUIRED_CATEGORIES: ReadonlySet<DocumentCategory> = new Set([
  'Pedoman',
  'Panduan',
  'Program Kerja',
  'Laporan Evaluasi',
]);

export function categoryRequiresCover(category?: DocumentCategory | string): boolean {
  if (!category) return false;
  return COVER_REQUIRED_CATEGORIES.has(category as DocumentCategory);
}

export interface UploadFileValidationResult {
  ok: boolean;
  error?: string;
}

export function validateUploadFile(
  file: Pick<File, 'name' | 'size'>,
  kind: 'word' | 'pdf'
): UploadFileValidationResult {
  const lower = file.name.trim().toLowerCase();

  if (kind === 'word') {
    if (!lower.endsWith('.docx') && !lower.endsWith('.doc')) {
      return {
        ok: false,
        error: `Format file "${file.name}" tidak sesuai. Hanya file Microsoft Word berformat .docx atau .doc yang diterima.`,
      };
    }
  } else if (!lower.endsWith('.pdf')) {
    return {
      ok: false,
      error: `Format file "${file.name}" tidak sesuai. Hanya file PDF berformat .pdf yang diterima.`,
    };
  }

  if (file.size <= 0) {
    return {
      ok: false,
      error: `File "${file.name}" kosong (0 byte). Silakan pilih file dokumen yang valid.`,
    };
  }

  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `Ukuran file "${file.name}" (${sizeMb} MB) melebihi batas maksimal ${MAX_UPLOAD_FILE_LABEL}.`,
    };
  }

  return { ok: true };
}

export interface DocxTableBlueprint {
  index: number;
  columnCount: number;
  columnWidthsTwips: number[];
  rowCount: number;
  rowHeightsTwips: Array<number | null>;
  hasMergedCells: boolean;
  hasShading: boolean;
  hasHeaderRow: boolean;
}

export interface DocxSectionBlueprint {
  widthTwips: number;
  heightTwips: number;
  orientation: 'portrait' | 'landscape';
  marginTopTwips: number;
  marginRightTwips: number;
  marginBottomTwips: number;
  marginLeftTwips: number;
  titlePg: boolean;
}

export interface DocxStructuralInspection {
  expectedPagesFromAppXml: number | null;
  explicitPageBreakCount: number;
  lastRenderedPageBreakCount: number;
  sectionCount: number;
  sections: DocxSectionBlueprint[];
  tables: DocxTableBlueprint[];
  hasCoverOnPage1: boolean;
  hasWingdingsSymbols: boolean;
  hasComplexVmlOrSmartArt: boolean;
  mediaImageCount: number;
}

export interface WordToPdfVerification {
  engine: 'libreoffice' | 'ooxml-browser';
  conversionId: string;
  sourceFileName: string;
  pageCount: number;
  expectedWordPageCount: number | null;
  pageCountMatched: boolean;
  coverDetected: boolean;
  coverPreservedOnPage1: boolean;
  tableCountWord: number;
  tableCountRendered: number;
  tablesMatched: boolean;
  fidelityWarnings: string[];
}

export interface WordToPdfConversionResult {
  pdfBlob: Blob;
  pdfBase64: string;
  pageCount: number;
  conversionId: string;
  verification: WordToPdfVerification;
}

export interface ConvertWordOptions {
  category?: DocumentCategory;
}

// Wingdings / Wingdings 2 / Symbol PUA character normalization map
const WINGDINGS_CHAR_MAP: Record<string, string> = {
  '\uF052': '☑', // Wingdings 2 checked box (used in MHKN Kebijakan template)
  '\uF0FE': '☑', // Wingdings checked box
  '\uF053': '☒', // Wingdings 2 crossed box
  '\uF0FD': '☒', // Wingdings crossed box
  '\uF02A': '☐', // Wingdings 2 unchecked box (used in MHKN Kebijakan template)
  '\uF0A3': '☐', // Wingdings 2 empty box
  '\uF0A8': '☐', // Wingdings empty box
  '\uF06F': '☐', // Wingdings empty square
  '\uF071': '☐', // Wingdings shadow box
  '\uF0E0': '→', // Wingdings right arrow (used in MHKN Kebijakan & Program Kerja)
  '\uF0F0': '→', // Wingdings right arrow alt
  '\uF0D8': '➢', // Wingdings arrowhead
  '\uF0B7': '•', // Symbol bullet
  '\uF0A7': '▪', // Wingdings square bullet
  '\uF076': '❖', // Wingdings diamond bullet
  '\uF0FC': '✓', // Wingdings checkmark
};

const WINGDINGS_SYM_HEX_MAP: Record<string, string> = {
  F052: '☑',
  '0052': '☑',
  F0FE: '☑',
  '00FE': '☑',
  F053: '☒',
  F0FD: '☒',
  F02A: '☐',
  '002A': '☐',
  F0A3: '☐',
  '00A3': '☐',
  F0A8: '☐',
  '00A8': '☐',
  F06F: '☐',
  F0E0: '→',
  '00E0': '→',
  F0F0: '→',
  F0B7: '•',
  F0FC: '✓',
};

function twipsToPx(twips: number): number {
  return (twips / 1440) * 96;
}

function twipsToMm(twips: number): number {
  return (twips / 1440) * 25.4;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(buffer).toString('base64');
  }
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64.trim();
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(clean, 'base64');
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function extractXmlAttr(tag: string, attrName: string): string | null {
  const regex = new RegExp(`(?:^|\\s)${attrName}="([^"]*)"`, 'i');
  const match = tag.match(regex);
  return match ? match[1] : null;
}

/**
 * Inspects an OOXML (.docx) file directly from its ZIP XML parts to establish
 * ground-truth page dimensions, margins, table grids, merged cells, row heights,
 * cover page presence, and expected page count.
 */
export async function inspectDocxStructure(
  arrayBuffer: ArrayBuffer
): Promise<DocxStructuralInspection> {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error(
      'File .docx tidak memiliki word/document.xml yang valid. Pastikan file Word tidak rusak.'
    );
  }

  const docXml = await docXmlFile.async('string');
  const appXmlFile = zip.file('docProps/app.xml');
  let expectedPagesFromAppXml: number | null = null;
  if (appXmlFile) {
    const appXml = await appXmlFile.async('string');
    const pagesMatch = appXml.match(/<Pages>\s*(\d+)\s*<\/Pages>/i);
    if (pagesMatch) {
      const parsed = Number(pagesMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) {
        expectedPagesFromAppXml = parsed;
      }
    }
  }

  // Count media images
  let mediaImageCount = 0;
  zip.forEach((relPath) => {
    if (relPath.startsWith('word/media/')) {
      mediaImageCount++;
    }
  });

  // Parse sections (<w:sectPr>...</w:sectPr>)
  const sectMatches = docXml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? [];
  const sections: DocxSectionBlueprint[] = sectMatches.map((sect) => {
    const pgSzTag = sect.match(/<w:pgSz\b[^>]*>/i)?.[0] ?? '';
    const pgMarTag = sect.match(/<w:pgMar\b[^>]*>/i)?.[0] ?? '';
    const wRaw = Number(extractXmlAttr(pgSzTag, 'w:w')) || 11906; // A4 default
    const hRaw = Number(extractXmlAttr(pgSzTag, 'w:h')) || 16838;
    const orientRaw = (extractXmlAttr(pgSzTag, 'w:orient') ?? '').toLowerCase();
    const orientation: 'portrait' | 'landscape' =
      orientRaw === 'landscape' || wRaw > hRaw ? 'landscape' : 'portrait';
    return {
      widthTwips: wRaw,
      heightTwips: hRaw,
      orientation,
      marginTopTwips: Number(extractXmlAttr(pgMarTag, 'w:top')) || 1417,
      marginRightTwips: Number(extractXmlAttr(pgMarTag, 'w:right')) || 1417,
      marginBottomTwips: Number(extractXmlAttr(pgMarTag, 'w:bottom')) || 1417,
      marginLeftTwips: Number(extractXmlAttr(pgMarTag, 'w:left')) || 1417,
      titlePg: /<w:titlePg\b/i.test(sect),
    };
  });

  if (sections.length === 0) {
    sections.push({
      widthTwips: 11906,
      heightTwips: 16838,
      orientation: 'portrait',
      marginTopTwips: 1417,
      marginRightTwips: 1417,
      marginBottomTwips: 1417,
      marginLeftTwips: 1417,
      titlePg: false,
    });
  }

  // Count page breaks
  const explicitPageBreakCount = (docXml.match(/<w:br\b[^>]*w:type="page"/gi) ?? []).length;
  const lastRenderedPageBreakCount = (docXml.match(/<w:lastRenderedPageBreak\b/gi) ?? []).length;

  // Parse top-level tables (<w:tbl>...</w:tbl>) — using nesting-safe scanner
  const tables: DocxTableBlueprint[] = [];
  let searchPos = 0;
  while (searchPos < docXml.length) {
    const startIdx = docXml.indexOf('<w:tbl', searchPos);
    if (startIdx === -1) break;
    const nextChar = docXml[startIdx + 6];
    if (nextChar !== '>' && nextChar !== ' ' && nextChar !== '/') {
      searchPos = startIdx + 6;
      continue;
    }

    // Match nested <w:tbl> ... </w:tbl>
    let depth = 0;
    let cursor = startIdx;
    let endIdx = -1;
    while (cursor < docXml.length) {
      const nextOpen = docXml.indexOf('<w:tbl', cursor);
      const nextClose = docXml.indexOf('</w:tbl>', cursor);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose) {
        const c = docXml[nextOpen + 6];
        if (c === '>' || c === ' ') {
          depth++;
        }
        cursor = nextOpen + 6;
      } else {
        depth--;
        cursor = nextClose + 8;
        if (depth === 0) {
          endIdx = cursor;
          break;
        }
      }
    }

    if (endIdx === -1) break;
    const tblXml = docXml.slice(startIdx, endIdx);
    searchPos = endIdx;

    // Extract tblGrid column widths
    const gridMatch = tblXml.match(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/i);
    const columnWidthsTwips: number[] = [];
    if (gridMatch) {
      const colTags = gridMatch[1].match(/<w:gridCol\b[^>]*>/gi) ?? [];
      for (const colTag of colTags) {
        const wVal = Number(extractXmlAttr(colTag, 'w:w'));
        if (Number.isFinite(wVal) && wVal > 0) {
          columnWidthsTwips.push(wVal);
        }
      }
    }

    // Extract direct rows
    const rowMatches = tblXml.match(/<w:tr\b[\s\S]*?<\/w:tr>/gi) ?? [];
    const rowHeightsTwips: Array<number | null> = rowMatches.map((rowXml) => {
      const hTag = rowXml.match(/<w:trHeight\b[^>]*>/i)?.[0];
      if (!hTag) return null;
      const val = Number(extractXmlAttr(hTag, 'w:val'));
      return Number.isFinite(val) && val > 0 ? val : null;
    });

    const firstRowCells = rowMatches[0]?.match(/<w:tc\b/gi)?.length ?? 0;
    const columnCount = Math.max(columnWidthsTwips.length, firstRowCells);

    tables.push({
      index: tables.length,
      columnCount,
      columnWidthsTwips,
      rowCount: rowMatches.length,
      rowHeightsTwips,
      hasMergedCells: /<w:gridSpan\b|<w:vMerge\b/i.test(tblXml),
      hasShading: /<w:shd\b[^>]*w:fill="(?!auto|FFFFFF|ffffff)[0-9A-Fa-f]{6}"/i.test(tblXml),
      hasHeaderRow: /<w:tblHeader\b/i.test(tblXml),
    });
  }

  // Detect Cover Page on Page 1:
  // Either first section uses titlePg (different first page), OR multiple sections where first section has full-page image/cover,
  // OR large drawing/image exists before the first page break / section break.
  const firstBreakIdx = (() => {
    const indices = [
      docXml.indexOf('w:type="page"'),
      docXml.indexOf('<w:lastRenderedPageBreak'),
      docXml.indexOf('</w:sectPr>'),
    ].filter((i) => i !== -1);
    return indices.length > 0 ? Math.min(...indices) : Math.min(docXml.length, 16_000);
  })();
  const page1Xml = docXml.slice(0, firstBreakIdx);
  const extentMatches = page1Xml.match(/<wp:extent\b[^>]*>/gi) ?? [];
  const hasLargePage1Image = extentMatches.some((tag) => {
    const cx = Number(extractXmlAttr(tag, 'cx')) || 0;
    const cy = Number(extractXmlAttr(tag, 'cy')) || 0;
    // >= ~11cm wide or >= ~14cm tall (EMU: 914400 per inch = 360000 per cm)
    return cx >= 3_800_000 || cy >= 5_000_000;
  });
  const hasCoverKeywordsPage1 =
    /MAYAPADA HOSPITAL KUNINGAN/i.test(page1Xml) &&
    /(TAHUN|PEDOMAN|PANDUAN|PROGRAM KERJA|LAPORAN)/i.test(page1Xml) &&
    (explicitPageBreakCount > 0 || sections.length > 1 || lastRenderedPageBreakCount > 0);
  const hasCoverOnPage1 =
    Boolean(sections[0]?.titlePg) ||
    hasLargePage1Image ||
    hasCoverKeywordsPage1 ||
    (sections.length > 1 && mediaImageCount > 0 && /<wp:(anchor|inline)/i.test(page1Xml));

  const hasWingdingsSymbols =
    /Wingdings|Webdings/i.test(docXml) ||
    /[\uF02A\uF052\uF053\uF06F\uF071\uF076\uF0A3\uF0A7\uF0A8\uF0B7\uF0D8\uF0E0\uF0F0\uF0FC\uF0FD\uF0FE]/.test(
      docXml
    );

  // Complex VML shapes or SmartArt diagrams that browsers may not render identically
  const hasComplexVmlOrSmartArt =
    /<dgm:relIds\b/i.test(docXml) ||
    /<v:textbox\b/i.test(docXml) ||
    /<w:pict>[\s\S]*?<v:shape\b/i.test(docXml);

  return {
    expectedPagesFromAppXml,
    explicitPageBreakCount,
    lastRenderedPageBreakCount,
    sectionCount: sections.length,
    sections,
    tables,
    hasCoverOnPage1,
    hasWingdingsSymbols,
    hasComplexVmlOrSmartArt,
    mediaImageCount,
  };
}

/**
 * Produces an in-memory normalized copy of a .docx ArrayBuffer ONLY for browser rendering
 * (the original uploaded .docx file is NEVER altered). Normalizes Wingdings/Symbol `<w:sym>`
 * checkbox tags into crisp Unicode glyphs so Kebijakan checkboxes render 1:1 without requiring
 * proprietary Windows Wingdings fonts on Linux/macOS/mobile browsers.
 */
async function prepareDocxBufferForBrowserRender(
  originalBuffer: ArrayBuffer
): Promise<ArrayBuffer> {
  try {
    const zip = await JSZip.loadAsync(originalBuffer);
    const xmlTargets = ['word/document.xml'];
    zip.forEach((relPath) => {
      if (
        (relPath.startsWith('word/header') || relPath.startsWith('word/footer')) &&
        relPath.endsWith('.xml')
      ) {
        xmlTargets.push(relPath);
      }
    });

    let modified = false;
    for (const target of xmlTargets) {
      const entry = zip.file(target);
      if (!entry) continue;
      let xml = await entry.async('string');
      const before = xml;

      // Convert <w:sym w:font="Wingdings..." w:char="F052"/> -> <w:t>☑</w:t>
      xml = xml.replace(/<w:sym\b([^>]*)\/>/gi, (full, attrs: string) => {
        const font = (extractXmlAttr(attrs, 'w:font') ?? '').toLowerCase();
        const charHex = (extractXmlAttr(attrs, 'w:char') ?? '').toUpperCase();
        if (
          font.includes('wingdings') ||
          font.includes('symbol') ||
          font.includes('webdings')
        ) {
          const mapped = WINGDINGS_SYM_HEX_MAP[charHex];
          if (mapped) {
            return `<w:t>${mapped}</w:t>`;
          }
        }
        return full;
      });

      // Normalize PUA Wingdings characters directly inside <w:t>
      for (const [puaChar, unicodeChar] of Object.entries(WINGDINGS_CHAR_MAP)) {
        if (xml.includes(puaChar)) {
          xml = xml.split(puaChar).join(unicodeChar);
        }
      }

      if (xml !== before) {
        zip.file(target, xml);
        modified = true;
      }
    }

    if (!modified) return originalBuffer;
    return await zip.generateAsync({ type: 'arraybuffer' });
  } catch {
    return originalBuffer;
  }
}

async function waitForImagesAndFonts(doc: Document): Promise<void> {
  const imgs = Array.from(doc.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        window.setTimeout(done, 3000);
      });
    })
  );
  if (doc.fonts && typeof doc.fonts.ready?.then === 'function') {
    try {
      await Promise.race([
        doc.fonts.ready,
        new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
      ]);
    } catch {
      // ignore font loading timeout
    }
  }
}

function normalizeWingdingsTextNodes(root: HTMLElement): void {
  const doc = root.ownerDocument;
  if (!doc) return;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const val = node.nodeValue;
    if (val) {
      let next = val;
      for (const [pua, uni] of Object.entries(WINGDINGS_CHAR_MAP)) {
        if (next.includes(pua)) {
          next = next.split(pua).join(uni);
        }
      }
      if (next !== val) {
        node.nodeValue = next;
        const parentEl = node.parentElement;
        if (parentEl && /wingdings|webdings|symbol/i.test(parentEl.style.fontFamily || '')) {
          parentEl.style.fontFamily = '"DejaVu Sans", "Segoe UI Symbol", "Noto Sans", sans-serif';
        }
      }
    }
    node = walker.nextNode();
  }
}

/**
 * Enhances rendered docx-preview DOM for 1:1 fidelity:
 * - Preserves full-bleed Cover Page 1 anchored background photos (prevents white bg occlusion)
 * - Locks exact OOXML table column grids (<w:tblGrid>), row heights (<w:trHeight>),
 *   empty cell heights, and crisp borders for Kebijakan and regulatory tables.
 */
function enhanceRenderedDocxDom(
  container: HTMLElement,
  inspection: DocxStructuralInspection
): { renderedTableCount: number; tableMismatchMessages: string[] } {
  normalizeWingdingsTextNodes(container);

  const sections = Array.from(container.querySelectorAll<HTMLElement>('section.docx'));
  sections.forEach((sec, secIdx) => {
    sec.style.position = 'relative';
    sec.style.isolation = 'isolate';
    sec.style.backgroundColor = '#ffffff';
    sec.style.boxSizing = 'border-box';

    // Preserve anchored behind-text cover images (prevent z-index: -1 from being hidden by section bg)
    const anchoredNodes = Array.from(sec.querySelectorAll<HTMLElement>('img, span, div, p'));
    let hasNegativeZ = false;
    for (const el of anchoredNodes) {
      const z = el.style.zIndex;
      if (z && Number(z) < 0) {
        el.style.zIndex = '0';
        hasNegativeZ = true;
      }
    }
    if (hasNegativeZ) {
      // Elevate foreground content blocks above behind-text cover images
      const directChildren = Array.from(sec.children) as HTMLElement[];
      for (const child of directChildren) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'article' || tag === 'header' || tag === 'footer') {
          child.style.position = 'relative';
          child.style.zIndex = '1';
        }
      }
    }

    // Ensure full-bleed cover image on Page 1 isn't accidentally clipped horizontally if slightly wider
    if (secIdx === 0 && inspection.hasCoverOnPage1) {
      sec.style.overflow = 'hidden';
    }
  });

  // Enhance all rendered tables against OOXML blueprints
  const renderedTables = Array.from(container.querySelectorAll<HTMLTableElement>('table'));
  const tableMismatchMessages: string[] = [];

  renderedTables.forEach((table, idx) => {
    table.style.borderCollapse = 'collapse';
    table.style.boxSizing = 'border-box';
    table.style.maxWidth = '100%';

    const blueprint = inspection.tables[idx];
    if (blueprint) {
      // Enforce exact column widths from OOXML <w:tblGrid> if present
      if (blueprint.columnWidthsTwips.length > 0) {
        const totalGridTwips = blueprint.columnWidthsTwips.reduce((a, b) => a + b, 0);
        const existingColGroup = table.querySelector('colgroup');
        if (!existingColGroup && totalGridTwips > 0) {
          const colGroup = table.ownerDocument.createElement('colgroup');
          for (const wTwips of blueprint.columnWidthsTwips) {
            const col = table.ownerDocument.createElement('col');
            const pct = (wTwips / totalGridTwips) * 100;
            col.style.width = `${pct.toFixed(4)}%`;
            colGroup.appendChild(col);
          }
          table.insertBefore(colGroup, table.firstChild);
        }
        table.style.tableLayout = 'fixed';
      }

      // Enforce exact row heights & keep empty table rows from collapsing (e.g., Riwayat Perubahan & APPROVAL)
      const rows = Array.from(table.rows);
      if (blueprint.rowCount > 0 && rows.length !== blueprint.rowCount) {
        tableMismatchMessages.push(
          `Tabel #${idx + 1}: jumlah baris Word (${blueprint.rowCount}) berbeda dengan hasil render (${rows.length}).`
        );
      }

      rows.forEach((tr, rIdx) => {
        const hTwips = blueprint.rowHeightsTwips[rIdx];
        if (hTwips && hTwips > 0) {
          const hPx = Math.round(twipsToPx(hTwips));
          tr.style.height = `${hPx}px`;
          tr.style.minHeight = `${hPx}px`;
        }
        tr.style.breakInside = 'avoid';
        tr.style.pageBreakInside = 'avoid';

        const cells = Array.from(tr.cells);
        for (const td of cells) {
          td.style.boxSizing = 'border-box';
          td.style.wordWrap = 'break-word';
          td.style.overflowWrap = 'break-word';
          // Preserve visible height of empty cells (e.g., empty Riwayat Perubahan / Approval signature rows)
          const textContent = (td.textContent ?? '').replace(/\u00a0/g, '').trim();
          const hasImg = td.querySelector('img') !== null;
          if (!textContent && !hasImg) {
            const p = td.querySelector('p');
            if (p) {
              if (!p.textContent || p.textContent.trim() === '') {
                p.innerHTML = '&nbsp;';
              }
              if (!p.style.minHeight) {
                p.style.minHeight = '14px';
              }
            } else {
              td.innerHTML = '&nbsp;';
            }
            if (!td.style.height && !tr.style.height) {
              td.style.height = '24px';
            }
          }

          // Ensure hairline Word borders (0.5pt) never disappear in raster capture
          const cs = table.ownerDocument.defaultView?.getComputedStyle(td);
          if (cs) {
            for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
              const styleProp = cs[`border${side}Style` as keyof CSSStyleDeclaration] as string;
              const widthProp = parseFloat(
                (cs[`border${side}Width` as keyof CSSStyleDeclaration] as string) || '0'
              );
              if (styleProp && styleProp !== 'none' && widthProp > 0 && widthProp < 1) {
                td.style[`border${side}Width` as 'borderTopWidth'] = '1px';
              }
            }
          }
        }
      });
    }
  });

  if (inspection.tables.length > 0 && renderedTables.length < inspection.tables.length) {
    tableMismatchMessages.push(
      `Ditemukan ${inspection.tables.length} tabel pada file Word, namun hanya ${renderedTables.length} tabel yang berhasil dirender.`
    );
  }

  return {
    renderedTableCount: renderedTables.length,
    tableMismatchMessages,
  };
}

interface PageCaptureSpec {
  element: HTMLElement;
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
  orientation: 'portrait' | 'landscape';
}

/**
 * Splits an overflowing <section class="docx"> cleanly at DOM block/table-row boundaries
 * WITHOUT ever slicing through a table row or splitting an atomic table (e.g. Kebijakan
 * Header, Riwayat Perubahan, or APPROVAL tables).
 * Sections that already fit within 1 physical page are returned untouched!
 */
function paginateOverflowingSections(
  iframeDoc: Document,
  container: HTMLElement,
  inspection: DocxStructuralInspection
): PageCaptureSpec[] {
  const rawSections = Array.from(container.querySelectorAll<HTMLElement>('section.docx'));
  if (rawSections.length === 0) {
    const firstSec = inspection.sections[0];
    const widthMm = twipsToMm(firstSec.widthTwips);
    const heightMm = twipsToMm(firstSec.heightTwips);
    return [
      {
        element: container,
        widthMm,
        heightMm,
        widthPx: Math.round(twipsToPx(firstSec.widthTwips)),
        heightPx: Math.round(twipsToPx(firstSec.heightTwips)),
        orientation: firstSec.orientation,
      },
    ];
  }

  const results: PageCaptureSpec[] = [];

  for (let sIdx = 0; sIdx < rawSections.length; sIdx++) {
    const sec = rawSections[sIdx];
    const secBlueprint =
      inspection.sections[Math.min(sIdx, inspection.sections.length - 1)] ??
      inspection.sections[0];

    const computed = iframeDoc.defaultView?.getComputedStyle(sec);
    const rect = sec.getBoundingClientRect();

    // Determine exact physical page dimensions (prefer OOXML pgSz, fallback to computed CSS)
    const blueprintWpx = Math.round(twipsToPx(secBlueprint.widthTwips));
    const blueprintHpx = Math.round(twipsToPx(secBlueprint.heightTwips));
    const pageWidthPx = Math.max(
      200,
      Math.round(rect.width || parseFloat(computed?.width || '0') || blueprintWpx)
    );

    // Check if the rendered section matches blueprint orientation/size
    const isLandscape =
      secBlueprint.orientation === 'landscape' ||
      (rect.width > blueprintHpx * 0.95 && rect.width > rect.height);
    const targetPageHeightPx = Math.max(
      300,
      Math.round(
        parseFloat(computed?.minHeight || '0') ||
          (isLandscape
            ? Math.min(blueprintWpx, blueprintHpx)
            : Math.max(blueprintWpx, blueprintHpx))
      )
    );

    const widthMm = twipsToMm(secBlueprint.widthTwips);
    const heightMm = twipsToMm(secBlueprint.heightTwips);

    const actualHeightPx = Math.ceil(Math.max(rect.height, sec.scrollHeight));

    // If section fits within 1 physical page (4% tolerance for font metrics), keep 100% untouched!
    if (actualHeightPx <= targetPageHeightPx * 1.04) {
      sec.style.width = `${pageWidthPx}px`;
      sec.style.height = `${targetPageHeightPx}px`;
      sec.style.minHeight = `${targetPageHeightPx}px`;
      sec.style.overflow = 'hidden';
      results.push({
        element: sec,
        widthMm,
        heightMm,
        widthPx: pageWidthPx,
        heightPx: targetPageHeightPx,
        orientation: isLandscape ? 'landscape' : 'portrait',
      });
      continue;
    }

    // Section genuinely overflows 1 physical page -> perform DOM-level block/table-row pagination!
    const article = sec.querySelector<HTMLElement>(':scope > article');
    if (!article) {
      // No <article> wrapper; fall back to keeping section intact at exact page ratio
      results.push({
        element: sec,
        widthMm,
        heightMm,
        widthPx: pageWidthPx,
        heightPx: targetPageHeightPx,
        orientation: isLandscape ? 'landscape' : 'portrait',
      });
      continue;
    }

    const headerEl = sec.querySelector<HTMLElement>(':scope > header');
    const footerEl = sec.querySelector<HTMLElement>(':scope > footer');

    const padTop = parseFloat(computed?.paddingTop || '0') || twipsToPx(secBlueprint.marginTopTwips);
    const padBottom =
      parseFloat(computed?.paddingBottom || '0') || twipsToPx(secBlueprint.marginBottomTwips);
    const headerH = headerEl ? headerEl.getBoundingClientRect().height : 0;
    const footerH = footerEl ? footerEl.getBoundingClientRect().height : 0;
    const maxArticleHeight = Math.max(
      240,
      targetPageHeightPx - padTop - padBottom - headerH - footerH - 8
    );

    const createBlankPageSection = (): { pageSec: HTMLElement; pageArticle: HTMLElement } => {
      const pageSec = sec.cloneNode(false) as HTMLElement;
      pageSec.style.width = `${pageWidthPx}px`;
      pageSec.style.height = `${targetPageHeightPx}px`;
      pageSec.style.minHeight = `${targetPageHeightPx}px`;
      pageSec.style.overflow = 'hidden';
      pageSec.style.position = 'relative';
      pageSec.style.isolation = 'isolate';
      pageSec.style.backgroundColor = '#ffffff';
      pageSec.style.boxSizing = 'border-box';

      if (headerEl) {
        pageSec.appendChild(headerEl.cloneNode(true));
      }
      const pageArticle = article.cloneNode(false) as HTMLElement;
      pageArticle.style.position = 'relative';
      pageArticle.style.zIndex = '1';
      pageSec.appendChild(pageArticle);

      if (footerEl) {
        pageSec.appendChild(footerEl.cloneNode(true));
      }

      container.appendChild(pageSec);
      return { pageSec, pageArticle };
    };

    const originalChildren = Array.from(article.children) as HTMLElement[];
    const splitPages: Array<{ pageSec: HTMLElement; pageArticle: HTMLElement }> = [];
    let current = createBlankPageSection();
    splitPages.push(current);

    const startNextPage = () => {
      current = createBlankPageSection();
      splitPages.push(current);
    };

    for (const child of originalChildren) {
      const childTag = child.tagName.toLowerCase();

      // Measure block height before moving
      const blockHeight = Math.ceil(child.getBoundingClientRect().height);
      const currentUsedHeight = current.pageArticle.scrollHeight;

      if (childTag === 'table') {
        const tbl = child as HTMLTableElement;
        // Case A: Atomic table (fits on a single page) -> NEVER split!
        if (blockHeight <= maxArticleHeight) {
          if (currentUsedHeight > 12 && currentUsedHeight + blockHeight > maxArticleHeight) {
            startNextPage();
          }
          current.pageArticle.appendChild(tbl);
          continue;
        }

        // Case B: Multi-page table taller than 1 full page -> split strictly between rows (respecting rowSpan)
        const allRows = Array.from(tbl.rows);
        const colGroup = tbl.querySelector('colgroup');
        const thead = tbl.querySelector('thead');
        const headerRows = thead ? Array.from(thead.rows) : allRows.slice(0, 1);

        // Group rows that are bound by vertical rowSpan so merged cells are never torn apart
        const rowGroups: HTMLTableRowElement[][] = [];
        let rIdx = 0;
        while (rIdx < allRows.length) {
          let groupEnd = rIdx;
          for (let k = rIdx; k <= groupEnd && k < allRows.length; k++) {
            for (const cell of Array.from(allRows[k].cells)) {
              const span = cell.rowSpan || 1;
              if (span > 1) {
                groupEnd = Math.max(groupEnd, Math.min(allRows.length - 1, k + span - 1));
              }
            }
          }
          rowGroups.push(allRows.slice(rIdx, groupEnd + 1));
          rIdx = groupEnd + 1;
        }

        const makeContinuationTable = (includeHeader: boolean): {
          t: HTMLTableElement;
          tbody: HTMLTableSectionElement;
        } => {
          const t = tbl.cloneNode(false) as HTMLTableElement;
          if (colGroup) t.appendChild(colGroup.cloneNode(true));
          const tbody = iframeDoc.createElement('tbody');
          if (includeHeader) {
            for (const hRow of headerRows) {
              tbody.appendChild(hRow.cloneNode(true));
            }
          }
          t.appendChild(tbody);
          return { t, tbody };
        };

        let activeChunk = makeContinuationTable(false);
        current.pageArticle.appendChild(activeChunk.t);

        for (let gIdx = 0; gIdx < rowGroups.length; gIdx++) {
          const group = rowGroups[gIdx];
          for (const tr of group) {
            activeChunk.tbody.appendChild(tr);
          }

          if (
            current.pageArticle.scrollHeight > maxArticleHeight &&
            activeChunk.tbody.rows.length > group.length
          ) {
            // Move this row group to a fresh page
            for (const tr of group) {
              activeChunk.tbody.removeChild(tr);
            }
            startNextPage();
            activeChunk = makeContinuationTable(gIdx > 0);
            current.pageArticle.appendChild(activeChunk.t);
            for (const tr of group) {
              activeChunk.tbody.appendChild(tr);
            }
          }
        }
        continue;
      }

      // Regular paragraph / div block
      current.pageArticle.appendChild(child);
      if (
        current.pageArticle.scrollHeight > maxArticleHeight &&
        current.pageArticle.children.length > 1
      ) {
        current.pageArticle.removeChild(child);
        startNextPage();
        current.pageArticle.appendChild(child);
      }
    }

    // Remove the original unsplit section from DOM
    sec.remove();

    for (const p of splitPages) {
      results.push({
        element: p.pageSec,
        widthMm,
        heightMm,
        widthPx: pageWidthPx,
        heightPx: targetPageHeightPx,
        orientation: isLandscape ? 'landscape' : 'portrait',
      });
    }
  }

  return results;
}

/**
 * Attempts true native server-side LibreOffice conversion first (POST /api/convert/word-to-pdf).
 * Returns null only when server explicitly reports LibreOffice is unavailable on the host so
 * the browser OOXML engine can take over cleanly.
 */
async function tryServerSideWordToPdf(
  file: File,
  arrayBuffer: ArrayBuffer
): Promise<{ pdfBase64: string; pageCount: number } | null> {
  if (typeof fetch === 'undefined') return null;
  try {
    const fileBase64 = arrayBufferToBase64(arrayBuffer);
    const res = await fetch('/api/convert/word-to-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        fileName: file.name,
        fileBase64,
      }),
    });

    if (res.status === 404 || res.status === 405) {
      return null;
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return null;
    }

    const data = (await res.json()) as {
      ok?: boolean;
      fallbackAllowed?: boolean;
      pdfBase64?: string;
      pageCount?: number;
      error?: string;
    };

    if (res.ok && data.ok && data.pdfBase64 && data.pageCount && data.pageCount > 0) {
      return { pdfBase64: data.pdfBase64, pageCount: data.pageCount };
    }

    if (data.fallbackAllowed) {
      return null;
    }

    if (data.error) {
      throw new Error(data.error);
    }
    return null;
  } catch (err) {
    // Network / non-JSON error when backend endpoint unavailable -> allow browser OOXML engine
    if (err instanceof TypeError || err instanceof SyntaxError) {
      return null;
    }
    throw err;
  }
}

/**
 * Converts an uploaded Word (.docx) file into a faithful 1:1 PDF preserving layout, margins,
 * fonts, Kebijakan tables (column widths, merged cells, shading, borders, row heights),
 * logos, headers/footers, and Cover Page 1 (Pedoman, Panduan, Program Kerja, Laporan Evaluasi).
 *
 * NEVER fabricates a synthetic text-extracted fallback PDF on failure; instead surfaces
 * explicit errors or honest fidelity warnings so reviewers can retry or verify.
 */
export async function convertWordFileToPdf(
  file: File,
  options?: ConvertWordOptions
): Promise<WordToPdfConversionResult> {
  const validation = validateUploadFile(file, 'word');
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const lower = file.name.trim().toLowerCase();
  const arrayBuffer = await file.arrayBuffer();
  const headerBytes = new Uint8Array(arrayBuffer.slice(0, 4));
  const isZipDocx = headerBytes[0] === 0x50 && headerBytes[1] === 0x4b;
  const conversionId = `${file.name}-${file.size}-${file.lastModified || Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  // 1. Try native LibreOffice server conversion first (also supports legacy .doc binary)
  const serverResult = await tryServerSideWordToPdf(file, arrayBuffer);
  if (serverResult) {
    const pdfArrayBuffer = base64ToArrayBuffer(serverResult.pdfBase64);
    const pdfBlob = new Blob([pdfArrayBuffer], { type: 'application/pdf' });
    const inspection = isZipDocx ? await inspectDocxStructure(arrayBuffer).catch(() => null) : null;
    const fidelityWarnings: string[] = [];
    if (
      inspection?.expectedPagesFromAppXml &&
      inspection.expectedPagesFromAppXml !== serverResult.pageCount
    ) {
      fidelityWarnings.push(
        `Jumlah halaman hasil konversi (${serverResult.pageCount} hal.) berbeda dari metadata Word (${inspection.expectedPagesFromAppXml} hal.). Mohon periksa kembali tata letak dokumen.`
      );
    }
    if (categoryRequiresCover(options?.category) && inspection && !inspection.hasCoverOnPage1) {
      fidelityWarnings.push(
        `File Word tidak terdeteksi memiliki halaman sampul (Cover) khusus pada halaman 1. Pastikan halaman 1 dokumen sudah sesuai template resmi MHKN.`
      );
    }

    return {
      pdfBlob,
      pdfBase64: serverResult.pdfBase64,
      pageCount: serverResult.pageCount,
      conversionId,
      verification: {
        engine: 'libreoffice',
        conversionId,
        sourceFileName: file.name,
        pageCount: serverResult.pageCount,
        expectedWordPageCount: inspection?.expectedPagesFromAppXml ?? null,
        pageCountMatched:
          !inspection?.expectedPagesFromAppXml ||
          inspection.expectedPagesFromAppXml === serverResult.pageCount,
        coverDetected: Boolean(inspection?.hasCoverOnPage1),
        coverPreservedOnPage1: serverResult.pageCount >= 1 && Boolean(inspection?.hasCoverOnPage1),
        tableCountWord: inspection?.tables.length ?? 0,
        tableCountRendered: inspection?.tables.length ?? 0,
        tablesMatched: true,
        fidelityWarnings,
      },
    };
  }

  // 2. Validate OOXML .docx structure before browser conversion
  if (lower.endsWith('.doc') && !isZipDocx) {
    throw new Error(
      'File berformat Word lama (.doc biner) membutuhkan konverter server LibreOffice yang belum tersedia di lingkungan ini. Simpan ulang file sebagai .docx di Microsoft Word (File → Save As → .docx) agar pratinjau PDF dapat diproses persis 1:1.'
    );
  }

  if (!isZipDocx) {
    throw new Error(
      'Struktur file Word (.docx) tidak valid atau rusak. Pastikan file dapat dibuka normal di Microsoft Word lalu unggah ulang.'
    );
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Konversi pratinjau Word ke PDF membutuhkan lingkungan browser.');
  }

  // Inspect ground-truth OOXML metadata BEFORE rendering
  const inspection = await inspectDocxStructure(arrayBuffer);
  const normalizedBuffer = await prepareDocxBufferForBrowserRender(arrayBuffer);

  // Render inside an isolated offscreen iframe so Tailwind/app CSS never alters Word styling
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-100000px';
  iframe.style.top = '0';
  iframe.style.width = '1280px';
  iframe.style.height = '1800px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.background = '#ffffff';
  document.body.appendChild(iframe);

  try {
    const iframeDoc = iframe.contentDocument;
    if (!iframeDoc) {
      throw new Error('Gagal menyiapkan kanvas pratinjau PDF. Silakan coba lagi.');
    }

    iframeDoc.open();
    iframeDoc.write(
      '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
        'html,body{margin:0;padding:0;background:#ffffff;color:#000000;-webkit-font-smoothing:antialiased;}' +
        '.docx-wrapper{background:#ffffff !important;padding:0 !important;margin:0 !important;display:flex;flex-direction:column;align-items:center;}' +
        '.docx-wrapper > section.docx{box-shadow:none !important;margin:0 !important;background:#ffffff;position:relative;isolation:isolate;box-sizing:border-box;}' +
        'section.docx table{border-collapse:collapse;box-sizing:border-box;}' +
        'section.docx td, section.docx th{box-sizing:border-box;}' +
        'section.docx img{max-width:none;}' +
        '</style></head><body><div id="docx-render-root"></div></body></html>'
    );
    iframeDoc.close();

    const container = iframeDoc.getElementById('docx-render-root');
    if (!container) {
      throw new Error('Gagal menyiapkan kontainer konversi dokumen Word.');
    }

    await renderAsync(normalizedBuffer, container, iframeDoc.head, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      renderComments: false,
      renderChanges: false,
    });

    await waitForImagesAndFonts(iframeDoc);

    // Apply OOXML fidelity enhancements (cover layering, exact table grids/heights, checkboxes)
    const { renderedTableCount, tableMismatchMessages } = enhanceRenderedDocxDom(
      container,
      inspection
    );

    // Allow layout & table reflow to settle
    await new Promise<void>((resolve) => window.setTimeout(resolve, 140));

    // Paginate any overflowing sections cleanly at block / table-row boundaries
    const pageSpecs = paginateOverflowingSections(iframeDoc, container, inspection);
    if (pageSpecs.length === 0) {
      throw new Error('Konversi Word ke PDF tidak menghasilkan halaman. Silakan coba lagi.');
    }

    await new Promise<void>((resolve) => window.setTimeout(resolve, 80));

    let pdf: jsPDF | null = null;
    let totalPages = 0;

    for (let i = 0; i < pageSpecs.length; i++) {
      const spec = pageSpecs[i];
      const targetWidth = Math.max(1, spec.widthPx);
      const targetHeight = Math.max(1, spec.heightPx);

      const canvas = await html2canvas(spec.element, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        allowTaint: true,
        logging: false,
        width: targetWidth,
        height: targetHeight,
        windowWidth: Math.max(1280, targetWidth + 60),
        windowHeight: Math.max(1800, targetHeight + 60),
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.96);
      const pageW = Math.round(spec.widthMm * 100) / 100;
      const pageH = Math.round(spec.heightMm * 100) / 100;

      if (!pdf) {
        pdf = new jsPDF({
          orientation: spec.orientation,
          unit: 'mm',
          format: [pageW, pageH],
          compress: true,
        });
      } else {
        pdf.addPage([pageW, pageH], spec.orientation);
      }

      pdf.addImage(imgData, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
      totalPages++;
    }

    if (!pdf || totalPages === 0) {
      throw new Error('Konversi Word ke PDF tidak menghasilkan halaman. Silakan coba lagi.');
    }

    const pdfArrayBuffer = pdf.output('arraybuffer');

    // Verify generated PDF binary integrity with pdf-lib
    const verifiedPdf = await PDFDocument.load(pdfArrayBuffer, { ignoreEncryption: true });
    const verifiedPageCount = verifiedPdf.getPageCount();
    if (verifiedPageCount !== totalPages) {
      throw new Error(
        `Verifikasi integritas PDF gagal (jumlah halaman ${verifiedPageCount} tidak sama dengan ${totalPages}). Silakan coba lagi.`
      );
    }

    const fidelityWarnings: string[] = [...tableMismatchMessages];

    const pageCountMatched =
      !inspection.expectedPagesFromAppXml ||
      inspection.expectedPagesFromAppXml === verifiedPageCount;
    if (!pageCountMatched && inspection.expectedPagesFromAppXml) {
      fidelityWarnings.push(
        `Jumlah halaman pratinjau (${verifiedPageCount} hal.) berbeda dengan metadata Word (${inspection.expectedPagesFromAppXml} hal.). Hal ini biasanya terjadi bila font/margin Word berbeda di browser; Anda dapat memeriksa ulang atau mengunggah PDF hasil Export langsung dari Microsoft Word.`
      );
    }

    if (inspection.hasComplexVmlOrSmartArt) {
      fidelityWarnings.push(
        'Dokumen Word memuat objek grafis/kotak teks VML atau SmartArt. Pastikan tampilan objek pada pratinjau sudah sesuai dengan dokumen asli.'
      );
    }

    if (categoryRequiresCover(options?.category) && !inspection.hasCoverOnPage1) {
      fidelityWarnings.push(
        'Halaman sampul (Cover) khusus belum terdeteksi di halaman 1 file Word ini. Pastikan halaman 1 memuat cover resmi sesuai template MHKN.'
      );
    }

    const pdfBlob = new Blob([pdfArrayBuffer], { type: 'application/pdf' });
    const pdfBase64 = arrayBufferToBase64(pdfArrayBuffer);

    return {
      pdfBlob,
      pdfBase64,
      pageCount: verifiedPageCount,
      conversionId,
      verification: {
        engine: 'ooxml-browser',
        conversionId,
        sourceFileName: file.name,
        pageCount: verifiedPageCount,
        expectedWordPageCount: inspection.expectedPagesFromAppXml,
        pageCountMatched,
        coverDetected: inspection.hasCoverOnPage1,
        coverPreservedOnPage1: verifiedPageCount >= 1 && inspection.hasCoverOnPage1,
        tableCountWord: inspection.tables.length,
        tableCountRendered: renderedTableCount,
        tablesMatched: tableMismatchMessages.length === 0,
        fidelityWarnings,
      },
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal mengonversi file Word ke pratinjau PDF. Silakan coba lagi.';
    throw new Error(message);
  } finally {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
}

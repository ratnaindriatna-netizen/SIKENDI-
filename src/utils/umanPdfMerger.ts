import { PDFDocument } from 'pdf-lib';
import type { UmandEvidenceCategory } from '../types/qr';

export const UMAND_EVIDENCE_CATEGORY_META: Array<{
  key: UmandEvidenceCategory;
  label: string;
  shortLabel: string;
  required: boolean;
  helper: string;
}> = [
  {
    key: 'undangan',
    label: '1. Undangan (PDF)',
    shortLabel: 'Undangan',
    required: true,
    helper: 'Unggah surat/memo undangan kegiatan sosialisasi atau rapat dalam format PDF.',
  },
  {
    key: 'materi',
    label: '2. Materi (PDF)',
    shortLabel: 'Materi',
    required: true,
    helper: 'Unggah bahan presentasi / materi sosialisasi atau pelatihan dalam format PDF.',
  },
  {
    key: 'daftar_hadir',
    label: '3. Daftar Hadir / Absensi (PDF)',
    shortLabel: 'Daftar Hadir/Absensi',
    required: true,
    helper: 'Unggah scan daftar hadir / absensi peserta yang ditandatangani dalam format PDF.',
  },
  {
    key: 'notulen',
    label: '4. Notulen (PDF)',
    shortLabel: 'Notulen',
    required: true,
    helper: 'Unggah Formulir Notulen resmi yang telah diisi dan discan dalam format PDF.',
  },
  {
    key: 'dokumentasi',
    label: '5. Dokumentasi (PDF — Opsional)',
    shortLabel: 'Dokumentasi',
    required: false,
    helper: 'Opsional: unggah kompilasi foto/dokumentasi kegiatan dalam format PDF.',
  },
];

export function isPdfFileName(fileName: string): boolean {
  return fileName.trim().toLowerCase().endsWith('.pdf');
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const binary =
    typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToPdfDataUrl(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return `data:application/pdf;base64,${btoa(binary)}`;
  }
  return `data:application/pdf;base64,${Buffer.from(bytes).toString('base64')}`;
}

export interface MergeablePdfSource {
  label: string;
  fileName: string;
  dataUrl: string;
}

export interface MergedUmandPdfResult {
  ok: boolean;
  dataUrl?: string;
  bytes?: Uint8Array;
  pageCount: number;
  mergedFileCount: number;
  skippedFiles: string[];
  error?: string;
}

/**
 * Merges multiple uploaded UMAN evidence PDFs into one unified PDF document using pdf-lib
 * for the "Lihat Seluruh Bukti UMAN" combined preview and download feature.
 */
export async function mergeUmandEvidencePdfs(
  sources: MergeablePdfSource[]
): Promise<MergedUmandPdfResult> {
  if (sources.length === 0) {
    return {
      ok: false,
      pageCount: 0,
      mergedFileCount: 0,
      skippedFiles: [],
      error: 'Belum ada file PDF bukti UMAN yang tersedia untuk digabungkan.',
    };
  }

  try {
    const mergedDoc = await PDFDocument.create();
    let mergedFileCount = 0;
    const skippedFiles: string[] = [];

    for (const src of sources) {
      try {
        const bytes = dataUrlToUint8Array(src.dataUrl);
        const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const copiedPages = await mergedDoc.copyPages(srcDoc, srcDoc.getPageIndices());
        for (const page of copiedPages) {
          mergedDoc.addPage(page);
        }
        mergedFileCount += 1;
      } catch {
        skippedFiles.push(src.fileName || src.label);
      }
    }

    if (mergedFileCount === 0 || mergedDoc.getPageCount() === 0) {
      return {
        ok: false,
        pageCount: 0,
        mergedFileCount: 0,
        skippedFiles,
        error: 'File PDF yang diunggah tidak dapat dibaca untuk penggabungan preview.',
      };
    }

    const savedBytes = await mergedDoc.save();
    return {
      ok: true,
      bytes: savedBytes,
      dataUrl: uint8ArrayToPdfDataUrl(savedBytes),
      pageCount: mergedDoc.getPageCount(),
      mergedFileCount,
      skippedFiles,
    };
  } catch (err) {
    return {
      ok: false,
      pageCount: 0,
      mergedFileCount: 0,
      skippedFiles: [],
      error: err instanceof Error ? err.message : 'Gagal menggabungkan dokumen PDF bukti UMAN.',
    };
  }
}

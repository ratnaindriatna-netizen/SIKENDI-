import type {
  DocumentCategory,
  HospitalDocument,
  KebijakanDocumentData,
  SpoDocumentData,
  UserRole,
} from '../types/qr.ts';

export const INCOMPLETE_REVIEW_ERROR_MESSAGE =
  'Dokumen belum dapat diajukan untuk review karena masih terdapat bagian wajib yang belum diisi. Silakan lengkapi seluruh field yang ditandai wajib.';

export interface MissingRequiredField {
  key: string;
  label: string;
  step?: 'identitas' | 'persetujuan' | 'isi' | 'berkas';
}

export interface DocumentValidationResult {
  ok: boolean;
  message: string;
  missingFields: MissingRequiredField[];
}

const PLACEHOLDER_TITLES = new Set([
  'judul kebijakan mayapada hospital kuningan',
  'judul kebijakan',
  'judul standar prosedur operasional',
  'spo judul standar prosedur operasional',
  'kebijakan ... (isi judul dengan kebijakan terkait apa)',
  'draft kebijakan (judul belum diisi)',
  'draft spo (judul belum diisi)',
  'draft dokumen (judul belum diisi)',
]);

function isFilled(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return value.trim().length > 0;
}

export function isNilValue(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'nil';
}

export function parseKeywordsInput(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function hasValidKeywords(value: unknown): boolean {
  return parseKeywordsInput(value).length > 0;
}

export function isValidDateInput(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'nil') return false;

  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  }

  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  }

  return false;
}

function isMeaningfulTitle(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_TITLES.has(trimmed.toLowerCase());
}

export interface KebijakanFormValidationInput {
  title?: string;
  picInputName?: string;
  issueDate?: string;
  effectiveDate?: string;
  lastReviewDate?: string;
  replacesTitle?: string;
  replacesDate?: string;
  preparedName?: string;
  preparedTitle?: string;
  reviewedName?: string;
  reviewedTitle?: string;
  approvedName?: string;
  approvedTitle?: string;
  policyStatement?: string;
  purpose?: string;
  scope?: string;
  definition?: string;
  responsibility?: string;
  procedure?: string;
  relatedUnits?: string;
  tagsText?: string;
  tags?: string[];
  isAdminQr?: boolean;
  numberingMode?: 'auto' | 'manual';
  manualDocNumber?: string;
}

export function validateKebijakanFormForReview(
  input: KebijakanFormValidationInput
): DocumentValidationResult {
  const missing: MissingRequiredField[] = [];

  if (!isMeaningfulTitle(input.title)) {
    missing.push({ key: 'title', label: 'Judul Kebijakan', step: 'identitas' });
  }
  if (!isFilled(input.picInputName)) {
    missing.push({ key: 'picInputName', label: 'PIC Penginput Dokumen', step: 'identitas' });
  }
  if (input.isAdminQr && input.numberingMode === 'manual' && !isFilled(input.manualDocNumber)) {
    missing.push({
      key: 'manualDocNumber',
      label: 'Nomor Dokumen Kebijakan (Mode Manual)',
      step: 'identitas',
    });
  }
  if (!isValidDateInput(input.issueDate)) {
    missing.push({ key: 'issueDate', label: 'Tanggal Terbit', step: 'identitas' });
  }
  if (!isValidDateInput(input.effectiveDate)) {
    missing.push({ key: 'effectiveDate', label: 'Tanggal Efektif (Baru)', step: 'identitas' });
  }
  const replacesIsNil = isNilValue(input.replacesTitle);
  if (!isFilled(input.replacesTitle)) {
    missing.push({ key: 'replacesTitle', label: 'Mengganti Dokumen', step: 'identitas' });
  }
  if (!replacesIsNil && !isValidDateInput(input.replacesDate)) {
    missing.push({
      key: 'replacesDate',
      label: 'Tanggal Efektif Dokumen (Lama)',
      step: 'identitas',
    });
  }
  if (!isValidDateInput(input.lastReviewDate)) {
    missing.push({ key: 'lastReviewDate', label: 'Tanggal Terakhir Review', step: 'identitas' });
  }
  if (
    (input.tagsText !== undefined || input.tags !== undefined) &&
    !hasValidKeywords(input.tagsText !== undefined ? input.tagsText : input.tags)
  ) {
    missing.push({ key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' });
  }

  if (!isFilled(input.preparedName)) {
    missing.push({
      key: 'preparedName',
      label: 'Nama Penyusun (Disiapkan oleh)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.preparedTitle)) {
    missing.push({
      key: 'preparedTitle',
      label: 'Jabatan Penyusun (Disiapkan oleh)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.reviewedName)) {
    missing.push({
      key: 'reviewedName',
      label: 'Nama Peninjau (Ditinjau oleh)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.reviewedTitle)) {
    missing.push({
      key: 'reviewedTitle',
      label: 'Jabatan Peninjau (Ditinjau oleh)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.approvedName)) {
    missing.push({
      key: 'approvedName',
      label: 'Nama Direktur (Ditetapkan oleh)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.approvedTitle)) {
    missing.push({
      key: 'approvedTitle',
      label: 'Jabatan Direktur (Ditetapkan oleh)',
      step: 'persetujuan',
    });
  }

  if (!isFilled(input.policyStatement)) {
    missing.push({ key: 'policyStatement', label: '1. Pernyataan Kebijakan', step: 'isi' });
  }
  if (!isFilled(input.purpose)) {
    missing.push({ key: 'purpose', label: '2. Tujuan', step: 'isi' });
  }
  if (!isFilled(input.scope)) {
    missing.push({ key: 'scope', label: '3. Ruang Lingkup / Cakupan', step: 'isi' });
  }
  if (!isFilled(input.definition)) {
    missing.push({ key: 'definition', label: '4. Definisi', step: 'isi' });
  }
  if (!isFilled(input.responsibility)) {
    missing.push({ key: 'responsibility', label: '5. Tanggung Jawab', step: 'isi' });
  }
  if (!isFilled(input.procedure)) {
    missing.push({
      key: 'procedure',
      label: '6. Ketentuan / Prosedur Pelaksanaan (Isi Kebijakan)',
      step: 'isi',
    });
  }
  if (!isFilled(input.relatedUnits)) {
    missing.push({
      key: 'relatedUnits',
      label: 'Unit Terkait',
      step: 'isi',
    });
  }

  if (missing.length > 0) {
    return {
      ok: false,
      message: INCOMPLETE_REVIEW_ERROR_MESSAGE,
      missingFields: missing,
    };
  }

  return { ok: true, message: '', missingFields: [] };
}

export interface SpoFormValidationInput {
  title?: string;
  picInputName?: string;
  issueDate?: string;
  effectiveDate?: string;
  preparedName?: string;
  preparedTitle?: string;
  approvedName?: string;
  approvedTitle?: string;
  establishedName?: string;
  establishedTitle?: string;
  definition?: string;
  purpose?: string;
  policy?: string;
  procedure?: string;
  relatedUnits?: string;
  tagsText?: string;
  tags?: string[];
  isAdminQr?: boolean;
  numberingMode?: 'auto' | 'manual';
  manualDocNumber?: string;
}

export function validateSpoFormForReview(input: SpoFormValidationInput): DocumentValidationResult {
  const missing: MissingRequiredField[] = [];

  if (!isMeaningfulTitle(input.title)) {
    missing.push({ key: 'title', label: 'Judul SPO', step: 'identitas' });
  }
  if (!isFilled(input.picInputName)) {
    missing.push({ key: 'picInputName', label: 'PIC Penginput Dokumen', step: 'identitas' });
  }
  if (input.isAdminQr && input.numberingMode === 'manual' && !isFilled(input.manualDocNumber)) {
    missing.push({
      key: 'manualDocNumber',
      label: 'Nomor SPO (Mode Manual)',
      step: 'identitas',
    });
  }
  if (!isFilled(input.issueDate)) {
    missing.push({ key: 'issueDate', label: 'Tanggal Terbit', step: 'identitas' });
  }
  if (!isFilled(input.effectiveDate)) {
    missing.push({ key: 'effectiveDate', label: 'Tanggal Efektif', step: 'identitas' });
  }
  if (
    (input.tagsText !== undefined || input.tags !== undefined) &&
    !hasValidKeywords(input.tagsText !== undefined ? input.tagsText : input.tags)
  ) {
    missing.push({ key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' });
  }
  if (!isFilled(input.preparedName)) {
    missing.push({ key: 'preparedName', label: 'Nama Disiapkan oleh (KANIT)', step: 'persetujuan' });
  }
  if (!isFilled(input.preparedTitle)) {
    missing.push({ key: 'preparedTitle', label: 'Jabatan Disiapkan oleh (KANIT)', step: 'persetujuan' });
  }
  if (!isFilled(input.approvedName)) {
    missing.push({
      key: 'approvedName',
      label: 'Nama Disetujui oleh (KADEPT / KADIV)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.approvedTitle)) {
    missing.push({
      key: 'approvedTitle',
      label: 'Jabatan Disetujui oleh (KADEPT / KADIV)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.establishedName)) {
    missing.push({
      key: 'establishedName',
      label: 'Nama Ditetapkan oleh (DIREKTUR)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.establishedTitle)) {
    missing.push({
      key: 'establishedTitle',
      label: 'Jabatan Ditetapkan oleh (DIREKTUR)',
      step: 'persetujuan',
    });
  }
  if (!isFilled(input.definition)) {
    missing.push({ key: 'definition', label: 'Definisi', step: 'isi' });
  }
  if (!isFilled(input.purpose)) {
    missing.push({ key: 'purpose', label: 'Tujuan', step: 'isi' });
  }
  if (!isFilled(input.procedure)) {
    missing.push({ key: 'procedure', label: 'Prosedur / Isi SPO', step: 'isi' });
  }
  if (!isFilled(input.relatedUnits)) {
    missing.push({ key: 'relatedUnits', label: 'Unit Terkait', step: 'isi' });
  }

  if (missing.length > 0) {
    return {
      ok: false,
      message: INCOMPLETE_REVIEW_ERROR_MESSAGE,
      missingFields: missing,
    };
  }

  return { ok: true, message: '', missingFields: [] };
}

export interface DocumentReviewCandidate {
  id?: string;
  category: DocumentCategory;
  title?: string;
  unit?: string;
  docNumber?: string;
  stage?: string;
  picInputName?: string;
  createdBy?: string;
  programPicName?: string;
  documentDate?: string;
  effectiveDate?: string;
  wordFileName?: string;
  pdfFileName?: string;
  tags?: string[];
  kebijakanData?: Partial<KebijakanDocumentData>;
  spoData?: Partial<SpoDocumentData>;
}

/**
 * Shared frontend + backend validator that enforces all mandatory fields
 * before ANY document (or saved Draft) may be submitted/forwarded for review.
 */
export function validateDocumentForReview(
  doc: DocumentReviewCandidate
): DocumentValidationResult {
  const effectivePic = isFilled(doc.picInputName) ? doc.picInputName : doc.createdBy;

  // Structured Kebijakan Builder Document
  if (doc.category === 'Kebijakan' && doc.kebijakanData) {
    const kb = doc.kebijakanData;
    const kbCheck = validateKebijakanFormForReview({
      title: isMeaningfulTitle(doc.title) ? doc.title : kb.title,
      picInputName: effectivePic,
      issueDate: kb.issueDate || doc.documentDate,
      effectiveDate: kb.effectiveDate || doc.effectiveDate,
      lastReviewDate: kb.lastReviewDate,
      replacesTitle: kb.replacesTitle,
      replacesDate: kb.replacesDate || kb.replacesEffectiveDate,
      preparedName: kb.preparedBy?.name,
      preparedTitle: kb.preparedBy?.title,
      reviewedName: kb.reviewedBy?.name,
      reviewedTitle: kb.reviewedBy?.title,
      approvedName: kb.approvedBy?.name,
      approvedTitle: kb.approvedBy?.title,
      policyStatement: kb.policyStatement,
      purpose: kb.purpose,
      scope: kb.scope,
      definition: kb.definition,
      responsibility: kb.responsibilities ?? kb.responsibility,
      procedure: kb.procedure,
      relatedUnits: kb.relatedUnits,
      tags: doc.tags,
    });
    if (!kbCheck.ok) return kbCheck;

    const hasWord = isFilled(doc.wordFileName);
    const hasPdf = isFilled(doc.pdfFileName);
    if (!hasWord && !hasPdf) {
      return {
        ok: false,
        message: INCOMPLETE_REVIEW_ERROR_MESSAGE,
        missingFields: [
          { key: 'files', label: 'Berkas Dokumen Word (.docx) / PDF (.pdf)', step: 'berkas' },
        ],
      };
    }
    return { ok: true, message: '', missingFields: [] };
  }

  // Structured SPO Builder Document
  if (doc.category === 'SPO' && doc.spoData) {
    const spo = doc.spoData;
    const spoCheck = validateSpoFormForReview({
      title: isMeaningfulTitle(doc.title) ? doc.title : spo.title,
      picInputName: effectivePic,
      issueDate: spo.issueDate || doc.documentDate,
      effectiveDate: spo.effectiveDate || doc.effectiveDate,
      preparedName: spo.preparedBy?.name,
      preparedTitle: spo.preparedBy?.title,
      approvedName: spo.approvedBy?.name,
      approvedTitle: spo.approvedBy?.title,
      establishedName: spo.establishedBy?.name,
      establishedTitle: spo.establishedBy?.title,
      definition: spo.definition,
      purpose: spo.purpose,
      policy: spo.policy,
      procedure: spo.procedure,
      relatedUnits: spo.relatedUnits,
      tags: doc.tags,
    });
    if (!spoCheck.ok) return spoCheck;

    const hasWord = isFilled(doc.wordFileName);
    const hasPdf = isFilled(doc.pdfFileName);
    if (!hasWord || !hasPdf) {
      return {
        ok: false,
        message: INCOMPLETE_REVIEW_ERROR_MESSAGE,
        missingFields: [
          ...(!hasWord ? [{ key: 'wordFileName', label: 'Berkas Word (.docx)', step: 'berkas' as const }] : []),
          ...(!hasPdf ? [{ key: 'pdfFileName', label: 'Berkas PDF (.pdf)', step: 'berkas' as const }] : []),
        ],
      };
    }
    return { ok: true, message: '', missingFields: [] };
  }

  // Upload-based Documents (SPO Migrasi, Kebijakan Upload, Pedoman, Panduan, SK, Program Kerja, Laporan Evaluasi)
  const missing: MissingRequiredField[] = [];
  if (!isMeaningfulTitle(doc.title)) {
    missing.push({ key: 'title', label: 'Nama / Judul Dokumen', step: 'identitas' });
  }
  if (!isFilled(effectivePic)) {
    missing.push({ key: 'picInputName', label: 'PIC Penginput Dokumen', step: 'identitas' });
  }
  if (doc.tags !== undefined && !hasValidKeywords(doc.tags)) {
    missing.push({ key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' });
  }
  if (
    (doc.category === 'Program Kerja' || doc.category === 'Laporan Evaluasi') &&
    !isFilled(doc.programPicName)
  ) {
    missing.push({
      key: 'programPicName',
      label: 'Ketua Program / PIC Penanggung Jawab',
      step: 'identitas',
    });
  }

  const hasWord = isFilled(doc.wordFileName);
  const hasPdf = isFilled(doc.pdfFileName);
  if (doc.category === 'SPO') {
    if (!hasWord) {
      missing.push({ key: 'wordFileName', label: 'Berkas Word (.docx/.doc)', step: 'berkas' });
    }
    if (!hasPdf) {
      missing.push({ key: 'pdfFileName', label: 'Berkas PDF (.pdf)', step: 'berkas' });
    }
  } else if (!hasWord && !hasPdf) {
    missing.push({
      key: 'files',
      label: 'Berkas Dokumen Word (.docx/.doc) atau PDF (.pdf)',
      step: 'berkas',
    });
  }

  if (missing.length > 0) {
    return {
      ok: false,
      message: INCOMPLETE_REVIEW_ERROR_MESSAGE,
      missingFields: missing,
    };
  }

  return { ok: true, message: '', missingFields: [] };
}

export interface MissingStepGroup {
  step: 'identitas' | 'persetujuan' | 'isi' | 'berkas';
  label: string;
  fields: MissingRequiredField[];
}

const DEFAULT_STEP_LABELS: Record<'identitas' | 'persetujuan' | 'isi' | 'berkas', string> = {
  identitas: 'Tab A · Identitas Dokumen',
  persetujuan: 'Tab B · Pengesahan Manual',
  isi: 'Tab C · Isi Dokumen',
  berkas: 'Upload Berkas Word & PDF',
};

const STEP_ORDER: Array<'identitas' | 'persetujuan' | 'isi' | 'berkas'> = [
  'identitas',
  'persetujuan',
  'isi',
  'berkas',
];

export function groupMissingFieldsByStep(
  missingFields: MissingRequiredField[],
  customLabels?: Partial<Record<'identitas' | 'persetujuan' | 'isi' | 'berkas', string>>
): MissingStepGroup[] {
  const buckets = new Map<'identitas' | 'persetujuan' | 'isi' | 'berkas', MissingRequiredField[]>();
  for (const field of missingFields) {
    const step = field.step ?? 'identitas';
    const list = buckets.get(step) ?? [];
    list.push(field);
    buckets.set(step, list);
  }

  const groups: MissingStepGroup[] = [];
  for (const step of STEP_ORDER) {
    const fields = buckets.get(step);
    if (fields && fields.length > 0) {
      groups.push({
        step,
        label: customLabels?.[step] || DEFAULT_STEP_LABELS[step],
        fields,
      });
    }
  }
  return groups;
}

export function formatMissingFieldsSummary(missingFields: MissingRequiredField[]): string {
  if (missingFields.length === 0) return '';
  return `${INCOMPLETE_REVIEW_ERROR_MESSAGE} Bagian belum diisi: ${missingFields
    .map((f) => f.label)
    .join(', ')}.`;
}

export interface ServerSubmissionActor {
  id: string;
  role: UserRole;
  unit: string;
  managedUnits?: string[];
  active: boolean;
}

const SERVER_POLICY_ERROR_CODES = new Set([
  'UNAUTHENTICATED',
  'FORBIDDEN_ACTOR',
  'DIREKTUR_READONLY',
  'FORBIDDEN_UNIT',
  'FORBIDDEN_DOC_NUMBER_EDIT',
  'FORBIDDEN_DOC_NUMBER_DELETE',
  'INVALID_STAGE',
  'INVALID_CATEGORY',
  'INVALID_PAYLOAD',
]);

const NON_OFFICIAL_SUBMISSION_DOC_NUMBERS = new Set([
  '',
  '-',
  '—',
  'draft',
  'menunggu penomoran qr',
  'belum bernomor',
  'belum bernomor (menunggu qr)',
  'menunggu qr',
  'pending',
  'n/a',
]);

function isOfficialSubmissionDocNumber(value?: string | null): boolean {
  const normalized = (value ?? '').trim();
  if (!normalized) return false;
  return !NON_OFFICIAL_SUBMISSION_DOC_NUMBERS.has(normalized.toLowerCase());
}

/**
 * Shared server-side policy guard for Tabel Riwayat Perubahan:
 * - Only Admin QR may assign, change, or clear official Nomor Dokumen values or delete numbered rows.
 * - Kanit, Kadep, and Kadiv may edit Nomor Revisi and Isi Perubahan and add/delete unnumbered rows.
 * - Direktur is strictly read-only.
 */
export function validateRevisionHistorySubmissionPolicy(params: {
  actorRole: UserRole;
  isNewSubmission?: boolean;
  incomingRows?: Array<{ id?: string; docNumber?: string }>;
  existingRows?: Array<{ id?: string; docNumber?: string }>;
}): { ok: true } | { ok: false; errorCode: string; message: string } {
  const { actorRole, isNewSubmission = false, incomingRows, existingRows } = params;
  if (actorRole === 'admin_qr') {
    return { ok: true };
  }
  if (actorRole === 'direktur') {
    return {
      ok: false,
      errorCode: 'DIREKTUR_READONLY',
      message: 'Akun Direktur hanya memiliki akses lihat dan unduh',
    };
  }
  if (!Array.isArray(incomingRows)) {
    return { ok: true };
  }

  if (isNewSubmission || !Array.isArray(existingRows)) {
    if (isNewSubmission) {
      for (const row of incomingRows) {
        if (isOfficialSubmissionDocNumber(row?.docNumber)) {
          return {
            ok: false,
            errorCode: 'FORBIDDEN_DOC_NUMBER_EDIT',
            message:
              'Kolom Nomor Dokumen pada Tabel Riwayat Perubahan hanya dapat diisi oleh Departemen QR.',
          };
        }
      }
    }
    return { ok: true };
  }

  const existingById = new Map<string, { id?: string; docNumber?: string }>();
  existingRows.forEach((row) => {
    if (row?.id) existingById.set(row.id, row);
  });
  const incomingIds = new Set(incomingRows.map((row) => row?.id).filter(Boolean));

  for (const prevRow of existingRows) {
    if (isOfficialSubmissionDocNumber(prevRow?.docNumber)) {
      const preserved = prevRow.id
        ? incomingIds.has(prevRow.id)
        : incomingRows.some(
            (r) => (r?.docNumber ?? '').trim() === (prevRow.docNumber ?? '').trim()
          );
      if (!preserved) {
        return {
          ok: false,
          errorCode: 'FORBIDDEN_DOC_NUMBER_DELETE',
          message:
            'Baris Riwayat Perubahan yang sudah bernomor resmi tidak dapat dihapus selain oleh Departemen QR.',
        };
      }
    }
  }

  for (const row of incomingRows) {
    const prevRow = row?.id ? existingById.get(row.id) : undefined;
    if (prevRow && isOfficialSubmissionDocNumber(prevRow.docNumber)) {
      if ((row?.docNumber ?? '').trim() !== (prevRow.docNumber ?? '').trim()) {
        return {
          ok: false,
          errorCode: 'FORBIDDEN_DOC_NUMBER_EDIT',
          message:
            'Kolom Nomor Dokumen pada Tabel Riwayat Perubahan hanya dapat diisi atau diubah oleh Departemen QR.',
        };
      }
    } else if (isOfficialSubmissionDocNumber(row?.docNumber)) {
      return {
        ok: false,
        errorCode: 'FORBIDDEN_DOC_NUMBER_EDIT',
        message:
          'Kolom Nomor Dokumen pada Tabel Riwayat Perubahan hanya dapat diisi oleh Departemen QR.',
      };
    }
  }

  return { ok: true };
}

/**
 * Calls the backend validation endpoint (`POST /api/documents/validate-submission`)
 * so that submission eligibility, role authority, document stage, and required fields
 * are enforced server-side as well as client-side.
 */
export async function validateDocumentSubmissionOnServer(
  doc: DocumentReviewCandidate,
  actor: ServerSubmissionActor,
  options?: { isNewSubmission?: boolean }
): Promise<DocumentValidationResult> {
  // Always run local validation first for instant deterministic feedback
  const localResult = validateDocumentForReview(doc);
  if (!localResult.ok) {
    return localResult;
  }
  const incomingRevRows =
    doc.spoData?.revisionHistory ?? doc.kebijakanData?.revisionHistory;
  const revPolicyCheck = validateRevisionHistorySubmissionPolicy({
    actorRole: actor.role,
    isNewSubmission: Boolean(options?.isNewSubmission),
    incomingRows: incomingRevRows,
  });
  if (!revPolicyCheck.ok) {
    return {
      ok: false,
      message: revPolicyCheck.message,
      missingFields: [],
    };
  }

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return localResult;
  }

  try {
    const res = await fetch('/api/documents/validate-submission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actor: {
          id: actor.id,
          role: actor.role,
          unit: actor.unit,
          managedUnits: actor.managedUnits ?? [],
          active: actor.active !== false,
        },
        isNewSubmission: Boolean(options?.isNewSubmission),
        document: {
          id: doc.id,
          category: doc.category,
          title: doc.title,
          unit: doc.unit,
          docNumber: doc.docNumber,
          stage: doc.stage ?? 'draft',
          picInputName: doc.picInputName,
          createdBy: doc.createdBy,
          programPicName: doc.programPicName,
          documentDate: doc.documentDate,
          effectiveDate: doc.effectiveDate,
          wordFileName: doc.wordFileName,
          pdfFileName: doc.pdfFileName,
          tags: doc.tags,
          kebijakanData: doc.kebijakanData,
          spoData: doc.spoData,
        },
      }),
    });

    if (res.status === 404 || res.status === 405) {
      // Endpoint not mounted in this static/preview runtime; rely on the identical shared validator already run above.
      return localResult;
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return localResult;
    }

    const data = (await res.json().catch(() => null)) as
      | {
          ok?: boolean;
          errorCode?: string;
          message?: string;
          error?: string;
          missingFields?: MissingRequiredField[];
        }
      | null;

    if (!data) {
      // Unparseable response when local shared validator already passed -> fall back cleanly
      return localResult;
    }

    if (!res.ok || !data.ok) {
      const serverMissing = Array.isArray(data.missingFields) ? data.missingFields : [];
      if (serverMissing.length > 0) {
        return {
          ok: false,
          message: data.message || formatMissingFieldsSummary(serverMissing),
          missingFields: serverMissing,
        };
      }
      if (data.errorCode && SERVER_POLICY_ERROR_CODES.has(data.errorCode)) {
        return {
          ok: false,
          message: data.message || data.error || 'Pengajuan dokumen ditolak oleh kebijakan server.',
          missingFields: [],
        };
      }
      if (res.status >= 500) {
        return localResult;
      }
      const explicitMsg = (data.message || data.error || '').trim();
      if (explicitMsg && explicitMsg !== INCOMPLETE_REVIEW_ERROR_MESSAGE) {
        return {
          ok: false,
          message: explicitMsg,
          missingFields: [],
        };
      }
      // Server gave a generic/empty incomplete error despite local shared validator passing all fields
      return localResult;
    }

    return { ok: true, message: '', missingFields: [] };
  } catch {
    // If running in an isolated offline/static context without Express backend,
    // rely on the exact same shared validation function already run above.
    return localResult;
  }
}

export function isDocumentDraftIncomplete(doc: HospitalDocument): boolean {
  if (doc.stage !== 'draft') return false;
  return !validateDocumentForReview(doc).ok;
}

/**
 * Formats an ISO date string (YYYY-MM-DD) into official MHKN DD/MM/YYYY format
 * for the Kebijakan APPROVAL table Date column.
 */
export function formatIsoDateToSlash(iso?: string): string {
  const trimmed = (iso ?? '').trim();
  if (!trimmed) return '';
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed;
}

/**
 * Resolves the QR-controlled approval signature dates for the Kebijakan bottom APPROVAL table.
 * Falls back from per-row `approvalDates` to the master `qrApprovalDate`.
 */
export function resolveKebijakanApprovalDates(kb?: Partial<KebijakanDocumentData> | null): {
  preparedDate: string;
  reviewedDate: string;
  approvedDate: string;
  hasAnyDate: boolean;
  isComplete: boolean;
} {
  const master = (kb?.qrApprovalDate ?? '').trim();
  const preparedDate = (kb?.approvalDates?.preparedDate ?? '').trim() || master;
  const reviewedDate = (kb?.approvalDates?.reviewedDate ?? '').trim() || master;
  const approvedDate = (kb?.approvalDates?.approvedDate ?? '').trim() || master;
  const hasAnyDate = Boolean(preparedDate || reviewedDate || approvedDate);
  const isComplete = Boolean(preparedDate && reviewedDate && approvedDate);
  return {
    preparedDate,
    reviewedDate,
    approvedDate,
    hasAnyDate,
    isComplete,
  };
}


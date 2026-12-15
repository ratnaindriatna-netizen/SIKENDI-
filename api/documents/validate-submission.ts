import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  validateDocumentForReview,
  validateRevisionHistorySubmissionPolicy,
  type DocumentReviewCandidate,
} from '../../src/utils/submissionValidation.ts';
import {
  getJsonBody,
  setNoStoreSecurityHeaders,
  type HttpLikeRequest,
  type HttpLikeResponse,
} from '../../src/server/httpAuth.ts';
import type { DocumentCategory, UserRole } from '../../src/types/qr.ts';

const VALID_ROLES = new Set<UserRole>(['admin_qr', 'kanit', 'kadep', 'kadiv', 'direktur']);
const VALID_CATEGORIES = new Set<DocumentCategory>([
  'SPO',
  'Kebijakan',
  'Pedoman',
  'Panduan',
  'SK',
  'Program Kerja',
  'Laporan Evaluasi',
]);
const SUBMITTABLE_STAGES = new Set(['draft', 'kadep_review', 'kadiv_review']);

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse): Promise<void> {
  setNoStoreSecurityHeaders(res);

  if ((req.method ?? '').toUpperCase() !== 'POST') {
    res.status(405).json({
      ok: false,
      errorCode: 'METHOD_NOT_ALLOWED',
      message: 'Metode HTTP tidak diizinkan. Gunakan POST.',
      missingFields: [],
    });
    return;
  }

  const body = getJsonBody(req);
  const actor = body.actor as Record<string, unknown> | undefined;
  const rawDoc = body.document as Record<string, unknown> | undefined;
  const isNewSubmission = Boolean(body.isNewSubmission);

  if (!actor || typeof actor !== 'object') {
    res.status(401).json({
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'Sesi pengguna tidak valid. Silakan masuk kembali sebelum mengajukan review.',
      missingFields: [],
    });
    return;
  }

  const actorRole = typeof actor.role === 'string' ? (actor.role.trim() as UserRole) : null;
  const actorActive = actor.active !== false;
  const actorUnit = typeof actor.unit === 'string' ? actor.unit.trim() : '';
  const actorManagedUnits = Array.isArray(actor.managedUnits)
    ? actor.managedUnits.filter(
        (u: unknown): u is string => typeof u === 'string' && u.trim().length > 0
      )
    : [];

  if (!actorActive || !actorRole || !VALID_ROLES.has(actorRole)) {
    res.status(403).json({
      ok: false,
      errorCode: 'FORBIDDEN_ACTOR',
      message: 'Akun pengguna tidak aktif atau tidak memiliki kewenangan mengajukan review dokumen.',
      missingFields: [],
    });
    return;
  }

  if (actorRole === 'direktur') {
    res.status(403).json({
      ok: false,
      errorCode: 'DIREKTUR_READONLY',
      message: 'Akun Direktur hanya memiliki akses lihat dan unduh',
      missingFields: [],
    });
    return;
  }

  if (!rawDoc || typeof rawDoc !== 'object') {
    res.status(400).json({
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      message: 'Data dokumen tidak valid.',
      missingFields: [],
    });
    return;
  }

  const category =
    typeof rawDoc.category === 'string' ? (rawDoc.category.trim() as DocumentCategory) : null;
  if (!category || !VALID_CATEGORIES.has(category)) {
    res.status(400).json({
      ok: false,
      errorCode: 'INVALID_CATEGORY',
      message: 'Jenis dokumen tidak valid.',
      missingFields: [],
    });
    return;
  }

  const docUnit = typeof rawDoc.unit === 'string' ? rawDoc.unit.trim() : '';
  if (docUnit && actorRole !== 'admin_qr') {
    const allowedUnits =
      actorRole === 'kadep' || actorRole === 'kadiv'
        ? new Set([actorUnit, ...actorManagedUnits].filter(Boolean).map((u) => u.toLowerCase()))
        : new Set([actorUnit].filter(Boolean).map((u) => u.toLowerCase()));
    if (!allowedUnits.has(docUnit.toLowerCase())) {
      res.status(403).json({
        ok: false,
        errorCode: 'FORBIDDEN_UNIT',
        message: `Akun Anda tidak memiliki kewenangan mengajukan dokumen milik Unit ${docUnit}.`,
        missingFields: [],
      });
      return;
    }
  }

  const stage = typeof rawDoc.stage === 'string' ? rawDoc.stage.trim() : 'draft';
  if (!isNewSubmission && !SUBMITTABLE_STAGES.has(stage)) {
    res.status(400).json({
      ok: false,
      errorCode: 'INVALID_STAGE',
      message: 'Status dokumen saat ini tidak dapat diajukan kembali ke tahap review.',
      missingFields: [],
    });
    return;
  }

  const candidate: DocumentReviewCandidate = {
    id: typeof rawDoc.id === 'string' ? rawDoc.id : undefined,
    category,
    title: typeof rawDoc.title === 'string' ? rawDoc.title : '',
    unit: docUnit,
    docNumber:
      category === 'Program Kerja' || category === 'Laporan Evaluasi'
        ? ''
        : typeof rawDoc.docNumber === 'string'
        ? rawDoc.docNumber
        : '',
    stage,
    picInputName: typeof rawDoc.picInputName === 'string' ? rawDoc.picInputName : '',
    createdBy: typeof rawDoc.createdBy === 'string' ? rawDoc.createdBy : '',
    programPicName: typeof rawDoc.programPicName === 'string' ? rawDoc.programPicName : '',
    documentDate: typeof rawDoc.documentDate === 'string' ? rawDoc.documentDate : '',
    effectiveDate: typeof rawDoc.effectiveDate === 'string' ? rawDoc.effectiveDate : '',
    wordFileName: typeof rawDoc.wordFileName === 'string' ? rawDoc.wordFileName : '',
    pdfFileName: typeof rawDoc.pdfFileName === 'string' ? rawDoc.pdfFileName : '',
    tags: Array.isArray(rawDoc.tags) ? (rawDoc.tags as string[]) : undefined,
    kebijakanData:
      rawDoc.kebijakanData && typeof rawDoc.kebijakanData === 'object'
        ? (rawDoc.kebijakanData as DocumentReviewCandidate['kebijakanData'])
        : undefined,
    spoData:
      rawDoc.spoData && typeof rawDoc.spoData === 'object'
        ? (rawDoc.spoData as DocumentReviewCandidate['spoData'])
        : undefined,
  };

  const incomingRevRows =
    candidate.spoData?.revisionHistory ?? candidate.kebijakanData?.revisionHistory;
  const existingRevRows = Array.isArray(body.existingRevisionHistory)
    ? (body.existingRevisionHistory as Array<{ id?: string; docNumber?: string }>)
    : undefined;
  const revPolicy = validateRevisionHistorySubmissionPolicy({
    actorRole,
    isNewSubmission,
    incomingRows: incomingRevRows,
    existingRows: existingRevRows,
  });
  if (!revPolicy.ok) {
    res.status(403).json({
      ok: false,
      errorCode: revPolicy.errorCode,
      message: revPolicy.message,
      missingFields: [],
    });
    return;
  }

  const validation = validateDocumentForReview(candidate);
  if (!validation.ok) {
    res.status(400).json({
      ok: false,
      errorCode: 'INCOMPLETE_REQUIRED_FIELDS',
      message: validation.message || INCOMPLETE_REVIEW_ERROR_MESSAGE,
      missingFields: validation.missingFields,
    });
    return;
  }

  res.status(200).json({
    ok: true,
    validatedAt: new Date().toISOString(),
  });
}

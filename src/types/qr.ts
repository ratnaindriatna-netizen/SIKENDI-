export type UserRole = 'admin_qr' | 'kanit' | 'kadep' | 'kadiv' | 'direktur';

/** Backward-compatible union for hydrating legacy localStorage sessions */
export type LegacyUserRole = UserRole | 'approver' | 'user_unit';

export type UserPositionLevel =
  | 'admin_qr'
  | 'kanit'
  | 'kadept'
  | 'kadiv'
  | 'direktur'
  | 'staff';

export type HospitalUnit = string;

export interface UnitMasterEntry {
  id: string;
  code: string;
  name: string;
  divisionCode?: string;
  division?: string;
  aliases?: string[];
  isLegacy?: boolean;
  active: boolean;
}

export const HOSPITAL_UNITS: HospitalUnit[] = [
  'Legal',
  'FMS & GA',
  'CSSD',
  'Finance',
  'Rekam Medis',
  'Patient Relation',
  'IT',
  'Commercial',
  'Farmasi',
  'Nutrition & Dietetic',
  'Medis',
  'Radiologi',
  'Rehabilitasi Medik',
  'Intensif',
  'Nursing Quality',
  'MMCK',
  'LDR',
  'IPD 8',
  'IPD 7',
  'IPD 5',
  'Hemodialisis',
  'Cathlab',
  'OT',
  'IGD',
  'OPD',
  'Purchasing',
  'HC',
  'QR',
  'CRU',
  'Laboratorium',
  'PPI',
];

export type DocumentCategory =
  | 'Kebijakan'
  | 'Pedoman'
  | 'Panduan'
  | 'SPO'
  | 'SK'
  | 'Program Kerja'
  | 'Laporan Evaluasi';

export const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'Kebijakan',
  'Pedoman',
  'Panduan',
  'SPO',
  'SK',
  'Program Kerja',
  'Laporan Evaluasi',
];

export type PedomanSubcategory =
  | 'Pedoman Pelayanan'
  | 'Pedoman Pengorganisasian'
  | 'Pedoman Kerja';

export type CopyStampType = 'cc' | 'uncc';

export type ManualSignerKey = 'kanit' | 'kadeptKadiv' | 'programPic' | 'direktur';

/**
 * Multi-Tier Regulation Approval Workflow + Obsolete Archive:
 * 1. draft                -> Tahap 1: Penyusunan Draft / Revisi
 * 2. kadep_review         -> Tahap 2A: Review & Persetujuan Kadep
 * 3. kadiv_review         -> Tahap 2B: Review & Persetujuan Kadiv
 * 4. qr_review            -> Tahap 3: Review & Penomoran Departemen QR
 * 5. ready_to_print       -> Tahap 4: Disetujui QR – Siap Dicetak (TTD Manual)
 * 6. pending_verification -> Tahap 5: Verifikasi Scan TTD Manual & Finalisasi QR
 * 7. evaluation           -> Tahap 6: Rilis & Berlaku Aktif (Evaluasi Berkala)
 * 8. archived             -> Arsip Obsolete / Usang
 */
export type LifecycleStage =
  | 'draft'
  | 'kadep_review'
  | 'kadiv_review'
  | 'qr_review'
  | 'ready_to_print'
  | 'pending_verification'
  | 'evaluation'
  | 'archived';

export type WorkflowSubStatus =
  | 'draft_unit'
  | 'menunggu_kadep'
  | 'menunggu_kadiv'
  | 'menunggu_persetujuan'
  | 'perlu_revisi'
  | 'revisi_kadep'
  | 'revisi_kadiv'
  | 'disetujui_kadep'
  | 'disetujui_kadiv'
  | 'disetujui_approver'
  | 'review_qr'
  | 'revisi_qr'
  | 'disetujui_qr_siap_cetak'
  | 'menunggu_verifikasi_ttd'
  | 'rilis'
  | 'obsolete';

export type ManualSignatureStatus =
  | 'belum_diproses'
  | 'menunggu_ttd'
  | 'sudah_ditandatangani';

export interface ManualSignatureRecord {
  roleLabel: string;
  signerName: string;
  signerTitle: string;
  status: ManualSignatureStatus;
  verifiedBy?: string;
  verifiedAt?: string;
}

export interface ManualSignatureBundle {
  kanit: ManualSignatureRecord;
  kadeptKadiv: ManualSignatureRecord;
  programPic?: ManualSignatureRecord;
  direktur: ManualSignatureRecord;
}

export interface ReviewFeedback {
  returnedBy: 'kadep' | 'kadiv' | 'approver' | 'qr';
  reviewerName: string;
  reviewerRole: string;
  date: string;
  targetVersion: string;
  note: string;
}

export interface ReviewCommentEntry {
  id: string;
  stage: LifecycleStage;
  authorId: string;
  authorName: string;
  authorRole: string;
  decision: 'comment' | 'edited' | 'approved' | 'revision_requested';
  comment: string;
  editedFields?: string[];
  timestamp: string;
}

export interface DocumentFileRevision {
  id: string;
  version: string;
  stageLabel: string;
  wordFileName?: string;
  pdfFileName?: string;
  wordVaultKey?: string;
  pdfVaultKey?: string;
  isSignedScan?: boolean;
  ccStage?: 'pre_cc' | 'post_cc';
  uploadedBy: string;
  uploadedAt: string;
  note?: string;
}

export interface OfficialCcAssetMeta {
  fileName: string;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  source: 'project_asset' | 'uploaded_slot';
  uploadedAt: string;
}

export type SpoLevel = 'System' | 'Organization' | 'Division' | 'Department';
export type SpoCategoryType = 'Clinical' | 'Manajemen' | 'Regulatory';

export interface SpoApprovalPerson {
  name: string;
  title: string;
}

export interface SpoRevisionRow {
  id: string;
  docNumber: string;
  revisionNumber: string;
  changeSummary: string;
  effectiveDate?: string;
}

export interface SpoDocumentData {
  title: string;
  docNumber: string;
  unit: HospitalUnit;
  issueDate: string; // Tanggal Terbit
  effectiveDate: string; // Tanggal Efektif
  revisionNumber: string; // Nomor Revisi (e.g., "00", "01")
  level: SpoLevel;
  spoCategory: SpoCategoryType;
  preparedBy: SpoApprovalPerson; // KANIT
  approvedBy: SpoApprovalPerson; // KADEPT / KADIV
  establishedBy: SpoApprovalPerson; // DIREKTUR
  definition: string;
  purpose: string;
  policy: string;
  procedure: string;
  relatedUnits: string;
  references: string;
  relatedDocuments: string;
  revisionHistory: SpoRevisionRow[];
}

export interface KebijakanDocumentData {
  title: string;
  docNumber: string;
  unit: HospitalUnit;
  level: SpoLevel;
  kebijakanCategory: SpoCategoryType;
  issueDate: string;
  effectiveDate: string;
  reviewCycle: string;
  lastReviewDate: string;
  replacesTitle: string;
  replacesDate?: string;
  replacesEffectiveDate?: string;
  revisionNumber: string;
  /** HANYA dapat diisi / diedit oleh Admin QR */
  revisionHistory: SpoRevisionRow[];
  policyStatement: string;
  purpose: string;
  scope: string;
  definition: string;
  responsibility?: string;
  responsibilities?: string;
  procedure: string;
  relatedUnits?: string;
  includeUnitCodeTable?: boolean;
  includeCodeReferenceTable?: boolean;
  references: string;
  attachments: string;
  preparedBy: SpoApprovalPerson;
  reviewedBy: SpoApprovalPerson;
  approvedBy: SpoApprovalPerson;
  /** Tanggal tanda tangan Kebijakan yang diinput eksklusif oleh Admin QR pada Tahap Review QR (ISO YYYY-MM-DD) */
  qrApprovalDate?: string;
  approvalDates?: {
    preparedDate?: string;
    reviewedDate?: string;
    approvedDate?: string;
  };
  qrApprovalDateUpdatedBy?: string;
  qrApprovalDateUpdatedAt?: string;
}

export interface PokjaFileRecord {
  id: string;
  pokjaCode: string;
  standardCode?: string;
  title: string;
  fileName: string;
  mimeType?: string;
  fileType?: string;
  sizeBytes?: number;
  fileSizeBytes?: number;
  vaultKey?: string;
  linkedDocId?: string;
  uploadedBy: string;
  uploadedByRole?: string;
  uploadedAt: string;
  notes?: string;
}

export type DocumentHealthStatus =
  | 'berlaku'
  | 'mendekati_expired'
  | 'perlu_review'
  | 'expired'
  | 'menunggu_pembaruan'
  | 'data_belum_lengkap'
  | 'obsolete'
  | 'dalam_proses';

export type DocumentReviewOutcome =
  | 'tidak_perlu_perubahan'
  | 'perlu_revisi'
  | 'perlu_pembaruan';

export interface DocumentReviewRecord {
  id: string;
  docId: string;
  docNumber?: string;
  docTitle?: string;
  unit?: HospitalUnit;
  category?: DocumentCategory;
  effectiveDate?: string;
  reviewYear: number;
  reviewDate: string;
  reviewedAt?: string;
  conditionSuitability?: string;
  regulationSuitability?: string;
  matchesCurrentCondition?: boolean;
  matchesLatestRegulation?: boolean;
  outcome: DocumentReviewOutcome;
  requiresRevision?: boolean;
  notes: string;
  recommendation: string;
  reviewerName: string;
  reviewerTitle: string;
  reviewerRole?: UserRole;
  reviewerUnit?: HospitalUnit;
  formFileName: string;
  formVaultKey?: string;
  revisionFileName?: string;
  revisionVaultKey?: string;
  submittedByUserId?: string;
  submittedAt: string;
}

export type SocializationStatus =
  | 'belum_disosialisasikan'
  | 'menunggu_sosialisasi'
  | 'sosialisasi_selesai';

export interface DocumentSocializationRecord {
  docNumber?: string;
  docTitle?: string;
  unit?: HospitalUnit;
  socializationDate: string;
  method: string;
  targetAudience: string;
  materialSummary: string;
  notes: string;
  status?: SocializationStatus;
  evidenceFileName?: string;
  evidenceVaultKey?: string;
  linkedUmandId?: string;
  submittedBy?: string;
  submittedByUserId?: string;
  submittedAt?: string;
  filledByName?: string;
  filledByRole?: string;
  filledAt?: string;
  updatedByQr?: string;
  updatedByQrName?: string;
  updatedByQrAt?: string;
}

export interface EffectiveDateHistoryEntry {
  previousEffectiveDate: string;
  previousExpiryDate: string;
  newEffectiveDate: string;
  newExpiryDate: string;
  changedBy: string;
  changedAt: string;
  reason: string;
}

export interface NotificationSettings {
  /** Days before expiry to trigger MENDEKATI EXPIRED (default: 90 days) */
  nearExpiryDays: number;
  updatedBy?: string;
  updatedAt?: string;
}

export type ExpiryAlertWindow = 'H-1 Bulan' | 'H-3 Bulan' | 'H-6 Bulan' | 'Expired' | null;

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  password: string;
  passwordHash?: string;
  passwordSalt?: string;
  role: UserRole;
  positionLevel: UserPositionLevel;
  title: string;
  unit: HospitalUnit;
  /** For Kadep / Kadiv: list of units they are authorized to review/approve */
  managedUnits?: HospitalUnit[];
  active: boolean;
  createdAt: string;
}

export interface ControlCopyLogEntry {
  id: string;
  userId: string;
  userName: string;
  userUnit: HospitalUnit;
  action: 'view' | 'download';
  timestamp: string;
}

export interface LifecycleHistoryEntry {
  stage: LifecycleStage;
  actorName: string;
  actorRole: string;
  timestamp: string;
  note: string;
}

export interface HospitalDocument {
  id: string;
  docNumber: string;
  sequenceNumber: number;
  title: string;
  category: DocumentCategory;
  documentSubcategory?: string;
  unit: HospitalUnit;
  version: string; // e.g., "v1.0", "v2.0"
  inputType: 'baru' | 'migrasi';
  description: string;
  additionalNotes?: string;
  tags: string[];

  // Primary display metadata (backward-compatible)
  fileName: string;
  fileType: 'PDF' | 'DOCX';
  externalLink?: string;

  // Mandatory Dual File Pair (Word .docx + PDF .pdf)
  wordFileName?: string;
  wordFileBase64?: string;
  pdfFileName?: string;
  pdfFileBase64?: string;
  uploadedPdfBase64?: string;

  // Stage 4/5 Signed Wet-Ink Package
  finalWordFileName?: string;
  finalWordBase64?: string;
  signedPdfFileName?: string;
  signedPdfBase64?: string;
  signedPackageUploadedAt?: string;
  signedPackageUploadedBy?: string;
  signedUploadedByName?: string;
  signedUploadedByRole?: string;
  signedUploadedAt?: string;
  // Google Drive archive metadata (populated by Google Apps Script sync)
  driveFileId?: string;
  driveFileUrl?: string;
  signedDriveFileId?: string;
  signedDriveFileUrl?: string;

  // Preserved revision files history
  fileRevisions: DocumentFileRevision[];

  createdAt: string;
  documentDate?: string;
  documentYear?: number;
  effectiveDate: string;
  expiryDate: string;
  lastReviewedAt: string;
  /** Digitized PDF upload state for Master Data legacy rows (Google Sheets) */
  hasUploadedPdf?: boolean;
  legacyPdfVaultKey?: string;
  legacyPdfUploadedAt?: string;
  legacyPdfUploadedBy?: string;
  /** Preserved annual review history across years */
  reviewHistory?: DocumentReviewRecord[];
  /** Preserved history whenever effectiveDate / expiryDate changes */
  effectiveDateHistory?: EffectiveDateHistoryEntry[];
  createdBy: string;
  createdByUserId?: string;
  /** Role akun yang menginput dokumen (menentukan jalur awal & pengembalian 1 tingkat ke bawah) */
  submittedByRole?: UserRole;
  /** Revisi Kelima 4: Editable PIC Penginput Dokumen (with academic/professional title) */
  picInputName?: string;
  /** Revisi Kelima 1: Ketua Program / PIC for Program Kerja & Laporan Evaluasi */
  programPicName?: string;

  // Multi-tier lifecycle state
  stage: LifecycleStage;
  workflowSubStatus: WorkflowSubStatus;
  assignedReviewer: string;
  assignedApproverUnit: string;

  // Three Manual Signatures (Wet-Ink on Printed Paper -> Scanned PDF)
  manualSignatures: ManualSignatureBundle;

  // Kadep / Kadiv Workflow Approval (Workflow only, NOT official signature)
  approverWorkflowApproved?: boolean;
  approverWorkflowBy?: string;
  approverWorkflowAt?: string;
  kadepApprovedBy?: string;
  kadepApprovedAt?: string;
  kadivApprovedBy?: string;
  kadivApprovedAt?: string;

  // QR Review Result & Auto-Return Feedback
  qrReviewedBy?: string;
  qrReviewedAt?: string;
  qrReviewNote?: string;
  reviewFeedback?: ReviewFeedback;
  reviewComments?: ReviewCommentEntry[];
  approverEditedAt?: string;
  approverEditedBy?: string;

  // Reviewer saved draft revision notes (saved without changing stage)
  reviewerDraftNote?: string;
  reviewerDraftSavedAt?: string;
  reviewerDraftSavedBy?: string;

  // Canonical document numbering & preview cache-busting version
  docNumberUpdatedAt?: string;
  pdfSyncVersion?: number;
  /** Linked QR pre-numbering request ID for Pedoman, Panduan, and SK */
  numberingRequestId?: string;

  // Structured SPO & Kebijakan Data (when created via Direct Form Builder)
  spoData?: SpoDocumentData;
  kebijakanData?: KebijakanDocumentData;

  // Release: QR Verification + Official CC/UNCC (Pre-CC & Post-CC) + Socialization (Portal UMAN)
  qrVerifiedAt?: string;
  qrVerifiedBy?: string;
  ccCompleted?: boolean;
  copyStampType?: CopyStampType;
  ccAppliedAt?: string;
  ccAppliedBy?: string;
  ccAssetFileName?: string;
  preCcWordFileName?: string;
  preCcPdfFileName?: string;
  postCcWordFileName?: string;
  postCcWordBase64?: string;
  postCcPdfFileName?: string;
  postCcPdfBase64?: string;

  distributed: boolean;
  controlCopyStampCode?: string;
  ccUnits: HospitalUnit[];
  distributedAt?: string;
  socialized: boolean;
  socializationStatus?: SocializationStatus;
  socializationRequestedAt?: string;
  socializationRequestedBy?: string;
  socializationRecord?: DocumentSocializationRecord;
  linkedUmandId?: string;
  socializedAt?: string;
  socializedBy?: string;
  releasedAt?: string;
  releasedBy?: string;

  // Evaluation decision
  obsoleteReason?: string;
  supersededByDocNumber?: string;

  // Control Copy Analytics (Admin QR)
  visitorsCount: number;
  accessLogs: ControlCopyLogEntry[];
  history: LifecycleHistoryEntry[];
}

export type AuditActionType =
  | 'view'
  | 'preview'
  | 'download'
  | 'create'
  | 'edit'
  | 'review'
  | 'approval'
  | 'release'
  | 'status_change';

export interface DocumentAuditEntry {
  id: string;
  docId: string;
  docNumber: string;
  docTitle: string;
  docUnit: HospitalUnit;
  action: AuditActionType;
  actionLabel: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  actorUnit: HospitalUnit;
  timestamp: string; // YYYY-MM-DD HH:mm
  details: string;
  previousStatus?: string;
  newStatus?: string;
}

export type UmandEvidenceCategory =
  | 'undangan'
  | 'materi'
  | 'daftar_hadir'
  | 'notulen'
  | 'dokumentasi';

export interface UmandPdfAttachment {
  id: string;
  fileName: string;
  vaultKey: string;
  uploadedAt: string;
  uploadedBy?: string;
  sizeBytes?: number;
}

export interface UmandRecord {
  id: string;
  eventTitle: string;
  unit: HospitalUnit;
  eventDate: string;
  location: string;
  relatedDocId?: string;
  relatedDocNumber?: string;
  relatedDocTitle?: string;
  relatedDocCategory?: DocumentCategory;
  relatedDocVersion?: string;
  relatedDocDate?: string;
  inputMode?: 'input' | 'upload';
  uploadedBundleFile?: string;
  /** Vault key for uploaded combined Paket UMAN PDF */
  paketPdfVaultKey?: string;
  picEmail?: string;
  ccStatusSnapshot?: string;
  socializationStatusSnapshot?: string;
  undanganFile: string;
  materiFile: string;
  absensiFile: string;
  notulenSummary: string;
  /** Uploaded official Formulir Notulen (PDF only) stored in File Vault */
  notulenPdfFileName?: string;
  notulenPdfVaultKey?: string;
  /** Revisi Kelima 7 & 10: 5-category PDF-only UMAN evidence attachments stored in File Vault */
  evidenceFiles?: Partial<Record<UmandEvidenceCategory, UmandPdfAttachment[]>>;
  /** Origin module for unified Portal UMAN + Training QR + Document Release database */
  sourceModule?: 'portal_uman' | 'training_qr' | 'document_release';
  linkedTrainingId?: string;
  linkedTrainingTitle?: string;
  /** Optional photo documentation */
  dokumentasiFile?: string;
  participantCount: number;
  submittedBy: string;
  createdAt: string;
  updatedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
}

export interface AccreditationItem {
  id: string;
  standardCode: string;
  pokja: string;
  requirementTitle: string;
  requiredCategory: DocumentCategory;
  ownerUnit: HospitalUnit;
  linkedDocId?: string;
  notes?: string;
}

export interface QrTraining {
  id: string;
  title: string;
  date: string;
  trainer: string;
  targetUnits: HospitalUnit[];
  materialFile: string;
  materialFileDataUrl?: string;
  status: 'Terjadwal' | 'Selesai';
  participants: number;
  notes: string;
}

export interface EmailReminderLog {
  id: string;
  docId: string;
  docNumber: string;
  docTitle: string;
  unit: HospitalUnit;
  recipientEmail: string;
  alertType: string;
  sentBy: string;
  sentAt: string;
  subject: string;
}

export interface SyncConfig {
  webAppUrl: string;
  spreadsheetName: string;
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  lastSpreadsheetUrl?: string;
  driveFolderName: string;
  driveFolderId?: string;
  driveFolderUrl?: string;
  lastDriveFolderUrl?: string;
  autoSyncOnChange: boolean;
  lastSyncedAt?: string;
  lastSyncStatus?: 'idle' | 'success' | 'error';
  lastSyncMessage?: string;
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  direction: 'push' | 'pull' | 'test';
  status: 'success' | 'error';
  actorName: string;
  summary: string;
  durationMs?: number;
  endpointUrl?: string;
  forceNoCache?: boolean;
  errorCode?: string;
  failedPayload?: boolean;
  retryOfId?: string;
  retriedSuccess?: boolean;
  recordCounts?: {
    users: number;
    documents: number;
    workflows: number;
    qrReviews: number;
    fileMetadata: number;
    umans: number;
    auditLogs: number;
  };
}

export type MainModule =
  | 'dashboard'
  | 'documents'
  | 'review_dokumen'
  | 'project'
  | 'accounts'
  | 'timesheets'
  | 'audit_log'
  | 'sync_db';

export type DocumentSubTab = 'files' | 'smart-search' | 'input' | 'revisions' | 'approvals' | 'analytics';
export type ProjectSubTab = 'akreditasi' | 'umand' | 'training';

export interface SmartSearchMatch {
  documentId: string;
  relevanceScore: number;
  reason: string;
}

export interface SmartSearchResponse {
  mode: 'gemini' | 'fallback';
  reason?: string;
  incidentSummary: string;
  quickActions: string[];
  matches: SmartSearchMatch[];
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  title: string;
  description?: string;
}

export type NotificationCategory = 'expiry' | 'approval' | 'workflow';
export type NotificationSeverity = 'critical' | 'warning' | 'info';

export type NumberingRequestCategory = 'Pedoman' | 'Panduan' | 'SK';
export type NumberingRequestStatus = 'menunggu' | 'diterbitkan' | 'ditolak';

export interface NumberingRequest {
  id: string;
  category: NumberingRequestCategory;
  title: string;
  unit: HospitalUnit;
  notes: string;
  status: NumberingRequestStatus;
  issuedDocNumber?: string;
  rejectionReason?: string;
  requestedByUserId: string;
  requestedByName: string;
  requestedByRole: UserRole;
  requestedAt: string;
  processedByUserId?: string;
  processedByName?: string;
  processedAt?: string;
  usedDocumentId?: string;
}

export type WorkflowEventType =
  | 'submitted_to_approver'
  | 'submitted_to_kadep'
  | 'submitted_to_kadiv'
  | 'approver_decided'
  | 'kadep_decided'
  | 'kadiv_decided'
  | 'entered_qr_review'
  | 'qr_reviewed'
  | 'ready_to_print'
  | 'signed_uploaded'
  | 'cc_completed'
  | 'uman_recorded'
  | 'document_released'
  | 'doc_number_issued'
  | 'numbering_requested'
  | 'numbering_issued'
  | 'numbering_rejected'
  | 'review_submitted'
  | 'socialization_requested'
  | 'socialization_completed';

export interface WorkflowEventNotification {
  id: string;
  eventType: WorkflowEventType;
  docId: string;
  docNumber: string;
  docTitle: string;
  docCategory?: DocumentCategory;
  unit: HospitalUnit;
  badgeLabel: string;
  title: string;
  description: string;
  noteSummary?: string;
  severity: NotificationSeverity;
  createdAt: string; // ISO UTC (rendered in WIB)
  actorId?: string;
  actorName: string;
  targetAction:
    | 'approval_queue'
    | 'document_detail'
    | 'timesheets'
    | 'numbering_requests'
    | 'review_dokumen'
    | 'socialization';
  /** Explicit recipients to prevent missed or cross-leaked notifications */
  recipientRoles?: UserRole[];
  recipientUserIds?: string[];
  numberingRequestId?: string;
}

export interface ReleaseMilestoneItem {
  key: 'signatures' | 'qr_verified' | 'cc_done' | 'uman_recorded' | 'released';
  label: string;
  completed: boolean;
  statusLabel: string;
  date: string;
  pic: string;
}

export interface PortalNotification {
  id: string;
  docId: string;
  docNumber: string;
  docTitle: string;
  unit: HospitalUnit;
  category: NotificationCategory;
  severity: NotificationSeverity;
  badgeLabel: string;
  title: string;
  description: string;
  deadlineDate: string;
  daysRemaining: number;
  targetAction:
    | 'approval_queue'
    | 'document_detail'
    | 'timesheets'
    | 'numbering_requests'
    | 'review_dokumen'
    | 'socialization';
  eventType?: WorkflowEventType;
  createdAt?: string;
  isEventLog?: boolean;
  numberingRequestId?: string;
}

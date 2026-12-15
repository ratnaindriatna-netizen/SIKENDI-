import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  deleteFirestoreAccount,
  listFirestoreAccounts,
  listFirestoreDocuments,
  listFirestoreUnits,
  loadFirestoreNotificationSettings,
  resolveFirebasePortalIdentity,
  sanitizeFirestoreId,
  saveFirestoreAccount,
  saveFirestoreDocumentMetadata,
  saveFirestoreDocumentReview,
  saveFirestoreNotification,
  saveFirestoreNotificationSettings,
  saveFirestoreNumberingRequest,
  saveFirestoreUnit,
  signInWithFirebaseGoogle,
  signOutFirebase,
  subscribeFirestoreNotifications,
  subscribeFirestoreNumberingRequests,
} from '../firebase';
import type {
  AccreditationItem,
  AuditActionType,
  CopyStampType,
  DocumentAuditEntry,
  DocumentCategory,
  DocumentFileRevision,
  DocumentReviewOutcome,
  DocumentReviewRecord,
  DocumentSocializationRecord,
  DocumentSubTab,
  EmailReminderLog,
  HospitalDocument,
  HospitalUnit,
  KebijakanDocumentData,
  LifecycleStage,
  MainModule,
  ManualSignatureStatus,
  ManualSignerKey,
  NotificationSettings,
  NotificationSeverity,
  NumberingRequest,
  NumberingRequestCategory,
  PokjaFileRecord,
  ProjectSubTab,
  QrTraining,
  ReviewCommentEntry,
  SpoDocumentData,
  SpoRevisionRow,
  SyncConfig,
  SyncLogEntry,
  ToastMessage,
  UmandEvidenceCategory,
  UmandPdfAttachment,
  UmandRecord,
  UnitMasterEntry,
  UserAccount,
  UserPositionLevel,
  UserRole,
  WorkflowEventNotification,
  WorkflowEventType,
  WorkflowSubStatus,
} from '../types/qr';
import { DEFAULT_MASTER_UNITS, getAllAvailableUnits } from '../data/masterData';
import {
  createSeedAccreditation,
  createSeedAuditLogs,
  createSeedDocuments,
  createSeedReminders,
  createSeedTrainings,
  createSeedUmands,
  createSeedUsers,
} from '../data/seedData';
import { createMhknPenomoranDocuments } from '../data/mhknMasterPenomoranData';
import {
  DIREKTUR_READONLY_MESSAGE,
  PENDING_DOC_NUMBER_LABEL,
  incrementVersion,
  VIEW_ONLY_OTHER_UNIT_LABEL,
  analyzeDocumentHealth,
  applyEvaluationDecision,
  areAllManualSignaturesVerified,
  buildTitleSyncedFileName,
  calculateThreeYearExpiryDate,
  canAccessModule,
  canApproveForUnit,
  canApproveKadep,
  canApproveKadiv,
  canCreateRegulation,
  canDownloadDocument,
  canFinalizeDocumentRelease,
  canInputForUnit,
  canManageCopyStamps,
  canManageDocNumber,
  canManageExpiryDate,
  canManageMasterUnits,
  canManageRevisionHistory,
  canUploadSignedPackage,
  canViewDocument,
  categoryRequiresDocNumber,
  categoryRequiresPreNumbering,
  isAnnualCycleCategory,
  resolveDocumentYear,
  createDefaultManualSignatures,
  diffRevisionHistoryChanges,
  extractSequenceFromDocNumber,
  formatRevisionHistoryAuditDetails,
  getDocumentCategoryLabel,
  getDocumentWorkflowPolicy,
  getInitialSubmissionStage,
  getNextDocumentNumber,
  getReturnTargetStage,
  getRoleDisplayLabel,
  hasCompleteDraftFilePair,
  isDirekturUser,
  isDuplicateDocumentNumber,
  isOfficialRevisionDocNumber,
  isValidNotulenPdfFileName,
  migrateLegacyStage,
  normalizeUserRole,
  syncRevisionHistoryDocNumber,
  validateAndSanitizeRevisionHistory,
  validateStageTransition,
  type RevisionHistoryFieldChange,
} from '../utils/documentLogic';
import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  formatMissingFieldsSummary,
  validateDocumentForReview,
  validateDocumentSubmissionOnServer,
  type MissingRequiredField,
} from '../utils/submissionValidation';
import {
  type LoadedOfficialCcAsset,
  applyUcStampToPdfBytes,
  base64ToUint8Array,
  loadOfficialCcAsset,
  loadOfficialUcAsset,
  processOfficialCcForDocument,
  readImageDimensionsFromBytes,
  uint8ArrayToBase64,
} from '../utils/ccStampService';
import {
  buildDocFileVaultKey,
  buildPokjaFileVaultKey,
  buildRevisionVaultKey,
  buildUmandEvidenceVaultKey,
  buildUmandNotulenVaultKey,
  buildUmandPaketVaultKey,
  clearOfficialCcAssetFromVault,
  deleteVaultFile,
  getVaultFile,
  putVaultFile,
  saveOfficialCcAsset,
} from '../utils/fileVault';
import {
  hashUserPassword,
  sealUserAccountCredentials,
  verifyUserPassword,
} from '../utils/authCrypto';
import {
  sendZimbraEmailNotification,
  type ClientEmailCategory,
} from '../utils/emailNotificationClient';
import {
  blobToBase64DataUrl,
  generateSpoDocxBlob,
  generateSpoPdfDataUri,
  triggerFileDownloadFromDataUrl,
} from '../utils/spoGenerator';
import {
  generateKebijakanDocxBlob,
  generateKebijakanPdfDataUri,
} from '../utils/kebijakanGenerator';
import { getServerSyncedNow } from '../hooks/useServerWibClock';
import { formatWibDateTime, getWibDateKey, nowUtcIso } from '../utils/wibTime';

const currentUtcTimestamp = (): string => nowUtcIso(getServerSyncedNow());
const currentWibToday = (): string => getWibDateKey(getServerSyncedNow());

const STORAGE_KEY = 'mhkn_qr_portal_state_v3';
const LEGACY_STORAGE_KEYS = ['mhkn_qr_portal_state_v2', 'meddoc_qr_portal_state_v1'];
const MHKN_PENOMORAN_MERGED_KEY = 'mhkn_master_penomoran_imported_v1';

export type DocBinarySlot =
  | 'draft_word'
  | 'draft_pdf'
  | 'signed_pdf'
  | 'final_word'
  | 'pre_cc_word'
  | 'pre_cc_pdf'
  | 'post_cc_word'
  | 'post_cc_pdf';

interface PersistedState {
  users: UserAccount[];
  documents: HospitalDocument[];
  numberingRequests: NumberingRequest[];
  masterUnits: UnitMasterEntry[];
  pokjaFiles: PokjaFileRecord[];
  umands: UmandRecord[];
  accreditation: AccreditationItem[];
  notificationSettings: NotificationSettings;
  trainings: QrTraining[];
  reminders: EmailReminderLog[];
  auditLogs: DocumentAuditEntry[];
  syncConfig: SyncConfig;
  syncLogs: SyncLogEntry[];
  workflowNotifications: WorkflowEventNotification[];
  dismissedNotificationIds: string[];
  readNotificationIds: string[];
  activeUserId: string | null;
}

export interface FilesFilterPreset {
  unit?: HospitalUnit | 'ALL';
  category?: DocumentCategory | 'ALL';
  statusFilter?: 'ALL' | 'berlaku' | 'warning' | 'expired_obsolete' | 'annual_review';
}

export interface CreateDocumentInput {
  inputType: 'baru' | 'migrasi';
  category: DocumentCategory;
  documentSubcategory?: string;
  unit: HospitalUnit;
  title: string;
  description: string;
  additionalNotes?: string;
  tags: string[];
  manualDocNumber?: string;
  numberingRequestId?: string;
  revisionNumber?: string;
  externalLink?: string;
  documentDate?: string;
  effectiveDate: string;
  expiryDate?: string;
  wordFileName?: string;
  wordFileBase64?: string;
  pdfFileName?: string;
  pdfFileBase64?: string;
  assignedApproverUnit?: string;
  picInputName?: string;
  programPicName?: string;
  saveAsDraft?: boolean;
  spoData?: SpoDocumentData;
  kebijakanData?: KebijakanDocumentData;
}

export interface UmandEvidenceUploadPayloadItem {
  id: string;
  fileName: string;
  dataUrl?: string;
  vaultKey?: string;
  sizeBytes?: number;
}

export type UmandEvidenceUploadMap = Partial<
  Record<UmandEvidenceCategory, UmandEvidenceUploadPayloadItem[]>
>;

export interface SaveDocumentUmandInput {
  mode: 'input' | 'upload';
  eventTitle: string;
  eventDate: string;
  location: string;
  participantCount: number;
  undanganFile: string;
  materiFile: string;
  absensiFile: string;
  notulenSummary?: string;
  notulenPdfFileName?: string;
  notulenPdfDataUrl?: string;
  dokumentasiFile?: string;
  uploadedBundleFile?: string;
  paketPdfDataUrl?: string;
  evidencePayloads?: UmandEvidenceUploadMap;
}

interface AppStoreValue {
  users: UserAccount[];
  documents: HospitalDocument[];
  visibleDocuments: HospitalDocument[];
  numberingRequests: NumberingRequest[];
  masterUnits: UnitMasterEntry[];
  allUnits: HospitalUnit[];
  pokjaFiles: PokjaFileRecord[];
  umands: UmandRecord[];
  accreditation: AccreditationItem[];
  trainings: QrTraining[];
  reminders: EmailReminderLog[];
  auditLogs: DocumentAuditEntry[];
  syncConfig: SyncConfig;
  syncLogs: SyncLogEntry[];
  notificationSettings: NotificationSettings;
  workflowNotifications: WorkflowEventNotification[];
  officialCcAsset: LoadedOfficialCcAsset | null;
  officialUcAsset: LoadedOfficialCcAsset | null;
  currentUser: UserAccount | null;

  activeModule: MainModule;
  docSubTab: DocumentSubTab;
  projectSubTab: ProjectSubTab;
  filesPreset: FilesFilterPreset;
  focusedDocId: string | null;

  dismissedNotificationIds: string[];
  readNotificationIds: string[];

  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  setActiveModule: (module: MainModule) => void;
  setDocSubTab: (tab: DocumentSubTab) => void;
  setProjectSubTab: (tab: ProjectSubTab) => void;
  setFilesPreset: (preset: FilesFilterPreset) => void;
  jumpToDocuments: (subTab: DocumentSubTab, preset?: FilesFilterPreset, focusDocId?: string) => void;
  jumpToProject: (subTab: ProjectSubTab) => void;
  openDocumentById: (docId: string) => void;
  clearFocusedDoc: () => void;

  dismissNotification: (id: string) => void;
  clearNotifications: (ids: string[]) => void;
  restoreNotifications: () => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: (ids: string[]) => void;

  loginWithCredentials: (
    email: string,
    password: string,
    selectedRole: UserRole
  ) => Promise<{ ok: boolean; error?: string }>;
  loginWithGoogle: () => Promise<{ ok: boolean; error?: string }>;
  isFirebaseAuthenticated: boolean;
  logout: () => void;

  createDocument: (input: CreateDocumentInput) => { ok: boolean; doc?: HospitalDocument; error?: string };

  submitNumberingRequest: (input: {
    category: NumberingRequestCategory;
    title: string;
    unit: HospitalUnit;
    notes: string;
  }) => { ok: boolean; request?: NumberingRequest; error?: string };

  issueNumberingRequest: (
    requestId: string,
    issuedDocNumber: string
  ) => { ok: boolean; error?: string };

  rejectNumberingRequest: (
    requestId: string,
    rejectionReason: string
  ) => { ok: boolean; error?: string };

  updateDocument: (
    docId: string,
    updates: {
      title: string;
      description: string;
      expiryDate: string;
    }
  ) => void;

  /** Revisi 2 & 3 & Revisi Keempat 2B/2C: Admin QR only — assign/update official document number (all categories), revision number, and revision history */
  updateOfficialSpoMeta: (
    docId: string,
    payload: {
      docNumber: string;
      revisionNumber?: string;
      revisionHistory?: SpoRevisionRow[];
    }
  ) => Promise<{ ok: boolean; error?: string }>;

  /** Revisi Keempat 1: KANIT/Unit revises returned document (all categories), preserves previous file versions, and optionally resubmits */
  kanitReviseDocument: (
    docId: string,
    payload: {
      title?: string;
      description?: string;
      additionalNotes?: string;
      spoPatch?: Partial<
        Pick<
          SpoDocumentData,
          | 'title'
          | 'level'
          | 'spoCategory'
          | 'issueDate'
          | 'effectiveDate'
          | 'preparedBy'
          | 'approvedBy'
          | 'establishedBy'
          | 'definition'
          | 'purpose'
          | 'policy'
          | 'procedure'
          | 'relatedUnits'
          | 'references'
          | 'relatedDocuments'
          | 'revisionHistory'
        >
      >;
      kebijakanPatch?: Partial<Omit<KebijakanDocumentData, 'docNumber' | 'revisionNumber'>>;
      wordFileName?: string;
      wordFileBase64?: string;
      pdfFileName?: string;
      pdfFileBase64?: string;
      picInputName?: string;
      programPicName?: string;
      revisionNote: string;
      resubmitAfterSave?: boolean;
    }
  ) => Promise<{ ok: boolean; error?: string }>;

  /** Admin QR full edit, re-upload Word/PDF, numbering (all categories), and Riwayat Perubahan during Review QR */
  qrUpdateDocument: (
    docId: string,
    payload: {
      title?: string;
      description?: string;
      additionalNotes?: string;
      docNumber?: string;
      revisionNumber?: string;
      revisionHistory?: SpoRevisionRow[];
      spoPatch?: Partial<
        Pick<
          SpoDocumentData,
          | 'title'
          | 'level'
          | 'spoCategory'
          | 'issueDate'
          | 'effectiveDate'
          | 'preparedBy'
          | 'approvedBy'
          | 'establishedBy'
          | 'definition'
          | 'purpose'
          | 'policy'
          | 'procedure'
          | 'relatedUnits'
          | 'references'
          | 'relatedDocuments'
        >
      >;
      kebijakanPatch?: Partial<KebijakanDocumentData>;
      wordFileName?: string;
      wordFileBase64?: string;
      pdfFileName?: string;
      pdfFileBase64?: string;
      comment: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;

  /** Authorized Kadep / Kadiv / Admin QR edits document content/files & adds review comment */
  approverUpdateDocument: (
    docId: string,
    payload: {
      title?: string;
      description?: string;
      spoPatch?: Partial<
        Pick<
          SpoDocumentData,
          | 'title'
          | 'level'
          | 'spoCategory'
          | 'issueDate'
          | 'effectiveDate'
          | 'preparedBy'
          | 'approvedBy'
          | 'establishedBy'
          | 'definition'
          | 'purpose'
          | 'policy'
          | 'procedure'
          | 'relatedUnits'
          | 'references'
          | 'relatedDocuments'
          | 'revisionHistory'
        >
      >;
      kebijakanPatch?: Partial<Omit<KebijakanDocumentData, 'docNumber' | 'revisionNumber'>>;
      wordFileName?: string;
      wordFileBase64?: string;
      pdfFileName?: string;
      pdfFileBase64?: string;
      comment: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;

  /** Submit draft according to role hierarchy (Kanit->Kadep, Kadep->Kadiv, Kadiv/Direktur/Admin QR->QR) */
  submitDraftToApprover: (
    docId: string,
    updatedFiles?: {
      wordFileName?: string;
      wordFileBase64?: string;
      pdfFileName?: string;
      pdfFileBase64?: string;
      note?: string;
    }
  ) => Promise<{ ok: boolean; error?: string; missingFields?: MissingRequiredField[] }>;

  /** Kadep approval: approve -> kadiv_review, return -> draft (mandatory note) */
  submitKadepDecision: (docId: string, approved: boolean, note: string) => void;

  /** Kadiv approval: approve -> qr_review, return -> 1 level down (kadep_review or draft, mandatory note) */
  submitKadivDecision: (docId: string, approved: boolean, note: string) => void;

  /** Delegates to submitKadepDecision or submitKadivDecision based on document stage */
  submitApproverDecision: (docId: string, approved: boolean, note: string) => void;

  /** Admin QR review: approve -> ready_to_print/pending_verification, return -> 1 level down (kadiv_review or draft, mandatory note) */
  submitQrReview: (docId: string, approved: boolean, note: string) => void;

  /** Saves reviewer's work-in-progress revision note as a draft without submitting or changing document stage */
  saveReviewerRevisionDraft: (
    docId: string,
    note: string
  ) => { ok: boolean; savedAt?: string; error?: string };

  /** Stage 4 -> Stage 5: Owner-unit KANIT uploads wet-signed PDF scan (+ optional replacement Word) */
  uploadSignedPackage: (
    docId: string,
    payload: {
      signedPdfFileName: string;
      signedPdfBase64?: string;
      finalWordFileName?: string;
      finalWordBase64?: string;
      note?: string;
    }
  ) => void;

  /** Stage 5 -> Stage 6: Admin QR verifies required manual signatures from signed PDF scan & releases */
  updateManualSignatureStatus: (
    docId: string,
    signerKey: ManualSignerKey,
    status: ManualSignatureStatus
  ) => void;

  verifyAndReleaseDocument: (
    docId: string,
    payload: {
      ccUnits: HospitalUnit[];
      controlCopyStampCode?: string;
      linkedUmandId?: string;
    }
  ) => { ok: boolean; error?: string };

  uploadOfficialCcAsset: (file: File) => Promise<{ ok: boolean; error?: string }>;
  removeOfficialCcAsset: () => Promise<void>;
  applyControlCopyStamp: (
    docId: string,
    payload: {
      copyType?: CopyStampType;
      ccUnits: HospitalUnit[];
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  downloadUncontrolledCopyPdf: (docId: string) => Promise<{ ok: boolean; error?: string }>;
  resolveDocBinary: (docId: string, slot: DocBinarySlot) => Promise<string | null>;
  resolveVaultBinaryByKey: (vaultKey: string) => Promise<string | null>;

  recordDocumentAccess: (docId: string, action: 'view' | 'preview' | 'download') => void;
  runPeriodicEvaluation: (docId: string, decision: 'revision' | 'obsolete', reason: string) => void;
  markAnnualReviewVerified: (docId: string, note: string) => void;

  updateNotificationSettings: (patch: Partial<NotificationSettings>) => { ok: boolean; error?: string };
  uploadLegacyMasterPdf: (docId: string, file: File) => Promise<{ ok: boolean; error?: string }>;
  updateMasterDocumentMeta: (
    docId: string,
    patch: {
      docNumber?: string;
      effectiveDate?: string;
      title?: string;
      unit?: HospitalUnit;
      category?: DocumentCategory;
      version?: string;
      description?: string;
      documentYear?: number;
      note?: string;
    }
  ) => { ok: boolean; error?: string };
  submitDocumentReview: (payload: {
    docId: string;
    reviewDate: string;
    matchesCurrentCondition: boolean;
    matchesLatestRegulation: boolean;
    outcome: DocumentReviewOutcome;
    notes: string;
    recommendation: string;
    reviewerName: string;
    reviewerTitle: string;
    formFile: File;
    revisionFile?: File | null;
  }) => Promise<{ ok: boolean; record?: DocumentReviewRecord; error?: string }>;
  requestDocumentSocialization: (docId: string) => { ok: boolean; error?: string };
  submitDocumentSocialization: (
    docId: string,
    payload: {
      socializationDate: string;
      method: string;
      targetAudience: string;
      materialSummary: string;
      notes: string;
      participantCount?: number;
      location?: string;
      evidenceFile?: File | null;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  updateSocializationByQr: (
    docId: string,
    patch: Partial<DocumentSocializationRecord>
  ) => { ok: boolean; error?: string };

  createUmand: (
    input: Omit<UmandRecord, 'id' | 'submittedBy' | 'createdAt'> & {
      notulenPdfDataUrl?: string;
      paketPdfDataUrl?: string;
      evidencePayloads?: UmandEvidenceUploadMap;
    }
  ) => UmandRecord;
  saveDocumentUmand: (
    docId: string,
    input: SaveDocumentUmandInput
  ) => { ok: boolean; record?: UmandRecord; deduplicated?: boolean; error?: string };
  updateUmandRecord: (
    umandId: string,
    patch: Partial<
      Pick<
        UmandRecord,
        | 'eventTitle'
        | 'eventDate'
        | 'location'
        | 'participantCount'
        | 'undanganFile'
        | 'materiFile'
        | 'absensiFile'
        | 'notulenSummary'
        | 'notulenPdfFileName'
        | 'dokumentasiFile'
        | 'uploadedBundleFile'
        | 'inputMode'
        | 'evidenceFiles'
      >
    > & {
      notulenPdfDataUrl?: string;
      removeNotulenPdf?: boolean;
      paketPdfDataUrl?: string;
      removePaketPdf?: boolean;
      evidencePayloads?: UmandEvidenceUploadMap;
    }
  ) => { ok: boolean; error?: string };
  cancelDocumentUmand: (
    docId: string,
    umandId: string,
    reason: string
  ) => { ok: boolean; error?: string };

  linkAccreditationDocument: (accId: string, docId: string | undefined, notes?: string) => void;
  addPokjaFile: (input: {
    pokjaCode: string;
    standardCode?: string;
    title: string;
    fileName: string;
    fileType: string;
    fileSizeBytes?: number;
    dataUrl?: string;
    linkedDocId?: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  deletePokjaFile: (fileId: string) => Promise<{ ok: boolean; error?: string }>;
  addMasterUnit: (input: { name: string; code: string; division?: string }) => { ok: boolean; error?: string };
  updateMasterUnit: (
    unitId: string,
    patch: { name: string; code: string; division?: string }
  ) => { ok: boolean; error?: string };
  toggleMasterUnitActive: (unitId: string) => { ok: boolean; error?: string };
  createTraining: (input: Omit<QrTraining, 'id'>) => void;
  updateTraining: (trainingId: string, patch: Partial<Omit<QrTraining, 'id'>>) => void;
  toggleTrainingStatus: (trainingId: string) => void;
  deleteTraining: (trainingId: string) => void;
  accountStorageStatus: {
    mode: 'firebase' | 'kv' | 'gas' | 'local' | 'unconfigured';
    cloudSynced: boolean;
    label: string;
    detail?: string;
  } | null;
  refreshAccountsFromServer: () => Promise<{ ok: boolean; error?: string }>;
  createUserAccount: (
    input: Omit<UserAccount, 'id' | 'createdAt' | 'active'>
  ) => Promise<{ ok: boolean; error?: string }>;
  updateUserAccount: (
    userId: string,
    patch: {
      name: string;
      email: string;
      role: UserRole;
      positionLevel: UserPositionLevel;
      title: string;
      unit: HospitalUnit;
      managedUnits?: HospitalUnit[];
      active?: boolean;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  resetUserPassword: (
    userId: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteUserAccount: (userId: string) => Promise<{ ok: boolean; error?: string }>;
  toggleUserActive: (userId: string) => Promise<{ ok: boolean; error?: string }>;
  sendReminderEmail: (input: {
    docId: string;
    recipientEmail: string;
    alertType: string;
    subject: string;
  }) => void;

  updateSyncConfig: (partial: Partial<SyncConfig>) => void;
  saveSyncConfig: (partial: Partial<SyncConfig>) => Promise<{ ok: boolean; error?: string }>;
  syncWithGoogleAppsScript: (
    direction: 'test' | 'push' | 'pull',
    retryOfId?: string,
    options?: { forceNoCache?: boolean }
  ) => Promise<{ ok: boolean; message: string }>;
  retryFailedSync: (logId?: string) => Promise<{ ok: boolean; message: string }>;
  clearSyncLogs: () => void;
  importDocumentsFromSpreadsheet: (
    incomingDocs: HospitalDocument[]
  ) => { ok: boolean; added: number; updated: number; total: number; error?: string };
  resetDemoData: () => void;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

const DEFAULT_SYNC_CONFIG: SyncConfig = {
  webAppUrl: '',
  spreadsheetName: 'DB_SIKENDI_Sistem_Kendali_Dokumen_MHKN',
  spreadsheetId: '',
  spreadsheetUrl: '',
  driveFolderName: 'Arsip_Dokumen_SIKENDI_MHKN',
  driveFolderId: '',
  driveFolderUrl: '',
  autoSyncOnChange: false,
  lastSyncStatus: 'idle',
};

function normalizeDocument(doc: HospitalDocument): HospitalDocument {
  const stage: LifecycleStage = migrateLegacyStage(doc.stage);
  const defaultStatus: ManualSignatureStatus =
    stage === 'evaluation' || stage === 'archived'
      ? 'sudah_ditandatangani'
      : stage === 'ready_to_print' || stage === 'pending_verification'
      ? 'menunggu_ttd'
      : 'belum_diproses';
  const baseManualSignatures =
    doc.manualSignatures ??
    createDefaultManualSignatures(
      doc.unit,
      doc.picInputName || doc.createdBy,
      doc.assignedApproverUnit,
      'dr. Deasy Sugesty, MARS',
      defaultStatus,
      doc.programPicName
    );
  const manualSignatures = baseManualSignatures.programPic
    ? baseManualSignatures
    : {
        ...baseManualSignatures,
        programPic: {
          roleLabel: 'Ketua Program / PIC Penanggung Jawab',
          signerName: doc.programPicName || doc.picInputName || doc.createdBy || `Ketua Program Unit ${doc.unit}`,
          signerTitle: `Ketua Program / PIC Unit ${doc.unit}`,
          status: defaultStatus,
        },
      };

  const workflowSubStatus =
    doc.workflowSubStatus ??
    (stage === 'archived'
      ? 'obsolete'
      : stage === 'evaluation'
      ? 'rilis'
      : stage === 'pending_verification'
      ? 'menunggu_verifikasi_ttd'
      : stage === 'ready_to_print'
      ? 'disetujui_qr_siap_cetak'
      : stage === 'qr_review'
      ? 'review_qr'
      : stage === 'kadiv_review'
      ? 'menunggu_kadiv'
      : stage === 'kadep_review'
      ? 'menunggu_kadep'
      : 'draft_unit');

  const isReleased = stage === 'evaluation' || stage === 'archived';

  return {
    ...doc,
    stage,
    workflowSubStatus,
    manualSignatures,
    ccCompleted: doc.ccCompleted ?? (isReleased && Boolean(doc.controlCopyStampCode)),
    ccAppliedAt: doc.ccAppliedAt ?? (isReleased ? doc.distributedAt : undefined),
    wordFileName:
      doc.wordFileName ??
      (doc.fileName.toLowerCase().endsWith('.docx')
        ? doc.fileName
        : doc.fileName.replace(/\.pdf$/i, '.docx')),
    pdfFileName:
      doc.pdfFileName ??
      (doc.fileName.toLowerCase().endsWith('.pdf')
        ? doc.fileName
        : doc.fileName.replace(/\.docx?$/i, '.pdf')),
    fileRevisions: Array.isArray(doc.fileRevisions) ? doc.fileRevisions : [],
  };
}

function normalizePersistedUser(u: UserAccount): UserAccount {
  const normalizedRole = normalizeUserRole(u.role, u.positionLevel);
  const sealed = sealUserAccountCredentials({ ...u, role: normalizedRole });
  return sealed;
}

function mergeMhknPenomoranDataset(existingDocs: HospitalDocument[]): HospitalDocument[] {
  const existingIds = new Set(existingDocs.map((d) => d.id));
  const mhknDocs = createMhknPenomoranDocuments()
    .map(normalizeDocument)
    .filter((d) => !existingIds.has(d.id));
  return [...existingDocs, ...mhknDocs];
}

function loadInitialState(): PersistedState {
  try {
    const rawCurrent = window.localStorage.getItem(STORAGE_KEY);
    if (rawCurrent) {
      const parsed = JSON.parse(rawCurrent) as Partial<PersistedState>;
      if (Array.isArray(parsed.users) && Array.isArray(parsed.documents)) {
        // Never overwrite or auto-re-inject seeded accounts when accounts already exist
        const migratedUsers =
          parsed.users.length > 0
            ? parsed.users.map(normalizePersistedUser)
            : createSeedUsers().map((u) => sealUserAccountCredentials(u));
        let normalizedDocs = parsed.documents.map(normalizeDocument);
        const alreadyMerged = window.localStorage.getItem(MHKN_PENOMORAN_MERGED_KEY) === '1';
        const hasAnyMhknReg = normalizedDocs.some((d) => d.id.startsWith('mhkn-reg-'));
        if (!alreadyMerged && !hasAnyMhknReg) {
          normalizedDocs = mergeMhknPenomoranDataset(normalizedDocs);
          try {
            window.localStorage.setItem(MHKN_PENOMORAN_MERGED_KEY, '1');
          } catch {
            // ignore storage quota errors
          }
        }
        return {
          users: migratedUsers,
          documents: normalizedDocs,
          numberingRequests: Array.isArray(parsed.numberingRequests)
            ? parsed.numberingRequests
            : [],
          masterUnits:
            Array.isArray(parsed.masterUnits) && parsed.masterUnits.length > 0
              ? parsed.masterUnits
              : DEFAULT_MASTER_UNITS,
          pokjaFiles: Array.isArray(parsed.pokjaFiles) ? parsed.pokjaFiles : [],
          umands: Array.isArray(parsed.umands) ? parsed.umands : createSeedUmands(),
          accreditation: Array.isArray(parsed.accreditation)
            ? parsed.accreditation
            : createSeedAccreditation(),
          trainings: Array.isArray(parsed.trainings) ? parsed.trainings : createSeedTrainings(),
          reminders: Array.isArray(parsed.reminders) ? parsed.reminders : createSeedReminders(),
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : createSeedAuditLogs(),
          syncConfig: parsed.syncConfig ?? DEFAULT_SYNC_CONFIG,
          syncLogs: Array.isArray(parsed.syncLogs) ? parsed.syncLogs : [],
          notificationSettings:
            parsed.notificationSettings &&
            typeof parsed.notificationSettings.nearExpiryDays === 'number' &&
            parsed.notificationSettings.nearExpiryDays >= 7
              ? parsed.notificationSettings
              : { nearExpiryDays: 90 },
          workflowNotifications: Array.isArray(parsed.workflowNotifications)
            ? parsed.workflowNotifications
            : [],
          dismissedNotificationIds: Array.isArray(parsed.dismissedNotificationIds)
            ? parsed.dismissedNotificationIds
            : [],
          readNotificationIds: Array.isArray(parsed.readNotificationIds)
            ? parsed.readNotificationIds
            : [],
          activeUserId: parsed.activeUserId ?? null,
        };
      }
    }
    for (const oldKey of LEGACY_STORAGE_KEYS) {
      if (window.localStorage.getItem(oldKey)) {
        window.localStorage.removeItem(oldKey);
      }
    }
  } catch {
    // Fallback cleanly to fresh seed state
  }

  try {
    window.localStorage.setItem(MHKN_PENOMORAN_MERGED_KEY, '1');
  } catch {
    // ignore storage errors
  }

  return {
    users: createSeedUsers().map((u) => sealUserAccountCredentials(u)),
    documents: mergeMhknPenomoranDataset(createSeedDocuments().map(normalizeDocument)),
    numberingRequests: [],
    masterUnits: DEFAULT_MASTER_UNITS,
    pokjaFiles: [],
    umands: createSeedUmands(),
    accreditation: createSeedAccreditation(),
    trainings: createSeedTrainings(),
    reminders: createSeedReminders(),
    auditLogs: createSeedAuditLogs(),
    syncConfig: DEFAULT_SYNC_CONFIG,
    syncLogs: [],
    notificationSettings: { nearExpiryDays: 90 },
    workflowNotifications: [],
    dismissedNotificationIds: [],
    readNotificationIds: [],
    activeUserId: null,
  };
}

const AUDIT_ACTION_LABELS: Record<AuditActionType, string> = {
  view: 'Melihat Dokumen',
  preview: 'Pratinjau PDF',
  download: 'Unduh Salinan',
  create: 'Input Dokumen',
  edit: 'Edit Dokumen',
  review: 'Review QR',
  approval: 'Persetujuan Approver',
  release: 'Verifikasi & Rilis',
  status_change: 'Perubahan Status',
};

function makeAuditEntry(params: {
  doc: Pick<HospitalDocument, 'id' | 'docNumber' | 'title' | 'unit'>;
  actor: Pick<UserAccount, 'id' | 'name' | 'title' | 'unit'>;
  action: AuditActionType;
  details: string;
  previousStatus?: string;
  newStatus?: string;
  timestamp?: string;
}): DocumentAuditEntry {
  return {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    docId: params.doc.id,
    docNumber: params.doc.docNumber,
    docTitle: params.doc.title,
    docUnit: params.doc.unit,
    action: params.action,
    actionLabel: AUDIT_ACTION_LABELS[params.action],
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.title,
    actorUnit: params.actor.unit,
    timestamp: params.timestamp ?? currentUtcTimestamp(),
    details: params.details,
    previousStatus: params.previousStatus,
    newStatus: params.newStatus,
  };
}

function makeAccountAuditEntry(params: {
  actor: UserAccount;
  action: AuditActionType;
  actionLabel: string;
  targetAccount: Pick<UserAccount, 'id' | 'name' | 'email' | 'unit'>;
  details: string;
  previousStatus?: string;
  newStatus?: string;
  timestamp?: string;
}): DocumentAuditEntry {
  return {
    id: `aud-acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    docId: `account:${params.targetAccount.id}`,
    docNumber: params.targetAccount.email,
    docTitle: `Akun: ${params.targetAccount.name}`,
    docUnit: params.targetAccount.unit,
    action: params.action,
    actionLabel: params.actionLabel,
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.title,
    actorUnit: params.actor.unit,
    timestamp: params.timestamp ?? currentUtcTimestamp(),
    details: params.details,
    previousStatus: params.previousStatus,
    newStatus: params.newStatus,
  };
}

let workflowEventSeq = 0;

function makeWorkflowEvent(params: {
  eventType: WorkflowEventType;
  doc: Pick<HospitalDocument, 'id' | 'docNumber' | 'title' | 'unit'> &
    Partial<Pick<HospitalDocument, 'category'>>;
  actorName: string;
  actorId?: string;
  badgeLabel: string;
  title: string;
  description: string;
  noteSummary?: string;
  severity: NotificationSeverity;
  targetAction: 'document_detail' | 'approval_queue' | 'numbering_requests' | 'review_dokumen' | 'socialization';
  timestamp?: string;
  recipientRoles?: UserRole[];
  recipientUserIds?: string[];
  numberingRequestId?: string;
}): WorkflowEventNotification {
  workflowEventSeq += 1;
  const evt: WorkflowEventNotification = {
    id: `wf-${params.eventType}-${params.doc.id}-${Date.now()}-${workflowEventSeq}-${Math.random().toString(36).slice(2, 6)}`,
    eventType: params.eventType,
    docId: params.doc.id,
    docNumber: params.doc.docNumber,
    docTitle: params.doc.title,
    docCategory: params.doc.category,
    unit: params.doc.unit,
    actorName: params.actorName,
    actorId: params.actorId,
    badgeLabel: params.badgeLabel,
    title: params.title,
    description: params.description,
    noteSummary: params.noteSummary,
    severity: params.severity,
    targetAction: params.targetAction,
    createdAt: params.timestamp ?? currentUtcTimestamp(),
    recipientRoles: params.recipientRoles,
    recipientUserIds: params.recipientUserIds,
    numberingRequestId: params.numberingRequestId,
  };
  if (auth.currentUser) {
    void saveFirestoreNotification(evt).catch(() => {});
  }
  return evt;
}

/** Strips large inline base64 strings (>180 KB) before writing localStorage; binaries live in IndexedDB vault. */
function stripLargeBase64ForStorage(state: PersistedState): PersistedState {
  const MAX_INLINE_LEN = 180_000;
  const trim = (val?: string) => (val && val.length > MAX_INLINE_LEN ? undefined : val);
  return {
    ...state,
    documents: state.documents.map((doc) => ({
      ...doc,
      uploadedPdfBase64: trim(doc.uploadedPdfBase64),
      wordFileBase64: trim(doc.wordFileBase64),
      pdfFileBase64: trim(doc.pdfFileBase64),
      signedPdfBase64: trim(doc.signedPdfBase64),
      finalWordBase64: trim(doc.finalWordBase64),
      postCcWordBase64: trim(doc.postCcWordBase64),
      postCcPdfBase64: trim(doc.postCcPdfBase64),
    })),
  };
}

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedState>(() => loadInitialState());
  const authTokenRef = useRef<string | null>(null);
  const usersSnapshotRef = useRef<UserAccount[]>(state.users);
  usersSnapshotRef.current = state.users;
  const [accountStorageStatus, setAccountStorageStatus] = useState<
    AppStoreValue['accountStorageStatus']
  >(null);
  const [isFirebaseAuthenticated, setIsFirebaseAuthenticated] = useState(false);
  const firebaseAdminRef = useRef(false);
  const [officialCcAsset, setOfficialCcAsset] = useState<LoadedOfficialCcAsset | null>(null);
  const [officialUcAsset, setOfficialUcAsset] = useState<LoadedOfficialCcAsset | null>(null);

  const [activeModule, setActiveModuleState] = useState<MainModule>('dashboard');
  const [docSubTab, setDocSubTab] = useState<DocumentSubTab>('files');
  const [projectSubTab, setProjectSubTab] = useState<ProjectSubTab>('akreditasi');
  const [filesPreset, setFilesPreset] = useState<FilesFilterPreset>({});
  const [focusedDocId, setFocusedDocId] = useState<string | null>(null);
  const [pendingDeepLinkDocId, setPendingDeepLinkDocId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('doc');
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    let active = true;
    void Promise.all([loadOfficialCcAsset(), loadOfficialUcAsset()]).then(([ccAsset, ucAsset]) => {
      if (active) {
        setOfficialCcAsset(ccAsset);
        setOfficialUcAsset(ucAsset);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      const safeState = stripLargeBase64ForStorage(state);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeState));
    } catch {
      // Ignore storage quota overflow (large binaries remain persisted in IndexedDB vault)
    }
  }, [state]);

  // Cross-tab real-time sync so incoming documents, notifications, and numbering requests never get stuck across tabs
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as Partial<PersistedState>;
        setState((prev) => {
          const nextNotifs = Array.isArray(parsed.workflowNotifications)
            ? parsed.workflowNotifications
            : prev.workflowNotifications;
          const nextNumReqs = Array.isArray(parsed.numberingRequests)
            ? parsed.numberingRequests
            : prev.numberingRequests;
          const nextDocs = Array.isArray(parsed.documents)
            ? parsed.documents
            : prev.documents;
          return {
            ...prev,
            documents: nextDocs,
            numberingRequests: nextNumReqs,
            workflowNotifications: nextNotifs,
          };
        });
      } catch {
        // Ignore malformed cross-tab snapshot
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Real-time Firestore subscriptions for notifications & numbering requests when signed in via Firebase
  const activeSubUser = state.users.find((u) => u.id === state.activeUserId) ?? null;
  const currentUserRole = activeSubUser?.role;
  const currentUserUnit = activeSubUser?.unit || '';
  const currentUserManagedUnitsKey = (activeSubUser?.managedUnits || []).join('|');

  useEffect(() => {
    if (!isFirebaseAuthenticated || !auth.currentUser || !currentUserRole) return;
    const subScope = {
      isAdmin: firebaseAdminRef.current || currentUserRole === 'admin_qr',
      role: currentUserRole,
      unit: currentUserUnit,
      managedUnits: currentUserManagedUnitsKey
        ? currentUserManagedUnitsKey.split('|').filter(Boolean)
        : undefined,
    };
    const unsubNotifs = subscribeFirestoreNotifications(subScope, (remoteEvents) => {
      if (remoteEvents.length === 0) return;
      setState((prev) => {
        const mergedMap = new Map<string, WorkflowEventNotification>();
        for (const item of remoteEvents) {
          mergedMap.set(item.id, item);
        }
        for (const item of prev.workflowNotifications) {
          if (!mergedMap.has(item.id)) {
            mergedMap.set(item.id, item);
          }
        }
        const merged = Array.from(mergedMap.values())
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          .slice(0, 120);
        return {
          ...prev,
          workflowNotifications: merged,
        };
      });
    });

    const unsubNumReqs = subscribeFirestoreNumberingRequests(subScope, (remoteReqs) => {
      if (remoteReqs.length === 0) return;
      setState((prev) => {
        const mergedMap = new Map<string, NumberingRequest>();
        for (const req of prev.numberingRequests) {
          mergedMap.set(req.id, req);
        }
        for (const req of remoteReqs) {
          mergedMap.set(req.id, req);
        }
        const merged = Array.from(mergedMap.values()).sort((a, b) =>
          (b.requestedAt || '').localeCompare(a.requestedAt || '')
        );
        return {
          ...prev,
          numberingRequests: merged,
        };
      });
    });

    return () => {
      unsubNotifs();
      unsubNumReqs();
    };
  }, [
    isFirebaseAuthenticated,
    currentUserRole,
    currentUserUnit,
    currentUserManagedUnitsKey,
  ]);

  // Hydrate permanently stored Google Apps Script sync config from server file storage
  // so Web App URL, Drive Folder ID, and Spreadsheet ID survive refresh, logout, and storage reset.
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/sync-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok || !data?.config) return;
        const cfg = data.config as Partial<SyncConfig>;
        setState((prev) => ({
          ...prev,
          syncConfig: {
            ...prev.syncConfig,
            webAppUrl: cfg.webAppUrl !== undefined ? cfg.webAppUrl : prev.syncConfig.webAppUrl,
            spreadsheetName: cfg.spreadsheetName || prev.syncConfig.spreadsheetName,
            spreadsheetId:
              cfg.spreadsheetId !== undefined ? cfg.spreadsheetId : prev.syncConfig.spreadsheetId,
            spreadsheetUrl:
              cfg.spreadsheetUrl !== undefined ? cfg.spreadsheetUrl : prev.syncConfig.spreadsheetUrl,
            driveFolderName: cfg.driveFolderName || prev.syncConfig.driveFolderName,
            driveFolderId:
              cfg.driveFolderId !== undefined ? cfg.driveFolderId : prev.syncConfig.driveFolderId,
            driveFolderUrl:
              cfg.driveFolderUrl !== undefined ? cfg.driveFolderUrl : prev.syncConfig.driveFolderUrl,
            autoSyncOnChange:
              typeof cfg.autoSyncOnChange === 'boolean'
                ? cfg.autoSyncOnChange
                : prev.syncConfig.autoSyncOnChange,
            lastSyncedAt: cfg.lastSyncedAt || prev.syncConfig.lastSyncedAt,
            lastSyncStatus: cfg.lastSyncStatus || prev.syncConfig.lastSyncStatus,
            lastSyncMessage: cfg.lastSyncMessage || prev.syncConfig.lastSyncMessage,
          },
        }));
      })
      .catch(() => {
        // Offline or non-server mode: rely on localStorage state
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === state.activeUserId) ?? null,
    [state.users, state.activeUserId]
  );

  // Automatically forward newly generated workflow events (dokumen masuk, waiting approval Kadep/Kadiv/Admin QR,
  // perlu review QR, dikembalikan, disetujui/rilis) to Zimbra email (dewi.waruwu@mayapadahospital.com)
  const seenWorkflowEmailIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (seenWorkflowEmailIdsRef.current === null) {
      seenWorkflowEmailIdsRef.current = new Set(state.workflowNotifications.map((n) => n.id));
      return;
    }
    if (!currentUser) return;
    const seen = seenWorkflowEmailIdsRef.current;
    const freshEvents = state.workflowNotifications.filter((n) => !seen.has(n.id));
    if (freshEvents.length === 0) return;
    for (const ev of freshEvents) {
      seen.add(ev.id);
    }

    const mapWorkflowToEmailCategory = (ev: WorkflowEventNotification): ClientEmailCategory => {
      const lowerBadge = `${ev.badgeLabel} ${ev.title}`.toLowerCase();
      if (lowerBadge.includes('kembali') || lowerBadge.includes('revisi')) {
        return 'dikembalikan';
      }
      if (ev.eventType === 'entered_qr_review' || ev.eventType === 'signed_uploaded') {
        return 'perlu_review';
      }
      if (
        ev.eventType === 'submitted_to_approver' ||
        ev.eventType === 'submitted_to_kadep' ||
        ev.eventType === 'submitted_to_kadiv' ||
        ev.eventType === 'kadep_decided' ||
        ev.eventType === 'kadiv_decided' ||
        ev.eventType === 'approver_decided'
      ) {
        return 'waiting_approval';
      }
      if (
        ev.eventType === 'qr_reviewed' ||
        ev.eventType === 'ready_to_print' ||
        ev.eventType === 'cc_completed' ||
        ev.eventType === 'document_released'
      ) {
        return 'disetujui';
      }
      return 'dokumen_masuk';
    };

    for (const ev of freshEvents.slice(0, 5)) {
      void sendZimbraEmailNotification({
        category: mapWorkflowToEmailCategory(ev),
        headline: ev.title,
        summaryText: ev.description,
        items: [
          {
            docNumber: ev.docNumber,
            docTitle: ev.docTitle,
            unit: ev.unit,
            statusLabel: ev.badgeLabel,
            actorName: ev.actorName,
            detail: ev.description,
          },
        ],
        actorName: currentUser.name,
        actorRole: currentUser.role,
        actorUnit: currentUser.unit,
        webAppUrl: state.syncConfig.webAppUrl || undefined,
        dedupeKey: `wf_email::${ev.id}`,
      }).catch(() => {
        // Non-fatal background email dispatch
      });
    }
  }, [state.workflowNotifications, state.syncConfig.webAppUrl, currentUser]);

  const visibleDocuments = useMemo(() => {
    if (!currentUser) return [];
    return state.documents.filter((doc) => canViewDocument(currentUser, doc));
  }, [state.documents, currentUser]);

  const allUnits = useMemo(
    () => getAllAvailableUnits(state.masterUnits, state.documents),
    [state.masterUnits, state.documents]
  );

  useEffect(() => {
    if (!currentUser || !pendingDeepLinkDocId) return;
    const target = visibleDocuments.find((d) => d.id === pendingDeepLinkDocId);
    if (target) {
      setActiveModuleState('documents');
      setDocSubTab('files');
      setFilesPreset({
        unit: target.unit,
        category: 'ALL',
        statusFilter: 'ALL',
      });
      setFocusedDocId(target.id);
    }
    setPendingDeepLinkDocId(null);
  }, [currentUser, pendingDeepLinkDocId, visibleDocuments]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-1), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const guardDirekturMutation = useCallback((): boolean => {
    if (isDirekturUser(currentUser)) {
      addToast({
        type: 'warning',
        title: 'Mode Lihat Saja',
        description: DIREKTUR_READONLY_MESSAGE,
      });
      return true;
    }
    return false;
  }, [currentUser, addToast]);

  const setActiveModule = useCallback(
    (module: MainModule) => {
      if (currentUser && !canAccessModule(currentUser, module)) {
        addToast({
          type: 'warning',
          title: isDirekturUser(currentUser) ? 'Mode Lihat Saja' : 'Akses Terbatas',
          description: isDirekturUser(currentUser)
            ? DIREKTUR_READONLY_MESSAGE
            : 'Menu ini khusus untuk Admin Departemen QR.',
        });
        return;
      }
      setActiveModuleState(module);
    },
    [currentUser, addToast]
  );

  const jumpToDocuments = useCallback(
    (subTab: DocumentSubTab, preset?: FilesFilterPreset, focusDocId?: string) => {
      if (subTab === 'input' && isDirekturUser(currentUser)) {
        addToast({
          type: 'warning',
          title: 'Mode Lihat Saja',
          description: DIREKTUR_READONLY_MESSAGE,
        });
        setActiveModuleState('documents');
        setDocSubTab('files');
        return;
      }
      setActiveModuleState('documents');
      setDocSubTab(subTab);
      if (preset) {
        setFilesPreset(preset);
      }
      if (focusDocId) {
        setFocusedDocId(focusDocId);
      }
    },
    [currentUser, addToast]
  );

  const jumpToProject = useCallback((subTab: ProjectSubTab) => {
    setActiveModuleState('project');
    setProjectSubTab(subTab);
  }, []);

  const clearFocusedDoc = useCallback(() => {
    setFocusedDocId(null);
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      dismissedNotificationIds: prev.dismissedNotificationIds.includes(id)
        ? prev.dismissedNotificationIds
        : [...prev.dismissedNotificationIds, id],
    }));
  }, []);

  const clearNotifications = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      setState((prev) => ({
        ...prev,
        dismissedNotificationIds: Array.from(new Set([...prev.dismissedNotificationIds, ...ids])),
      }));
      addToast({
        type: 'info',
        title: `${ids.length} Peringatan Dibersihkan`,
        description: 'Anda dapat memulihkan peringatan kapan saja dari panel notifikasi.',
      });
    },
    [addToast]
  );

  const restoreNotifications = useCallback(() => {
    setState((prev) => ({
      ...prev,
      dismissedNotificationIds: [],
      readNotificationIds: [],
    }));
    addToast({
      type: 'info',
      title: 'Semua Peringatan Dipulihkan',
      description: 'Daftar peringatan kedaluwarsa dan persetujuan aktif ditampilkan kembali.',
    });
  }, [addToast]);

  const markNotificationRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      readNotificationIds: prev.readNotificationIds.includes(id)
        ? prev.readNotificationIds
        : [...prev.readNotificationIds, id],
    }));
  }, []);

  const markAllNotificationsRead = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setState((prev) => ({
      ...prev,
      readNotificationIds: Array.from(new Set([...prev.readNotificationIds, ...ids])),
    }));
  }, []);

  const buildAuthHeaders = useCallback((includeJson = false, explicitToken?: string | null): Record<string, string> => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    const token = explicitToken ?? authTokenRef.current;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }, []);

  const syncAdminAccountsFromServer = useCallback(
    async (
      token: string | null,
      localUsersSnapshot: UserAccount[]
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const legacyCandidates = localUsersSnapshot
          .filter(
            (u) =>
              typeof u.passwordHash === 'string' &&
              u.passwordHash.startsWith('mhkn_s1$') &&
              typeof u.passwordSalt === 'string' &&
              u.passwordSalt.length >= 8
          )
          .map((u) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            positionLevel: u.positionLevel,
            title: u.title,
            unit: u.unit,
            managedUnits: u.managedUnits,
            active: u.active,
            createdAt: u.createdAt,
            passwordHash: u.passwordHash!,
            passwordSalt: u.passwordSalt!,
          }));

        if (legacyCandidates.length > 0) {
          const importRes = await fetch('/api/accounts/import-local', {
            method: 'POST',
            credentials: 'include',
            headers: buildAuthHeaders(true, token),
            body: JSON.stringify({ accounts: legacyCandidates }),
          });
          const importData = (await importRes.json().catch(() => null)) as {
            ok?: boolean;
            accounts?: UserAccount[];
            storage?: AppStoreValue['accountStorageStatus'];
            error?: string;
          } | null;
          if (importData?.storage) {
            setAccountStorageStatus(importData.storage);
          }
          if (importRes.ok && importData?.ok && Array.isArray(importData.accounts)) {
            setState((prev) => ({
              ...prev,
              users: importData.accounts!,
            }));
            return { ok: true };
          }
        }

        const listRes = await fetch('/api/accounts', {
          cache: 'no-store',
          credentials: 'include',
          headers: buildAuthHeaders(false, token),
        });
        const listData = (await listRes.json().catch(() => null)) as {
          ok?: boolean;
          accounts?: UserAccount[];
          storage?: AppStoreValue['accountStorageStatus'];
          error?: string;
        } | null;
        if (listData?.storage) {
          setAccountStorageStatus(listData.storage);
        }
        if (listRes.ok && listData?.ok && Array.isArray(listData.accounts)) {
          setState((prev) => ({
            ...prev,
            users: listData.accounts!,
          }));
          return { ok: true };
        }
        return { ok: false, error: listData?.error || 'Gagal memuat daftar akun dari server.' };
      } catch {
        return { ok: false, error: 'Gagal menghubungi server untuk sinkronisasi daftar akun.' };
      }
    },
    [buildAuthHeaders]
  );

  const hydrateFromFirestore = useCallback(async (isAdminUser: boolean) => {
    if (!auth.currentUser) return;
    try {
      if (isAdminUser) {
        const fbAccounts = await listFirestoreAccounts();
        if (fbAccounts.length > 0) {
          // Firestore is the authoritative permanent store; never resurrect deleted seed accounts
          setState((prev) => ({
            ...prev,
            users: fbAccounts,
          }));
        } else if (usersSnapshotRef.current.length > 0) {
          // One-time bootstrap into an empty Firestore portal_accounts collection only when 0 accounts exist
          const initialList = usersSnapshotRef.current;
          await Promise.all(
            initialList.map((acc) => saveFirestoreAccount(acc).catch(() => {}))
          );
        }
        setAccountStorageStatus({
          mode: 'firebase',
          cloudSynced: true,
          label: 'Sinkronisasi Cloud Aktif (Firebase Firestore)',
          detail: 'Semua akun tersimpan terpusat di Firebase Firestore dan langsung sinkron di seluruh PC & Vercel.',
        });
      }

      const [fbUnits, fbDocs] = await Promise.all([
        listFirestoreUnits(isAdminUser).catch(() => []),
        listFirestoreDocuments(isAdminUser).catch(() => []),
      ]);

      if (fbUnits.length > 0 || fbDocs.length > 0) {
        setState((prev) => {
          let nextUnits = prev.masterUnits;
          if (fbUnits.length > 0) {
            const unitMap = new Map(prev.masterUnits.map((u) => [u.name.toLowerCase(), u]));
            for (const u of fbUnits) {
              unitMap.set(u.name.toLowerCase(), u);
            }
            nextUnits = Array.from(unitMap.values());
          }
          let nextDocs = prev.documents;
          if (fbDocs.length > 0) {
            const docMap = new Map(prev.documents.map((d) => [d.id, d]));
            for (const partial of fbDocs) {
              if (!partial.id) continue;
              const existing = docMap.get(partial.id);
              if (existing) {
                docMap.set(partial.id, { ...existing, ...partial });
              }
            }
            nextDocs = Array.from(docMap.values());
          }
          return {
            ...prev,
            masterUnits: nextUnits,
            documents: nextDocs,
          };
        });
      }
    } catch {
      // Errors are logged by handleFirestoreError; avoid breaking active UI session
    }
  }, []);

  const refreshAccountsFromServer = useCallback(async () => {
    if (auth.currentUser && firebaseAdminRef.current) {
      await hydrateFromFirestore(true);
      return { ok: true };
    }
    return syncAdminAccountsFromServer(authTokenRef.current, usersSnapshotRef.current);
  }, [hydrateFromFirestore, syncAdminAccountsFromServer]);

  // Listen to Firebase Auth state changes for cross-PC Google Sign-In persistence
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        setIsFirebaseAuthenticated(false);
        firebaseAdminRef.current = false;
        return;
      }
      setIsFirebaseAuthenticated(true);
      void resolveFirebasePortalIdentity(fbUser)
        .then((res) => {
          if (!active || !res.ok || !res.user) return;
          const resolvedUser = res.user;
          firebaseAdminRef.current = Boolean(res.isAdmin);
          setState((prev) => {
            const exists = prev.users.some(
              (u) =>
                u.id === resolvedUser.id ||
                u.email.toLowerCase() === resolvedUser.email.toLowerCase()
            );
            const mergedUsers = exists
              ? prev.users.map((u) =>
                  u.id === resolvedUser.id ||
                  u.email.toLowerCase() === resolvedUser.email.toLowerCase()
                    ? { ...u, ...resolvedUser, password: '' }
                    : u
                )
              : [resolvedUser, ...prev.users];
            return {
              ...prev,
              users: mergedUsers,
              activeUserId: resolvedUser.id,
            };
          });
          void hydrateFromFirestore(Boolean(res.isAdmin));
        })
        .catch(() => {
          // Non-fatal during background hydration
        });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [hydrateFromFirestore]);

  // Seamlessly restore verified server session via HttpOnly cookie after page reload
  // and migrate any pre-existing local accounts when Admin QR is active.
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/auth/me', {
      cache: 'no-store',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            user?: UserAccount;
            token?: string;
            storage?: AppStoreValue['accountStorageStatus'];
          } | null
        ) => {
          if (cancelled || !data?.ok || !data.user) return;
          if (typeof data.token === 'string' && data.token) {
            authTokenRef.current = data.token;
          }
          if (data.storage) {
            setAccountStorageStatus(data.storage);
          }
          const restoredUser = data.user;
          setState((prev) => {
            const exists = prev.users.some(
              (u) =>
                u.id === restoredUser.id ||
                u.email.toLowerCase() === restoredUser.email.toLowerCase()
            );
            const mergedUsers = exists
              ? prev.users.map((u) =>
                  u.id === restoredUser.id ||
                  u.email.toLowerCase() === restoredUser.email.toLowerCase()
                    ? { ...u, ...restoredUser, password: '' }
                    : u
                )
              : [restoredUser, ...prev.users];
            return {
              ...prev,
              users: mergedUsers,
              activeUserId: restoredUser.id,
            };
          });
          if (restoredUser.role === 'admin_qr') {
            void syncAdminAccountsFromServer(data.token ?? null, usersSnapshotRef.current);
          }
        }
      )
      .catch(() => {
        // Offline or non-server mode: keep local state
      });
    return () => {
      cancelled = true;
    };
  }, [syncAdminAccountsFromServer]);

  const loginWithCredentials: AppStoreValue['loginWithCredentials'] = useCallback(
    async (email, password, selectedRole) => {
      const normalizedEmail = email.trim().toLowerCase();
      const localFallback = () => {
        const found = state.users.find((u) => u.email.toLowerCase() === normalizedEmail);
        if (!found) {
          return {
            ok: false,
            error: 'Akun email tidak terdaftar. Hubungi Admin QR untuk pembuatan akun resmi.',
          };
        }
        if (!found.active) {
          return { ok: false, error: 'Akun Anda sedang dinonaktifkan oleh Admin QR.' };
        }
        if (
          !verifyUserPassword(password, found) &&
          !verifyUserPassword(password.trim(), found)
        ) {
          return { ok: false, error: 'Kata sandi salah. Silakan periksa kembali.' };
        }
        if (found.role !== selectedRole) {
          const expectedLabel = getRoleDisplayLabel(selectedRole);
          const actualLabel = getRoleDisplayLabel(found.role);
          return {
            ok: false,
            error: `Akun ini terdaftar pada peran "${actualLabel}", bukan "${expectedLabel}". Silakan pilih tab peran yang sesuai.`,
          };
        }
        setState((prev) => ({ ...prev, activeUserId: found.id }));
        setActiveModuleState('dashboard');
        addToast({
          type: 'success',
          title: `Selamat datang, ${found.name}`,
          description: `Masuk sebagai ${found.title} (Unit ${found.unit})`,
        });
        return { ok: true };
      };

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            email: normalizedEmail,
            password,
            selectedRole,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          user?: UserAccount;
          token?: string;
          storage?: AppStoreValue['accountStorageStatus'];
          errorCode?: string;
          error?: string;
        } | null;

        if (data?.storage) {
          setAccountStorageStatus(data.storage);
        }

        if (res.ok && data?.ok && data.user && data.token) {
          authTokenRef.current = data.token;
          const loggedInUser = data.user;
          setState((prev) => {
            const exists = prev.users.some(
              (u) => u.id === loggedInUser.id || u.email.toLowerCase() === loggedInUser.email.toLowerCase()
            );
            const mergedUsers = exists
              ? prev.users.map((u) =>
                  u.id === loggedInUser.id || u.email.toLowerCase() === loggedInUser.email.toLowerCase()
                    ? { ...u, ...loggedInUser, password: '' }
                    : u
                )
              : [loggedInUser, ...prev.users];
            return {
              ...prev,
              users: mergedUsers,
              activeUserId: loggedInUser.id,
            };
          });
          setActiveModuleState('dashboard');
          addToast({
            type: 'success',
            title: `Selamat datang, ${loggedInUser.name}`,
            description: `Masuk sebagai ${loggedInUser.title} (Unit ${loggedInUser.unit})`,
          });
          if (loggedInUser.role === 'admin_qr') {
            void syncAdminAccountsFromServer(data.token, state.users);
          }
          return { ok: true };
        }

        // If not yet migrated to server but present on this exact browser's pre-migration localStorage, allow local login
        if (data?.errorCode === 'EMAIL_NOT_FOUND') {
          const localMatch = state.users.find((u) => u.email.toLowerCase() === normalizedEmail);
          if (localMatch) {
            return localFallback();
          }
        }

        return {
          ok: false,
          error:
            data?.error ||
            'Akun email tidak terdaftar. Hubungi Admin QR untuk pembuatan akun resmi.',
        };
      } catch {
        // Offline / non-server fallback
        return localFallback();
      }
    },
    [state.users, addToast, syncAdminAccountsFromServer]
  );

  const loginWithGoogle: AppStoreValue['loginWithGoogle'] = useCallback(async () => {
    try {
      const fbUser = await signInWithFirebaseGoogle();
      const identity = await resolveFirebasePortalIdentity(fbUser);
      if (!identity.ok || !identity.user) {
        await signOutFirebase();
        return {
          ok: false,
          error:
            identity.error ||
            'Akun Google Anda belum terdaftar oleh Admin QR di SIKENDI.',
        };
      }

      const loggedInUser = identity.user;
      setIsFirebaseAuthenticated(true);
      firebaseAdminRef.current = Boolean(identity.isAdmin);
      setState((prev) => {
        const exists = prev.users.some(
          (u) =>
            u.id === loggedInUser.id ||
            u.email.toLowerCase() === loggedInUser.email.toLowerCase()
        );
        const mergedUsers = exists
          ? prev.users.map((u) =>
              u.id === loggedInUser.id ||
              u.email.toLowerCase() === loggedInUser.email.toLowerCase()
                ? { ...u, ...loggedInUser, password: '' }
                : u
            )
          : [loggedInUser, ...prev.users];
        return {
          ...prev,
          users: mergedUsers,
          activeUserId: loggedInUser.id,
        };
      });
      setActiveModuleState('dashboard');
      addToast({
        type: 'success',
        title: `Selamat datang, ${loggedInUser.name}`,
        description: `Masuk via Google Firebase sebagai ${loggedInUser.title} (Unit ${loggedInUser.unit})`,
      });
      void hydrateFromFirestore(Boolean(identity.isAdmin));
      return { ok: true };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('popup-closed-by-user') || rawMsg.includes('cancelled-popup-request')) {
        return { ok: false, error: 'Jendela login Google ditutup sebelum selesai.' };
      }
      if (rawMsg.includes('unauthorized-domain')) {
        return {
          ok: false,
          error:
            'Domain ini belum ditambahkan ke Authorized Domains di Firebase Console (Authentication → Settings → Authorized domains).',
        };
      }
      return {
        ok: false,
        error: rawMsg || 'Gagal masuk menggunakan akun Google Firebase.',
      };
    }
  }, [addToast, hydrateFromFirestore]);

  const logout = useCallback(() => {
    authTokenRef.current = null;
    firebaseAdminRef.current = false;
    setIsFirebaseAuthenticated(false);
    void signOutFirebase().catch(() => {
      // Non-fatal
    });
    void fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch(() => {
      // Non-fatal if offline
    });
    setState((prev) => ({ ...prev, activeUserId: null }));
    setActiveModuleState('dashboard');
    addToast({
      type: 'info',
      title: 'Berhasil keluar',
      description: 'Sesi Anda telah diakhiri dengan aman.',
    });
  }, [addToast]);

  const createDocument: AppStoreValue['createDocument'] = useCallback(
    (input) => {
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      if (!currentUser || !canCreateRegulation(currentUser)) {
        const error =
          'Akun Anda tidak memiliki kewenangan membuat atau menginput dokumen regulasi.';
        addToast({ type: 'warning', title: 'Akses Ditolak', description: error });
        return { ok: false, error };
      }

      if (!canInputForUnit(currentUser, input.unit)) {
        const error = `Akun Anda tidak memiliki kewenangan menginput dokumen untuk Unit ${input.unit}.`;
        addToast({ type: 'warning', title: 'Unit Tidak Sesuai', description: error });
        return { ok: false, error };
      }

      const policy = getDocumentWorkflowPolicy(input.category);
      const categoryLabel = getDocumentCategoryLabel(input.category);
      const hasWord = Boolean(input.wordFileName?.trim());
      const hasPdf = Boolean(input.pdfFileName?.trim());
      if (!input.saveAsDraft) {
        const completeness = validateDocumentForReview({
          category: input.category,
          title: input.title,
          unit: input.unit,
          docNumber: input.manualDocNumber,
          stage: 'draft',
          picInputName: input.picInputName,
          createdBy: input.picInputName || currentUser.name,
          programPicName: input.programPicName,
          documentDate: input.documentDate,
          effectiveDate: input.effectiveDate,
          wordFileName: input.wordFileName,
          pdfFileName: input.pdfFileName,
          tags: input.tags,
          kebijakanData: input.kebijakanData,
          spoData: input.spoData,
        });
        if (!completeness.ok) {
          const error = formatMissingFieldsSummary(completeness.missingFields);
          addToast({
            type: 'warning',
            title: 'Pengajuan Review Ditolak — Field Wajib Belum Lengkap',
            description: INCOMPLETE_REVIEW_ERROR_MESSAGE,
          });
          return { ok: false, error };
        }
        if (policy.requiresInitialPdfPair && (!hasWord || !hasPdf)) {
          const error =
            'Dokumen SPO wajib menyertakan berkas Word (.docx) dan PDF (.pdf) secara bersamaan sebelum diajukan.';
          addToast({ type: 'warning', title: 'Berkas Belum Lengkap', description: error });
          return { ok: false, error };
        }
        if (!policy.requiresInitialPdfPair && !hasWord && !hasPdf) {
          const error = `Dokumen ${categoryLabel} wajib mengunggah berkas Microsoft Word (.doc/.docx), PDF (.pdf), atau keduanya terlebih dahulu.`;
          addToast({ type: 'warning', title: 'Berkas Dokumen Belum Diunggah', description: error });
          return { ok: false, error };
        }
      }

      const nowIso = currentUtcTimestamp();
      const nowLabel = nowIso;
      const effectiveBase = input.effectiveDate || input.documentDate || currentWibToday();
      const year = Number(effectiveBase.slice(0, 4)) || Number(currentWibToday().slice(0, 4));

      // Poin 8: Program Kerja & Laporan Evaluasi TIDAK menggunakan Nomor Dokumen
      // Poin 7: Pedoman, Panduan, dan SK wajib memiliki Pengajuan Penomoran yang sudah diterbitkan QR (terkunci)
      // Poin 4 (sebelumnya): HANYA Admin QR yang berwenang menetapkan nomor dokumen resmi secara langsung
      const requiresDocNumber = categoryRequiresDocNumber(input.category);
      const requiresPreNumbering = categoryRequiresPreNumbering(input.category);
      const canSetOfficialNumber = canManageDocNumber(currentUser);
      let docNumber = requiresDocNumber ? PENDING_DOC_NUMBER_LABEL : '';
      let sequenceNumber = 0;
      let linkedNumberingRequest: NumberingRequest | undefined;

      if (!requiresDocNumber) {
        docNumber = '';
        sequenceNumber = 0;
      } else if (requiresPreNumbering) {
        if (input.numberingRequestId) {
          linkedNumberingRequest = state.numberingRequests.find(
            (r) => r.id === input.numberingRequestId
          );
          if (
            !linkedNumberingRequest ||
            linkedNumberingRequest.status !== 'diterbitkan' ||
            !linkedNumberingRequest.issuedDocNumber?.trim()
          ) {
            const error =
              'Menunggu penomoran dari QR. Pengajuan penomoran belum diterbitkan oleh Departemen QR.';
            addToast({
              type: 'warning',
              title: 'Menunggu penomoran dari QR',
              description: error,
            });
            return { ok: false, error };
          }
          if (linkedNumberingRequest.category !== input.category) {
            const error = `Pengajuan penomoran yang dipilih untuk kategori ${linkedNumberingRequest.category}, tidak cocok dengan ${input.category}.`;
            addToast({ type: 'warning', title: 'Kategori Pengajuan Tidak Cocok', description: error });
            return { ok: false, error };
          }
          if (linkedNumberingRequest.usedDocumentId) {
            const error = 'Nomor dari pengajuan penomoran ini sudah digunakan pada dokumen lain.';
            addToast({ type: 'warning', title: 'Nomor Sudah Digunakan', description: error });
            return { ok: false, error };
          }
          docNumber =
            canSetOfficialNumber && input.manualDocNumber?.trim()
              ? input.manualDocNumber.trim()
              : linkedNumberingRequest.issuedDocNumber.trim();
          sequenceNumber = extractSequenceFromDocNumber(docNumber) ?? 0;
        } else if (canSetOfficialNumber) {
          if (
            input.manualDocNumber?.trim() &&
            isDuplicateDocumentNumber(state.documents, input.manualDocNumber.trim())
          ) {
            const error = `Nomor Dokumen "${input.manualDocNumber.trim()}" sudah terdaftar pada dokumen lain. Gunakan nomor unik.`;
            addToast({ type: 'warning', title: 'Nomor Dokumen Duplikat', description: error });
            return { ok: false, error };
          }
          const generated = getNextDocumentNumber(
            state.documents,
            input.category,
            input.unit,
            year,
            input.manualDocNumber,
            state.masterUnits
          );
          docNumber = generated.docNumber;
          sequenceNumber = generated.sequenceNumber;
        } else {
          const error =
            'Menunggu penomoran dari QR. Untuk Pedoman, Panduan, dan SK, ajukan penomoran ke Departemen QR terlebih dahulu sebelum Input Dokumen.';
          addToast({
            type: 'warning',
            title: 'Menunggu penomoran dari QR',
            description: error,
          });
          return { ok: false, error };
        }
      } else if (canSetOfficialNumber) {
        if (
          input.manualDocNumber?.trim() &&
          isDuplicateDocumentNumber(state.documents, input.manualDocNumber.trim())
        ) {
          const error = `Nomor Dokumen "${input.manualDocNumber.trim()}" sudah terdaftar pada dokumen lain. Gunakan nomor unik.`;
          addToast({ type: 'warning', title: 'Nomor Dokumen Duplikat', description: error });
          return { ok: false, error };
        }
        const generated = getNextDocumentNumber(
          state.documents,
          input.category,
          input.unit,
          year,
          input.manualDocNumber,
          state.masterUnits
        );
        docNumber = generated.docNumber;
        sequenceNumber = generated.sequenceNumber;
      }

      const resolvedExpiryDate = canManageExpiryDate(currentUser)
        ? (input.expiryDate ?? '').trim()
        : '';

      const cleanTitle = input.title.trim();

      const syncedWordFileName = input.wordFileName?.trim()
        ? buildTitleSyncedFileName(cleanTitle, input.wordFileName, '.docx')
        : undefined;
      const syncedPdfFileName = input.pdfFileName?.trim()
        ? buildTitleSyncedFileName(cleanTitle, input.pdfFileName, '.pdf')
        : undefined;

      // Hierarki Multi-Tier: Kanit->Kadep, Kadep->Kadiv, Kadiv/Direktur/Admin QR->Review QR
      const isDraft = Boolean(input.saveAsDraft);
      const targetActiveStage: LifecycleStage = getInitialSubmissionStage(currentUser);
      const initialStage: LifecycleStage = isDraft ? 'draft' : targetActiveStage;
      const initialSubStatus: WorkflowSubStatus = isDraft
        ? 'draft_unit'
        : targetActiveStage === 'qr_review'
        ? 'review_qr'
        : targetActiveStage === 'kadiv_review'
        ? 'menunggu_kadiv'
        : 'menunggu_kadep';

      const isDirectToQr = !isDraft && targetActiveStage === 'qr_review';
      const isDirectToKadiv = !isDraft && targetActiveStage === 'kadiv_review';

      const approverAccount = state.users.find(
        (u) => (u.role === 'kadep' || u.role === 'kadiv') && u.active && canApproveForUnit(u, input.unit)
      );
      const approverName =
        (currentUser.role === 'kadep' || currentUser.role === 'kadiv' ? currentUser.name : undefined) ||
        input.spoData?.approvedBy.name ||
        input.kebijakanData?.reviewedBy.name ||
        input.assignedApproverUnit ||
        approverAccount?.name ||
        `Kadep / Kadiv Pembina ${input.unit}`;

      const cleanRevNum = input.revisionNumber?.trim();
      const versionLabel =
        cleanRevNum && /^\d+$/.test(cleanRevNum) && Number.parseInt(cleanRevNum, 10) > 0
          ? `v${Number.parseInt(cleanRevNum, 10) + 1}.0`
          : 'v1.0';

      // Enforce column/row RBAC on Tabel Riwayat Perubahan for both SPO & Kebijakan
      let initialRevisionChanges: RevisionHistoryFieldChange[] = [];
      let sanitizedSpoData: SpoDocumentData | undefined;
      if (input.spoData) {
        const revCheck = validateAndSanitizeRevisionHistory({
          actor: currentUser,
          unit: input.unit,
          existingRows: [],
          incomingRows: input.spoData.revisionHistory,
        });
        if (!revCheck.ok) {
          addToast({
            type: 'warning',
            title: 'Akses Tabel Riwayat Perubahan Ditolak',
            description: revCheck.error,
          });
          return { ok: false, error: revCheck.error };
        }
        initialRevisionChanges = revCheck.changes;
        sanitizedSpoData = {
          ...input.spoData,
          docNumber,
          revisionHistory: revCheck.rows,
        };
      }

      let sanitizedKebijakanData: KebijakanDocumentData | undefined;
      if (input.kebijakanData) {
        const revCheck = validateAndSanitizeRevisionHistory({
          actor: currentUser,
          unit: input.unit,
          existingRows: [],
          incomingRows: input.kebijakanData.revisionHistory,
        });
        if (!revCheck.ok) {
          addToast({
            type: 'warning',
            title: 'Akses Tabel Riwayat Perubahan Ditolak',
            description: revCheck.error,
          });
          return { ok: false, error: revCheck.error };
        }
        initialRevisionChanges = revCheck.changes;
        sanitizedKebijakanData = {
          ...input.kebijakanData,
          docNumber,
          includeUnitCodeTable: false,
          includeCodeReferenceTable: false,
          revisionNumber: canManageDocNumber(currentUser)
            ? input.kebijakanData.revisionNumber || '00'
            : '00',
          revisionHistory: revCheck.rows,
        };
      }

      const stageDestinationLabel = isDraft
        ? 'Draft Unit'
        : isDirectToQr
        ? 'Review QR / Admin'
        : isDirectToKadiv
        ? 'Proses Persetujuan Kadiv'
        : 'Proses Persetujuan Kadep';

      const newDoc: HospitalDocument = {
        id: `doc-${Date.now()}`,
        docNumber,
        sequenceNumber,
        numberingRequestId: linkedNumberingRequest?.id,
        title: cleanTitle,
        category: input.category,
        documentSubcategory: input.documentSubcategory?.trim() || undefined,
        unit: input.unit,
        version: versionLabel,
        inputType: input.inputType,
        description: input.description.trim() || `${categoryLabel} Unit ${input.unit}`,
        additionalNotes: input.additionalNotes?.trim() || undefined,
        tags: input.tags.filter(Boolean),
        fileName: syncedPdfFileName || syncedWordFileName || buildTitleSyncedFileName(cleanTitle, undefined, '.docx'),
        fileType: syncedPdfFileName ? 'PDF' : 'DOCX',
        wordFileName: syncedWordFileName,
        wordFileBase64: input.wordFileBase64,
        pdfFileName: syncedPdfFileName,
        pdfFileBase64: input.pdfFileBase64,
        uploadedPdfBase64: input.pdfFileBase64,
        externalLink: input.externalLink?.trim() || undefined,
        fileRevisions: [
          {
            id: `frev-${Date.now()}`,
            version: versionLabel,
            stageLabel: isDraft
              ? 'Draft Unit'
              : isDirectToQr
              ? `Pengajuan Langsung ${getRoleDisplayLabel(currentUser.role)} ke Review QR`
              : isDirectToKadiv
              ? 'Pengajuan Kadep ke Persetujuan Kadiv'
              : 'Pengajuan Kanit ke Persetujuan Kadep',
            wordFileName: syncedWordFileName,
            pdfFileName: syncedPdfFileName,
            uploadedBy: currentUser.name,
            uploadedAt: nowLabel,
            note: isDraft
              ? `Draft awal tersimpan oleh ${currentUser.name} (${currentUser.title}).`
              : isDirectToQr
              ? `Dokumen diinput oleh ${getRoleDisplayLabel(currentUser.role)} (${currentUser.name}) dan langsung masuk ke tahap Review Departemen QR.`
              : isDirectToKadiv
              ? `Dokumen diinput oleh Kadep (${currentUser.name}) dan langsung diteruskan ke tahap Persetujuan Kadiv.`
              : `Dokumen diajukan oleh ${currentUser.name} ke tahap Persetujuan Kadep.`,
          },
        ],
        createdAt: nowIso.slice(0, 10),
        documentDate: input.documentDate || effectiveBase,
        effectiveDate: effectiveBase,
        expiryDate: resolvedExpiryDate,
        lastReviewedAt: effectiveBase,
        createdBy: input.picInputName?.trim() || currentUser.name,
        createdByUserId: currentUser.id,
        submittedByRole: currentUser.role,
        picInputName: input.picInputName?.trim() || currentUser.name,
        programPicName: input.programPicName?.trim() || undefined,
        stage: initialStage,
        workflowSubStatus: initialSubStatus,
        kadepApprovedBy: !isDraft && (currentUser.role === 'kadep' || currentUser.role === 'kadiv') ? currentUser.name : undefined,
        kadepApprovedAt: !isDraft && (currentUser.role === 'kadep' || currentUser.role === 'kadiv') ? nowLabel : undefined,
        kadivApprovedBy: isDirectToQr ? currentUser.name : undefined,
        kadivApprovedAt: isDirectToQr ? nowLabel : undefined,
        approverWorkflowApproved: isDirectToQr ? true : undefined,
        approverWorkflowBy: isDirectToQr ? currentUser.name : undefined,
        approverWorkflowAt: isDirectToQr ? nowLabel : undefined,
        assignedReviewer: 'dr. Hendra Wijaya, MARS',
        assignedApproverUnit: approverName,
        manualSignatures: createDefaultManualSignatures(
          input.unit,
          input.spoData?.preparedBy.name || input.kebijakanData?.preparedBy.name || input.picInputName?.trim() || currentUser.name,
          approverName,
          input.spoData?.establishedBy.name || input.kebijakanData?.approvedBy.name || 'dr. Deasy Sugesty, MARS',
          'belum_diproses',
          input.programPicName?.trim() || input.picInputName?.trim() || currentUser.name
        ),
        spoData: sanitizedSpoData,
        kebijakanData: sanitizedKebijakanData,
        distributed: false,
        ccUnits: [input.unit, 'QR'],
        socialized: false,
        visitorsCount: 1,
        accessLogs: [],
        history: [
          {
            stage: initialStage,
            actorName: currentUser.name,
            actorRole: currentUser.title,
            timestamp: nowLabel,
            note: isDraft
              ? `Draft ${categoryLabel} (${docNumber}) disimpan untuk Unit ${input.unit} oleh ${currentUser.name}.`
              : `${categoryLabel} diinput oleh ${getRoleDisplayLabel(currentUser.role)} (${currentUser.name}) untuk Unit ${input.unit} dan diteruskan ke ${stageDestinationLabel}.`,
          },
        ],
      };

      const auditEntry = makeAuditEntry({
        doc: newDoc,
        actor: currentUser,
        action: 'create',
        timestamp: nowLabel,
        previousStatus: 'Baru',
        newStatus: stageDestinationLabel,
        details: isDraft
          ? `Draft ${categoryLabel} (${docNumber}) disimpan pada Unit ${input.unit}.`
          : `${categoryLabel} diinput oleh ${getRoleDisplayLabel(currentUser.role)} (${currentUser.name}) untuk Unit ${input.unit} → ${stageDestinationLabel}.${
              resolvedExpiryDate ? ` Masa berlaku ditetapkan Admin QR: ${resolvedExpiryDate}.` : ''
            }`,
      });

      if (input.wordFileBase64 && syncedWordFileName) {
        void putVaultFile({
          key: buildDocFileVaultKey(newDoc.id, 'draft_word'),
          fileName: syncedWordFileName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: input.wordFileBase64,
          updatedAt: nowLabel,
        });
      }
      if (input.pdfFileBase64 && syncedPdfFileName) {
        const pdfUrl = input.pdfFileBase64.startsWith('data:')
          ? input.pdfFileBase64
          : `data:application/pdf;base64,${input.pdfFileBase64}`;
        void putVaultFile({
          key: buildDocFileVaultKey(newDoc.id, 'draft_pdf'),
          fileName: syncedPdfFileName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
      }

      const newNotif = !isDraft
        ? makeWorkflowEvent({
            eventType: isDirectToQr
              ? 'entered_qr_review'
              : isDirectToKadiv
              ? 'submitted_to_kadiv'
              : 'submitted_to_kadep',
            doc: newDoc,
            actorName: currentUser.name,
            actorId: currentUser.id,
            badgeLabel: isDirectToQr
              ? 'Masuk Review QR'
              : isDirectToKadiv
              ? 'Menunggu Kadiv'
              : 'Menunggu Kadep',
            title: isDirectToQr
              ? `Dokumen Masuk Review QR: ${newDoc.title}`
              : isDirectToKadiv
              ? `Dokumen Menunggu Persetujuan Kadiv: ${newDoc.title}`
              : `Dokumen Menunggu Persetujuan Kadep: ${newDoc.title}`,
            description: `${currentUser.name} (${getRoleDisplayLabel(currentUser.role)}) mengajukan ${categoryLabel} ${newDoc.unit} ke ${stageDestinationLabel}.`,
            severity: 'info',
            targetAction: 'approval_queue',
            timestamp: nowLabel,
          })
        : null;

      const revisionAuditEntry =
        initialRevisionChanges.length > 0
          ? makeAuditEntry({
              doc: newDoc,
              actor: currentUser,
              action: 'edit',
              timestamp: nowLabel,
              previousStatus: 'Riwayat Perubahan (Awal)',
              newStatus: `${initialRevisionChanges.length} Kolom Diisi`,
              details: formatRevisionHistoryAuditDetails(
                currentUser,
                initialRevisionChanges,
                nowLabel
              ),
            })
          : null;

      const updatedNumberingRequest = linkedNumberingRequest
        ? { ...linkedNumberingRequest, usedDocumentId: newDoc.id }
        : undefined;

      setState((prev) => ({
        ...prev,
        documents: [newDoc, ...prev.documents],
        numberingRequests: updatedNumberingRequest
          ? prev.numberingRequests.map((r) =>
              r.id === updatedNumberingRequest.id ? updatedNumberingRequest : r
            )
          : prev.numberingRequests,
        auditLogs: [
          ...(revisionAuditEntry ? [revisionAuditEntry] : []),
          auditEntry,
          ...prev.auditLogs,
        ].slice(0, 300),
        workflowNotifications: newNotif
          ? [newNotif, ...prev.workflowNotifications].slice(0, 120)
          : prev.workflowNotifications,
      }));

      if (auth.currentUser) {
        void saveFirestoreDocumentMetadata(newDoc, firebaseAdminRef.current).catch(() => {});
        if (updatedNumberingRequest) {
          void saveFirestoreNumberingRequest(updatedNumberingRequest).catch(() => {});
        }
      }

      addToast({
        type: 'success',
        title: isDraft
          ? 'Draft Dokumen Disimpan'
          : isDirectToQr
          ? 'Masuk Tahap Review QR / Admin'
          : isDirectToKadiv
          ? 'Diajukan ke Proses Persetujuan Kadiv'
          : 'Diajukan ke Proses Persetujuan Kadep',
        description: newDoc.docNumber ? `${newDoc.title} — ${newDoc.docNumber}` : newDoc.title,
      });

      return { ok: true, doc: newDoc };
    },
    [state.documents, state.users, state.masterUnits, state.numberingRequests, currentUser, addToast, guardDirekturMutation]
  );

  // Poin 7: Pengajuan Penomoran Pedoman, Panduan, dan SK ke Departemen QR
  const submitNumberingRequest: AppStoreValue['submitNumberingRequest'] = useCallback(
    (input) => {
      if (!currentUser || guardDirekturMutation()) {
        return { ok: false, error: 'Anda tidak memiliki izin mengajukan penomoran.' };
      }
      if (!canCreateRegulation(currentUser) || !canInputForUnit(currentUser, input.unit)) {
        const error = `Anda tidak berwenang mengajukan penomoran untuk ${input.unit}.`;
        addToast({ type: 'warning', title: 'Akses Ditolak', description: error });
        return { ok: false, error };
      }
      const cleanTitle = input.title.trim();
      if (!cleanTitle) {
        const error = 'Judul dokumen wajib diisi pada pengajuan penomoran.';
        addToast({ type: 'warning', title: 'Judul Wajib Diisi', description: error });
        return { ok: false, error };
      }
      const nowLabel = currentUtcTimestamp();
      const newRequest: NumberingRequest = {
        id: `numreq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: input.category,
        title: cleanTitle,
        unit: input.unit,
        notes: input.notes.trim(),
        status: 'menunggu',
        requestedByUserId: currentUser.id,
        requestedByName: currentUser.name,
        requestedByRole: currentUser.role,
        requestedAt: nowLabel,
      };
      const catLabel = getDocumentCategoryLabel(input.category);
      const notif = makeWorkflowEvent({
        eventType: 'numbering_requested',
        doc: {
          id: newRequest.id,
          docNumber: 'Menunggu penomoran',
          title: cleanTitle,
          unit: input.unit,
          category: input.category,
        },
        actorName: currentUser.name,
        actorId: currentUser.id,
        badgeLabel: 'Pengajuan Penomoran',
        title: `Pengajuan Penomoran ${catLabel}: ${cleanTitle}`,
        description: `${currentUser.name} mengajukan penomoran resmi ${catLabel} untuk ${input.unit}.${
          newRequest.notes ? ` Catatan: ${newRequest.notes}` : ''
        }`,
        noteSummary: newRequest.notes || undefined,
        severity: 'warning',
        targetAction: 'numbering_requests',
        timestamp: nowLabel,
        recipientRoles: ['admin_qr'],
        numberingRequestId: newRequest.id,
      });

      const auditEntry = makeAuditEntry({
        doc: {
          id: newRequest.id,
          docNumber: 'Menunggu penomoran',
          title: `[Pengajuan Nomor] ${cleanTitle}`,
          unit: input.unit,
        },
        actor: currentUser,
        action: 'create',
        timestamp: nowLabel,
        previousStatus: 'Baru',
        newStatus: 'Menunggu Penomoran QR',
        details: `${currentUser.name} mengajukan penomoran ${catLabel} untuk ${input.unit} pada ${formatWibDateTime(nowLabel)}.${
          newRequest.notes ? ` Keterangan: ${newRequest.notes}` : ''
        }`,
      });

      setState((prev) => ({
        ...prev,
        numberingRequests: [newRequest, ...prev.numberingRequests],
        auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        workflowNotifications: [notif, ...prev.workflowNotifications].slice(0, 120),
      }));

      if (auth.currentUser) {
        void saveFirestoreNumberingRequest(newRequest).catch(() => {});
      }

      addToast({
        type: 'success',
        title: 'Pengajuan Penomoran Terkirim ke QR',
        description: `Status: Menunggu penomoran dari QR untuk ${catLabel} "${cleanTitle}".`,
      });
      return { ok: true, request: newRequest };
    },
    [currentUser, addToast, guardDirekturMutation]
  );

  const issueNumberingRequest: AppStoreValue['issueNumberingRequest'] = useCallback(
    (requestId, issuedDocNumber) => {
      if (!currentUser || !canManageDocNumber(currentUser)) {
        const error = 'Hanya Admin Departemen QR yang berwenang menerbitkan Nomor Dokumen.';
        addToast({ type: 'warning', title: 'Khusus Admin QR', description: error });
        return { ok: false, error };
      }
      const cleanNumber = issuedDocNumber.trim();
      if (!cleanNumber) {
        const error = 'Nomor Dokumen resmi tidak boleh kosong.';
        addToast({ type: 'warning', title: 'Nomor Wajib Diisi', description: error });
        return { ok: false, error };
      }
      const targetReq = state.numberingRequests.find((r) => r.id === requestId);
      if (!targetReq) {
        return { ok: false, error: 'Pengajuan penomoran tidak ditemukan.' };
      }
      if (
        isDuplicateDocumentNumber(state.documents, cleanNumber) ||
        state.numberingRequests.some(
          (r) =>
            r.id !== requestId &&
            r.status === 'diterbitkan' &&
            r.issuedDocNumber?.trim().toLowerCase() === cleanNumber.toLowerCase()
        )
      ) {
        const error = `Nomor Dokumen "${cleanNumber}" sudah terdaftar pada dokumen atau pengajuan lain.`;
        addToast({ type: 'warning', title: 'Nomor Dokumen Duplikat', description: error });
        return { ok: false, error };
      }

      const nowLabel = currentUtcTimestamp();
      const updatedReq: NumberingRequest = {
        ...targetReq,
        status: 'diterbitkan',
        issuedDocNumber: cleanNumber,
        rejectionReason: undefined,
        processedByUserId: currentUser.id,
        processedByName: currentUser.name,
        processedAt: nowLabel,
      };
      const catLabel = getDocumentCategoryLabel(targetReq.category);
      const notif = makeWorkflowEvent({
        eventType: 'numbering_issued',
        doc: {
          id: updatedReq.id,
          docNumber: cleanNumber,
          title: updatedReq.title,
          unit: updatedReq.unit,
          category: updatedReq.category,
        },
        actorName: currentUser.name,
        actorId: currentUser.id,
        badgeLabel: 'Nomor Diterbitkan QR',
        title: `Nomor ${catLabel} Diterbitkan: ${cleanNumber}`,
        description: `Admin QR menerbitkan nomor resmi ${cleanNumber} untuk "${updatedReq.title}" (${updatedReq.unit}). Silakan lanjutkan Input Dokumen.`,
        noteSummary: `Nomor resmi: ${cleanNumber}`,
        severity: 'info',
        targetAction: 'numbering_requests',
        timestamp: nowLabel,
        recipientUserIds: [updatedReq.requestedByUserId],
        numberingRequestId: updatedReq.id,
      });

      const auditEntry = makeAuditEntry({
        doc: {
          id: updatedReq.id,
          docNumber: cleanNumber,
          title: `[Terbit Nomor] ${updatedReq.title}`,
          unit: updatedReq.unit,
        },
        actor: currentUser,
        action: 'approval',
        timestamp: nowLabel,
        previousStatus: 'Menunggu Penomoran QR',
        newStatus: `Diterbitkan (${cleanNumber})`,
        details: `Admin QR (${currentUser.name}) menerbitkan nomor resmi ${cleanNumber} untuk pengajuan ${catLabel} "${updatedReq.title}" (${updatedReq.unit}) pada ${formatWibDateTime(nowLabel)}.`,
      });

      setState((prev) => ({
        ...prev,
        numberingRequests: prev.numberingRequests.map((r) =>
          r.id === requestId ? updatedReq : r
        ),
        auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        workflowNotifications: [notif, ...prev.workflowNotifications].slice(0, 120),
      }));

      if (auth.currentUser) {
        void saveFirestoreNumberingRequest(updatedReq).catch(() => {});
      }

      addToast({
        type: 'success',
        title: 'Nomor Dokumen Resmi Diterbitkan',
        description: `${cleanNumber} diterbitkan untuk "${updatedReq.title}". Pemohon telah diberi notifikasi.`,
      });
      return { ok: true };
    },
    [currentUser, state.documents, state.numberingRequests, addToast]
  );

  const rejectNumberingRequest: AppStoreValue['rejectNumberingRequest'] = useCallback(
    (requestId, rejectionReason) => {
      if (!currentUser || !canManageDocNumber(currentUser)) {
        const error = 'Hanya Admin Departemen QR yang berwenang menolak pengajuan penomoran.';
        addToast({ type: 'warning', title: 'Khusus Admin QR', description: error });
        return { ok: false, error };
      }
      const cleanReason = rejectionReason.trim();
      if (!cleanReason) {
        const error = 'Alasan penolakan wajib diisi.';
        addToast({ type: 'warning', title: 'Alasan Wajib Diisi', description: error });
        return { ok: false, error };
      }
      const targetReq = state.numberingRequests.find((r) => r.id === requestId);
      if (!targetReq) {
        return { ok: false, error: 'Pengajuan penomoran tidak ditemukan.' };
      }
      const nowLabel = currentUtcTimestamp();
      const updatedReq: NumberingRequest = {
        ...targetReq,
        status: 'ditolak',
        rejectionReason: cleanReason,
        processedByUserId: currentUser.id,
        processedByName: currentUser.name,
        processedAt: nowLabel,
      };
      const catLabel = getDocumentCategoryLabel(targetReq.category);
      const notif = makeWorkflowEvent({
        eventType: 'numbering_rejected',
        doc: {
          id: updatedReq.id,
          docNumber: 'Ditolak QR',
          title: updatedReq.title,
          unit: updatedReq.unit,
          category: updatedReq.category,
        },
        actorName: currentUser.name,
        actorId: currentUser.id,
        badgeLabel: 'Pengajuan Ditolak',
        title: `Pengajuan Penomoran Ditolak: ${updatedReq.title}`,
        description: `Admin QR menolak pengajuan penomoran ${catLabel} (${updatedReq.unit}). Alasan: ${cleanReason}`,
        noteSummary: cleanReason,
        severity: 'warning',
        targetAction: 'numbering_requests',
        timestamp: nowLabel,
        recipientUserIds: [updatedReq.requestedByUserId],
        numberingRequestId: updatedReq.id,
      });

      const auditEntry = makeAuditEntry({
        doc: {
          id: updatedReq.id,
          docNumber: 'Ditolak QR',
          title: `[Tolak Nomor] ${updatedReq.title}`,
          unit: updatedReq.unit,
        },
        actor: currentUser,
        action: 'status_change',
        timestamp: nowLabel,
        previousStatus: 'Menunggu Penomoran QR',
        newStatus: 'Ditolak',
        details: `Admin QR (${currentUser.name}) menolak pengajuan penomoran ${catLabel} "${updatedReq.title}" (${updatedReq.unit}) pada ${formatWibDateTime(nowLabel)}. Alasan: ${cleanReason}`,
      });

      setState((prev) => ({
        ...prev,
        numberingRequests: prev.numberingRequests.map((r) =>
          r.id === requestId ? updatedReq : r
        ),
        auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        workflowNotifications: [notif, ...prev.workflowNotifications].slice(0, 120),
      }));

      if (auth.currentUser) {
        void saveFirestoreNumberingRequest(updatedReq).catch(() => {});
      }

      addToast({
        type: 'info',
        title: 'Pengajuan Penomoran Ditolak',
        description: `Alasan penolakan telah dikirim ke ${updatedReq.requestedByName}.`,
      });
      return { ok: true };
    },
    [currentUser, state.numberingRequests, addToast]
  );

  const updateDocument: AppStoreValue['updateDocument'] = useCallback(
    (docId, updates) => {
      if (!currentUser || guardDirekturMutation()) return;
      const nowLabel = currentUtcTimestamp();
      const isAdmin = canManageExpiryDate(currentUser);
      setState((prev) => {
        const target = prev.documents.find((d) => d.id === docId);
        if (!target) return prev;
        const cleanTitle = updates.title.trim() || target.title;
        const cleanDesc = updates.description.trim() || target.description;
        // Revisi 2C: Strictly enforce Admin-QR-only expiry date mutation
        const cleanExpiry = isAdmin ? (updates.expiryDate ?? '').trim() : target.expiryDate;
        const expiryChanged = isAdmin && cleanExpiry !== target.expiryDate;

        const syncedWord = target.wordFileName
          ? buildTitleSyncedFileName(cleanTitle, target.wordFileName, '.docx')
          : undefined;
        const syncedPdf = target.pdfFileName
          ? buildTitleSyncedFileName(cleanTitle, target.pdfFileName, '.pdf')
          : undefined;
        const syncedFinalWord = target.finalWordFileName
          ? buildTitleSyncedFileName(cleanTitle, target.finalWordFileName, '.docx')
          : undefined;
        const syncedSignedPdf = target.signedPdfFileName
          ? buildTitleSyncedFileName(cleanTitle, target.signedPdfFileName, '.pdf')
          : undefined;
        const syncedPostCcWord = target.postCcWordFileName
          ? buildTitleSyncedFileName(cleanTitle, target.postCcWordFileName, '.docx')
          : undefined;
        const syncedPostCcPdf = target.postCcPdfFileName
          ? buildTitleSyncedFileName(cleanTitle, target.postCcPdfFileName, '.pdf')
          : undefined;

        const updatedDoc: HospitalDocument = {
          ...target,
          title: cleanTitle,
          description: cleanDesc,
          expiryDate: cleanExpiry,
          wordFileName: syncedWord,
          pdfFileName: syncedPdf,
          finalWordFileName: syncedFinalWord,
          signedPdfFileName: syncedSignedPdf,
          postCcWordFileName: syncedPostCcWord,
          postCcPdfFileName: syncedPostCcPdf,
          fileName:
            syncedPostCcPdf ||
            syncedSignedPdf ||
            syncedPdf ||
            syncedFinalWord ||
            syncedWord ||
            buildTitleSyncedFileName(cleanTitle, target.fileName, '.pdf'),
          history: [
            ...target.history,
            {
              stage: target.stage,
              actorName: currentUser.name,
              actorRole: currentUser.title,
              timestamp: nowLabel,
              note: expiryChanged
                ? `Admin QR memperbarui metadata & menetapkan tanggal kadaluarsa dokumen menjadi ${cleanExpiry || 'Belum ditetapkan'}.`
                : `Metadata dokumen diperbarui (Judul / Deskripsi).`,
            },
          ],
        };

        const auditEntry = makeAuditEntry({
          doc: updatedDoc,
          actor: currentUser,
          action: 'edit',
          timestamp: nowLabel,
          details: expiryChanged
            ? `Admin QR memperbarui metadata & tanggal kadaluarsa (${updatedDoc.docNumber}): ${cleanExpiry || 'Dikosongkan'}.`
            : `Pembaruan informasi dokumen (${updatedDoc.docNumber}).`,
        });

        if (auth.currentUser) {
          void saveFirestoreDocumentMetadata(updatedDoc, firebaseAdminRef.current).catch(() => {});
        }

        return {
          ...prev,
          documents: prev.documents.map((d) => (d.id === docId ? updatedDoc : d)),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        };
      });

      addToast({
        type: 'success',
        title: 'Informasi Dokumen Diperbarui',
        description: 'Perubahan tersimpan dan tercatat otomatis pada Document Audit Log.',
      });
    },
    [currentUser, addToast]
  );

  const submitDraftToApprover: AppStoreValue['submitDraftToApprover'] = useCallback(
    async (docId, updatedFiles) => {
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      if (!currentUser || !canCreateRegulation(currentUser)) {
        const error = 'Anda tidak memiliki kewenangan mengajukan draft dokumen.';
        addToast({
          type: 'warning',
          title: 'Akses Ditolak',
          description: error,
        });
        return { ok: false, error };
      }

      const target = state.documents.find((d) => d.id === docId);
      if (!target || !canInputForUnit(currentUser, target.unit)) {
        return { ok: false, error: 'Dokumen tidak ditemukan atau di luar wewenang unit Anda.' };
      }

      const rawWord = updatedFiles?.wordFileName || target.wordFileName;
      const rawPdf = updatedFiles?.pdfFileName || target.pdfFileName;
      const nextWord = rawWord ? buildTitleSyncedFileName(target.title, rawWord, '.docx') : undefined;
      const nextPdf = rawPdf ? buildTitleSyncedFileName(target.title, rawPdf, '.pdf') : undefined;
      const candidate: HospitalDocument = { ...target, wordFileName: nextWord, pdfFileName: nextPdf };

      // 1. Strict frontend + backend completeness validation BEFORE moving any Draft into review
      const localValidation = validateDocumentForReview(candidate);
      if (!localValidation.ok) {
        const error = formatMissingFieldsSummary(localValidation.missingFields);
        addToast({
          type: 'warning',
          title: 'Pengajuan Review Ditolak — Draft Belum Lengkap',
          description: INCOMPLETE_REVIEW_ERROR_MESSAGE,
        });
        return { ok: false, error, missingFields: localValidation.missingFields };
      }

      if (!hasCompleteDraftFilePair(candidate)) {
        const policy = getDocumentWorkflowPolicy(target.category);
        const error = policy.requiresInitialPdfPair
          ? 'Lengkapi berkas Word (.docx) dan PDF (.pdf) sebelum mengajukan SPO.'
          : 'Unggah berkas Microsoft Word (.doc/.docx) terlebih dahulu sebelum mengajukan dokumen.';
        addToast({
          type: 'warning',
          title: policy.requiresInitialPdfPair ? 'Pasangan Berkas Wajib Lengkap' : 'Berkas Word Wajib Ada',
          description: error,
        });
        return { ok: false, error };
      }

      const serverValidation = await validateDocumentSubmissionOnServer(candidate, currentUser, {
        isNewSubmission: false,
      });
      if (!serverValidation.ok) {
        const error =
          serverValidation.missingFields.length > 0
            ? formatMissingFieldsSummary(serverValidation.missingFields)
            : serverValidation.message || INCOMPLETE_REVIEW_ERROR_MESSAGE;
        addToast({
          type: 'warning',
          title: 'Pengajuan Review Ditolak oleh Validasi Server',
          description: serverValidation.message || INCOMPLETE_REVIEW_ERROR_MESSAGE,
        });
        return { ok: false, error, missingFields: serverValidation.missingFields };
      }

      const targetStage: LifecycleStage = getInitialSubmissionStage(currentUser);
      const targetSubStatus: WorkflowSubStatus =
        targetStage === 'qr_review'
          ? 'review_qr'
          : targetStage === 'kadiv_review'
          ? 'menunggu_kadiv'
          : 'menunggu_kadep';
      const isDirectToQr = targetStage === 'qr_review';
      const isDirectToKadiv = targetStage === 'kadiv_review';

      const guard = validateStageTransition(candidate, targetStage, currentUser);
      if (!guard.ok) {
        addToast({ type: 'warning', title: 'Transisi Ditolak', description: guard.error });
        return { ok: false, error: guard.error };
      }

      const nowLabel = currentUtcTimestamp();
      if (updatedFiles?.wordFileBase64 && nextWord) {
        void putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_word'),
          fileName: nextWord,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: updatedFiles.wordFileBase64,
          updatedAt: nowLabel,
        });
      }
      if (updatedFiles?.pdfFileBase64 && nextPdf) {
        const pdfUrl = updatedFiles.pdfFileBase64.startsWith('data:')
          ? updatedFiles.pdfFileBase64
          : `data:application/pdf;base64,${updatedFiles.pdfFileBase64}`;
        void putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_pdf'),
          fileName: nextPdf || target.fileName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
      }

      const destLabel = isDirectToQr
        ? 'Review QR / Admin'
        : isDirectToKadiv
        ? 'Persetujuan Kadiv'
        : 'Persetujuan Kadep';

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;
        const prevLabel = analyzeDocumentHealth(doc).statusLabel;

        const nextRevisions =
          updatedFiles?.wordFileName || updatedFiles?.pdfFileName
            ? [
                ...doc.fileRevisions,
                {
                  id: `frev-${Date.now()}`,
                  version: doc.version,
                  stageLabel: `Pengajuan ${getRoleDisplayLabel(currentUser.role)} → ${destLabel}`,
                  wordFileName: nextWord,
                  pdfFileName: nextPdf,
                  uploadedBy: currentUser.name,
                  uploadedAt: nowLabel,
                  note: updatedFiles.note || `Berkas diperbarui dan diajukan ke ${destLabel}.`,
                },
              ]
            : doc.fileRevisions;

        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'status_change',
          timestamp: nowLabel,
          previousStatus: prevLabel,
          newStatus: destLabel,
          details:
            updatedFiles?.note?.trim() ||
            `${currentUser.name} (${getRoleDisplayLabel(currentUser.role)}) mengajukan dokumen ${doc.title} ke tahap ${destLabel}.`,
        });

        const wfNotif = makeWorkflowEvent({
          eventType: isDirectToQr
            ? 'entered_qr_review'
            : isDirectToKadiv
            ? 'submitted_to_kadiv'
            : 'submitted_to_kadep',
          doc,
          actorName: currentUser.name,
          badgeLabel: isDirectToQr ? 'Masuk Review QR' : isDirectToKadiv ? 'Menunggu Kadiv' : 'Menunggu Kadep',
          title: `Dokumen Diajukan ke ${destLabel}: ${doc.title}`,
          description: `${currentUser.name} (Unit ${doc.unit}) mengajukan dokumen ke tahap ${destLabel}.`,
          severity: 'info',
          targetAction: 'approval_queue',
          timestamp: nowLabel,
        });

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  stage: targetStage,
                  workflowSubStatus: targetSubStatus,
                  submittedByRole: d.submittedByRole ?? currentUser.role,
                  kadepApprovedBy: isDirectToKadiv || isDirectToQr ? currentUser.name : d.kadepApprovedBy,
                  kadepApprovedAt: isDirectToKadiv || isDirectToQr ? nowLabel : d.kadepApprovedAt,
                  kadivApprovedBy: isDirectToQr ? currentUser.name : d.kadivApprovedBy,
                  kadivApprovedAt: isDirectToQr ? nowLabel : d.kadivApprovedAt,
                  approverWorkflowApproved: isDirectToQr ? true : d.approverWorkflowApproved,
                  approverWorkflowBy: isDirectToQr ? currentUser.name : d.approverWorkflowBy,
                  approverWorkflowAt: isDirectToQr ? nowLabel : d.approverWorkflowAt,
                  wordFileName: nextWord,
                  wordFileBase64: updatedFiles?.wordFileBase64 ?? d.wordFileBase64,
                  pdfFileName: nextPdf,
                  pdfFileBase64: updatedFiles?.pdfFileBase64 ?? d.pdfFileBase64,
                  uploadedPdfBase64: updatedFiles?.pdfFileBase64 ?? d.uploadedPdfBase64,
                  fileName: nextPdf || nextWord || d.fileName,
                  fileRevisions: nextRevisions,
                  reviewFeedback: undefined,
                  history: [
                    ...d.history,
                    {
                      stage: targetStage,
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note:
                        updatedFiles?.note?.trim() ||
                        `Diajukan oleh ${getRoleDisplayLabel(currentUser.role)} (${currentUser.name}) ke tahap ${destLabel}.`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [wfNotif, ...prev.workflowNotifications].slice(0, 80),
        };
      });

      addToast({
        type: 'success',
        title: `Diajukan ke ${destLabel}`,
        description: `Dokumen masuk antrean ${destLabel}.`,
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const submitKadepDecision: AppStoreValue['submitKadepDecision'] = useCallback(
    (docId, approved, note) => {
      if (!currentUser || !canApproveKadep(currentUser)) {
        addToast({
          type: 'warning',
          title: 'Akses Ditolak',
          description: 'Hanya akun Kadep yang dapat memproses tahap Persetujuan Kadep.',
        });
        return;
      }

      const targetDoc = state.documents.find((d) => d.id === docId);
      if (!targetDoc || !canApproveForUnit(currentUser, targetDoc.unit)) {
        addToast({
          type: 'warning',
          title: 'Unit Di Luar Wewenang',
          description: 'Kadep hanya dapat memproses dokumen pada unit yang menjadi wewenangnya.',
        });
        return;
      }

      if (!approved && !note.trim()) {
        addToast({
          type: 'warning',
          title: 'Catatan Revisi Wajib Diisi',
          description: 'Tuliskan alasan atau catatan perbaikan sebelum mengembalikan dokumen ke Kanit.',
        });
        return;
      }

      const nextStage: LifecycleStage = approved ? 'kadiv_review' : getReturnTargetStage(targetDoc, 'kadep');
      const guard = validateStageTransition(targetDoc, nextStage, currentUser);
      if (!guard.ok) {
        addToast({ type: 'warning', title: 'Transisi Ditolak', description: guard.error });
        return;
      }

      const nowLabel = currentUtcTimestamp();
      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;

        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'approval',
          timestamp: nowLabel,
          previousStatus: 'Menunggu Persetujuan Kadep',
          newStatus: approved ? 'Menunggu Persetujuan Kadiv' : 'Perlu Revisi – Kadep',
          details: approved
            ? `Kadep (${currentUser.name}) menyetujui dokumen dan meneruskan ke tahap Persetujuan Kadiv. Catatan: ${note.trim() || '-'}`
            : `Kadep (${currentUser.name}) mengembalikan dokumen 1 tingkat ke Kanit Unit ${doc.unit}: ${note.trim()}`,
        });

        const kadepNotif = makeWorkflowEvent({
          eventType: 'kadep_decided',
          doc,
          actorName: currentUser.name,
          badgeLabel: approved ? 'Disetujui Kadep' : 'Revisi dari Kadep',
          title: approved
            ? `Kadep Menyetujui: ${doc.title}`
            : `Kadep Mengembalikan ke Kanit: ${doc.title}`,
          description: approved
            ? `Persetujuan Kadep selesai. Diteruskan ke tahap Persetujuan Kadiv. ${note.trim()}`
            : `Catatan revisi Kadep: ${note.trim()}`,
          severity: approved ? 'info' : 'warning',
          targetAction: 'approval_queue',
          timestamp: nowLabel,
        });

        const kadivQueueNotif = approved
          ? makeWorkflowEvent({
              eventType: 'submitted_to_kadiv',
              doc,
              actorName: currentUser.name,
              badgeLabel: 'Menunggu Kadiv',
              title: `Dokumen Masuk Antrean Kadiv: ${doc.title}`,
              description: `Dokumen Unit ${doc.unit} telah disetujui Kadep (${currentUser.name}) dan menunggu persetujuan Kadiv.`,
              severity: 'info',
              targetAction: 'approval_queue',
              timestamp: nowLabel,
            })
          : null;

        return {
          ...prev,
          documents: prev.documents.map((d) => {
            if (d.id !== docId) return d;
            const commentEntry: ReviewCommentEntry = {
              id: `rc-kadep-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              stage: 'kadep_review',
              authorId: currentUser.id,
              authorName: currentUser.name,
              authorRole: currentUser.title,
              decision: approved ? 'approved' : 'revision_requested',
              comment:
                note.trim() || 'Disetujui oleh Kadep dan diteruskan ke tahap Persetujuan Kadiv.',
              timestamp: nowLabel,
            };

            if (approved) {
              return {
                ...d,
                stage: 'kadiv_review',
                workflowSubStatus: 'menunggu_kadiv',
                kadepApprovedBy: currentUser.name,
                kadepApprovedAt: nowLabel,
                reviewFeedback: undefined,
                reviewerDraftNote: undefined,
                reviewerDraftSavedAt: undefined,
                reviewerDraftSavedBy: undefined,
                reviewComments: [commentEntry, ...(d.reviewComments ?? [])],
                history: [
                  ...d.history,
                  {
                    stage: 'kadiv_review',
                    actorName: currentUser.name,
                    actorRole: currentUser.title,
                    timestamp: nowLabel,
                    note: `Disetujui Kadep — diteruskan ke Persetujuan Kadiv.${note.trim() ? ` Catatan: ${note.trim()}` : ''}`,
                  },
                ],
              };
            }
            return {
              ...d,
              stage: 'draft',
              workflowSubStatus: 'revisi_kadep',
              reviewerDraftNote: undefined,
              reviewerDraftSavedAt: undefined,
              reviewerDraftSavedBy: undefined,
              reviewFeedback: {
                returnedBy: 'kadep',
                reviewerName: currentUser.name,
                reviewerRole: currentUser.title,
                date: nowLabel,
                targetVersion: d.version,
                note: note.trim(),
              },
              reviewComments: [commentEntry, ...(d.reviewComments ?? [])],
              history: [
                ...d.history,
                {
                  stage: 'draft',
                  actorName: currentUser.name,
                  actorRole: currentUser.title,
                  timestamp: nowLabel,
                  note: `Dikembalikan Kadep ke Kanit (Perlu Revisi): ${note.trim()}`,
                },
              ],
            };
          }),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [
            ...(kadivQueueNotif ? [kadivQueueNotif] : []),
            kadepNotif,
            ...prev.workflowNotifications,
          ].slice(0, 80),
        };
      });

      addToast({
        type: approved ? 'success' : 'warning',
        title: approved ? 'Disetujui Kadep → Diteruskan ke Kadiv' : 'Dikembalikan ke Kanit (Revisi Kadep)',
        description: approved
          ? 'Persetujuan Kadep tercatat. Dokumen masuk tahap Persetujuan Kadiv.'
          : 'Catatan revisi wajib telah dikirim kembali ke Kanit unit pemilik.',
      });
    },
    [currentUser, state.documents, addToast]
  );

  const submitKadivDecision: AppStoreValue['submitKadivDecision'] = useCallback(
    (docId, approved, note) => {
      if (!currentUser || !canApproveKadiv(currentUser)) {
        addToast({
          type: 'warning',
          title: 'Akses Ditolak',
          description: 'Hanya akun Kadiv yang dapat memproses tahap Persetujuan Kadiv.',
        });
        return;
      }

      const targetDoc = state.documents.find((d) => d.id === docId);
      if (!targetDoc || !canApproveForUnit(currentUser, targetDoc.unit)) {
        addToast({
          type: 'warning',
          title: 'Unit Di Luar Wewenang',
          description: 'Kadiv hanya dapat memproses dokumen pada unit yang menjadi wewenangnya.',
        });
        return;
      }

      if (!approved && !note.trim()) {
        addToast({
          type: 'warning',
          title: 'Catatan Revisi Wajib Diisi',
          description: 'Tuliskan catatan revisi sebelum mengembalikan dokumen ke tahap sebelumnya.',
        });
        return;
      }

      const returnStage: LifecycleStage = getReturnTargetStage(targetDoc, 'kadiv');
      const nextStage: LifecycleStage = approved ? 'qr_review' : returnStage;
      const guard = validateStageTransition(targetDoc, nextStage, currentUser);
      if (!guard.ok) {
        addToast({ type: 'warning', title: 'Transisi Ditolak', description: guard.error });
        return;
      }

      const returnTargetLabel = returnStage === 'kadep_review' ? 'Kadep' : 'Draft Unit (Penginput)';
      const nowLabel = currentUtcTimestamp();
      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;

        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'approval',
          timestamp: nowLabel,
          previousStatus: 'Menunggu Persetujuan Kadiv',
          newStatus: approved ? 'Review QR' : `Revisi dari Kadiv (Dikembalikan ke ${returnTargetLabel})`,
          details: approved
            ? `Kadiv (${currentUser.name}) menyetujui dokumen dan meneruskan ke Departemen QR. Catatan: ${note.trim() || '-'}`
            : `Kadiv (${currentUser.name}) mengembalikan dokumen 1 tingkat ke ${returnTargetLabel}: ${note.trim()}`,
        });

        const kadivNotif = makeWorkflowEvent({
          eventType: 'kadiv_decided',
          doc,
          actorName: currentUser.name,
          badgeLabel: approved ? 'Disetujui Kadiv' : 'Revisi dari Kadiv',
          title: approved
            ? `Kadiv Menyetujui: ${doc.title}`
            : `Kadiv Mengembalikan ke ${returnTargetLabel}: ${doc.title}`,
          description: approved
            ? `Persetujuan Kadiv selesai. Dokumen diteruskan ke Review Departemen QR. ${note.trim()}`
            : `Catatan revisi Kadiv: ${note.trim()}`,
          severity: approved ? 'info' : 'warning',
          targetAction: 'approval_queue',
          timestamp: nowLabel,
        });

        const enteredQrNotif = approved
          ? makeWorkflowEvent({
              eventType: 'entered_qr_review',
              doc,
              actorName: currentUser.name,
              badgeLabel: 'Masuk Review QR',
              title: `Dokumen Masuk ke Departemen QR: ${doc.title}`,
              description: `Dokumen ${doc.docNumber} (Unit ${doc.unit}) telah disetujui Kadep & Kadiv, siap ditinjau Admin QR.`,
              severity: 'info',
              targetAction: 'approval_queue',
              timestamp: nowLabel,
            })
          : null;

        return {
          ...prev,
          documents: prev.documents.map((d) => {
            if (d.id !== docId) return d;
            const commentEntry: ReviewCommentEntry = {
              id: `rc-kadiv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              stage: 'kadiv_review',
              authorId: currentUser.id,
              authorName: currentUser.name,
              authorRole: currentUser.title,
              decision: approved ? 'approved' : 'revision_requested',
              comment:
                note.trim() || 'Disetujui oleh Kadiv dan diteruskan ke Review Departemen QR.',
              timestamp: nowLabel,
            };

            if (approved) {
              return {
                ...d,
                stage: 'qr_review',
                workflowSubStatus: 'review_qr',
                kadivApprovedBy: currentUser.name,
                kadivApprovedAt: nowLabel,
                approverWorkflowApproved: true,
                approverWorkflowBy: currentUser.name,
                approverWorkflowAt: nowLabel,
                reviewFeedback: undefined,
                reviewerDraftNote: undefined,
                reviewerDraftSavedAt: undefined,
                reviewerDraftSavedBy: undefined,
                reviewComments: [commentEntry, ...(d.reviewComments ?? [])],
                history: [
                  ...d.history,
                  {
                    stage: 'qr_review',
                    actorName: currentUser.name,
                    actorRole: currentUser.title,
                    timestamp: nowLabel,
                    note: `Disetujui Kadiv — diteruskan ke Review Departemen QR.${note.trim() ? ` Catatan: ${note.trim()}` : ''}`,
                  },
                ],
              };
            }
            return {
              ...d,
              stage: returnStage,
              workflowSubStatus: 'revisi_kadiv',
              approverWorkflowApproved: false,
              reviewerDraftNote: undefined,
              reviewerDraftSavedAt: undefined,
              reviewerDraftSavedBy: undefined,
              reviewFeedback: {
                returnedBy: 'kadiv',
                reviewerName: currentUser.name,
                reviewerRole: currentUser.title,
                date: nowLabel,
                targetVersion: d.version,
                note: note.trim(),
              },
              reviewComments: [commentEntry, ...(d.reviewComments ?? [])],
              history: [
                ...d.history,
                {
                  stage: returnStage,
                  actorName: currentUser.name,
                  actorRole: currentUser.title,
                  timestamp: nowLabel,
                  note: `Dikembalikan Kadiv 1 tingkat ke ${returnTargetLabel}: ${note.trim()}`,
                },
              ],
            };
          }),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [
            ...(enteredQrNotif ? [enteredQrNotif] : []),
            kadivNotif,
            ...prev.workflowNotifications,
          ].slice(0, 80),
        };
      });

      addToast({
        type: approved ? 'success' : 'warning',
        title: approved
          ? 'Disetujui Kadiv → Diteruskan ke Departemen QR'
          : `Dikembalikan 1 Tingkat ke ${returnTargetLabel}`,
        description: approved
          ? 'Persetujuan Kadiv tercatat. Dokumen masuk tahap Review QR.'
          : 'Catatan revisi telah dikirim ke tahap sebelumnya untuk ditindaklanjuti.',
      });
    },
    [currentUser, state.documents, addToast]
  );

  const submitApproverDecision: AppStoreValue['submitApproverDecision'] = useCallback(
    (docId, approved, note) => {
      const targetDoc = state.documents.find((d) => d.id === docId);
      if (!targetDoc) return;
      if (targetDoc.stage === 'kadiv_review') {
        submitKadivDecision(docId, approved, note);
        return;
      }
      submitKadepDecision(docId, approved, note);
    },
    [state.documents, submitKadepDecision, submitKadivDecision]
  );

  const approverUpdateDocument: AppStoreValue['approverUpdateDocument'] = useCallback(
    async (docId, payload) => {
      if (
        !currentUser ||
        !['kadep', 'kadiv', 'admin_qr'].includes(currentUser.role)
      ) {
        return {
          ok: false,
          error: 'Hanya Kadep, Kadiv unit terkait, atau Admin QR yang dapat mengedit pada tahap review.',
        };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      if (
        (currentUser.role === 'kadep' || currentUser.role === 'kadiv') &&
        !canApproveForUnit(currentUser, target.unit)
      ) {
        return { ok: false, error: `Anda tidak memiliki kewenangan pada Unit ${target.unit}.` };
      }

      const nowLabel = currentUtcTimestamp();
      const resolvedTitle = payload.title?.trim() || target.title;
      let nextSpoData = target.spoData;
      let nextKebijakanData = target.kebijakanData;
      const rawWordName = payload.wordFileName || target.wordFileName;
      const rawPdfName = payload.pdfFileName || target.pdfFileName;
      let nextWordName = rawWordName
        ? buildTitleSyncedFileName(resolvedTitle, rawWordName, '.docx')
        : undefined;
      let nextWordBase64 = payload.wordFileBase64 ?? target.wordFileBase64;
      let nextPdfName = rawPdfName
        ? buildTitleSyncedFileName(resolvedTitle, rawPdfName, '.pdf')
        : undefined;
      let nextPdfBase64 = payload.pdfFileBase64 ?? target.pdfFileBase64;

      let revisionHistoryChanges: RevisionHistoryFieldChange[] = [];

      if (target.spoData && payload.spoPatch) {
        const revCheck = validateAndSanitizeRevisionHistory({
          actor: currentUser,
          unit: target.unit,
          existingRows: target.spoData.revisionHistory,
          incomingRows: payload.spoPatch.revisionHistory,
        });
        if (!revCheck.ok) {
          addToast({
            type: 'warning',
            title: 'Akses Tabel Riwayat Perubahan Ditolak',
            description: revCheck.error,
          });
          return { ok: false, error: revCheck.error };
        }
        revisionHistoryChanges = revCheck.changes;
        nextSpoData = {
          ...target.spoData,
          ...payload.spoPatch,
          title: resolvedTitle,
          docNumber: target.spoData.docNumber,
          revisionNumber: target.spoData.revisionNumber,
          revisionHistory: revCheck.rows,
        };
        try {
          const [docxBlob, pdfDataUri] = await Promise.all([
            generateSpoDocxBlob(nextSpoData),
            generateSpoPdfDataUri(nextSpoData),
          ]);
          const docxDataUrl = await blobToBase64DataUrl(docxBlob);
          const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
          nextWordName = buildTitleSyncedFileName(resolvedTitle, nextWordName, '.docx');
          nextWordBase64 = docxDataUrl;
          nextPdfName = buildTitleSyncedFileName(resolvedTitle, nextPdfName, '.pdf');
          nextPdfBase64 = pdfRaw;
        } catch {
          // Keep existing binaries if regeneration fails
        }
      } else if (target.kebijakanData && payload.kebijakanPatch) {
        const revCheck = validateAndSanitizeRevisionHistory({
          actor: currentUser,
          unit: target.unit,
          existingRows: target.kebijakanData.revisionHistory,
          incomingRows: payload.kebijakanPatch.revisionHistory,
        });
        if (!revCheck.ok) {
          addToast({
            type: 'warning',
            title: 'Akses Tabel Riwayat Perubahan Ditolak',
            description: revCheck.error,
          });
          return { ok: false, error: revCheck.error };
        }
        revisionHistoryChanges = revCheck.changes;
        nextKebijakanData = {
          ...target.kebijakanData,
          ...payload.kebijakanPatch,
          title: resolvedTitle,
          // Preserve official numbering and QR-controlled approval dates; enforce RBAC on revision history
          docNumber: target.kebijakanData.docNumber,
          revisionNumber: target.kebijakanData.revisionNumber,
          revisionHistory: revCheck.rows,
          qrApprovalDate: target.kebijakanData.qrApprovalDate,
          approvalDates: target.kebijakanData.approvalDates,
          qrApprovalDateUpdatedBy: target.kebijakanData.qrApprovalDateUpdatedBy,
          qrApprovalDateUpdatedAt: target.kebijakanData.qrApprovalDateUpdatedAt,
        };
        try {
          const [docxBlob, pdfDataUri] = await Promise.all([
            generateKebijakanDocxBlob(nextKebijakanData),
            generateKebijakanPdfDataUri(nextKebijakanData),
          ]);
          const docxDataUrl = await blobToBase64DataUrl(docxBlob);
          const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
          nextWordName = buildTitleSyncedFileName(resolvedTitle, nextWordName, '.docx');
          nextWordBase64 = docxDataUrl;
          nextPdfName = buildTitleSyncedFileName(resolvedTitle, nextPdfName, '.pdf');
          nextPdfBase64 = pdfRaw;
        } catch {
          // Keep existing binaries if regeneration fails
        }
      }

      if (nextWordBase64 && nextWordName) {
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_word'),
          fileName: nextWordName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: nextWordBase64,
          updatedAt: nowLabel,
        });
      }
      if (nextPdfBase64 && nextPdfName) {
        const pdfUrl = nextPdfBase64.startsWith('data:')
          ? nextPdfBase64
          : `data:application/pdf;base64,${nextPdfBase64}`;
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_pdf'),
          fileName: nextPdfName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
      }

      const roleLabel = getRoleDisplayLabel(currentUser.role);
      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;
        const noteText =
          payload.comment.trim() ||
          `${roleLabel} (${currentUser.name}) melakukan penyuntingan & koreksi dokumen sebelum persetujuan.`;
        const commentEntry: ReviewCommentEntry = {
          id: `rc-edit-${Date.now()}`,
          stage: doc.stage,
          authorId: currentUser.id,
          authorName: currentUser.name,
          authorRole: currentUser.title,
          decision: 'edited',
          comment: noteText,
          timestamp: nowLabel,
        };
        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'edit',
          timestamp: nowLabel,
          previousStatus: 'Menunggu Persetujuan',
          newStatus: `Diperbarui ${roleLabel}`,
          details: `${roleLabel} (${currentUser.name}) menyunting dokumen & menambahkan catatan review: ${noteText}`,
        });
        const revisionAuditEntry =
          revisionHistoryChanges.length > 0
            ? makeAuditEntry({
                doc,
                actor: currentUser,
                action: 'edit',
                timestamp: nowLabel,
                previousStatus: 'Riwayat Perubahan',
                newStatus: `${revisionHistoryChanges.length} Perubahan Kolom`,
                details: formatRevisionHistoryAuditDetails(
                  currentUser,
                  revisionHistoryChanges,
                  nowLabel
                ),
              })
            : null;

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  title: payload.title?.trim() || d.title,
                  description: payload.description?.trim() || d.description,
                  spoData: nextSpoData ?? d.spoData,
                  kebijakanData: nextKebijakanData ?? d.kebijakanData,
                  wordFileName: nextWordName,
                  wordFileBase64: nextWordBase64,
                  pdfFileName: nextPdfName,
                  pdfFileBase64: nextPdfBase64,
                  uploadedPdfBase64: nextPdfBase64 ?? d.uploadedPdfBase64,
                  approverEditedAt: nowLabel,
                  approverEditedBy: currentUser.name,
                  reviewComments: [commentEntry, ...(d.reviewComments ?? [])],
                  fileRevisions: [
                    ...d.fileRevisions,
                    {
                      id: `frev-app-${Date.now()}`,
                      version: d.version,
                      stageLabel: `Koreksi / Edit oleh ${roleLabel}`,
                      wordFileName: nextWordName,
                      pdfFileName: nextPdfName,
                      uploadedBy: currentUser.name,
                      uploadedAt: nowLabel,
                      note: noteText,
                    },
                  ],
                  history: [
                    ...d.history,
                    {
                      stage: d.stage,
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: `Penyuntingan ${roleLabel}: ${noteText}`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [
            ...(revisionAuditEntry ? [revisionAuditEntry] : []),
            auditEntry,
            ...prev.auditLogs,
          ].slice(0, 300),
        };
      });

      addToast({
        type: 'success',
        title: `Koreksi ${roleLabel} Tersimpan`,
        description: 'Perubahan dokumen dan catatan review telah disimpan serta dicatat di Audit Log.',
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const updateOfficialSpoMeta: AppStoreValue['updateOfficialSpoMeta'] = useCallback(
    async (docId, payload) => {
      if (!currentUser || !canManageRevisionHistory(currentUser)) {
        return {
          ok: false,
          error: 'Hanya Admin Departemen QR yang berwenang menetapkan Nomor Dokumen, Nomor Revisi, dan Riwayat Perubahan resmi.',
        };
      }
      const cleanNumber = payload.docNumber.trim();
      if (!cleanNumber) {
        return { ok: false, error: 'Nomor Dokumen resmi tidak boleh kosong.' };
      }

      if (isDuplicateDocumentNumber(state.documents, cleanNumber, docId)) {
        const error = `Nomor Dokumen "${cleanNumber}" sudah digunakan oleh dokumen lain. Gunakan nomor unik.`;
        addToast({ type: 'warning', title: 'Nomor Dokumen Duplikat', description: error });
        return { ok: false, error };
      }

      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };

      const nowLabel = currentUtcTimestamp();
      const extractedSeq = extractSequenceFromDocNumber(cleanNumber) ?? target.sequenceNumber;
      const nextRevNum =
        payload.revisionNumber?.trim() ||
        target.spoData?.revisionNumber ||
        target.kebijakanData?.revisionNumber ||
        '00';
      const nextRevHistory =
        payload.revisionHistory ??
        target.spoData?.revisionHistory ??
        target.kebijakanData?.revisionHistory ??
        [];

      const prevDocNumber = target.docNumber;
      const prevRevRows =
        target.spoData?.revisionHistory ??
        target.kebijakanData?.revisionHistory ??
        [];

      let nextSpoData: SpoDocumentData | undefined = target.spoData
        ? {
            ...target.spoData,
            docNumber: cleanNumber,
            revisionNumber: nextRevNum,
            revisionHistory: syncRevisionHistoryDocNumber(
              nextRevHistory,
              cleanNumber,
              prevDocNumber
            ),
          }
        : undefined;

      let nextKebijakanData: KebijakanDocumentData | undefined = target.kebijakanData
        ? {
            ...target.kebijakanData,
            docNumber: cleanNumber,
            revisionNumber: nextRevNum,
            revisionHistory: syncRevisionHistoryDocNumber(
              nextRevHistory,
              cleanNumber,
              prevDocNumber
            ),
          }
        : undefined;

      const revisionHistoryChanges = diffRevisionHistoryChanges(
        prevRevRows,
        nextSpoData?.revisionHistory ?? nextKebijakanData?.revisionHistory ?? []
      );

      let nextWordName = target.wordFileName;
      let nextWordBase64 = target.wordFileBase64;
      let nextPdfName = target.pdfFileName;
      let nextPdfBase64 = target.pdfFileBase64;

      if (nextSpoData) {
        try {
          const [docxBlob, pdfDataUri] = await Promise.all([
            generateSpoDocxBlob(nextSpoData),
            generateSpoPdfDataUri(nextSpoData),
          ]);
          const docxDataUrl = await blobToBase64DataUrl(docxBlob);
          const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
          nextWordName = buildTitleSyncedFileName(nextSpoData.title, target.wordFileName, '.docx');
          nextWordBase64 = docxDataUrl;
          nextPdfName = buildTitleSyncedFileName(nextSpoData.title, target.pdfFileName, '.pdf');
          nextPdfBase64 = pdfRaw;

          await Promise.all([
            putVaultFile({
              key: buildDocFileVaultKey(docId, 'draft_word'),
              fileName: nextWordName,
              mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              dataUrl: docxDataUrl,
              updatedAt: nowLabel,
            }),
            putVaultFile({
              key: buildDocFileVaultKey(docId, 'draft_pdf'),
              fileName: nextPdfName,
              mimeType: 'application/pdf',
              dataUrl: pdfDataUri,
              updatedAt: nowLabel,
            }),
          ]);
        } catch {
          // Keep metadata updated even if binary rebuild skips
        }
      } else if (nextKebijakanData) {
        try {
          const [docxBlob, pdfDataUri] = await Promise.all([
            generateKebijakanDocxBlob(nextKebijakanData),
            generateKebijakanPdfDataUri(nextKebijakanData),
          ]);
          const docxDataUrl = await blobToBase64DataUrl(docxBlob);
          const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
          nextWordName = buildTitleSyncedFileName(nextKebijakanData.title, target.wordFileName, '.docx');
          nextWordBase64 = docxDataUrl;
          nextPdfName = buildTitleSyncedFileName(nextKebijakanData.title, target.pdfFileName, '.pdf');
          nextPdfBase64 = pdfRaw;

          await Promise.all([
            putVaultFile({
              key: buildDocFileVaultKey(docId, 'draft_word'),
              fileName: nextWordName,
              mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              dataUrl: docxDataUrl,
              updatedAt: nowLabel,
            }),
            putVaultFile({
              key: buildDocFileVaultKey(docId, 'draft_pdf'),
              fileName: nextPdfName,
              mimeType: 'application/pdf',
              dataUrl: pdfDataUri,
              updatedAt: nowLabel,
            }),
          ]);
        } catch {
          // Keep metadata updated even if binary rebuild skips
        }
      }

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;
        const auditEntry = makeAuditEntry({
          doc: { ...doc, docNumber: cleanNumber },
          actor: currentUser,
          action: 'edit',
          timestamp: nowLabel,
          previousStatus: prevDocNumber,
          newStatus: cleanNumber,
          details: `Admin QR mengubah Nomor Dokumen: "${prevDocNumber}" → "${cleanNumber}" (Revisi "${nextRevNum}") & menyinkronkan Tabel Riwayat Perubahan, Word, dan PDF pada ${formatWibDateTime(nowLabel)}.`,
        });
        const revisionAuditEntry =
          revisionHistoryChanges.length > 0
            ? makeAuditEntry({
                doc: { ...doc, docNumber: cleanNumber },
                actor: currentUser,
                action: 'edit',
                timestamp: nowLabel,
                previousStatus: 'Riwayat Perubahan',
                newStatus: `${revisionHistoryChanges.length} Perubahan Kolom`,
                details: formatRevisionHistoryAuditDetails(
                  currentUser,
                  revisionHistoryChanges,
                  nowLabel
                ),
              })
            : null;

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  docNumber: cleanNumber,
                  sequenceNumber: extractedSeq,
                  docNumberUpdatedAt: nowLabel,
                  pdfSyncVersion: (d.pdfSyncVersion ?? 0) + 1,
                  spoData: nextSpoData,
                  kebijakanData: nextKebijakanData,
                  wordFileName: nextWordName,
                  wordFileBase64: nextWordBase64,
                  pdfFileName: nextPdfName,
                  pdfFileBase64: nextPdfBase64,
                  uploadedPdfBase64: d.signedPdfBase64 ? d.uploadedPdfBase64 : nextPdfBase64 ?? d.uploadedPdfBase64,
                  history: [
                    ...d.history,
                    {
                      stage: d.stage,
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: `Admin QR memperbarui Nomor Dokumen: "${prevDocNumber}" → "${cleanNumber}" (Rev. ${nextRevNum}) & menyinkronkan pratinjau PDF/Word.`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [
            ...(revisionAuditEntry ? [revisionAuditEntry] : []),
            auditEntry,
            ...prev.auditLogs,
          ].slice(0, 300),
          workflowNotifications:
            prevDocNumber !== cleanNumber
              ? [
                  makeWorkflowEvent({
                    eventType: 'doc_number_issued',
                    doc: { ...doc, docNumber: cleanNumber },
                    actorName: currentUser.name,
                    actorId: currentUser.id,
                    badgeLabel: 'Nomor Resmi Terbit',
                    title: `Nomor Dokumen Ditetapkan: ${cleanNumber}`,
                    description: `Admin QR menetapkan nomor resmi ${cleanNumber} (Rev. ${nextRevNum}) untuk "${doc.title}" (${doc.unit}).`,
                    noteSummary: `Nomor: ${cleanNumber}`,
                    severity: 'info',
                    targetAction: 'document_detail',
                    timestamp: nowLabel,
                    recipientUserIds: doc.createdByUserId ? [doc.createdByUserId] : undefined,
                  }),
                  ...prev.workflowNotifications,
                ].slice(0, 120)
              : prev.workflowNotifications,
        };
      });

      if (auth.currentUser && firebaseAdminRef.current) {
        void saveFirestoreDocumentMetadata(
          {
            ...target,
            docNumber: cleanNumber,
            sequenceNumber: extractedSeq,
            docNumberUpdatedAt: nowLabel,
            pdfSyncVersion: (target.pdfSyncVersion ?? 0) + 1,
          },
          firebaseAdminRef.current
        ).catch(() => {});
      }

      addToast({
        type: 'success',
        title: 'Penomoran & Pratinjau PDF Disinkronkan',
        description: `Nomor resmi ${cleanNumber} (Revisi ${nextRevNum}) telah disimpan dan disinkronkan ke Word & PDF.`,
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const kanitReviseDocument: AppStoreValue['kanitReviseDocument'] = useCallback(
    async (docId, payload) => {
      if (!currentUser) return { ok: false, error: 'Sesi pengguna tidak aktif.' };
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      if (!canInputForUnit(currentUser, target.unit)) {
        return {
          ok: false,
          error: `Anda tidak memiliki kewenangan merevisi dokumen milik Unit ${target.unit}.`,
        };
      }

      const nowLabel = currentUtcTimestamp();
      const prevRevId = `frev-prev-${Date.now()}`;
      const newRevId = `frev-kanit-${Date.now() + 1}`;

      // Archive previous active Word & PDF into versioned vault slots so old versions are NEVER overwritten
      let prevWordVaultKey: string | undefined;
      let prevPdfVaultKey: string | undefined;
      const prevWordBin =
        target.wordFileBase64 || (await getVaultFile(buildDocFileVaultKey(docId, 'draft_word')))?.dataUrl;
      const prevPdfBin =
        target.pdfFileBase64 ||
        target.uploadedPdfBase64 ||
        (await getVaultFile(buildDocFileVaultKey(docId, 'draft_pdf')))?.dataUrl;

      if (prevWordBin && target.wordFileName) {
        prevWordVaultKey = buildRevisionVaultKey(docId, prevRevId, 'word');
        await putVaultFile({
          key: prevWordVaultKey,
          fileName: target.wordFileName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: prevWordBin.startsWith('data:')
            ? prevWordBin
            : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${prevWordBin}`,
          updatedAt: nowLabel,
        });
      }
      if (prevPdfBin && target.pdfFileName) {
        prevPdfVaultKey = buildRevisionVaultKey(docId, prevRevId, 'pdf');
        await putVaultFile({
          key: prevPdfVaultKey,
          fileName: target.pdfFileName,
          mimeType: 'application/pdf',
          dataUrl: prevPdfBin.startsWith('data:')
            ? prevPdfBin
            : `data:application/pdf;base64,${prevPdfBin}`,
          updatedAt: nowLabel,
        });
      }

      const resolvedTitle =
        payload.title?.trim() ||
        payload.spoPatch?.title?.trim() ||
        payload.kebijakanPatch?.title?.trim() ||
        target.title;
      let nextSpoData = target.spoData;
      let nextKebijakanData = target.kebijakanData;
      const rawWordName = payload.wordFileName?.trim() || target.wordFileName;
      const rawPdfName = payload.pdfFileName?.trim() || target.pdfFileName;
      let nextWordName = rawWordName
        ? buildTitleSyncedFileName(resolvedTitle, rawWordName, '.docx')
        : undefined;
      let nextWordBase64 = payload.wordFileBase64 ?? target.wordFileBase64;
      let nextPdfName = rawPdfName
        ? buildTitleSyncedFileName(resolvedTitle, rawPdfName, '.pdf')
        : undefined;
      let nextPdfBase64 = payload.pdfFileBase64 ?? target.pdfFileBase64;

      let revisionHistoryChanges: RevisionHistoryFieldChange[] = [];

      if (target.spoData && payload.spoPatch) {
        const revCheck = validateAndSanitizeRevisionHistory({
          actor: currentUser,
          unit: target.unit,
          existingRows: target.spoData.revisionHistory,
          incomingRows: payload.spoPatch.revisionHistory,
        });
        if (!revCheck.ok) {
          addToast({
            type: 'warning',
            title: 'Akses Tabel Riwayat Perubahan Ditolak',
            description: revCheck.error,
          });
          return { ok: false, error: revCheck.error };
        }
        revisionHistoryChanges = revCheck.changes;
        nextSpoData = {
          ...target.spoData,
          ...payload.spoPatch,
          title: resolvedTitle,
          docNumber: target.spoData.docNumber,
          revisionNumber: target.spoData.revisionNumber,
          revisionHistory: revCheck.rows,
        };
        if (!payload.wordFileBase64 || !payload.pdfFileBase64) {
          try {
            const [docxBlob, pdfDataUri] = await Promise.all([
              generateSpoDocxBlob(nextSpoData),
              generateSpoPdfDataUri(nextSpoData),
            ]);
            const docxDataUrl = await blobToBase64DataUrl(docxBlob);
            const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
            if (!payload.wordFileBase64) {
              nextWordName = buildTitleSyncedFileName(resolvedTitle, nextWordName, '.docx');
              nextWordBase64 = docxDataUrl;
            }
            if (!payload.pdfFileBase64) {
              nextPdfName = buildTitleSyncedFileName(resolvedTitle, nextPdfName, '.pdf');
              nextPdfBase64 = pdfRaw;
            }
          } catch {
            // Keep existing binaries if regeneration skips
          }
        }
      } else if (target.kebijakanData && payload.kebijakanPatch) {
        const revCheck = validateAndSanitizeRevisionHistory({
          actor: currentUser,
          unit: target.unit,
          existingRows: target.kebijakanData.revisionHistory,
          incomingRows: payload.kebijakanPatch.revisionHistory,
        });
        if (!revCheck.ok) {
          addToast({
            type: 'warning',
            title: 'Akses Tabel Riwayat Perubahan Ditolak',
            description: revCheck.error,
          });
          return { ok: false, error: revCheck.error };
        }
        revisionHistoryChanges = revCheck.changes;
        nextKebijakanData = {
          ...target.kebijakanData,
          ...payload.kebijakanPatch,
          title: resolvedTitle,
          includeUnitCodeTable: false,
          includeCodeReferenceTable: false,
          // Keep Admin QR controlled numbering & approval dates intact; enforce RBAC on revision history
          docNumber: target.kebijakanData.docNumber,
          revisionNumber: target.kebijakanData.revisionNumber,
          revisionHistory: revCheck.rows,
          qrApprovalDate: target.kebijakanData.qrApprovalDate,
          approvalDates: target.kebijakanData.approvalDates,
          qrApprovalDateUpdatedBy: target.kebijakanData.qrApprovalDateUpdatedBy,
          qrApprovalDateUpdatedAt: target.kebijakanData.qrApprovalDateUpdatedAt,
        };
        if (!payload.wordFileBase64 || !payload.pdfFileBase64) {
          try {
            const [docxBlob, pdfDataUri] = await Promise.all([
              generateKebijakanDocxBlob(nextKebijakanData),
              generateKebijakanPdfDataUri(nextKebijakanData),
            ]);
            const docxDataUrl = await blobToBase64DataUrl(docxBlob);
            const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
            if (!payload.wordFileBase64) {
              nextWordName = buildTitleSyncedFileName(resolvedTitle, nextWordName, '.docx');
              nextWordBase64 = docxDataUrl;
            }
            if (!payload.pdfFileBase64) {
              nextPdfName = buildTitleSyncedFileName(resolvedTitle, nextPdfName, '.pdf');
              nextPdfBase64 = pdfRaw;
            }
          } catch {
            // Keep existing binaries if regeneration skips
          }
        }
      }

      // Persist new version in both active slots and versioned revision slots
      let newWordVaultKey: string | undefined;
      let newPdfVaultKey: string | undefined;
      if (nextWordBase64 && nextWordName) {
        const wordUrl = nextWordBase64.startsWith('data:')
          ? nextWordBase64
          : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${nextWordBase64}`;
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_word'),
          fileName: nextWordName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: wordUrl,
          updatedAt: nowLabel,
        });
        newWordVaultKey = buildRevisionVaultKey(docId, newRevId, 'word');
        await putVaultFile({
          key: newWordVaultKey,
          fileName: nextWordName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: wordUrl,
          updatedAt: nowLabel,
        });
      }
      if (nextPdfBase64 && nextPdfName) {
        const pdfUrl = nextPdfBase64.startsWith('data:')
          ? nextPdfBase64
          : `data:application/pdf;base64,${nextPdfBase64}`;
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_pdf'),
          fileName: nextPdfName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
        newPdfVaultKey = buildRevisionVaultKey(docId, newRevId, 'pdf');
        await putVaultFile({
          key: newPdfVaultKey,
          fileName: nextPdfName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
      }

      // Determine exact resubmit destination in the 5-role hierarchy
      const resolveResubmitTarget = (): LifecycleStage => {
        if (target.workflowSubStatus === 'revisi_qr' || target.reviewFeedback?.returnedBy === 'qr') {
          return 'qr_review';
        }
        if (target.workflowSubStatus === 'revisi_kadiv' || target.reviewFeedback?.returnedBy === 'kadiv') {
          return 'kadiv_review';
        }
        if (target.workflowSubStatus === 'revisi_kadep' || target.reviewFeedback?.returnedBy === 'kadep') {
          return 'kadep_review';
        }
        return getInitialSubmissionStage(currentUser);
      };

      const targetStage: LifecycleStage = payload.resubmitAfterSave
        ? resolveResubmitTarget()
        : target.stage;

      if (payload.resubmitAfterSave) {
        const candidate: HospitalDocument = {
          ...target,
          title: resolvedTitle,
          picInputName:
            payload.picInputName !== undefined ? payload.picInputName.trim() : target.picInputName,
          programPicName:
            payload.programPicName !== undefined
              ? payload.programPicName.trim()
              : target.programPicName,
          spoData: nextSpoData,
          kebijakanData: nextKebijakanData,
          wordFileName: nextWordName,
          pdfFileName: nextPdfName,
        };
        const completeness = validateDocumentForReview(candidate);
        if (!completeness.ok) {
          const error = formatMissingFieldsSummary(completeness.missingFields);
          addToast({
            type: 'warning',
            title: 'Pengajuan Ulang Ditolak — Field Wajib Belum Lengkap',
            description: INCOMPLETE_REVIEW_ERROR_MESSAGE,
          });
          return { ok: false, error };
        }
        const serverCheck = await validateDocumentSubmissionOnServer(candidate, currentUser, {
          isNewSubmission: false,
        });
        if (!serverCheck.ok) {
          const error =
            serverCheck.missingFields.length > 0
              ? formatMissingFieldsSummary(serverCheck.missingFields)
              : serverCheck.message || INCOMPLETE_REVIEW_ERROR_MESSAGE;
          addToast({
            type: 'warning',
            title: 'Pengajuan Ulang Ditolak oleh Validasi Server',
            description: serverCheck.message || INCOMPLETE_REVIEW_ERROR_MESSAGE,
          });
          return { ok: false, error };
        }
        const guard = validateStageTransition(candidate, targetStage, currentUser);
        if (!guard.ok) {
          addToast({ type: 'warning', title: 'Pengajuan Ulang Ditolak', description: guard.error });
          return { ok: false, error: guard.error };
        }
      }

      const targetStageLabel =
        targetStage === 'qr_review'
          ? 'Review Departemen QR'
          : targetStage === 'kadiv_review'
          ? 'Persetujuan Kadiv'
          : 'Persetujuan Kadep';

      const noteText =
        payload.revisionNote.trim() ||
        `Perbaikan revisi dokumen oleh ${currentUser.name} (${currentUser.unit}).`;

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;

        const nextSubStatus: WorkflowSubStatus = payload.resubmitAfterSave
          ? targetStage === 'qr_review'
            ? 'review_qr'
            : targetStage === 'kadiv_review'
            ? 'menunggu_kadiv'
            : 'menunggu_kadep'
          : doc.workflowSubStatus;

        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: payload.resubmitAfterSave ? 'status_change' : 'edit',
          timestamp: nowLabel,
          previousStatus:
            doc.workflowSubStatus === 'revisi_qr'
              ? 'Revisi QR'
              : doc.workflowSubStatus === 'revisi_kadiv'
              ? 'Revisi Kadiv'
              : doc.workflowSubStatus === 'revisi_kadep'
              ? 'Revisi Kadep'
              : 'Perlu Revisi',
          newStatus: payload.resubmitAfterSave
            ? `${targetStageLabel} (Pengajuan Ulang)`
            : 'Revisi Tersimpan',
          details: `${currentUser.name} memperbaiki dokumen (${doc.version}) — ${noteText}`,
        });
        const revisionAuditEntry =
          revisionHistoryChanges.length > 0
            ? makeAuditEntry({
                doc,
                actor: currentUser,
                action: 'edit',
                timestamp: nowLabel,
                previousStatus: 'Riwayat Perubahan',
                newStatus: `${revisionHistoryChanges.length} Perubahan Kolom`,
                details: formatRevisionHistoryAuditDetails(
                  currentUser,
                  revisionHistoryChanges,
                  nowLabel
                ),
              })
            : null;

        const notif = payload.resubmitAfterSave
          ? makeWorkflowEvent({
              eventType:
                targetStage === 'qr_review'
                  ? 'entered_qr_review'
                  : targetStage === 'kadiv_review'
                  ? 'submitted_to_kadiv'
                  : 'submitted_to_kadep',
              doc,
              actorName: currentUser.name,
              badgeLabel: `Revisi Diajukan ke ${targetStage === 'qr_review' ? 'QR' : targetStage === 'kadiv_review' ? 'Kadiv' : 'Kadep'}`,
              title: `Revisi Dokumen Diajukan Kembali: ${payload.title?.trim() || doc.title}`,
              description: `${currentUser.name} menyelesaikan perbaikan revisi dan mengirim ulang ke ${targetStageLabel}.`,
              severity: 'info',
              targetAction: 'approval_queue',
              timestamp: nowLabel,
            })
          : null;

        const archiveEntry: DocumentFileRevision | null =
          prevWordVaultKey || prevPdfVaultKey
            ? {
                id: prevRevId,
                version: doc.version,
                stageLabel: 'Arsip Sebelum Revisi (Tersimpan Utuh)',
                wordFileName: doc.wordFileName,
                pdfFileName: doc.pdfFileName,
                wordVaultKey: prevWordVaultKey,
                pdfVaultKey: prevPdfVaultKey,
                uploadedBy: doc.createdBy,
                uploadedAt: nowLabel,
                note: 'Salinan arsip sebelum diperbarui.',
              }
            : null;

        const newRevEntry: DocumentFileRevision = {
          id: newRevId,
          version: doc.version,
          stageLabel: payload.resubmitAfterSave
            ? `Hasil Revisi → Diajukan ke ${targetStageLabel}`
            : 'Hasil Revisi (Disimpan)',
          wordFileName: nextWordName,
          pdfFileName: nextPdfName,
          wordVaultKey: newWordVaultKey,
          pdfVaultKey: newPdfVaultKey,
          uploadedBy: currentUser.name,
          uploadedAt: nowLabel,
          note: noteText,
        };

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  title: payload.title?.trim() || d.title,
                  description: payload.description?.trim() || d.description,
                  additionalNotes:
                    payload.additionalNotes !== undefined ? payload.additionalNotes : d.additionalNotes,
                  picInputName:
                    payload.picInputName !== undefined ? payload.picInputName.trim() : d.picInputName,
                  programPicName:
                    payload.programPicName !== undefined
                      ? payload.programPicName.trim()
                      : d.programPicName,
                  spoData: nextSpoData ?? d.spoData,
                  kebijakanData: nextKebijakanData ?? d.kebijakanData,
                  wordFileName: nextWordName,
                  wordFileBase64: nextWordBase64,
                  pdfFileName: nextPdfName,
                  pdfFileBase64: nextPdfBase64,
                  uploadedPdfBase64: nextPdfBase64 ?? d.uploadedPdfBase64,
                  fileName: nextPdfName || nextWordName || d.fileName,
                  stage: targetStage,
                  workflowSubStatus: nextSubStatus,
                  reviewFeedback: payload.resubmitAfterSave ? undefined : d.reviewFeedback,
                  fileRevisions: [
                    ...d.fileRevisions,
                    ...(archiveEntry ? [archiveEntry] : []),
                    newRevEntry,
                  ],
                  history: [
                    ...d.history,
                    {
                      stage: targetStage,
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: payload.resubmitAfterSave
                        ? `Perbaikan revisi selesai & diajukan kembali ke ${targetStageLabel}: ${noteText}`
                        : `Perbaikan revisi disimpan oleh ${currentUser.name}: ${noteText}`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [
            ...(revisionAuditEntry ? [revisionAuditEntry] : []),
            auditEntry,
            ...prev.auditLogs,
          ].slice(0, 300),
          workflowNotifications: notif
            ? [notif, ...prev.workflowNotifications].slice(0, 80)
            : prev.workflowNotifications,
        };
      });

      addToast({
        type: 'success',
        title: payload.resubmitAfterSave
          ? 'Revisi Berhasil Diajukan Kembali'
          : 'Perubahan Revisi Tersimpan',
        description: payload.resubmitAfterSave
          ? `Dokumen dikirim kembali ke ${targetStageLabel}. Versi berkas sebelumnya tetap tersimpan.`
          : 'Revisi dokumen tersimpan rapi tanpa menimpa versi berkas sebelumnya.',
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const qrUpdateDocument: AppStoreValue['qrUpdateDocument'] = useCallback(
    async (docId, payload) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin Departemen QR yang berwenang menyunting pada tahap Review QR.' };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };

      const cleanNumber = payload.docNumber?.trim() || target.docNumber;
      if (cleanNumber !== target.docNumber && isDuplicateDocumentNumber(state.documents, cleanNumber, docId)) {
        const error = `Nomor Dokumen "${cleanNumber}" sudah terdaftar pada dokumen lain. Gunakan nomor unik.`;
        addToast({ type: 'warning', title: 'Nomor Dokumen Duplikat', description: error });
        return { ok: false, error };
      }

      const nowLabel = currentUtcTimestamp();
      const prevRevId = `frev-qr-prev-${Date.now()}`;
      const newRevId = `frev-qr-edit-${Date.now() + 1}`;
      const extractedSeq = extractSequenceFromDocNumber(cleanNumber) ?? target.sequenceNumber;
      const nextRevNum =
        payload.revisionNumber?.trim() ||
        target.spoData?.revisionNumber ||
        target.kebijakanData?.revisionNumber ||
        '00';
      const nextRevHistory =
        payload.revisionHistory ??
        target.spoData?.revisionHistory ??
        target.kebijakanData?.revisionHistory ??
        [];

      // Preserve prior active files in versioned vault slots so previous versions are NEVER overwritten
      let prevWordVaultKey: string | undefined;
      let prevPdfVaultKey: string | undefined;
      const prevWordBin =
        target.wordFileBase64 || (await getVaultFile(buildDocFileVaultKey(docId, 'draft_word')))?.dataUrl;
      const prevPdfBin =
        target.pdfFileBase64 ||
        target.uploadedPdfBase64 ||
        (await getVaultFile(buildDocFileVaultKey(docId, 'draft_pdf')))?.dataUrl;

      if (prevWordBin && target.wordFileName) {
        prevWordVaultKey = buildRevisionVaultKey(docId, prevRevId, 'word');
        await putVaultFile({
          key: prevWordVaultKey,
          fileName: target.wordFileName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: prevWordBin.startsWith('data:')
            ? prevWordBin
            : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${prevWordBin}`,
          updatedAt: nowLabel,
        });
      }
      if (prevPdfBin && target.pdfFileName) {
        prevPdfVaultKey = buildRevisionVaultKey(docId, prevRevId, 'pdf');
        await putVaultFile({
          key: prevPdfVaultKey,
          fileName: target.pdfFileName,
          mimeType: 'application/pdf',
          dataUrl: prevPdfBin.startsWith('data:')
            ? prevPdfBin
            : `data:application/pdf;base64,${prevPdfBin}`,
          updatedAt: nowLabel,
        });
      }

      const resolvedTitle =
        payload.title?.trim() ||
        payload.spoPatch?.title?.trim() ||
        payload.kebijakanPatch?.title?.trim() ||
        target.title;
      let nextSpoData = target.spoData;
      let nextKebijakanData = target.kebijakanData;
      const rawWordName = payload.wordFileName?.trim() || target.wordFileName;
      const rawPdfName = payload.pdfFileName?.trim() || target.pdfFileName;
      let nextWordName = rawWordName
        ? buildTitleSyncedFileName(resolvedTitle, rawWordName, '.docx')
        : undefined;
      let nextWordBase64 = payload.wordFileBase64 ?? target.wordFileBase64;
      let nextPdfName = rawPdfName
        ? buildTitleSyncedFileName(resolvedTitle, rawPdfName, '.pdf')
        : undefined;
      let nextPdfBase64 = payload.pdfFileBase64 ?? target.pdfFileBase64;

      const prevRevRows =
        target.spoData?.revisionHistory ??
        target.kebijakanData?.revisionHistory ??
        [];
      let revisionHistoryChanges: RevisionHistoryFieldChange[] = [];

      if (target.spoData) {
        nextSpoData = {
          ...target.spoData,
          ...(payload.spoPatch ?? {}),
          title: resolvedTitle,
          docNumber: cleanNumber,
          revisionNumber: nextRevNum,
          revisionHistory: syncRevisionHistoryDocNumber(
            nextRevHistory,
            cleanNumber,
            target.docNumber
          ),
        };
        revisionHistoryChanges = diffRevisionHistoryChanges(
          prevRevRows,
          nextSpoData.revisionHistory
        );
        if (!payload.wordFileBase64 || !payload.pdfFileBase64) {
          try {
            const [docxBlob, pdfDataUri] = await Promise.all([
              generateSpoDocxBlob(nextSpoData),
              generateSpoPdfDataUri(nextSpoData),
            ]);
            const docxDataUrl = await blobToBase64DataUrl(docxBlob);
            const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
            if (!payload.wordFileBase64) {
              nextWordName = buildTitleSyncedFileName(resolvedTitle, nextWordName, '.docx');
              nextWordBase64 = docxDataUrl;
            }
            if (!payload.pdfFileBase64) {
              nextPdfName = buildTitleSyncedFileName(resolvedTitle, nextPdfName, '.pdf');
              nextPdfBase64 = pdfRaw;
            }
          } catch {
            // Keep existing files if regeneration skips
          }
        }
      } else if (target.kebijakanData) {
        const hasQrDatePatch =
          payload.kebijakanPatch?.qrApprovalDate !== undefined ||
          payload.kebijakanPatch?.approvalDates !== undefined;
        nextKebijakanData = {
          ...target.kebijakanData,
          ...(payload.kebijakanPatch ?? {}),
          title: resolvedTitle,
          docNumber: cleanNumber,
          revisionNumber: nextRevNum,
          includeUnitCodeTable: false,
          includeCodeReferenceTable: false,
          revisionHistory: syncRevisionHistoryDocNumber(
            nextRevHistory,
            cleanNumber,
            target.docNumber
          ),
          ...(hasQrDatePatch
            ? {
                qrApprovalDateUpdatedBy: currentUser.name,
                qrApprovalDateUpdatedAt: nowLabel,
              }
            : {}),
        };
        revisionHistoryChanges = diffRevisionHistoryChanges(
          prevRevRows,
          nextKebijakanData.revisionHistory
        );
        if (!payload.wordFileBase64 || !payload.pdfFileBase64) {
          try {
            const [docxBlob, pdfDataUri] = await Promise.all([
              generateKebijakanDocxBlob(nextKebijakanData),
              generateKebijakanPdfDataUri(nextKebijakanData),
            ]);
            const docxDataUrl = await blobToBase64DataUrl(docxBlob);
            const pdfRaw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
            if (!payload.wordFileBase64) {
              nextWordName = buildTitleSyncedFileName(resolvedTitle, nextWordName, '.docx');
              nextWordBase64 = docxDataUrl;
            }
            if (!payload.pdfFileBase64) {
              nextPdfName = buildTitleSyncedFileName(resolvedTitle, nextPdfName, '.pdf');
              nextPdfBase64 = pdfRaw;
            }
          } catch {
            // Keep existing files if regeneration skips
          }
        }
      }

      let newWordVaultKey: string | undefined;
      let newPdfVaultKey: string | undefined;
      if (nextWordBase64 && nextWordName) {
        const wordUrl = nextWordBase64.startsWith('data:')
          ? nextWordBase64
          : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${nextWordBase64}`;
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_word'),
          fileName: nextWordName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: wordUrl,
          updatedAt: nowLabel,
        });
        newWordVaultKey = buildRevisionVaultKey(docId, newRevId, 'word');
        await putVaultFile({
          key: newWordVaultKey,
          fileName: nextWordName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: wordUrl,
          updatedAt: nowLabel,
        });
      }
      if (nextPdfBase64 && nextPdfName) {
        const pdfUrl = nextPdfBase64.startsWith('data:')
          ? nextPdfBase64
          : `data:application/pdf;base64,${nextPdfBase64}`;
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'draft_pdf'),
          fileName: nextPdfName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
        newPdfVaultKey = buildRevisionVaultKey(docId, newRevId, 'pdf');
        await putVaultFile({
          key: newPdfVaultKey,
          fileName: nextPdfName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
      }

      const noteText =
        payload.comment.trim() ||
        `Admin QR memperbarui konten, berkas, dan/atau nomor dokumen (${cleanNumber}) pada tahap Review QR.`;

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;

        const commentEntry: ReviewCommentEntry = {
          id: `rc-qr-edit-${Date.now()}`,
          stage: doc.stage,
          authorId: currentUser.id,
          authorName: currentUser.name,
          authorRole: currentUser.title,
          decision: 'edited',
          comment: noteText,
          timestamp: nowLabel,
        };
        const auditEntry = makeAuditEntry({
          doc: { ...doc, docNumber: cleanNumber },
          actor: currentUser,
          action: 'edit',
          timestamp: nowLabel,
          previousStatus: doc.docNumber,
          newStatus: cleanNumber,
          details:
            doc.docNumber !== cleanNumber
              ? `Admin QR mengubah Nomor Dokumen "${doc.docNumber}" → "${cleanNumber}" & memperbarui dokumen (${doc.category}) di Tahap Review QR pada ${formatWibDateTime(nowLabel)}: ${noteText}`
              : `Admin QR menyunting dokumen (${doc.category}) di Tahap Review QR pada ${formatWibDateTime(nowLabel)}: ${noteText}`,
        });
        const revisionAuditEntry =
          revisionHistoryChanges.length > 0
            ? makeAuditEntry({
                doc: { ...doc, docNumber: cleanNumber },
                actor: currentUser,
                action: 'edit',
                timestamp: nowLabel,
                previousStatus: 'Riwayat Perubahan',
                newStatus: `${revisionHistoryChanges.length} Perubahan Kolom`,
                details: formatRevisionHistoryAuditDetails(
                  currentUser,
                  revisionHistoryChanges,
                  nowLabel
                ),
              })
            : null;

        const archiveEntry: DocumentFileRevision | null =
          prevWordVaultKey || prevPdfVaultKey
            ? {
                id: prevRevId,
                version: doc.version,
                stageLabel: 'Arsip Sebelum Edit Admin QR',
                wordFileName: doc.wordFileName,
                pdfFileName: doc.pdfFileName,
                wordVaultKey: prevWordVaultKey,
                pdfVaultKey: prevPdfVaultKey,
                uploadedBy: doc.createdBy,
                uploadedAt: nowLabel,
                note: 'Salinan arsip sebelum diperbarui oleh Admin QR.',
              }
            : null;

        const newRevEntry: DocumentFileRevision = {
          id: newRevId,
          version: doc.version,
          stageLabel: 'Koreksi / Revisi oleh Admin QR (Review QR)',
          wordFileName: nextWordName,
          pdfFileName: nextPdfName,
          wordVaultKey: newWordVaultKey,
          pdfVaultKey: newPdfVaultKey,
          uploadedBy: currentUser.name,
          uploadedAt: nowLabel,
          note: noteText,
        };

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  docNumber: cleanNumber,
                  sequenceNumber: extractedSeq,
                  docNumberUpdatedAt: nowLabel,
                  pdfSyncVersion: (d.pdfSyncVersion ?? 0) + 1,
                  title: payload.title?.trim() || d.title,
                  description: payload.description?.trim() || d.description,
                  additionalNotes:
                    payload.additionalNotes !== undefined ? payload.additionalNotes : d.additionalNotes,
                  spoData: nextSpoData ?? d.spoData,
                  kebijakanData: nextKebijakanData ?? d.kebijakanData,
                  wordFileName: nextWordName,
                  wordFileBase64: nextWordBase64,
                  pdfFileName: nextPdfName,
                  pdfFileBase64: nextPdfBase64,
                  uploadedPdfBase64: d.signedPdfBase64 ? d.uploadedPdfBase64 : nextPdfBase64 ?? d.uploadedPdfBase64,
                  fileName: nextPdfName || nextWordName || d.fileName,
                  reviewComments: [commentEntry, ...(d.reviewComments ?? [])],
                  fileRevisions: [
                    ...d.fileRevisions,
                    ...(archiveEntry ? [archiveEntry] : []),
                    newRevEntry,
                  ],
                  history: [
                    ...d.history,
                    {
                      stage: d.stage,
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: `Edit Admin QR (Nomor: ${cleanNumber}): ${noteText}`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [
            ...(revisionAuditEntry ? [revisionAuditEntry] : []),
            auditEntry,
            ...prev.auditLogs,
          ].slice(0, 300),
        };
      });

      if (auth.currentUser && firebaseAdminRef.current) {
        void saveFirestoreDocumentMetadata(
          {
            ...target,
            docNumber: cleanNumber,
            sequenceNumber: extractedSeq,
            title: payload.title?.trim() || target.title,
            docNumberUpdatedAt: nowLabel,
            pdfSyncVersion: (target.pdfSyncVersion ?? 0) + 1,
          },
          firebaseAdminRef.current
        ).catch(() => {});
      }

      addToast({
        type: 'success',
        title: 'Perubahan Review QR Tersimpan',
        description: `Dokumen ${cleanNumber} diperbarui & riwayat versi sebelumnya tetap tersimpan.`,
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const submitQrReview: AppStoreValue['submitQrReview'] = useCallback(
    (docId, approved, note) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        addToast({
          type: 'warning',
          title: 'Khusus Admin QR',
          description: 'Hanya Departemen Quality & Risk (Admin QR) yang dapat memproses Review QR.',
        });
        return;
      }

      if (!approved && !note.trim()) {
        addToast({
          type: 'warning',
          title: 'Catatan Revisi Wajib Diisi',
          description: 'Masukkan catatan revisi yang jelas sebelum mengembalikan dokumen ke tingkat sebelumnya.',
        });
        return;
      }

      const targetCheck = state.documents.find((d) => d.id === docId);
      if (!targetCheck) return;
      const policy = getDocumentWorkflowPolicy(targetCheck.category);
      const nextApprovedStage: LifecycleStage = policy.requiresSignedScan
        ? 'ready_to_print'
        : 'pending_verification';
      const returnStage = getReturnTargetStage(targetCheck, 'qr');
      const returnTargetLabel =
        returnStage === 'kadiv_review' ? 'Kadiv (1 Tingkat di Bawah QR)' : `Pembuat Dokumen (Unit ${targetCheck.unit})`;

      const guard = validateStageTransition(
        targetCheck,
        approved ? nextApprovedStage : returnStage,
        currentUser
      );
      if (!guard.ok) {
        addToast({ type: 'warning', title: 'Transisi Ditolak', description: guard.error });
        return;
      }

      const nowLabel = currentUtcTimestamp();
      setState((prev) => {
        const target = prev.documents.find((d) => d.id === docId);
        if (!target) return prev;

        const targetPolicy = getDocumentWorkflowPolicy(target.category);
        const approvedTargetStage: LifecycleStage = targetPolicy.requiresSignedScan
          ? 'ready_to_print'
          : 'pending_verification';
        const approvedNewStatus = targetPolicy.requiresSignedScan
          ? 'Disetujui QR – Siap Dicetak'
          : 'Lolos Review QR – Siap Finalisasi & Rilis QR';

        const auditEntry = makeAuditEntry({
          doc: target,
          actor: currentUser,
          action: 'review',
          timestamp: nowLabel,
          previousStatus: 'Review QR',
          newStatus: approved ? approvedNewStatus : 'Revisi QR',
          details: approved
            ? targetPolicy.requiresSignedScan
              ? `Review QR selesai. Status ditetapkan "Disetujui QR – Siap Dicetak" (${targetPolicy.signatureSummary}) dan dikembalikan ke pemilik dokumen Unit ${target.unit}. ${note.trim() ? `Catatan: ${note.trim()}` : ''}`
              : `Review QR selesai untuk ${getDocumentCategoryLabel(target.category)} (tanpa tanda tangan manual). Dokumen langsung masuk tahap Finalisasi & Rilis Admin QR. ${note.trim() ? `Catatan: ${note.trim()}` : ''}`
            : `Dikembalikan QR 1 tingkat ke ${returnTargetLabel} (Revisi QR): ${note.trim()}`,
        });

        const qrDecisionNotif = makeWorkflowEvent({
          eventType: 'qr_reviewed',
          doc: target,
          actorName: currentUser.name,
          badgeLabel: approved ? 'Disetujui Review QR' : 'Dikembalikan Revisi QR',
          title: approved
            ? `QR Menyetujui Dokumen: ${target.title}`
            : `QR Mengembalikan untuk Revisi: ${target.title}`,
          description: approved
            ? `Review Departemen QR lolos untuk ${target.docNumber}. ${note.trim() || ''}`
            : `Dikembalikan 1 tingkat ke ${returnTargetLabel}. Catatan revisi QR: ${note.trim()}`,
          severity: approved ? 'info' : 'warning',
          targetAction: 'approval_queue',
          timestamp: nowLabel,
        });

        const readyToPrintNotif =
          approved && targetPolicy.requiresSignedScan
            ? makeWorkflowEvent({
                eventType: 'ready_to_print',
                doc: target,
                actorName: currentUser.name,
                badgeLabel: 'Siap Dicetak (TTD Manual)',
                title: `Dokumen Siap Dicetak: ${target.title}`,
                description: `Unit ${target.unit} dapat mengunduh berkas, mencetak untuk ${targetPolicy.signatureSummary}, lalu mengunggah hasil scan PDF.`,
                severity: 'info',
                targetAction: 'approval_queue',
                timestamp: nowLabel,
              })
            : null;

        return {
          ...prev,
          documents: prev.documents.map((doc) => {
            if (doc.id !== docId) return doc;
            const qrCommentEntry: ReviewCommentEntry = {
              id: `rc-qr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              stage: 'qr_review',
              authorId: currentUser.id,
              authorName: currentUser.name,
              authorRole: currentUser.title,
              decision: approved ? 'approved' : 'revision_requested',
              comment:
                note.trim() ||
                (approved
                  ? targetPolicy.requiresSignedScan
                    ? `Lolos Review QR — siap dicetak dan ditandatangani manual (${targetPolicy.signatureSummary}).`
                    : 'Lolos Review QR — dokumen tanpa TTD manual langsung masuk tahap Finalisasi & Rilis QR.'
                  : 'Perlu penyesuaian format & standar pengendalian dokumen QR.'),
              timestamp: nowLabel,
            };
            if (approved) {
              const reqSet = new Set(targetPolicy.requiredSigners);
              return {
                ...doc,
                stage: approvedTargetStage,
                workflowSubStatus: targetPolicy.requiresSignedScan
                  ? 'disetujui_qr_siap_cetak'
                  : 'menunggu_verifikasi_ttd',
                qrReviewedBy: currentUser.name,
                qrReviewedAt: nowLabel,
                qrVerifiedBy: targetPolicy.requiresSignedScan ? doc.qrVerifiedBy : currentUser.name,
                qrVerifiedAt: targetPolicy.requiresSignedScan ? doc.qrVerifiedAt : nowLabel,
                finalWordFileName: targetPolicy.requiresSignedScan
                  ? doc.finalWordFileName
                  : doc.finalWordFileName || doc.wordFileName,
                finalWordBase64: targetPolicy.requiresSignedScan
                  ? doc.finalWordBase64
                  : doc.finalWordBase64 || doc.wordFileBase64,
                qrReviewNote:
                  note.trim() ||
                  (targetPolicy.requiresSignedScan
                    ? `Dokumen lolos Review QR. Silakan cetak untuk ${targetPolicy.signatureSummary}, lalu unggah hasil scan PDF bertanda tangan.`
                    : 'Dokumen lolos Review QR tanpa memerlukan tanda tangan manual. Siap dilakukan pemberian CC, pencatatan UMAN, dan rilis resmi.'),
                reviewFeedback: undefined,
                reviewerDraftNote: undefined,
                reviewerDraftSavedAt: undefined,
                reviewerDraftSavedBy: undefined,
                reviewComments: [qrCommentEntry, ...(doc.reviewComments ?? [])],
                manualSignatures: {
                  kanit: {
                    ...doc.manualSignatures.kanit,
                    status: reqSet.has('kanit') ? 'menunggu_ttd' : 'belum_diproses',
                  },
                  kadeptKadiv: {
                    ...doc.manualSignatures.kadeptKadiv,
                    status: reqSet.has('kadeptKadiv') ? 'menunggu_ttd' : 'belum_diproses',
                  },
                  programPic: {
                    ...(doc.manualSignatures.programPic ?? {
                      roleLabel: 'Ketua Program / PIC Penanggung Jawab',
                      signerName: doc.programPicName || doc.picInputName || doc.createdBy,
                      signerTitle: `Ketua Program / PIC Unit ${doc.unit}`,
                      status: 'belum_diproses',
                    }),
                    status: reqSet.has('programPic') ? 'menunggu_ttd' : 'belum_diproses',
                  },
                  direktur: {
                    ...doc.manualSignatures.direktur,
                    status: reqSet.has('direktur') ? 'menunggu_ttd' : 'belum_diproses',
                  },
                },
                fileRevisions: [
                  ...doc.fileRevisions,
                  {
                    id: `frev-qr-${Date.now()}`,
                    version: doc.version,
                    stageLabel: targetPolicy.requiresSignedScan
                      ? 'Final Review QR (Siap Dicetak)'
                      : 'Final Review QR (Siap Finalisasi QR)',
                    wordFileName: doc.wordFileName,
                    pdfFileName: doc.pdfFileName,
                    uploadedBy: currentUser.name,
                    uploadedAt: nowLabel,
                    note: targetPolicy.requiresSignedScan
                      ? 'Disetujui QR – Siap Dicetak untuk tanda tangan manual.'
                      : 'Disetujui QR – Siap Finalisasi & Rilis oleh Admin QR (tanpa TTD manual).',
                  },
                ],
                history: [
                  ...doc.history,
                  {
                    stage: approvedTargetStage,
                    actorName: currentUser.name,
                    actorRole: currentUser.title,
                    timestamp: nowLabel,
                    note: targetPolicy.requiresSignedScan
                      ? `Status: Disetujui QR – Siap Dicetak (${targetPolicy.signatureSummary}). ${note.trim() ? `Catatan: ${note.trim()}` : ''}`
                      : `Status: Lolos Review QR (tanpa TTD manual) → Siap Finalisasi & Rilis Admin QR. ${note.trim() ? `Catatan: ${note.trim()}` : ''}`,
                  },
                ],
              };
            }
            return {
              ...doc,
              stage: returnStage,
              workflowSubStatus: 'revisi_qr',
              qrReviewedBy: currentUser.name,
              qrReviewedAt: nowLabel,
              reviewerDraftNote: undefined,
              reviewerDraftSavedAt: undefined,
              reviewerDraftSavedBy: undefined,
              reviewFeedback: {
                returnedBy: 'qr',
                reviewerName: currentUser.name,
                reviewerRole: currentUser.title,
                date: nowLabel,
                targetVersion: doc.version,
                note: note.trim(),
              },
              reviewComments: [qrCommentEntry, ...(doc.reviewComments ?? [])],
              history: [
                ...doc.history,
                {
                  stage: returnStage,
                  actorName: currentUser.name,
                  actorRole: currentUser.title,
                  timestamp: nowLabel,
                  note: `Revisi QR — dikembalikan 1 tingkat ke ${returnTargetLabel}: ${note.trim()}`,
                },
              ],
            };
          }),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [
            ...(readyToPrintNotif ? [readyToPrintNotif] : []),
            qrDecisionNotif,
            ...prev.workflowNotifications,
          ].slice(0, 80),
        };
      });

      addToast({
        type: approved ? 'success' : 'warning',
        title: approved
          ? policy.requiresSignedScan
            ? 'Disetujui QR – Siap Dicetak'
            : 'Lolos Review QR – Siap Finalisasi QR'
          : `Dikembalikan 1 Tingkat ke ${returnTargetLabel}`,
        description: approved
          ? policy.requiresSignedScan
            ? 'Hasil review siap dicetak & ditandatangani manual sesuai jenis dokumen.'
            : 'Dokumen tanpa TTD manual langsung masuk tahap Finalisasi & Rilis Admin QR.'
          : 'Catatan koreksi QR telah dikirim ke tahap sebelumnya untuk ditindaklanjuti.',
      });
    },
    [currentUser, state.documents, addToast]
  );

  const saveReviewerRevisionDraft: AppStoreValue['saveReviewerRevisionDraft'] = useCallback(
    (docId, note) => {
      if (!currentUser || !currentUser.active) {
        return { ok: false, error: 'Sesi pengguna tidak aktif.' };
      }
      if (isDirekturUser(currentUser)) {
        addToast({
          type: 'warning',
          title: 'Mode Baca Saja',
          description: DIREKTUR_READONLY_MESSAGE,
        });
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };

      const authorized =
        (target.stage === 'kadep_review' && canApproveKadep(currentUser, target.unit)) ||
        (target.stage === 'kadiv_review' && canApproveKadiv(currentUser, target.unit)) ||
        (target.stage === 'qr_review' && currentUser.role === 'admin_qr');

      if (!authorized) {
        const error = 'Anda tidak memiliki wewenang menyimpan draft revisi pada tahap review ini.';
        addToast({ type: 'warning', title: 'Akses Ditolak', description: error });
        return { ok: false, error };
      }

      const nowLabel = currentUtcTimestamp();
      const stageName =
        target.stage === 'kadep_review'
          ? 'Review KADEP'
          : target.stage === 'kadiv_review'
          ? 'Review KADIV'
          : 'Review QR';
      const trimmedNote = note.trim();

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;
        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'review',
          timestamp: nowLabel,
          previousStatus: stageName,
          newStatus: stageName,
          details: `${currentUser.name} (${getRoleDisplayLabel(currentUser.role)}) menyimpan Draft Revisi pada ${stageName} tanpa mengubah tahap dokumen (${formatWibDateTime(nowLabel)}).${trimmedNote ? ` Catatan draft: ${trimmedNote}` : ''}`,
        });

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  reviewerDraftNote: note,
                  reviewerDraftSavedAt: nowLabel,
                  reviewerDraftSavedBy: currentUser.name,
                }
              : d
          ),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        };
      });

      const wibSaved = formatWibDateTime(nowLabel);
      addToast({
        type: 'success',
        title: 'Draft tersimpan',
        description: `Disimpan pada ${wibSaved} tanpa mengubah tahap persetujuan dokumen.`,
      });
      return { ok: true, savedAt: nowLabel };
    },
    [currentUser, state.documents, addToast]
  );

  const uploadSignedPackage: AppStoreValue['uploadSignedPackage'] = useCallback(
    (docId, payload) => {
      if (guardDirekturMutation()) return;
      const target = state.documents.find((d) => d.id === docId);
      if (!currentUser || !target || !canUploadSignedPackage(currentUser, target)) {
        addToast({
          type: 'warning',
          title: 'Akses Ditolak',
          description:
            'Hanya Kanit unit pemilik dokumen atau Admin QR yang berwenang mengunggah scan TTD manual pada Tahap Siap Cetak.',
        });
        return;
      }

      const rawWordFileName = (
        payload.finalWordFileName?.trim() ||
        target.wordFileName ||
        ''
      ).trim();

      if (!payload.signedPdfFileName.trim() || !payload.signedPdfFileName.trim().toLowerCase().endsWith('.pdf')) {
        const policy = getDocumentWorkflowPolicy(target.category);
        addToast({
          type: 'warning',
          title: 'Scan PDF Tidak Valid',
          description: `Wajib mengunggah berkas PDF (.pdf) hasil scan dokumen yang telah ditandatangani manual (${policy.signatureSummary}).`,
        });
        return;
      }

      if (!rawWordFileName) {
        addToast({
          type: 'warning',
          title: 'Berkas Word Final Belum Ada',
          description: 'Lampirkan berkas Word final (.docx) apabila belum tersimpan dari tahap Review QR.',
        });
        return;
      }

      // Poin 6: Sinkronkan nama file Scan PDF & Word Final ke Judul Dokumen
      const syncedSignedPdfFileName = buildTitleSyncedFileName(
        target.title,
        payload.signedPdfFileName,
        '.pdf'
      );
      const resolvedWordFileName = buildTitleSyncedFileName(
        target.title,
        rawWordFileName,
        '.docx'
      );

      const guard = validateStageTransition(target, 'pending_verification', currentUser);
      if (!guard.ok) {
        addToast({ type: 'warning', title: 'Transisi Ditolak', description: guard.error });
        return;
      }

      const nowLabel = currentUtcTimestamp();
      if (payload.signedPdfBase64) {
        const pdfUrl = payload.signedPdfBase64.startsWith('data:')
          ? payload.signedPdfBase64
          : `data:application/pdf;base64,${payload.signedPdfBase64}`;
        void putVaultFile({
          key: buildDocFileVaultKey(docId, 'signed_pdf'),
          fileName: syncedSignedPdfFileName,
          mimeType: 'application/pdf',
          dataUrl: pdfUrl,
          updatedAt: nowLabel,
        });
      }
      const resolvedWordBase64 = payload.finalWordBase64 ?? target.wordFileBase64;
      if (resolvedWordBase64) {
        void putVaultFile({
          key: buildDocFileVaultKey(docId, 'final_word'),
          fileName: resolvedWordFileName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: resolvedWordBase64,
          updatedAt: nowLabel,
        });
      }

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;

        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'status_change',
          timestamp: nowLabel,
          previousStatus: 'Disetujui QR – Siap Dicetak',
          newStatus: 'Menunggu Verifikasi Dokumen Bertanda Tangan',
          details: `${currentUser.name} (${doc.unit}) mengunggah Scan PDF bertanda tangan manual (${syncedSignedPdfFileName}) dengan Word final (${resolvedWordFileName}).`,
        });

        const signedNotif = makeWorkflowEvent({
          eventType: 'signed_uploaded',
          doc,
          actorName: currentUser.name,
          badgeLabel: 'Dokumen Bertanda Tangan Diunggah',
          title: `Dokumen Bertanda Tangan Diunggah: ${doc.title}`,
          description: `${currentUser.name} (Unit ${doc.unit}) mengunggah Scan PDF bertanda tangan (${syncedSignedPdfFileName}) dan Word final (${resolvedWordFileName}). Siap diverifikasi QR.`,
          severity: 'warning',
          targetAction: 'approval_queue',
          timestamp: nowLabel,
        });

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  stage: 'pending_verification',
                  workflowSubStatus: 'menunggu_verifikasi_ttd',
                  signedPdfFileName: syncedSignedPdfFileName,
                  signedPdfBase64: payload.signedPdfBase64 ?? d.signedPdfBase64,
                  uploadedPdfBase64: payload.signedPdfBase64 ?? d.uploadedPdfBase64,
                  finalWordFileName: resolvedWordFileName,
                  finalWordBase64: resolvedWordBase64 ?? d.finalWordBase64,
                  preCcPdfFileName: syncedSignedPdfFileName,
                  preCcWordFileName: resolvedWordFileName,
                  fileName: syncedSignedPdfFileName,
                  fileType: 'PDF',
                  signedPackageUploadedAt: nowLabel,
                  signedPackageUploadedBy: currentUser.name,
                  signedUploadedByName: currentUser.name,
                  signedUploadedByRole: getRoleDisplayLabel(currentUser.role),
                  signedUploadedAt: nowLabel,
                  fileRevisions: [
                    ...d.fileRevisions,
                    {
                      id: `frev-signed-${Date.now()}`,
                      version: d.version,
                      stageLabel: 'Scan PDF Bertanda Tangan Manual + Word Final',
                      wordFileName: resolvedWordFileName,
                      pdfFileName: syncedSignedPdfFileName,
                      isSignedScan: true,
                      ccStage: 'pre_cc',
                      uploadedBy: currentUser.name,
                      uploadedAt: nowLabel,
                      note:
                        payload.note?.trim() ||
                        'Dokumen cetak telah ditandatangani manual sesuai ketentuan kategori dokumen lalu dipindai.',
                    },
                  ],
                  history: [
                    ...d.history,
                    {
                      stage: 'pending_verification',
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: `Mengunggah Scan PDF bertanda tangan manual (${syncedSignedPdfFileName}) & Word final (${resolvedWordFileName}). Menunggu verifikasi Admin QR.`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [signedNotif, ...prev.workflowNotifications].slice(0, 80),
        };
      });

      addToast({
        type: 'success',
        title: 'Menunggu Verifikasi Dokumen Bertanda Tangan',
        description: 'Scan PDF bertanda tangan manual & Word final terkirim ke Admin QR untuk verifikasi akhir.',
      });
    },
    [currentUser, state.documents, addToast]
  );

  const updateManualSignatureStatus: AppStoreValue['updateManualSignatureStatus'] = useCallback(
    (docId, signerKey, status) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        addToast({
          type: 'warning',
          title: 'Khusus Admin QR',
          description: 'Status tanda tangan manual hanya dapat dikonfirmasi oleh Admin QR setelah memeriksa scan PDF.',
        });
        return;
      }

      const target = state.documents.find((d) => d.id === docId);
      if (!target) return;

      if (status === 'sudah_ditandatangani' && !target.signedPdfFileName) {
        addToast({
          type: 'warning',
          title: 'Scan PDF Bertanda Tangan Belum Ada',
          description:
            'Status "Sudah Ditandatangani" baru boleh dikonfirmasi setelah dokumen PDF hasil scan bertanda tangan manual diunggah.',
        });
        return;
      }

      const nowLabel = currentUtcTimestamp();
      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((doc) => {
          if (doc.id !== docId) return doc;
          const prevRec =
            doc.manualSignatures[signerKey] ??
            (signerKey === 'programPic'
              ? {
                  roleLabel: 'Ketua Program / PIC Penanggung Jawab',
                  signerName: doc.programPicName || doc.picInputName || doc.createdBy,
                  signerTitle: `Ketua Program / PIC Unit ${doc.unit}`,
                  status: 'menunggu_ttd' as const,
                }
              : doc.manualSignatures.direktur);
          const updatedBundle = {
            ...doc.manualSignatures,
            [signerKey]: {
              ...prevRec,
              status,
              verifiedBy: status === 'sudah_ditandatangani' ? currentUser.name : undefined,
              verifiedAt: status === 'sudah_ditandatangani' ? nowLabel : undefined,
            },
          };
          const allVerified = areAllManualSignaturesVerified(updatedBundle, doc.category);
          return {
            ...doc,
            manualSignatures: updatedBundle,
            qrVerifiedAt: allVerified ? nowLabel : undefined,
            qrVerifiedBy: allVerified ? currentUser.name : undefined,
          };
        }),
      }));
    },
    [currentUser, state.documents, addToast]
  );

  const uploadOfficialCcAsset: AppStoreValue['uploadOfficialCcAsset'] = useCallback(
    async (file) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return {
          ok: false,
          error: 'Hanya Admin Departemen QR yang berwenang mengunggah gambar referensi CC resmi.',
        };
      }
      const lower = file.name.toLowerCase();
      const isPng = file.type === 'image/png' || lower.endsWith('.png');
      const isJpg = file.type === 'image/jpeg' || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
      if (!isPng && !isJpg) {
        const error = 'Gambar referensi CC wajib berformat PNG atau JPG/JPEG.';
        addToast({ type: 'warning', title: 'Format Aset CC Tidak Sesuai', description: error });
        return { ok: false, error };
      }
      if (file.size > 4_000_000) {
        const error = 'Ukuran gambar CC terlalu besar (maksimal 4 MB).';
        addToast({ type: 'warning', title: 'Ukuran Terlalu Besar', description: error });
        return { ok: false, error };
      }

      const mimeType: 'image/png' | 'image/jpeg' = isJpg ? 'image/jpeg' : 'image/png';
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const dims = readImageDimensionsFromBytes(bytes, mimeType);
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error('Gagal membaca gambar CC.'));
        reader.onerror = () => reject(new Error('Gagal membaca gambar CC.'));
        reader.readAsDataURL(file);
      });

      const nowLabel = currentUtcTimestamp();
      await saveOfficialCcAsset({
        fileName: file.name,
        mimeType,
        dataUrl,
        width: dims.width,
        height: dims.height,
        updatedAt: nowLabel,
      });

      setOfficialCcAsset({
        fileName: file.name,
        mimeType,
        width: dims.width,
        height: dims.height,
        source: 'uploaded_slot',
        uploadedAt: nowLabel,
        bytes,
        dataUrl,
      });

      addToast({
        type: 'success',
        title: 'Aset Gambar CC Resmi Tersimpan',
        description: `${file.name} (${dims.width}×${dims.height} px) siap dipasang pada dokumen Word & PDF sesuai proporsi asli.`,
      });
      return { ok: true };
    },
    [currentUser, addToast]
  );

  const removeOfficialCcAsset: AppStoreValue['removeOfficialCcAsset'] = useCallback(async () => {
    await clearOfficialCcAssetFromVault();
    const reloaded = await loadOfficialCcAsset();
    setOfficialCcAsset(reloaded);
    addToast({
      type: 'info',
      title: 'Slot Gambar CC Diperbarui',
      description: reloaded
        ? 'Menggunakan berkas gambar CC bawaan proyek.'
        : 'Slot aset gambar CC dikosongkan. Unggah gambar CC resmi sebelum memproses CC.',
    });
  }, [addToast]);

  const resolveDocBinary: AppStoreValue['resolveDocBinary'] = useCallback(async (docId, slot) => {
    const rec = await getVaultFile(buildDocFileVaultKey(docId, slot));
    return rec?.dataUrl ?? null;
  }, []);

  const resolveVaultBinaryByKey: AppStoreValue['resolveVaultBinaryByKey'] = useCallback(async (vaultKey) => {
    const rec = await getVaultFile(vaultKey);
    return rec?.dataUrl ?? null;
  }, []);

  const applyControlCopyStamp: AppStoreValue['applyControlCopyStamp'] = useCallback(
    async (docId, payload) => {
      if (!currentUser || !canManageCopyStamps(currentUser)) {
        return { ok: false, error: 'Hanya Admin QR yang berwenang menjalankan proses pemberian CC (Controlled Copy).' };
      }

      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };

      const policy = getDocumentWorkflowPolicy(target.category);
      if (!policy.requiresControlCopy) {
        const error = `Kategori ${policy.displayLabel} tidak menggunakan tahap Pemberian Copy (CC) dan dapat langsung dirilis setelah tanda tangan terverifikasi.`;
        addToast({ type: 'info', title: 'CC Tidak Berlaku', description: error });
        return { ok: false, error };
      }
      const isAlreadyReleased = target.stage === 'evaluation';
      const hasWordFinal = Boolean((target.finalWordFileName ?? target.wordFileName)?.trim());
      const hasSignedPdf = Boolean(target.signedPdfFileName?.trim());

      if (!isAlreadyReleased) {
        if (!hasWordFinal) {
          const error = 'Berkas Word final (.doc/.docx) belum tersedia.';
          addToast({ type: 'warning', title: 'Berkas Belum Lengkap', description: error });
          return { ok: false, error };
        }

        if (policy.requiresSignedScan) {
          if (!hasSignedPdf) {
            const error =
              'Proses pemberian CC baru dapat dijalankan setelah Scan PDF bertanda tangan manual diunggah.';
            addToast({ type: 'warning', title: 'Berkas Pengesahan Belum Lengkap', description: error });
            return { ok: false, error };
          }
          if (!areAllManualSignaturesVerified(target.manualSignatures, target.category)) {
            const error =
              policy.requiredSigners.length === 1
                ? 'Verifikasi tanda tangan manual DIREKTUR RS menjadi "Sudah Ditandatangani" terlebih dahulu sebelum memasang CC.'
                : 'Verifikasi ketiga tanda tangan manual (KANIT, KADEPT/KADIV, DIREKTUR) menjadi "Sudah Ditandatangani" terlebih dahulu sebelum memasang CC.';
            addToast({ type: 'warning', title: 'Pengesahan Belum Lengkap', description: error });
            return { ok: false, error };
          }
        }
      }

      // UNCC dihapus dari workflow; seluruh stempel menggunakan CC (Controlled Copy) resmi
      const copyType: CopyStampType = 'cc';
      const copyLabel = 'CC (Controlled Copy)';
      const selectedAsset = officialCcAsset ?? (await loadOfficialCcAsset());

      if (!selectedAsset) {
        const error = `Gambar referensi resmi ${copyLabel} belum tersedia.`;
        addToast({ type: 'warning', title: 'Gambar Referensi Belum Tersedia', description: error });
        return { ok: false, error };
      }

      try {
        // ALWAYS hydrate from the pristine UNSTAMPED master so re-saving or switching CC <-> UNCC NEVER double-stamps
        const pristinePrePdf =
          (await getVaultFile(buildDocFileVaultKey(docId, 'pre_cc_pdf')))?.dataUrl ||
          (await getVaultFile(buildDocFileVaultKey(docId, 'signed_pdf')))?.dataUrl ||
          target.signedPdfBase64 ||
          (await getVaultFile(buildDocFileVaultKey(docId, 'draft_pdf')))?.dataUrl ||
          target.pdfFileBase64;
        const pristinePreWord =
          (await getVaultFile(buildDocFileVaultKey(docId, 'pre_cc_word')))?.dataUrl ||
          (await getVaultFile(buildDocFileVaultKey(docId, 'final_word')))?.dataUrl ||
          target.finalWordBase64 ||
          (await getVaultFile(buildDocFileVaultKey(docId, 'draft_word')))?.dataUrl ||
          target.wordFileBase64;

        const hydratedTarget: HospitalDocument = {
          ...target,
          signedPdfBase64: pristinePrePdf ?? target.signedPdfBase64,
          finalWordBase64: pristinePreWord ?? target.finalWordBase64,
        };

        const result = await processOfficialCcForDocument(hydratedTarget, selectedAsset, copyType);
        const nowLabel = currentUtcTimestamp();
        const ccList = payload.ccUnits.length > 0 ? payload.ccUnits : target.ccUnits;

        // Simpan HANYA versi berstempel COPY; hapus versi master tanpa stempel dari sistem
        await deleteVaultFile(buildDocFileVaultKey(docId, 'pre_cc_pdf'));
        await deleteVaultFile(buildDocFileVaultKey(docId, 'pre_cc_word'));
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'post_cc_pdf'),
          fileName: result.postCcPdfFileName,
          mimeType: 'application/pdf',
          dataUrl: result.postCcPdfDataUrl,
          updatedAt: nowLabel,
        });
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'post_cc_word'),
          fileName: result.postCcWordFileName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: result.postCcWordDataUrl,
          updatedAt: nowLabel,
        });
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'signed_pdf'),
          fileName: result.postCcPdfFileName,
          mimeType: 'application/pdf',
          dataUrl: result.postCcPdfDataUrl,
          updatedAt: nowLabel,
        });
        await putVaultFile({
          key: buildDocFileVaultKey(docId, 'final_word'),
          fileName: result.postCcWordFileName,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dataUrl: result.postCcWordDataUrl,
          updatedAt: nowLabel,
        });

        setState((prev) => {
          const doc = prev.documents.find((d) => d.id === docId);
          if (!doc) return prev;

          const auditEntry = makeAuditEntry({
            doc,
            actor: currentUser,
            action: 'status_change',
            timestamp: nowLabel,
            previousStatus: 'Menunggu Pemberian Copy',
            newStatus: `${copyType.toUpperCase()} Terpasang`,
            details: `Stempel resmi ${copyLabel} dipasang di kanan bawah berkas Word editable (${result.postCcWordFileName}) dan PDF (${result.postCcPdfFileName}). Versi yang tersedia hanya berkas berstempel ${copyType.toUpperCase()}.`,
          });

          const ccNotif = makeWorkflowEvent({
            eventType: 'cc_completed',
            doc,
            actorName: currentUser.name,
            badgeLabel: `Dokumen Selesai ${copyType.toUpperCase()}`,
            title: `Pemberian ${copyType.toUpperCase()} Selesai: ${doc.title}`,
            description: `${copyLabel} terpasang pada Word editable & PDF.`,
            severity: 'info',
            targetAction: 'approval_queue',
            timestamp: nowLabel,
          });

          return {
            ...prev,
            documents: prev.documents.map((d) =>
              d.id === docId
                ? {
                    ...d,
                    qrVerifiedAt: d.qrVerifiedAt ?? nowLabel,
                    qrVerifiedBy: d.qrVerifiedBy ?? currentUser.name,
                    ccCompleted: true,
                    copyStampType: copyType,
                    ccAppliedAt: nowLabel,
                    ccAppliedBy: currentUser.name,
                    ccAssetFileName: selectedAsset.fileName,
                    controlCopyStampCode: undefined,
                    ccUnits: ccList,
                    preCcWordFileName: undefined,
                    preCcPdfFileName: undefined,
                    signedPdfFileName: result.postCcPdfFileName,
                    signedPdfBase64: result.postCcPdfDataUrl,
                    finalWordFileName: result.postCcWordFileName,
                    finalWordBase64: result.postCcWordDataUrl,
                    postCcWordFileName: result.postCcWordFileName,
                    postCcWordBase64: result.postCcWordDataUrl,
                    postCcPdfFileName: result.postCcPdfFileName,
                    postCcPdfBase64: result.postCcPdfDataUrl,
                    fileRevisions: [
                      ...d.fileRevisions.filter((r) => r.ccStage !== 'pre_cc'),
                      {
                        id: `frev-cc-${Date.now()}`,
                        version: d.version,
                        stageLabel: `Hasil Pemberian ${copyLabel} — Word Editable & PDF`,
                        wordFileName: result.postCcWordFileName,
                        pdfFileName: result.postCcPdfFileName,
                        isSignedScan: policy.requiresSignedScan,
                        ccStage: 'post_cc',
                        uploadedBy: currentUser.name,
                        uploadedAt: nowLabel,
                        note: `Stempel resmi ${copyLabel} terpasang pada berkas final Word editable & PDF.`,
                      },
                    ],
                    history: [
                      ...d.history,
                      {
                        stage: d.stage,
                        actorName: currentUser.name,
                        actorRole: currentUser.title,
                        timestamp: nowLabel,
                        note: `Pemberian ${copyLabel} selesai pada berkas Word editable & PDF oleh Admin QR.`,
                      },
                    ],
                  }
                : d
            ),
            auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
            workflowNotifications: [ccNotif, ...prev.workflowNotifications].slice(0, 80),
          };
        });

        addToast({
          type: 'success',
          title: `${copyLabel} Berhasil Disimpan Final`,
          description: 'Berkas Word editable & PDF berstempel telah tersimpan sebagai versi final.',
        });
        return { ok: true };
      } catch (err) {
        const error = err instanceof Error ? err.message : 'Gagal memproses stempel CC pada berkas.';
        addToast({ type: 'error', title: 'Gagal Proses Copy', description: error });
        return { ok: false, error };
      }
    },
    [currentUser, state.documents, officialCcAsset, officialUcAsset, addToast]
  );

  const verifyAndReleaseDocument: AppStoreValue['verifyAndReleaseDocument'] = useCallback(
    (docId, payload) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang memverifikasi dan merilis dokumen.' };
      }

      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };

      const stageGuard = validateStageTransition(target, 'evaluation', currentUser);
      if (!stageGuard.ok) {
        addToast({ type: 'warning', title: 'Rilis Diblokir', description: stageGuard.error });
        return { ok: false, error: stageGuard.error };
      }

      const linkedUmand = state.umands.find(
        (u) =>
          (u.id === (payload.linkedUmandId || target.linkedUmandId) || u.relatedDocId === target.id) &&
          !u.cancelledAt
      );

      const gate = canFinalizeDocumentRelease(
        {
          ...target,
          linkedUmandId: payload.linkedUmandId || target.linkedUmandId || linkedUmand?.id,
        },
        linkedUmand
      );
      if (!gate.ok) {
        const error = gate.missing.join(' ');
        addToast({ type: 'warning', title: 'Syarat Rilis Belum Lengkap', description: error });
        return { ok: false, error };
      }

      const nowLabel = currentUtcTimestamp();
      const policy = getDocumentWorkflowPolicy(target.category);
      const ccList = payload.ccUnits.length > 0 ? payload.ccUnits : target.ccUnits;
      const copyLabel = 'CC';

      const releaseSummaryParts = ['verifikasi tanda tangan sesuai kategori'];
      if (policy.requiresControlCopy) {
        releaseSummaryParts.push(`pemberian ${copyLabel} resmi`);
      }
      if (policy.requiresSocialization) {
        releaseSummaryParts.push('sosialisasi Portal UMAN');
      }
      const releaseSummaryText = releaseSummaryParts.join(', ');

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;

        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'release',
          timestamp: nowLabel,
          previousStatus: 'Menunggu Verifikasi & Finalisasi QR',
          newStatus: 'Berlaku (Aktif)',
          details: `Admin QR menyelesaikan ${releaseSummaryText}, lalu merilis dokumen ke unit: ${ccList.join(', ')}.`,
        });

        const releaseNotif = makeWorkflowEvent({
          eventType: 'document_released',
          doc,
          actorName: currentUser.name,
          badgeLabel: 'Dokumen Rilis Resmi',
          title: `Dokumen Berhasil Dirilis: ${doc.title}`,
          description: policy.requiresControlCopy
            ? `${doc.docNumber} (${copyLabel}) resmi rilis & berlaku aktif untuk seluruh unit terkait.`
            : `${doc.docNumber} (${policy.displayLabel}) resmi rilis & berlaku aktif untuk seluruh unit terkait.`,
          severity: 'info',
          targetAction: 'document_detail',
          timestamp: nowLabel,
        });

        return {
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  stage: 'evaluation',
                  workflowSubStatus: 'rilis',
                  distributed: true,
                  controlCopyStampCode: undefined,
                  ccUnits: ccList,
                  distributedAt: d.ccAppliedAt || nowLabel,
                  socialized: policy.requiresSocialization ? true : d.socialized,
                  linkedUmandId: policy.requiresSocialization
                    ? payload.linkedUmandId || d.linkedUmandId || linkedUmand?.id
                    : d.linkedUmandId,
                  socializedAt: policy.requiresSocialization
                    ? d.socializedAt || nowLabel
                    : d.socializedAt,
                  socializedBy: policy.requiresSocialization
                    ? d.socializedBy || linkedUmand?.submittedBy || currentUser.name
                    : d.socializedBy,
                  releasedAt: nowLabel,
                  releasedBy: currentUser.name,
                  lastReviewedAt: nowLabel.slice(0, 10),
                  fileName:
                    (policy.requiresControlCopy ? d.postCcPdfFileName : undefined) ||
                    d.signedPdfFileName ||
                    d.pdfFileName ||
                    d.fileName,
                  uploadedPdfBase64:
                    (policy.requiresControlCopy ? d.postCcPdfBase64 : undefined) ||
                    d.signedPdfBase64 ||
                    d.uploadedPdfBase64,
                  history: [
                    ...d.history,
                    {
                      stage: 'evaluation',
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: `Tahap ${releaseSummaryText} selesai. Dokumen resmi RILIS & BERLAKU AKTIF.`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [releaseNotif, ...prev.workflowNotifications].slice(0, 80),
        };
      });

      addToast({
        type: 'success',
        title: 'Dokumen Resmi Rilis & Berlaku Aktif',
        description: `Tahap ${releaseSummaryText} terverifikasi. Dokumen dapat diakses seluruh unit.`,
      });

      return { ok: true };
    },
    [currentUser, state.documents, state.umands, addToast]
  );

  const recordDocumentAccess = useCallback(
    (docId: string, action: 'view' | 'preview' | 'download') => {
      if (!currentUser) return;
      const nowLabel = currentUtcTimestamp();
      setState((prev) => {
        const target = prev.documents.find((d) => d.id === docId);
        if (!target) return prev;

        // Poin 3: Blokir unduhan untuk dokumen unit lain di luar cakupan role (Kanit/Kadept/Kadiv)
        if (action === 'download' && !canDownloadDocument(currentUser, target)) {
          return prev;
        }

        const controlCopyAction: 'view' | 'download' = action === 'download' ? 'download' : 'view';
        const numberLabel = target.docNumber ? `${target.docNumber} ` : '';
        const auditDetails =
          action === 'download'
            ? `Mengunduh berkas dokumen ${numberLabel}(${target.version}) pada ${formatWibDateTime(nowLabel)}.`
            : action === 'preview'
            ? `Membuka pratinjau PDF in-browser untuk ${numberLabel}(${target.signedPdfFileName || target.pdfFileName || target.fileName}).`
            : `Membuka detail dokumen ${numberLabel}pada direktori ${target.unit}.`;

        const auditEntry = makeAuditEntry({
          doc: target,
          actor: currentUser,
          action,
          timestamp: nowLabel,
          details: auditDetails,
        });

        return {
          ...prev,
          documents: prev.documents.map((doc) => {
            if (doc.id !== docId) return doc;
            return {
              ...doc,
              visitorsCount: action === 'download' ? doc.visitorsCount : doc.visitorsCount + 1,
              accessLogs: [
                {
                  id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  userId: currentUser.id,
                  userName: currentUser.name,
                  userUnit: currentUser.unit,
                  action: controlCopyAction,
                  timestamp: nowLabel,
                },
                ...doc.accessLogs,
              ].slice(0, 40),
            };
          }),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        };
      });
    },
    [currentUser]
  );

  const runPeriodicEvaluation = useCallback(
    (docId: string, decision: 'revision' | 'obsolete', reason: string) => {
      if (!currentUser || guardDirekturMutation()) return;
      const nowIso = currentUtcTimestamp();
      const nowLabel = nowIso;
      setState((prev) => {
        const target = prev.documents.find((d) => d.id === docId);
        let auditEntry: DocumentAuditEntry | null = null;

        const nextDocuments = prev.documents.map((doc) => {
          if (doc.id !== docId) return doc;
          const prevLabel = analyzeDocumentHealth(doc).statusLabel;
          const updated = applyEvaluationDecision(doc, decision, currentUser, reason, nowIso);
          auditEntry = makeAuditEntry({
            doc: updated,
            actor: currentUser,
            action: 'status_change',
            timestamp: nowLabel,
            previousStatus: prevLabel,
            newStatus:
              decision === 'revision'
                ? `Revisi ${updated.version} · Draft Unit`
                : 'Obsolete / Arsip',
            details:
              decision === 'revision'
                ? `Revisi / Renewal ke ${updated.version}: ${reason.trim() || 'Pembaruan berkala sesuai regulasi.'}`
                : `Dokumen diarsipkan (Obsolete): ${reason.trim() || 'Tidak lagi berlaku.'}`,
          });
          return updated;
        });

        return {
          ...prev,
          documents: nextDocuments,
          auditLogs: target && auditEntry ? [auditEntry, ...prev.auditLogs].slice(0, 300) : prev.auditLogs,
        };
      });

      addToast({
        type: decision === 'revision' ? 'success' : 'warning',
        title:
          decision === 'revision'
            ? 'Revisi / Renewal Dimulai'
            : 'Dokumen Dipindahkan ke Obsolete / Arsip',
        description:
          decision === 'revision'
            ? 'Versi dokumen dinaikkan dan dikembalikan ke Draft Unit untuk diperbarui KANIT.'
            : 'Dokumen ditandai usang dan tidak berlaku lagi untuk layanan klinis.',
      });
    },
    [currentUser, addToast]
  );

  const markAnnualReviewVerified = useCallback(
    (docId: string, note: string) => {
      if (!currentUser || guardDirekturMutation()) return;
      const nowLabel = currentUtcTimestamp();
      const today = currentWibToday();
      setState((prev) => {
        const target = prev.documents.find((d) => d.id === docId);
        const auditEntry = target
          ? makeAuditEntry({
              doc: target,
              actor: currentUser,
              action: 'status_change',
              timestamp: nowLabel,
              previousStatus: analyzeDocumentHealth(target).statusLabel,
              newStatus: 'Berlaku (Aktif)',
              details: `Verifikasi Review Tahunan selesai: ${note.trim() || 'Masih relevan dengan regulasi berjalan.'}`,
            })
          : null;

        return {
          ...prev,
          documents: prev.documents.map((doc) => {
            if (doc.id !== docId) return doc;
            return {
              ...doc,
              lastReviewedAt: today,
              history: [
                ...doc.history,
                {
                  stage: 'evaluation',
                  actorName: currentUser.name,
                  actorRole: currentUser.title,
                  timestamp: today,
                  note: `Review Tahunan selesai (tanpa perubahan isi): ${note.trim() || 'Masih relevan dengan regulasi berjalan.'}`,
                },
              ],
            };
          }),
          auditLogs: auditEntry ? [auditEntry, ...prev.auditLogs].slice(0, 300) : prev.auditLogs,
        };
      });
      addToast({
        type: 'success',
        title: 'Review Tahunan Tercatat',
        description: 'Jadwal evaluasi berkala berikutnya diperbarui untuk 1 tahun ke depan.',
      });
    },
    [currentUser, addToast]
  );

  const persistUmandEvidenceMap = (
    umandId: string,
    payloads: UmandEvidenceUploadMap | undefined,
    existingFiles: Partial<Record<UmandEvidenceCategory, UmandPdfAttachment[]>> | undefined,
    nowLabel: string,
    actorName: string
  ): Partial<Record<UmandEvidenceCategory, UmandPdfAttachment[]>> | undefined => {
    if (!payloads) return existingFiles;
    const next: Partial<Record<UmandEvidenceCategory, UmandPdfAttachment[]>> = {
      ...(existingFiles ?? {}),
    };
    const categories: UmandEvidenceCategory[] = [
      'undangan',
      'materi',
      'daftar_hadir',
      'notulen',
      'dokumentasi',
    ];
    for (const cat of categories) {
      const incoming = payloads[cat];
      if (!incoming) continue;
      const savedList: UmandPdfAttachment[] = [];
      for (const item of incoming) {
        const cleanName = item.fileName.trim();
        if (!cleanName || !isValidNotulenPdfFileName(cleanName)) continue;
        const fileId = item.id || `f-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const vaultKey = item.vaultKey || buildUmandEvidenceVaultKey(umandId, cat, fileId);
        if (item.dataUrl) {
          void putVaultFile({
            key: vaultKey,
            fileName: cleanName,
            mimeType: 'application/pdf',
            dataUrl: item.dataUrl.startsWith('data:')
              ? item.dataUrl
              : `data:application/pdf;base64,${item.dataUrl}`,
            updatedAt: nowLabel,
          });
        }
        savedList.push({
          id: fileId,
          fileName: cleanName,
          vaultKey,
          uploadedAt: nowLabel,
          uploadedBy: actorName,
          sizeBytes: item.sizeBytes,
        });
      }
      next[cat] = savedList;
    }
    return next;
  };

  const createUmand: AppStoreValue['createUmand'] = useCallback(
    (input) => {
      const today = currentWibToday();
      const nowLabel = currentUtcTimestamp();
      if (guardDirekturMutation()) {
        const { notulenPdfDataUrl: _n, paketPdfDataUrl: _p, evidencePayloads: _e, ...restOnly } = input;
        return {
          ...restOnly,
          id: 'umd-blocked-readonly',
          submittedBy: currentUser?.name ?? 'Direktur',
          createdAt: today,
        };
      }
      const linkedDoc = input.relatedDocId
        ? state.documents.find((d) => d.id === input.relatedDocId)
        : undefined;

      const { notulenPdfDataUrl, paketPdfDataUrl, evidencePayloads, ...restInput } = input;
      const newId = `umd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const actorName = currentUser?.name ?? 'User Unit';
      const isPaketMode = restInput.inputMode === 'upload';

      const evidenceFiles = isPaketMode
        ? undefined
        : persistUmandEvidenceMap(newId, evidencePayloads, restInput.evidenceFiles, nowLabel, actorName);

      let paketPdfVaultKey = restInput.paketPdfVaultKey;
      const cleanBundleName = restInput.uploadedBundleFile?.trim() || undefined;
      if (isPaketMode && cleanBundleName && paketPdfDataUrl && isValidNotulenPdfFileName(cleanBundleName)) {
        paketPdfVaultKey = buildUmandPaketVaultKey(newId);
        void putVaultFile({
          key: paketPdfVaultKey,
          fileName: cleanBundleName,
          mimeType: 'application/pdf',
          dataUrl: paketPdfDataUrl.startsWith('data:')
            ? paketPdfDataUrl
            : `data:application/pdf;base64,${paketPdfDataUrl}`,
          updatedAt: nowLabel,
        });
      }

      const firstNotulenFromEvidence = evidenceFiles?.notulen?.[0];
      const cleanNotulenName = isPaketMode
        ? undefined
        : firstNotulenFromEvidence?.fileName || restInput.notulenPdfFileName?.trim() || undefined;
      let notulenVaultKey: string | undefined = isPaketMode
        ? undefined
        : firstNotulenFromEvidence?.vaultKey;

      if (!isPaketMode && !notulenVaultKey && cleanNotulenName && notulenPdfDataUrl && isValidNotulenPdfFileName(cleanNotulenName)) {
        notulenVaultKey = buildUmandNotulenVaultKey(newId);
        void putVaultFile({
          key: notulenVaultKey,
          fileName: cleanNotulenName,
          mimeType: 'application/pdf',
          dataUrl: notulenPdfDataUrl.startsWith('data:')
            ? notulenPdfDataUrl
            : `data:application/pdf;base64,${notulenPdfDataUrl}`,
          updatedAt: nowLabel,
        });
      }

      const undanganNames = evidenceFiles?.undangan?.map((f) => f.fileName).join(', ');
      const materiNames = evidenceFiles?.materi?.map((f) => f.fileName).join(', ');
      const absensiNames = evidenceFiles?.daftar_hadir?.map((f) => f.fileName).join(', ');
      const dokumentasiNames = evidenceFiles?.dokumentasi?.map((f) => f.fileName).join(', ');

      const record: UmandRecord = {
        ...restInput,
        undanganFile: isPaketMode
          ? cleanBundleName || restInput.undanganFile
          : undanganNames || restInput.undanganFile,
        materiFile: isPaketMode
          ? cleanBundleName || restInput.materiFile
          : materiNames || restInput.materiFile,
        absensiFile: isPaketMode
          ? cleanBundleName || restInput.absensiFile
          : absensiNames || restInput.absensiFile,
        notulenSummary: isPaketMode
          ? `Paket UMAN Lengkap (PDF): ${cleanBundleName || '-'}`
          : restInput.notulenSummary?.trim() ||
            (cleanNotulenName ? `Formulir Notulen (PDF): ${cleanNotulenName}` : ''),
        notulenPdfFileName: cleanNotulenName,
        notulenPdfVaultKey: notulenVaultKey,
        uploadedBundleFile: isPaketMode ? cleanBundleName : undefined,
        paketPdfVaultKey,
        evidenceFiles,
        sourceModule: restInput.sourceModule ?? 'portal_uman',
        dokumentasiFile: isPaketMode ? '' : dokumentasiNames || restInput.dokumentasiFile?.trim() || '',
        relatedDocNumber: restInput.relatedDocNumber ?? linkedDoc?.docNumber,
        relatedDocTitle: restInput.relatedDocTitle ?? linkedDoc?.title,
        relatedDocCategory: restInput.relatedDocCategory ?? linkedDoc?.category,
        relatedDocVersion: restInput.relatedDocVersion ?? linkedDoc?.version,
        relatedDocDate: restInput.relatedDocDate ?? linkedDoc?.effectiveDate,
        inputMode: restInput.inputMode ?? 'input',
        picEmail: restInput.picEmail ?? currentUser?.email,
        ccStatusSnapshot:
          restInput.ccStatusSnapshot ??
          (linkedDoc?.ccCompleted ? 'CC Selesai' : 'Belum CC'),
        socializationStatusSnapshot: 'Tercatat di Portal UMAN',
        id: newId,
        submittedBy: actorName,
        createdAt: today,
      };
      setState((prev) => ({
        ...prev,
        umands: [record, ...prev.umands],
        documents: linkedDoc
          ? prev.documents.map((d) =>
              d.id === linkedDoc.id
                ? {
                    ...d,
                    linkedUmandId: record.id,
                    socialized: true,
                    socializedAt: nowLabel,
                    socializedBy: record.submittedBy,
                  }
                : d
            )
          : prev.documents,
      }));
      addToast({
        type: 'success',
        title: 'Portal UMAN Berhasil Disimpan',
        description: `${record.eventTitle} (${record.unit}) tercatat di Portal UMAN.`,
      });
      return record;
    },
    [currentUser, state.documents, addToast]
  );

  const saveDocumentUmand: AppStoreValue['saveDocumentUmand'] = useCallback(
    (docId, input) => {
      if (!currentUser) {
        return { ok: false, error: 'Sesi pengguna tidak aktif.' };
      }
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) {
        return { ok: false, error: 'Dokumen sumber tidak ditemukan.' };
      }
      const isAllowed =
        currentUser.role === 'admin_qr' || canInputForUnit(currentUser, target.unit);
      if (!isAllowed) {
        const error =
          'Hanya Admin QR, Approver (KADEPT/KADIV) pembina unit, atau KANIT unit pemilik dokumen yang dapat menginput / mengunggah UMAN untuk dokumen ini.';
        addToast({ type: 'warning', title: 'Akses Ditolak', description: error });
        return { ok: false, error };
      }

      if (!input.eventTitle.trim()) {
        return { ok: false, error: 'Judul kegiatan UMAN wajib diisi.' };
      }

      const isPaketMode = input.mode === 'upload';
      if (isPaketMode) {
        const bundleName = input.uploadedBundleFile?.trim() || '';
        if (!bundleName || !isValidNotulenPdfFileName(bundleName)) {
          return {
            ok: false,
            error: 'Unggah 1 file Paket UMAN lengkap dalam format PDF (.pdf).',
          };
        }
      } else {
        const ev = input.evidencePayloads;
        const hasUndangan = Boolean(ev?.undangan?.length || input.undanganFile.trim());
        const hasMateri = Boolean(ev?.materi?.length || input.materiFile.trim());
        const hasAbsensi = Boolean(ev?.daftar_hadir?.length || input.absensiFile.trim());
        const hasNotulen = Boolean(
          ev?.notulen?.length || input.notulenPdfFileName?.trim() || input.notulenSummary?.trim()
        );
        if (!hasUndangan || !hasMateri || !hasAbsensi || !hasNotulen) {
          return {
            ok: false,
            error:
              'Bukti kegiatan wajib UMAN (Undangan PDF, Materi PDF, Daftar Hadir/Absensi PDF, dan Notulen PDF) harus diunggah.',
          };
        }
      }

      // Duplicate / double-submit protection
      const existingActive = state.umands.find(
        (u) => u.relatedDocId === docId && !u.cancelledAt
      );
      if (
        existingActive &&
        existingActive.eventTitle.trim().toLowerCase() === input.eventTitle.trim().toLowerCase() &&
        existingActive.eventDate === input.eventDate
      ) {
        addToast({
          type: 'info',
          title: 'UMAN Sudah Tercatat (Anti-Duplikasi)',
          description: `Bukti UMAN "${existingActive.eventTitle}" sudah terhubung pada dokumen ${target.docNumber}.`,
        });
        return { ok: true, record: existingActive, deduplicated: true };
      }

      const today = currentWibToday();
      const nowLabel = currentUtcTimestamp();
      const bundleName = input.uploadedBundleFile?.trim() || '';
      const newId = `umd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

      const evidenceFiles = isPaketMode
        ? undefined
        : persistUmandEvidenceMap(newId, input.evidencePayloads, undefined, nowLabel, currentUser.name);

      let paketPdfVaultKey: string | undefined;
      if (isPaketMode && bundleName && input.paketPdfDataUrl) {
        paketPdfVaultKey = buildUmandPaketVaultKey(newId);
        void putVaultFile({
          key: paketPdfVaultKey,
          fileName: bundleName,
          mimeType: 'application/pdf',
          dataUrl: input.paketPdfDataUrl.startsWith('data:')
            ? input.paketPdfDataUrl
            : `data:application/pdf;base64,${input.paketPdfDataUrl}`,
          updatedAt: nowLabel,
        });
      }

      const firstNotulen = evidenceFiles?.notulen?.[0];
      const cleanNotulenName = isPaketMode
        ? ''
        : firstNotulen?.fileName || input.notulenPdfFileName?.trim() || '';
      let notulenVaultKey: string | undefined = isPaketMode ? undefined : firstNotulen?.vaultKey;
      if (!isPaketMode && !notulenVaultKey && cleanNotulenName && input.notulenPdfDataUrl) {
        notulenVaultKey = buildUmandNotulenVaultKey(newId);
        void putVaultFile({
          key: notulenVaultKey,
          fileName: cleanNotulenName,
          mimeType: 'application/pdf',
          dataUrl: input.notulenPdfDataUrl.startsWith('data:')
            ? input.notulenPdfDataUrl
            : `data:application/pdf;base64,${input.notulenPdfDataUrl}`,
          updatedAt: nowLabel,
        });
      }

      const undanganNames = evidenceFiles?.undangan?.map((f) => f.fileName).join(', ');
      const materiNames = evidenceFiles?.materi?.map((f) => f.fileName).join(', ');
      const absensiNames = evidenceFiles?.daftar_hadir?.map((f) => f.fileName).join(', ');
      const dokumentasiNames = evidenceFiles?.dokumentasi?.map((f) => f.fileName).join(', ');

      const record: UmandRecord = {
        id: newId,
        eventTitle: input.eventTitle.trim(),
        unit: target.unit,
        eventDate: input.eventDate || today,
        location: input.location.trim() || 'Mayapada Hospital Kuningan',
        relatedDocId: target.id,
        relatedDocNumber: target.docNumber,
        relatedDocTitle: target.title,
        relatedDocCategory: target.category,
        relatedDocVersion: target.version,
        relatedDocDate: target.effectiveDate,
        inputMode: input.mode,
        sourceModule: 'document_release',
        uploadedBundleFile: isPaketMode ? bundleName || undefined : undefined,
        paketPdfVaultKey,
        evidenceFiles,
        picEmail: currentUser.email,
        ccStatusSnapshot: target.ccCompleted ? 'CC Selesai' : 'Menunggu CC',
        socializationStatusSnapshot: 'Tercatat di Portal UMAN',
        undanganFile: isPaketMode
          ? bundleName
          : undanganNames || input.undanganFile.trim() || `Undangan_${target.docNumber}.pdf`,
        materiFile: isPaketMode
          ? bundleName
          : materiNames || input.materiFile.trim() || `Materi_${target.docNumber}.pdf`,
        absensiFile: isPaketMode
          ? bundleName
          : absensiNames || input.absensiFile.trim() || `Absensi_${target.docNumber}.pdf`,
        notulenSummary: isPaketMode
          ? `Paket UMAN Lengkap (PDF): ${bundleName}`
          : input.notulenSummary?.trim() ||
            (cleanNotulenName ? `Formulir Notulen (PDF): ${cleanNotulenName}` : ''),
        notulenPdfFileName: cleanNotulenName || undefined,
        notulenPdfVaultKey: notulenVaultKey,
        dokumentasiFile: isPaketMode ? '' : dokumentasiNames || input.dokumentasiFile?.trim() || '',
        participantCount: Math.max(1, Number(input.participantCount) || 1),
        submittedBy: currentUser.name,
        createdAt: today,
      };

      setState((prev) => {
        const doc = prev.documents.find((d) => d.id === docId);
        if (!doc) return prev;

        const auditEntry = makeAuditEntry({
          doc,
          actor: currentUser,
          action: 'status_change',
          timestamp: nowLabel,
          previousStatus: doc.linkedUmandId ? 'UMAN Sebelumnya' : 'Belum UMAN',
          newStatus: 'UMAN Tercatat di Portal UMAN',
          details: `${
            input.mode === 'upload' ? 'Upload Paket UMAN' : 'Upload Bukti UMAN Individual (PDF)'
          } "${record.eventTitle}" (${record.eventDate}) tercatat otomatis ke Portal UMAN dan terhubung ke dokumen ${doc.docNumber}.`,
        });

        const umanNotif = makeWorkflowEvent({
          eventType: 'uman_recorded',
          doc,
          actorName: currentUser.name,
          badgeLabel: 'UMAN Tercatat',
          title: `UMAN Tercatat di Portal UMAN: ${doc.title}`,
          description: `Bukti sosialisasi "${record.eventTitle}" otomatis tersimpan di Project → Portal UMAN dan terhubung ke ${doc.docNumber}.`,
          severity: 'info',
          targetAction: 'approval_queue',
          timestamp: nowLabel,
        });

        return {
          ...prev,
          umands: [record, ...prev.umands],
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  linkedUmandId: record.id,
                  socialized: true,
                  socializedAt: nowLabel,
                  socializedBy: currentUser.name,
                  history: [
                    ...d.history,
                    {
                      stage: d.stage,
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: `${
                        input.mode === 'upload' ? 'Upload Paket UMAN' : 'Upload Bukti UMAN (PDF)'
                      } ("${record.eventTitle}") tersimpan otomatis di Portal UMAN dan terhubung dengan dokumen.`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [umanNotif, ...prev.workflowNotifications].slice(0, 80),
        };
      });

      addToast({
        type: 'success',
        title: 'UMAN Tercatat & Terhubung Otomatis',
        description: `"${record.eventTitle}" langsung tampil di Project → Portal UMAN tanpa input ulang.`,
      });
      return { ok: true, record };
    },
    [currentUser, state.documents, state.umands, addToast]
  );

  const updateUmandRecord: AppStoreValue['updateUmandRecord'] = useCallback(
    (umandId, patch) => {
      if (!currentUser) return { ok: false, error: 'Sesi pengguna tidak aktif.' };
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      const existing = state.umands.find((u) => u.id === umandId);
      if (!existing) return { ok: false, error: 'Data UMAN tidak ditemukan.' };

      const isAllowed =
        currentUser.role === 'admin_qr' || canInputForUnit(currentUser, existing.unit);
      if (!isAllowed) {
        return { ok: false, error: 'Anda tidak berwenang mengubah data UMAN unit ini.' };
      }

      const {
        notulenPdfDataUrl,
        removeNotulenPdf,
        paketPdfDataUrl,
        removePaketPdf,
        evidencePayloads,
        ...cleanPatch
      } = patch;
      if (cleanPatch.notulenPdfFileName && !isValidNotulenPdfFileName(cleanPatch.notulenPdfFileName)) {
        return { ok: false, error: 'Formulir Notulen wajib berformat PDF (.pdf).' };
      }
      if (cleanPatch.uploadedBundleFile && !isValidNotulenPdfFileName(cleanPatch.uploadedBundleFile)) {
        return { ok: false, error: 'File Paket UMAN wajib berformat PDF (.pdf).' };
      }

      const nowLabel = currentUtcTimestamp();
      const nextEvidenceFiles = evidencePayloads
        ? persistUmandEvidenceMap(
            umandId,
            evidencePayloads,
            cleanPatch.evidenceFiles ?? existing.evidenceFiles,
            nowLabel,
            currentUser.name
          )
        : cleanPatch.evidenceFiles ?? existing.evidenceFiles;

      let nextPaketVaultKey = existing.paketPdfVaultKey;
      let nextBundleName =
        cleanPatch.uploadedBundleFile !== undefined
          ? cleanPatch.uploadedBundleFile
          : existing.uploadedBundleFile;
      if (removePaketPdf) {
        if (existing.paketPdfVaultKey) {
          void deleteVaultFile(existing.paketPdfVaultKey);
        }
        nextPaketVaultKey = undefined;
        nextBundleName = undefined;
      } else if (nextBundleName && paketPdfDataUrl) {
        nextPaketVaultKey = buildUmandPaketVaultKey(umandId);
        void putVaultFile({
          key: nextPaketVaultKey,
          fileName: nextBundleName,
          mimeType: 'application/pdf',
          dataUrl: paketPdfDataUrl.startsWith('data:')
            ? paketPdfDataUrl
            : `data:application/pdf;base64,${paketPdfDataUrl}`,
          updatedAt: nowLabel,
        });
      }

      const firstNotulen = nextEvidenceFiles?.notulen?.[0];
      let nextVaultKey = firstNotulen?.vaultKey ?? existing.notulenPdfVaultKey;
      let nextPdfName =
        firstNotulen?.fileName ??
        (cleanPatch.notulenPdfFileName !== undefined
          ? cleanPatch.notulenPdfFileName
          : existing.notulenPdfFileName);

      if (removeNotulenPdf) {
        if (existing.notulenPdfVaultKey) {
          void deleteVaultFile(existing.notulenPdfVaultKey);
        }
        nextVaultKey = undefined;
        nextPdfName = undefined;
      } else if (nextPdfName && notulenPdfDataUrl) {
        nextVaultKey = buildUmandNotulenVaultKey(umandId);
        void putVaultFile({
          key: nextVaultKey,
          fileName: nextPdfName,
          mimeType: 'application/pdf',
          dataUrl: notulenPdfDataUrl.startsWith('data:')
            ? notulenPdfDataUrl
            : `data:application/pdf;base64,${notulenPdfDataUrl}`,
          updatedAt: nowLabel,
        });
      }

      setState((prev) => {
        const linkedDoc = existing.relatedDocId
          ? prev.documents.find((d) => d.id === existing.relatedDocId)
          : undefined;
        const auditEntry = linkedDoc
          ? makeAuditEntry({
              doc: linkedDoc,
              actor: currentUser,
              action: 'edit',
              timestamp: nowLabel,
              details: `Perubahan data Portal UMAN (${existing.id}): judul "${cleanPatch.eventTitle ?? existing.eventTitle}", tanggal ${cleanPatch.eventDate ?? existing.eventDate}.`,
            })
          : null;

        const undanganNames = nextEvidenceFiles?.undangan?.map((f) => f.fileName).join(', ');
        const materiNames = nextEvidenceFiles?.materi?.map((f) => f.fileName).join(', ');
        const absensiNames = nextEvidenceFiles?.daftar_hadir?.map((f) => f.fileName).join(', ');
        const dokumentasiNames = nextEvidenceFiles?.dokumentasi?.map((f) => f.fileName).join(', ');

        return {
          ...prev,
          umands: prev.umands.map((u) =>
            u.id === umandId
              ? {
                  ...u,
                  ...cleanPatch,
                  evidenceFiles: nextEvidenceFiles,
                  uploadedBundleFile: nextBundleName,
                  paketPdfVaultKey: nextPaketVaultKey,
                  undanganFile: undanganNames || cleanPatch.undanganFile || u.undanganFile,
                  materiFile: materiNames || cleanPatch.materiFile || u.materiFile,
                  absensiFile: absensiNames || cleanPatch.absensiFile || u.absensiFile,
                  dokumentasiFile:
                    dokumentasiNames !== undefined
                      ? dokumentasiNames
                      : cleanPatch.dokumentasiFile ?? u.dokumentasiFile,
                  notulenPdfFileName: nextPdfName,
                  notulenPdfVaultKey: nextVaultKey,
                  notulenSummary: removeNotulenPdf
                    ? ''
                    : nextPdfName
                    ? `Formulir Notulen (PDF): ${nextPdfName}`
                    : cleanPatch.notulenSummary ?? u.notulenSummary,
                  updatedAt: nowLabel,
                }
              : u
          ),
          auditLogs: auditEntry ? [auditEntry, ...prev.auditLogs].slice(0, 300) : prev.auditLogs,
        };
      });

      addToast({
        type: 'success',
        title: 'Data Portal UMAN Diperbarui',
        description: 'Perubahan UMAN tersimpan dan tercatat pada Audit Trail.',
      });
      return { ok: true };
    },
    [currentUser, state.umands, addToast]
  );

  const cancelDocumentUmand: AppStoreValue['cancelDocumentUmand'] = useCallback(
    (docId, umandId, reason) => {
      if (!currentUser) return { ok: false, error: 'Sesi pengguna tidak aktif.' };
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      const targetDoc = state.documents.find((d) => d.id === docId);
      const targetUmand = state.umands.find((u) => u.id === umandId);
      if (!targetDoc || !targetUmand) {
        return { ok: false, error: 'Dokumen atau data UMAN tidak ditemukan.' };
      }
      const isAllowed =
        currentUser.role === 'admin_qr' || canInputForUnit(currentUser, targetDoc.unit);
      if (!isAllowed) {
        return { ok: false, error: 'Anda tidak berwenang membatalkan tautan UMAN dokumen ini.' };
      }

      const nowLabel = currentUtcTimestamp();
      const cleanReason = reason.trim() || 'Pembatalan / perbaikan data sosialisasi UMAN.';

      setState((prev) => {
        const auditEntry = makeAuditEntry({
          doc: targetDoc,
          actor: currentUser,
          action: 'status_change',
          timestamp: nowLabel,
          previousStatus: 'UMAN Tercatat',
          newStatus: 'UMAN Dibatalkan (Perlu Input Ulang)',
          details: `Tautan UMAN "${targetUmand.eventTitle}" dibatalkan oleh ${currentUser.name}. Alasan: ${cleanReason}`,
        });

        return {
          ...prev,
          umands: prev.umands.map((u) =>
            u.id === umandId
              ? {
                  ...u,
                  cancelledAt: nowLabel,
                  cancelReason: cleanReason,
                  socializationStatusSnapshot: 'Dibatalkan',
                }
              : u
          ),
          documents: prev.documents.map((d) =>
            d.id === docId
              ? {
                  ...d,
                  linkedUmandId: undefined,
                  socialized: false,
                  socializedAt: undefined,
                  socializedBy: undefined,
                  history: [
                    ...d.history,
                    {
                      stage: d.stage,
                      actorName: currentUser.name,
                      actorRole: currentUser.title,
                      timestamp: nowLabel,
                      note: `Tautan UMAN "${targetUmand.eventTitle}" dibatalkan. Alasan: ${cleanReason}`,
                    },
                  ],
                }
              : d
          ),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        };
      });

      addToast({
        type: 'warning',
        title: 'Tautan UMAN Dibatalkan',
        description: 'Pembatalan tercatat pada Audit Trail. Silakan input/upload UMAN pengganti.',
      });
      return { ok: true };
    },
    [currentUser, state.documents, state.umands, addToast]
  );

  const linkAccreditationDocument = useCallback(
    (accId: string, docId: string | undefined, notes?: string) => {
      if (guardDirekturMutation()) return;
      setState((prev) => ({
        ...prev,
        accreditation: prev.accreditation.map((item) =>
          item.id === accId ? { ...item, linkedDocId: docId || undefined, notes: notes ?? item.notes } : item
        ),
      }));
      addToast({
        type: 'success',
        title: 'Checklist Akreditasi Diperbarui',
        description: docId
          ? 'Dokumen resmi telah ditautkan ke standar akreditasi.'
          : 'Tautan dokumen dilepas dari standar akreditasi.',
      });
    },
    [addToast]
  );

  const createTraining = useCallback(
    (input: Omit<QrTraining, 'id'>) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        addToast({
          type: 'warning',
          title: 'Khusus Admin QR',
          description: 'Hanya Admin QR yang dapat menambahkan jadwal training.',
        });
        return;
      }
      const training: QrTraining = {
        ...input,
        id: `trn-${Date.now()}`,
      };
      setState((prev) => ({
        ...prev,
        trainings: [training, ...prev.trainings],
      }));
      addToast({
        type: 'success',
        title: 'Jadwal Training QR Ditambahkan',
        description: `${training.title} (${training.date})`,
      });
    },
    [currentUser, addToast]
  );

  const updateTraining = useCallback(
    (trainingId: string, patch: Partial<Omit<QrTraining, 'id'>>) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        addToast({ type: 'warning', title: 'Khusus Admin QR', description: 'Hanya Admin QR yang dapat mengubah jadwal training.' });
        return;
      }
      setState((prev) => ({
        ...prev,
        trainings: prev.trainings.map((t) => (t.id === trainingId ? { ...t, ...patch } : t)),
      }));
      addToast({
        type: 'success',
        title: 'Jadwal Training Diperbarui',
        description: 'Perubahan materi atau jadwal training telah disimpan.',
      });
    },
    [currentUser, addToast]
  );

  const toggleTrainingStatus = useCallback(
    (trainingId: string) => {
      if (!currentUser || currentUser.role !== 'admin_qr') return;
      setState((prev) => ({
        ...prev,
        trainings: prev.trainings.map((t) =>
          t.id === trainingId
            ? { ...t, status: t.status === 'Selesai' ? 'Terjadwal' : 'Selesai' }
            : t
        ),
      }));
      addToast({
        type: 'info',
        title: 'Status Training Diperbarui',
        description: 'Status pelaksanaan training telah diperbarui.',
      });
    },
    [currentUser, addToast]
  );

  const deleteTraining = useCallback(
    (trainingId: string) => {
      if (!currentUser || currentUser.role !== 'admin_qr') return;
      setState((prev) => ({
        ...prev,
        trainings: prev.trainings.filter((t) => t.id !== trainingId),
      }));
      addToast({
        type: 'info',
        title: 'Jadwal Training Dihapus',
        description: 'Data jadwal training telah dihapus dari daftar.',
      });
    },
    [currentUser, addToast]
  );

  const downloadUncontrolledCopyPdf: AppStoreValue['downloadUncontrolledCopyPdf'] = useCallback(
    async (docId) => {
      if (!currentUser || !canManageCopyStamps(currentUser)) {
        const error = 'Hanya Admin Departemen QR yang berwenang memberikan dan mengunduh Uncontrolled Copy (UNCC).';
        addToast({ type: 'warning', title: 'Khusus Admin QR', description: error });
        return { ok: false, error };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      if (!canDownloadDocument(currentUser, target)) {
        const error = VIEW_ONLY_OTHER_UNIT_LABEL;
        addToast({ type: 'warning', title: error, description: 'Dokumen di luar cakupan unduh Anda.' });
        return { ok: false, error };
      }
      if (!getDocumentWorkflowPolicy(target.category).requiresControlCopy) {
        const error = `Uncontrolled Copy (UNCC) hanya berlaku untuk kategori SPO dan Kebijakan, tidak untuk ${target.category}.`;
        addToast({ type: 'warning', title: 'Tidak Berlaku untuk Kategori Ini', description: error });
        return { ok: false, error };
      }
      const ucAsset = officialUcAsset ?? (await loadOfficialUcAsset());
      if (!ucAsset) {
        return { ok: false, error: 'Aset resmi UNCONTROLLED COPY belum tersedia.' };
      }

      try {
        let sourcePdf =
          (await getVaultFile(buildDocFileVaultKey(docId, 'pre_cc_pdf')))?.dataUrl ||
          (await getVaultFile(buildDocFileVaultKey(docId, 'signed_pdf')))?.dataUrl ||
          target.signedPdfBase64 ||
          (await getVaultFile(buildDocFileVaultKey(docId, 'draft_pdf')))?.dataUrl ||
          target.pdfFileBase64 ||
          target.uploadedPdfBase64;

        if (!sourcePdf && target.spoData) {
          sourcePdf = await generateSpoPdfDataUri(target.spoData);
        } else if (!sourcePdf && target.kebijakanData) {
          sourcePdf = await generateKebijakanPdfDataUri(target.kebijakanData);
        }
        if (!sourcePdf) {
          const error = 'Belum ada file PDF asli yang diunggah untuk dokumen ini.';
          addToast({ type: 'warning', title: 'File PDF Belum Diunggah', description: error });
          return { ok: false, error };
        }

        const rawBytes = base64ToUint8Array(sourcePdf);
        const stampedBytes = await applyUcStampToPdfBytes(rawBytes, ucAsset);
        const dataUrl = `data:application/pdf;base64,${uint8ArrayToBase64(stampedBytes)}`;
        const baseName = buildTitleSyncedFileName(target.title, undefined, '.pdf').replace(/\.pdf$/i, '');
        const ucFileName = `${baseName}_UNCONTROLLED_COPY.pdf`;
        triggerFileDownloadFromDataUrl(dataUrl, ucFileName);

        if (currentUser) {
          const nowLabel = currentUtcTimestamp();
          const auditEntry = makeAuditEntry({
            doc: target,
            actor: currentUser,
            action: 'download',
            timestamp: nowLabel,
            details: `Mengunduh salinan PDF berstempel resmi UNCONTROLLED COPY (${ucFileName}).`,
          });
          setState((prev) => ({
            ...prev,
            auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          }));
        }

        addToast({
          type: 'info',
          title: 'UNCONTROLLED COPY Diunduh',
          description: `${ucFileName} — salinan referensi tidak terkendali.`,
        });
        return { ok: true };
      } catch {
        const error = 'Gagal menghasilkan berkas PDF berstempel UNCONTROLLED COPY.';
        addToast({ type: 'error', title: 'Gagal Mengunduh UC', description: error });
        return { ok: false, error };
      }
    },
    [state.documents, officialUcAsset, currentUser, addToast]
  );

  const createUserAccount: AppStoreValue['createUserAccount'] = useCallback(
    async (input) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin Departemen QR yang berwenang membuat akun pengguna.' };
      }
      const normalized = input.email.trim().toLowerCase();
      if (!normalized || !normalized.includes('@')) {
        return { ok: false, error: 'Format email karyawan tidak valid.' };
      }
      if (!input.password || input.password.trim().length < 6) {
        return { ok: false, error: 'Kata sandi minimal 6 karakter.' };
      }

      // Primary Firebase Firestore cloud write when Admin QR is authenticated via Firebase
      if (auth.currentUser && firebaseAdminRef.current) {
        if (state.users.some((u) => u.email.toLowerCase() === normalized)) {
          return { ok: false, error: 'Email karyawan sudah terdaftar pada sistem.' };
        }
        const createdUser: UserAccount = {
          id: sanitizeFirestoreId(`usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
          name: input.name.trim(),
          email: normalized,
          password: '',
          role: input.role,
          positionLevel: input.positionLevel,
          title: input.title.trim(),
          unit: input.unit,
          managedUnits:
            Array.isArray(input.managedUnits) && input.managedUnits.length > 0
              ? input.managedUnits
              : input.role === 'kadep' || input.role === 'kadiv'
              ? [input.unit]
              : undefined,
          active: true,
          createdAt: currentWibToday(),
        };
        try {
          await saveFirestoreAccount(createdUser);
          setAccountStorageStatus({
            mode: 'firebase',
            cloudSynced: true,
            label: 'Sinkronisasi Cloud Aktif (Firebase Firestore)',
            detail: 'Semua akun tersimpan terpusat di Firebase Firestore dan langsung sinkron di seluruh PC & Vercel.',
          });
          const nowLabel = currentUtcTimestamp();
          const accAudit = makeAccountAuditEntry({
            actor: currentUser,
            action: 'create',
            actionLabel: 'Tambah Akun',
            targetAccount: createdUser,
            previousStatus: '-',
            newStatus: `${getRoleDisplayLabel(createdUser.role)} (Aktif)`,
            timestamp: nowLabel,
            details: `${currentUser.name} menambahkan akun permanen baru: ${createdUser.name} (${createdUser.email}, ${getRoleDisplayLabel(createdUser.role)}, Unit ${createdUser.unit}) pada ${formatWibDateTime(nowLabel)}.`,
          });
          setState((prev) => ({
            ...prev,
            users: [createdUser, ...prev.users.filter((u) => u.email.toLowerCase() !== normalized)],
            auditLogs: [accAudit, ...prev.auditLogs].slice(0, 300),
          }));
          // Best-effort mirror to backend API if also logged into server session
          if (authTokenRef.current) {
            void fetch('/api/accounts', {
              method: 'POST',
              credentials: 'include',
              headers: buildAuthHeaders(true),
              body: JSON.stringify({
                ...createdUser,
                password: input.password.trim(),
              }),
            }).catch(() => {});
          }
          addToast({
            type: 'success',
            title: 'Akun Karyawan Tersimpan di Firebase',
            description: `${createdUser.name} (${createdUser.title}) sudah tersinkron di cloud dan siap login dari PC mana pun.`,
          });
          return { ok: true };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal menyimpan akun ke Firebase Firestore.';
          return { ok: false, error: msg };
        }
      }

      try {
        const res = await fetch('/api/accounts', {
          method: 'POST',
          credentials: 'include',
          headers: buildAuthHeaders(true),
          body: JSON.stringify({
            name: input.name.trim(),
            email: normalized,
            password: input.password.trim(),
            role: input.role,
            positionLevel: input.positionLevel,
            title: input.title.trim(),
            unit: input.unit,
            managedUnits: input.managedUnits,
            createdAt: currentWibToday(),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          user?: UserAccount;
          accounts?: UserAccount[];
          storage?: AppStoreValue['accountStorageStatus'];
          error?: string;
        } | null;

        if (data?.storage) {
          setAccountStorageStatus(data.storage);
        }

        if (!res.ok || !data?.ok || !data.user) {
          const errMsg =
            res.status === 401
              ? 'Sesi keamanan Admin QR telah berakhir. Silakan keluar dan masuk kembali sebagai Admin QR.'
              : data?.error || 'Gagal menyimpan akun baru ke server.';
          if (res.status === 401) {
            addToast({ type: 'warning', title: 'Perlu Login Ulang Admin QR', description: errMsg });
          }
          return { ok: false, error: errMsg };
        }

        const createdUser = data.user;
        const serverAccounts = Array.isArray(data.accounts) ? data.accounts : null;
        const nowLabel = currentUtcTimestamp();
        const accAudit = makeAccountAuditEntry({
          actor: currentUser,
          action: 'create',
          actionLabel: 'Tambah Akun',
          targetAccount: createdUser,
          previousStatus: '-',
          newStatus: `${getRoleDisplayLabel(createdUser.role)} (Aktif)`,
          timestamp: nowLabel,
          details: `${currentUser.name} menambahkan akun permanen baru: ${createdUser.name} (${createdUser.email}, ${getRoleDisplayLabel(createdUser.role)}, Unit ${createdUser.unit}) pada ${formatWibDateTime(nowLabel)}.`,
        });
        setState((prev) => ({
          ...prev,
          users: serverAccounts ?? [createdUser, ...prev.users],
          auditLogs: [accAudit, ...prev.auditLogs].slice(0, 300),
        }));
        addToast({
          type: 'success',
          title: 'Akun Karyawan Dibuat',
          description: `${createdUser.name} (${createdUser.title}) tersimpan di server dan siap langsung login dari perangkat mana pun.`,
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal menghubungi server untuk membuat akun karyawan.' };
      }
    },
    [currentUser, state.users, addToast, buildAuthHeaders]
  );

  const updateUserAccount: AppStoreValue['updateUserAccount'] = useCallback(
    async (userId, patch) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang mengubah data akun.' };
      }
      const normalizedEmail = patch.email.trim().toLowerCase();
      if (!normalizedEmail || !normalizedEmail.includes('@')) {
        return { ok: false, error: 'Format email tidak valid.' };
      }
      if (userId === currentUser.id && patch.role !== 'admin_qr') {
        return { ok: false, error: 'Anda tidak dapat menurunkan peran Admin QR pada akun Anda sendiri.' };
      }

      if (auth.currentUser && firebaseAdminRef.current) {
        const target = state.users.find((u) => u.id === userId);
        if (!target) return { ok: false, error: 'Akun tidak ditemukan.' };
        if (state.users.some((u) => u.id !== userId && u.email.toLowerCase() === normalizedEmail)) {
          return { ok: false, error: 'Email tersebut sudah digunakan akun lain.' };
        }
        const updatedUser: UserAccount = {
          ...target,
          name: patch.name.trim(),
          email: normalizedEmail,
          role: patch.role,
          positionLevel: patch.positionLevel,
          title: patch.title.trim(),
          unit: patch.unit,
          managedUnits:
            Array.isArray(patch.managedUnits) && patch.managedUnits.length > 0
              ? patch.managedUnits
              : patch.role === 'kadep' || patch.role === 'kadiv'
              ? [patch.unit]
              : undefined,
          active: typeof patch.active === 'boolean' ? patch.active : target.active,
        };
        try {
          await saveFirestoreAccount(updatedUser);
          const nowLabel = currentUtcTimestamp();
          const accAudit = makeAccountAuditEntry({
            actor: currentUser,
            action: 'edit',
            actionLabel: 'Edit Akun',
            targetAccount: updatedUser,
            previousStatus: `${target.name} · ${getRoleDisplayLabel(target.role)} · ${target.unit}`,
            newStatus: `${updatedUser.name} · ${getRoleDisplayLabel(updatedUser.role)} · ${updatedUser.unit}`,
            timestamp: nowLabel,
            details: `${currentUser.name} mengubah data akun ${updatedUser.email} (${target.name}/${getRoleDisplayLabel(target.role)}/${target.unit} → ${updatedUser.name}/${getRoleDisplayLabel(updatedUser.role)}/${updatedUser.unit}) pada ${formatWibDateTime(nowLabel)}.`,
          });
          setState((prev) => ({
            ...prev,
            users: prev.users.map((u) => (u.id === userId ? updatedUser : u)),
            auditLogs: [accAudit, ...prev.auditLogs].slice(0, 300),
          }));
          addToast({
            type: 'success',
            title: 'Data Akun Diperbarui di Firebase',
            description: `Perubahan profil & hak akses ${updatedUser.name} tersinkron di seluruh perangkat.`,
          });
          return { ok: true };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal memperbarui data akun di Firebase.';
          return { ok: false, error: msg };
        }
      }

      const prevTarget = state.users.find((u) => u.id === userId);
      try {
        const res = await fetch(`/api/accounts/${encodeURIComponent(userId)}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: buildAuthHeaders(true),
          body: JSON.stringify({
            name: patch.name.trim(),
            email: normalizedEmail,
            role: patch.role,
            positionLevel: patch.positionLevel,
            title: patch.title.trim(),
            unit: patch.unit,
            managedUnits:
              Array.isArray(patch.managedUnits) && patch.managedUnits.length > 0
                ? patch.managedUnits
                : patch.role === 'kadep' || patch.role === 'kadiv'
                ? [patch.unit]
                : undefined,
            active: typeof patch.active === 'boolean' ? patch.active : prevTarget?.active ?? true,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          accounts?: UserAccount[];
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          const errMsg =
            res.status === 401
              ? 'Sesi keamanan Admin QR telah berakhir. Silakan keluar dan masuk kembali sebagai Admin QR.'
              : data?.error || 'Gagal memperbarui data akun di server.';
          if (res.status === 401) {
            addToast({ type: 'warning', title: 'Perlu Login Ulang Admin QR', description: errMsg });
          }
          return { ok: false, error: errMsg };
        }

        const nowLabel = currentUtcTimestamp();
        const accAudit = makeAccountAuditEntry({
          actor: currentUser,
          action: 'edit',
          actionLabel: 'Edit Akun',
          targetAccount: {
            id: userId,
            name: patch.name.trim(),
            email: normalizedEmail,
            unit: patch.unit,
          },
          previousStatus: prevTarget
            ? `${prevTarget.name} · ${getRoleDisplayLabel(prevTarget.role)} · ${prevTarget.unit}`
            : '-',
          newStatus: `${patch.name.trim()} · ${getRoleDisplayLabel(patch.role)} · ${patch.unit}`,
          timestamp: nowLabel,
          details: `${currentUser.name} mengubah data akun ${normalizedEmail} (${prevTarget ? `${prevTarget.name}/${getRoleDisplayLabel(prevTarget.role)}/${prevTarget.unit}` : '-'} → ${patch.name.trim()}/${getRoleDisplayLabel(patch.role)}/${patch.unit}) pada ${formatWibDateTime(nowLabel)}.`,
        });
        setState((prev) => ({
          ...prev,
          users: Array.isArray(data.accounts) ? data.accounts : prev.users,
          auditLogs: [accAudit, ...prev.auditLogs].slice(0, 300),
        }));
        addToast({
          type: 'success',
          title: 'Data Akun Diperbarui',
          description: `Perubahan profil & hak akses ${patch.name.trim()} telah disimpan di server.`,
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal menghubungi server untuk memperbarui akun.' };
      }
    },
    [currentUser, state.users, addToast, buildAuthHeaders]
  );

  const resetUserPassword: AppStoreValue['resetUserPassword'] = useCallback(
    async (userId, newPassword) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang mereset kata sandi akun.' };
      }
      if (!newPassword || newPassword.trim().length < 6) {
        return { ok: false, error: 'Kata sandi baru minimal 6 karakter.' };
      }
      const target = state.users.find((u) => u.id === userId);
      if (!target) return { ok: false, error: 'Akun tidak ditemukan.' };

      try {
        const res = await fetch(`/api/accounts/${encodeURIComponent(userId)}/reset-password`, {
          method: 'POST',
          credentials: 'include',
          headers: buildAuthHeaders(true),
          body: JSON.stringify({ newPassword: newPassword.trim() }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          const errMsg =
            res.status === 401
              ? 'Sesi keamanan Admin QR telah berakhir. Silakan keluar dan masuk kembali sebagai Admin QR.'
              : data?.error || 'Gagal mereset kata sandi di server.';
          if (res.status === 401) {
            addToast({ type: 'warning', title: 'Perlu Login Ulang Admin QR', description: errMsg });
          }
          return { ok: false, error: errMsg };
        }

        const nowLabel = currentUtcTimestamp();
        const pwdAudit = makeAccountAuditEntry({
          actor: currentUser,
          action: 'edit',
          actionLabel: 'Reset Kata Sandi',
          targetAccount: target,
          previousStatus: 'Kata sandi lama',
          newStatus: 'Kata sandi direset',
          timestamp: nowLabel,
          details: `${currentUser.name} mereset kata sandi akun ${target.name} (${target.email}) pada ${formatWibDateTime(nowLabel)}.`,
        });
        setState((prev) => ({
          ...prev,
          auditLogs: [pwdAudit, ...prev.auditLogs].slice(0, 300),
        }));

        addToast({
          type: 'success',
          title: 'Kata Sandi Direset',
          description: `Kata sandi baru untuk ${target.name} telah disimpan secara aman di server.`,
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal menghubungi server untuk mereset kata sandi.' };
      }
    },
    [currentUser, state.users, addToast, buildAuthHeaders]
  );

  const deleteUserAccount: AppStoreValue['deleteUserAccount'] = useCallback(
    async (userId) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang menghapus akun.' };
      }
      if (currentUser.id === userId) {
        return { ok: false, error: 'Anda tidak dapat menghapus akun yang sedang digunakan untuk login.' };
      }
      const target = state.users.find((u) => u.id === userId);
      if (!target) return { ok: false, error: 'Akun tidak ditemukan.' };

      if (auth.currentUser && firebaseAdminRef.current) {
        try {
          await deleteFirestoreAccount(userId);
          const nowLabel = currentUtcTimestamp();
          const delAudit = makeAccountAuditEntry({
            actor: currentUser,
            action: 'status_change',
            actionLabel: 'Hapus Akun',
            targetAccount: target,
            previousStatus: target.active ? 'Aktif' : 'Nonaktif',
            newStatus: 'Dihapus Admin QR',
            timestamp: nowLabel,
            details: `${currentUser.name} menghapus akun ${target.name} (${target.email}, ${getRoleDisplayLabel(target.role)}, Unit ${target.unit}) secara permanen pada ${formatWibDateTime(nowLabel)}.`,
          });
          setState((prev) => ({
            ...prev,
            users: prev.users.filter((u) => u.id !== userId),
            auditLogs: [delAudit, ...prev.auditLogs].slice(0, 300),
          }));
          addToast({
            type: 'info',
            title: 'Akun Dihapus dari Firebase',
            description: `Akun ${target.name} (${target.email}) telah dihapus dari database cloud.`,
          });
          return { ok: true };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal menghapus akun di Firebase.';
          return { ok: false, error: msg };
        }
      }

      try {
        const res = await fetch(`/api/accounts/${encodeURIComponent(userId)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: buildAuthHeaders(false),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          accounts?: UserAccount[];
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          const msg =
            res.status === 401
              ? 'Sesi keamanan Admin QR telah berakhir. Silakan keluar dan masuk kembali sebagai Admin QR.'
              : data?.error || 'Gagal menghapus akun di server.';
          addToast({ type: res.status === 401 ? 'warning' : 'error', title: 'Gagal Menghapus Akun', description: msg });
          return { ok: false, error: msg };
        }

        const nowLabel = currentUtcTimestamp();
        const delAudit = makeAccountAuditEntry({
          actor: currentUser,
          action: 'status_change',
          actionLabel: 'Hapus Akun',
          targetAccount: target,
          previousStatus: target.active ? 'Aktif' : 'Nonaktif',
          newStatus: 'Dihapus Admin QR',
          timestamp: nowLabel,
          details: `${currentUser.name} menghapus akun ${target.name} (${target.email}, ${getRoleDisplayLabel(target.role)}, Unit ${target.unit}) secara permanen pada ${formatWibDateTime(nowLabel)}.`,
        });
        setState((prev) => ({
          ...prev,
          users: Array.isArray(data.accounts)
            ? data.accounts
            : prev.users.filter((u) => u.id !== userId),
          auditLogs: [delAudit, ...prev.auditLogs].slice(0, 300),
        }));
        addToast({
          type: 'info',
          title: 'Akun Dihapus',
          description: `Akun ${target.name} (${target.email}) telah dihapus dari server.`,
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal menghubungi server untuk menghapus akun.' };
      }
    },
    [currentUser, state.users, addToast, buildAuthHeaders]
  );

  const toggleUserActive: AppStoreValue['toggleUserActive'] = useCallback(
    async (userId: string) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang mengubah status akun.' };
      }
      if (currentUser.id === userId) {
        addToast({
          type: 'warning',
          title: 'Tidak Dapat Menonaktifkan Akun Sendiri',
          description: 'Anda sedang login menggunakan akun ini.',
        });
        return { ok: false, error: 'Tidak dapat menonaktifkan akun sendiri.' };
      }
      const target = state.users.find((u) => u.id === userId);
      if (!target) return { ok: false, error: 'Akun tidak ditemukan.' };
      const nextActiveState = !target.active;

      if (auth.currentUser && firebaseAdminRef.current) {
        const toggled: UserAccount = { ...target, active: nextActiveState };
        try {
          await saveFirestoreAccount(toggled);
          const nowLabel = currentUtcTimestamp();
          const toggleAudit = makeAccountAuditEntry({
            actor: currentUser,
            action: 'status_change',
            actionLabel: nextActiveState ? 'Aktifkan Akun' : 'Nonaktifkan Akun',
            targetAccount: target,
            previousStatus: target.active ? 'Aktif' : 'Nonaktif',
            newStatus: nextActiveState ? 'Aktif' : 'Nonaktif',
            timestamp: nowLabel,
            details: `${currentUser.name} ${nextActiveState ? 'mengaktifkan kembali' : 'menonaktifkan'} akun ${target.name} (${target.email}) pada ${formatWibDateTime(nowLabel)}. Riwayat dokumen dan audit log tetap utuh.`,
          });
          setState((prev) => ({
            ...prev,
            users: prev.users.map((u) => (u.id === userId ? toggled : u)),
            auditLogs: [toggleAudit, ...prev.auditLogs].slice(0, 300),
          }));
          addToast({
            type: 'info',
            title: 'Status Akun Diperbarui di Firebase',
            description: 'Perubahan hak akses login langsung berlaku di seluruh perangkat.',
          });
          return { ok: true };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal memperbarui status akun di Firebase.';
          return { ok: false, error: msg };
        }
      }

      try {
        const res = await fetch(`/api/accounts/${encodeURIComponent(userId)}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: buildAuthHeaders(true),
          body: JSON.stringify({ active: nextActiveState }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          accounts?: UserAccount[];
          error?: string;
        } | null;

        if (!res.ok || !data?.ok) {
          const msg =
            res.status === 401
              ? 'Sesi keamanan Admin QR telah berakhir. Silakan keluar dan masuk kembali sebagai Admin QR.'
              : data?.error || 'Gagal memperbarui status akun di server.';
          addToast({ type: res.status === 401 ? 'warning' : 'error', title: 'Gagal Memperbarui Status', description: msg });
          return { ok: false, error: msg };
        }

        const nowLabel = currentUtcTimestamp();
        const toggleAudit = makeAccountAuditEntry({
          actor: currentUser,
          action: 'status_change',
          actionLabel: nextActiveState ? 'Aktifkan Akun' : 'Nonaktifkan Akun',
          targetAccount: target,
          previousStatus: target.active ? 'Aktif' : 'Nonaktif',
          newStatus: nextActiveState ? 'Aktif' : 'Nonaktif',
          timestamp: nowLabel,
          details: `${currentUser.name} ${nextActiveState ? 'mengaktifkan kembali' : 'menonaktifkan'} akun ${target.name} (${target.email}) pada ${formatWibDateTime(nowLabel)}. Riwayat dokumen dan audit log tetap utuh.`,
        });
        setState((prev) => ({
          ...prev,
          users: Array.isArray(data.accounts) ? data.accounts : prev.users,
          auditLogs: [toggleAudit, ...prev.auditLogs].slice(0, 300),
        }));
        addToast({
          type: 'info',
          title: 'Status Akun Diperbarui',
          description: 'Perubahan hak akses login langsung berlaku di seluruh perangkat.',
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal menghubungi server untuk mengubah status akun.' };
      }
    },
    [currentUser, state.users, addToast, buildAuthHeaders]
  );

  const sendReminderEmail: AppStoreValue['sendReminderEmail'] = useCallback(
    (input) => {
      if (guardDirekturMutation()) return;
      const doc = state.documents.find((d) => d.id === input.docId);
      if (!doc) return;
      const nowLabel = currentUtcTimestamp();
      const log: EmailReminderLog = {
        id: `rem-${Date.now()}`,
        docId: doc.id,
        docNumber: doc.docNumber,
        docTitle: doc.title,
        unit: doc.unit,
        recipientEmail: input.recipientEmail,
        alertType: input.alertType,
        sentBy: currentUser?.name ?? 'Admin QR',
        sentAt: nowLabel,
        subject: input.subject,
      };
      setState((prev) => ({
        ...prev,
        reminders: [log, ...prev.reminders],
      }));
      addToast({
        type: 'success',
        title: 'Reminder Email Terkirim',
        description: `Notifikasi dikirim ke ${input.recipientEmail} dan tercatat di log.`,
      });
    },
    [state.documents, currentUser, addToast, guardDirekturMutation]
  );

  const updateSyncConfig = useCallback((partial: Partial<SyncConfig>) => {
    if (guardDirekturMutation()) return;
    setState((prev) => ({
      ...prev,
      syncConfig: { ...prev.syncConfig, ...partial },
    }));
  }, [guardDirekturMutation]);

  const saveSyncConfig: AppStoreValue['saveSyncConfig'] = useCallback(
    async (partial) => {
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      if (!currentUser || currentUser.role !== 'admin_qr') {
        const msg = 'Hanya Admin Departemen QR yang berwenang menyimpan konfigurasi sinkronisasi.';
        addToast({ type: 'warning', title: 'Akses Ditolak', description: msg });
        return { ok: false, error: msg };
      }

      const merged: SyncConfig = {
        ...state.syncConfig,
        ...partial,
      };

      try {
        const res = await fetch('/api/sync-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actorRole: currentUser.role,
            actorName: currentUser.name,
            webAppUrl: (merged.webAppUrl ?? '').trim(),
            spreadsheetName: merged.spreadsheetName || DEFAULT_SYNC_CONFIG.spreadsheetName,
            spreadsheetId: (merged.spreadsheetId ?? '').trim(),
            driveFolderName: merged.driveFolderName || DEFAULT_SYNC_CONFIG.driveFolderName,
            driveFolderId: (merged.driveFolderId ?? '').trim(),
            autoSyncOnChange: Boolean(merged.autoSyncOnChange),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          config?: Partial<SyncConfig>;
        } | null;

        if (!res.ok || !data?.ok) {
          const msg = data?.error || 'Gagal menyimpan konfigurasi sinkronisasi ke server.';
          addToast({ type: 'error', title: 'Gagal Menyimpan Konfigurasi', description: msg });
          return { ok: false, error: msg };
        }

        const savedCfg = data.config ?? merged;
        setState((prev) => ({
          ...prev,
          syncConfig: {
            ...prev.syncConfig,
            ...savedCfg,
          },
        }));

        addToast({
          type: 'success',
          title: 'Konfigurasi Disimpan Permanen',
          description: 'URL Web App Google Apps Script & konfigurasi Drive/Sheets tersimpan permanen di server.',
        });
        return { ok: true };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal menghubungi server untuk menyimpan konfigurasi.';
        addToast({ type: 'error', title: 'Gagal Menyimpan Konfigurasi', description: msg });
        return { ok: false, error: msg };
      }
    },
    [currentUser, state.syncConfig, addToast, guardDirekturMutation]
  );

  const syncWithGoogleAppsScript: AppStoreValue['syncWithGoogleAppsScript'] = useCallback(
    async (direction, retryOfId, options) => {
      if (guardDirekturMutation()) {
        return { ok: false, message: DIREKTUR_READONLY_MESSAGE };
      }
      const startedAt = Date.now();
      const forceNoCache = Boolean(options?.forceNoCache);
      const nowLabel = currentUtcTimestamp();
      const webAppUrl = state.syncConfig.webAppUrl.trim();
      if (!webAppUrl) {
        const msg = 'Masukkan Web App URL Google Apps Script terlebih dahulu sebelum melakukan sinkronisasi.';
        const logEntry: SyncLogEntry = {
          id: `sync-${Date.now()}`,
          timestamp: nowLabel,
          direction,
          status: 'error',
          durationMs: Date.now() - startedAt,
          forceNoCache,
          errorCode: 'MISSING_URL',
          failedPayload: direction === 'push',
          retryOfId,
          actorName: currentUser?.name ?? 'Admin QR',
          summary: msg,
        };
        setState((prev) => ({
          ...prev,
          syncConfig: {
            ...prev.syncConfig,
            lastSyncedAt: nowLabel,
            lastSyncStatus: 'error',
            lastSyncMessage: msg,
          },
          syncLogs: [logEntry, ...prev.syncLogs].slice(0, 40),
        }));
        addToast({ type: 'warning', title: 'URL Belum Diisi', description: msg });
        return { ok: false, message: msg };
      }

      try {
        // Strip heavy base64 payloads from master rows; attach compact binary archive queue separately
        const sanitizedDocs = state.documents.map(
          ({
            wordFileBase64: _w,
            pdfFileBase64: _p,
            uploadedPdfBase64: _u,
            finalWordBase64: _fw,
            signedPdfBase64: _sp,
            postCcWordBase64: _pcw,
            postCcPdfBase64: _pcp,
            ...rest
          }) => rest
        );

        const sanitizedUsers = state.users.map(
          ({ password: _pwd, passwordHash: _hash, passwordSalt: _salt, ...rest }) => rest
        );

        // Collect real binary payloads (Word/PDF/Signed PDF) for Google Drive archiving during push
        const filesToArchive: Array<{
          docId: string;
          docNumber: string;
          unit: string;
          kind: 'word' | 'pdf' | 'signed_pdf';
          fileName: string;
          mimeType: string;
          base64: string;
        }> = [];

        if (direction === 'push') {
          const MAX_FILE_B64 = 1_400_000;
          const MAX_FILES = 6;
          for (const doc of state.documents) {
            if (filesToArchive.length >= MAX_FILES) break;
            if (doc.signedPdfFileName && !doc.signedDriveFileId) {
              const raw =
                doc.signedPdfBase64 ||
                (await getVaultFile(buildDocFileVaultKey(doc.id, 'signed_pdf')))?.dataUrl;
              const clean = raw?.includes(',') ? raw.split(',')[1] : raw;
              if (clean && clean.length <= MAX_FILE_B64) {
                filesToArchive.push({
                  docId: doc.id,
                  docNumber: doc.docNumber,
                  unit: doc.unit,
                  kind: 'signed_pdf',
                  fileName: doc.signedPdfFileName,
                  mimeType: 'application/pdf',
                  base64: clean,
                });
                continue;
              }
            }
            if (doc.pdfFileName && !doc.driveFileId) {
              const raw =
                doc.pdfFileBase64 ||
                doc.uploadedPdfBase64 ||
                (await getVaultFile(buildDocFileVaultKey(doc.id, 'draft_pdf')))?.dataUrl;
              const clean = raw?.includes(',') ? raw.split(',')[1] : raw;
              if (clean && clean.length <= MAX_FILE_B64) {
                filesToArchive.push({
                  docId: doc.id,
                  docNumber: doc.docNumber,
                  unit: doc.unit,
                  kind: 'pdf',
                  fileName: doc.pdfFileName,
                  mimeType: 'application/pdf',
                  base64: clean,
                });
              }
            }
          }
        }

        const endpointUrl = forceNoCache
          ? `/api/gas-sync?_nc=${Date.now()}`
          : '/api/gas-sync';

        const res = await fetch(endpointUrl, {
          method: 'POST',
          cache: forceNoCache ? 'no-store' : 'default',
          headers: {
            'Content-Type': 'application/json',
            ...(forceNoCache ? { 'Cache-Control': 'no-cache' } : {}),
          },
          body: JSON.stringify({
            webAppUrl,
            action: direction,
            forceNoCache,
            cacheBust: forceNoCache ? Date.now() : undefined,
            actorName: currentUser?.name ?? 'Admin QR',
            actorRole: currentUser?.role ?? 'kanit',
            actorUnit: currentUser?.unit ?? 'QR',
            spreadsheetId: state.syncConfig.spreadsheetId || '',
            spreadsheetName: state.syncConfig.spreadsheetName || DEFAULT_SYNC_CONFIG.spreadsheetName,
            driveFolderId: state.syncConfig.driveFolderId || '',
            driveFolderName: state.syncConfig.driveFolderName || DEFAULT_SYNC_CONFIG.driveFolderName,
            data:
              direction === 'push'
                ? {
                    users: sanitizedUsers,
                    documents: sanitizedDocs,
                    umands: state.umands,
                    auditLogs: state.auditLogs,
                    filesToArchive,
                  }
                : undefined,
          }),
        });

        const payload = await res.json();
        if (!res.ok || !payload.ok) {
          const err = new Error(payload.error || 'Gagal menyinkronkan dengan Google Apps Script.') as Error & {
            errorCode?: string;
          };
          err.errorCode = payload.errorCode || `HTTP_${res.status}`;
          throw err;
        }

        const durationMs = Date.now() - startedAt;
        const msg =
          payload.message ||
          (direction === 'test'
            ? `Koneksi Google Sheets "${payload.spreadsheetName ?? state.syncConfig.spreadsheetName}" berhasil.`
            : direction === 'pull'
            ? forceNoCache
              ? 'Paksa Tarik (Anti-Cache) berhasil membaca data terbaru dari Google Sheets.'
              : 'Data terbaru berhasil dibaca dari Google Sheets.'
            : 'Sinkronisasi 7 tabel database ke Google Sheets & Google Drive berhasil.');

        const logEntry: SyncLogEntry = {
          id: `sync-${Date.now()}`,
          timestamp: nowLabel,
          direction,
          status: 'success',
          durationMs,
          endpointUrl: webAppUrl,
          forceNoCache,
          retryOfId,
          actorName: currentUser?.name ?? 'Admin QR',
          summary: retryOfId ? `[Sinkron Ulang Berhasil] ${msg}` : msg,
          recordCounts: payload.recordCounts,
        };

        const archivedResults = Array.isArray(payload.driveArchiveResults)
          ? (payload.driveArchiveResults as Array<{
              docId: string;
              kind: string;
              fileId?: string;
              fileUrl?: string;
            }>)
          : [];

        setState((prev) => ({
          ...prev,
          documents:
            archivedResults.length > 0
              ? prev.documents.map((doc) => {
                  const matchSigned = archivedResults.find(
                    (r) => r.docId === doc.id && r.kind === 'signed_pdf' && r.fileId
                  );
                  const matchPrimary = archivedResults.find(
                    (r) => r.docId === doc.id && r.kind !== 'signed_pdf' && r.fileId
                  );
                  if (!matchSigned && !matchPrimary) return doc;
                  return {
                    ...doc,
                    ...(matchPrimary
                      ? { driveFileId: matchPrimary.fileId, driveFileUrl: matchPrimary.fileUrl }
                      : {}),
                    ...(matchSigned
                      ? {
                          signedDriveFileId: matchSigned.fileId,
                          signedDriveFileUrl: matchSigned.fileUrl,
                        }
                      : {}),
                  };
                })
              : prev.documents,
          syncConfig: {
            ...prev.syncConfig,
            spreadsheetName: payload.spreadsheetName || prev.syncConfig.spreadsheetName,
            spreadsheetId: payload.spreadsheetId || prev.syncConfig.spreadsheetId,
            spreadsheetUrl: payload.spreadsheetUrl || prev.syncConfig.spreadsheetUrl,
            driveFolderId: payload.driveFolderId || prev.syncConfig.driveFolderId,
            driveFolderUrl: payload.driveFolderUrl || prev.syncConfig.driveFolderUrl,
            lastSyncedAt: nowLabel,
            lastSyncStatus: 'success',
            lastSyncMessage: msg,
          },
          syncLogs: [
            logEntry,
            ...prev.syncLogs.map((l) =>
              retryOfId && l.id === retryOfId ? { ...l, retriedSuccess: true } : l
            ),
          ].slice(0, 40),
        }));

        addToast({ type: 'success', title: 'Sinkronisasi Berhasil', description: msg });
        return { ok: true, message: msg };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.';
        const errorCode =
          err instanceof Error && 'errorCode' in err && typeof (err as { errorCode?: unknown }).errorCode === 'string'
            ? ((err as { errorCode?: string }).errorCode ?? 'SYNC_ERROR')
            : 'SYNC_ERROR';

        const logEntry: SyncLogEntry = {
          id: `sync-${Date.now()}`,
          timestamp: nowLabel,
          direction,
          status: 'error',
          durationMs: Date.now() - startedAt,
          endpointUrl: webAppUrl,
          forceNoCache,
          errorCode,
          failedPayload: direction === 'push',
          retryOfId,
          actorName: currentUser?.name ?? 'Admin QR',
          summary: msg,
        };
        setState((prev) => ({
          ...prev,
          syncConfig: {
            ...prev.syncConfig,
            lastSyncedAt: nowLabel,
            lastSyncStatus: 'error',
            lastSyncMessage: msg,
          },
          syncLogs: [logEntry, ...prev.syncLogs].slice(0, 40),
        }));
        addToast({ type: 'error', title: 'Sinkronisasi Gagal', description: msg });
        return { ok: false, message: msg };
      }
    },
    [state.syncConfig, state.documents, state.users, state.umands, state.auditLogs, currentUser, addToast, guardDirekturMutation]
  );

  const retryFailedSync: AppStoreValue['retryFailedSync'] = useCallback(
    async (logId) => {
      const targetLog = logId
        ? state.syncLogs.find((l) => l.id === logId)
        : state.syncLogs.find((l) => l.status === 'error' && !l.retriedSuccess);
      if (!targetLog) {
        const msg = 'Tidak ada antrean sinkronisasi gagal yang perlu diulang saat ini.';
        addToast({ type: 'info', title: 'Tidak Ada Data Gagal', description: msg });
        return { ok: true, message: msg };
      }
      return syncWithGoogleAppsScript(targetLog.direction === 'test' ? 'push' : targetLog.direction, targetLog.id);
    },
    [state.syncLogs, syncWithGoogleAppsScript, addToast]
  );

  const clearSyncLogs = useCallback(() => {
    if (guardDirekturMutation()) return;
    setState((prev) => ({
      ...prev,
      syncLogs: [],
    }));
    addToast({
      type: 'info',
      title: 'Riwayat Log Dibersihkan',
      description: 'Daftar log sinkronisasi terakhir telah dikosongkan.',
    });
  }, [addToast, guardDirekturMutation]);

  const importDocumentsFromSpreadsheet: AppStoreValue['importDocumentsFromSpreadsheet'] = useCallback(
    (incomingDocs) => {
      if (guardDirekturMutation()) {
        return { ok: false, added: 0, updated: 0, total: state.documents.length, error: DIREKTUR_READONLY_MESSAGE };
      }
      if (!currentUser || currentUser.role !== 'admin_qr') {
        const errMsg = 'Hanya Admin QR yang berwenang mengimpor data spreadsheet ke database dokumen.';
        addToast({ type: 'error', title: 'Akses Ditolak', description: errMsg });
        return { ok: false, added: 0, updated: 0, total: state.documents.length, error: errMsg };
      }
      if (!Array.isArray(incomingDocs) || incomingDocs.length === 0) {
        const errMsg = 'File spreadsheet tidak berisi baris dokumen yang valid untuk diimpor.';
        addToast({ type: 'warning', title: 'Data Kosong', description: errMsg });
        return { ok: false, added: 0, updated: 0, total: state.documents.length, error: errMsg };
      }

      const normalizedIncoming = incomingDocs.map(normalizeDocument);
      let added = 0;
      let updated = 0;

      setState((prev) => {
        const nextDocs = [...prev.documents];
        const byId = new Map(nextDocs.map((d, idx) => [d.id, idx]));
        const byTitleAndNum = new Map(
          nextDocs.map((d, idx) => [`${d.title.toLowerCase()}::${d.docNumber.toLowerCase()}`, idx])
        );

        for (const doc of normalizedIncoming) {
          const existingIdx =
            byId.get(doc.id) ??
            byTitleAndNum.get(`${doc.title.toLowerCase()}::${doc.docNumber.toLowerCase()}`);
          if (existingIdx !== undefined) {
            nextDocs[existingIdx] = {
              ...nextDocs[existingIdx],
              docNumber: doc.docNumber,
              category: doc.category,
              unit: doc.unit,
              version: doc.version,
              description: doc.description,
              additionalNotes: doc.additionalNotes ?? nextDocs[existingIdx].additionalNotes,
              effectiveDate: doc.effectiveDate,
              expiryDate: doc.expiryDate,
              tags: Array.from(new Set([...(nextDocs[existingIdx].tags || []), ...(doc.tags || [])])),
            };
            updated++;
          } else {
            byId.set(doc.id, nextDocs.length);
            byTitleAndNum.set(`${doc.title.toLowerCase()}::${doc.docNumber.toLowerCase()}`, nextDocs.length);
            nextDocs.push(doc);
            added++;
          }
        }

        return {
          ...prev,
          documents: nextDocs,
        };
      });

      const total = state.documents.length + added;
      addToast({
        type: 'success',
        title: 'Impor Spreadsheet Berhasil',
        description: `${added} dokumen baru ditambahkan, ${updated} dokumen diperbarui ke database SiKENDI.`,
      });
      return { ok: true, added, updated, total };
    },
    [currentUser, state.documents.length, addToast, guardDirekturMutation]
  );

  const openDocumentById = useCallback(
    (docId: string) => {
      const target = visibleDocuments.find((d) => d.id === docId);
      if (!target) {
        addToast({
          type: 'warning',
          title: 'Dokumen Tidak Tersedia',
          description: 'Dokumen ini masih dalam proses internal unit lain atau belum dirilis.',
        });
        return;
      }
      recordDocumentAccess(docId, 'view');
      setActiveModuleState('documents');
      setDocSubTab('files');
      setFilesPreset({
        unit: target.unit,
        category: 'ALL',
        statusFilter: 'ALL',
      });
      setFocusedDocId(docId);
    },
    [visibleDocuments, recordDocumentAccess, addToast]
  );

  const addPokjaFile: AppStoreValue['addPokjaFile'] = useCallback(
    async (input) => {
      if (!currentUser) {
        return { ok: false, error: 'Sesi pengguna tidak aktif.' };
      }
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      if (!input.title.trim() || !input.fileName.trim()) {
        return { ok: false, error: 'Judul dan nama berkas wajib diisi.' };
      }
      const nowLabel = currentUtcTimestamp();
      const fileId = `pokja-file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let vaultKey: string | undefined;

      if (input.dataUrl) {
        vaultKey = buildPokjaFileVaultKey(input.pokjaCode, fileId);
        await putVaultFile({
          key: vaultKey,
          fileName: input.fileName.trim(),
          mimeType: input.fileType || 'application/octet-stream',
          dataUrl: input.dataUrl,
          updatedAt: nowLabel,
        });
      }

      const record: PokjaFileRecord = {
        id: fileId,
        pokjaCode: input.pokjaCode,
        standardCode: input.standardCode?.trim() || undefined,
        title: input.title.trim(),
        fileName: input.fileName.trim(),
        fileType: input.fileType || 'application/octet-stream',
        fileSizeBytes: input.fileSizeBytes,
        vaultKey,
        linkedDocId: input.linkedDocId || undefined,
        uploadedBy: currentUser.name,
        uploadedByRole: currentUser.title,
        uploadedAt: nowLabel,
        notes: input.notes?.trim() || undefined,
      };

      setState((prev) => ({
        ...prev,
        pokjaFiles: [record, ...prev.pokjaFiles],
      }));

      addToast({
        type: 'success',
        title: `Berkas Ditambahkan ke Pokja ${input.pokjaCode}`,
        description: `${record.title}${record.standardCode ? ` (${record.standardCode})` : ''} tersimpan rapi.`,
      });
      return { ok: true };
    },
    [currentUser, addToast, guardDirekturMutation]
  );

  const deletePokjaFile: AppStoreValue['deletePokjaFile'] = useCallback(
    async (fileId) => {
      if (!currentUser) return { ok: false, error: 'Sesi pengguna tidak aktif.' };
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      const target = state.pokjaFiles.find((f) => f.id === fileId);
      if (!target) return { ok: false, error: 'Berkas Pokja tidak ditemukan.' };
      if (currentUser.role !== 'admin_qr' && target.uploadedBy !== currentUser.name) {
        return {
          ok: false,
          error: 'Hanya Admin QR atau pengunggah berkas yang dapat menghapus file Pokja ini.',
        };
      }
      if (target.vaultKey) {
        await deleteVaultFile(target.vaultKey);
      }
      setState((prev) => ({
        ...prev,
        pokjaFiles: prev.pokjaFiles.filter((f) => f.id !== fileId),
      }));
      addToast({
        type: 'info',
        title: 'Berkas Pokja Dihapus',
        description: `${target.title} telah dihapus dari folder Pokja ${target.pokjaCode}.`,
      });
      return { ok: true };
    },
    [currentUser, state.pokjaFiles, addToast]
  );

  const addMasterUnit: AppStoreValue['addMasterUnit'] = useCallback(
    (input) => {
      if (!currentUser || !canManageMasterUnits(currentUser)) {
        return { ok: false, error: 'Hanya Admin Departemen QR yang berwenang mengelola Master Data Unit.' };
      }
      const cleanName = input.name.trim();
      const cleanCode = input.code.trim().toUpperCase();
      if (!cleanName || !cleanCode) {
        return { ok: false, error: 'Nama unit dan kode unit wajib diisi.' };
      }
      if (
        state.masterUnits.some(
          (u) => u.name.toLowerCase() === cleanName.toLowerCase()
        )
      ) {
        return { ok: false, error: `Unit "${cleanName}" sudah terdaftar pada Master Data Unit.` };
      }
      const entry: UnitMasterEntry = {
        id: `unit-${Date.now()}`,
        name: cleanName,
        code: cleanCode,
        division: input.division?.trim() || undefined,
        active: true,
      };
      setState((prev) => ({
        ...prev,
        masterUnits: [...prev.masterUnits, entry],
      }));
      if (auth.currentUser && firebaseAdminRef.current) {
        void saveFirestoreUnit(entry).catch(() => {});
      }
      addToast({
        type: 'success',
        title: 'Unit Baru Ditambahkan',
        description: `${entry.name} (${entry.code}) langsung aktif di seluruh menu SiKENDI.`,
      });
      return { ok: true };
    },
    [currentUser, state.masterUnits, addToast]
  );

  const updateMasterUnit: AppStoreValue['updateMasterUnit'] = useCallback(
    (unitId, patch) => {
      if (!currentUser || !canManageMasterUnits(currentUser)) {
        return { ok: false, error: 'Hanya Admin Departemen QR yang berwenang mengubah Master Data Unit.' };
      }
      const cleanName = patch.name.trim();
      const cleanCode = patch.code.trim().toUpperCase();
      if (!cleanName || !cleanCode) {
        return { ok: false, error: 'Nama unit dan kode unit wajib diisi.' };
      }
      if (
        state.masterUnits.some(
          (u) => u.id !== unitId && u.name.toLowerCase() === cleanName.toLowerCase()
        )
      ) {
        return { ok: false, error: `Nama unit "${cleanName}" sudah digunakan.` };
      }
      const existingUnit = state.masterUnits.find((u) => u.id === unitId);
      const nextAliases = Array.from(
        new Set([
          ...(existingUnit?.aliases ?? []),
          ...(existingUnit && existingUnit.name.toLowerCase() !== cleanName.toLowerCase()
            ? [existingUnit.name]
            : []),
        ])
      );
      const updatedUnit: UnitMasterEntry | null = existingUnit
        ? {
            ...existingUnit,
            name: cleanName,
            code: cleanCode,
            division: patch.division?.trim() || existingUnit.division,
            aliases: nextAliases.length > 0 ? nextAliases : undefined,
          }
        : null;
      setState((prev) => ({
        ...prev,
        masterUnits: prev.masterUnits.map((u) =>
          u.id === unitId
            ? {
                ...u,
                name: cleanName,
                code: cleanCode,
                division: patch.division?.trim() || u.division,
                aliases: nextAliases.length > 0 ? nextAliases : u.aliases,
              }
            : u
        ),
      }));
      if (updatedUnit && auth.currentUser && firebaseAdminRef.current) {
        void saveFirestoreUnit(updatedUnit).catch(() => {});
      }
      addToast({
        type: 'success',
        title: 'Master Unit Diperbarui',
        description: `Data unit ${cleanName} (${cleanCode}) telah disimpan tanpa memutus dokumen lama.`,
      });
      return { ok: true };
    },
    [currentUser, state.masterUnits, addToast]
  );

  const toggleMasterUnitActive: AppStoreValue['toggleMasterUnitActive'] = useCallback(
    (unitId) => {
      if (!currentUser || !canManageMasterUnits(currentUser)) {
        return { ok: false, error: 'Hanya Admin Departemen QR yang berwenang mengubah status Master Unit.' };
      }
      const existingUnit = state.masterUnits.find((u) => u.id === unitId);
      const toggledUnit: UnitMasterEntry | null = existingUnit
        ? { ...existingUnit, active: !existingUnit.active }
        : null;
      setState((prev) => ({
        ...prev,
        masterUnits: prev.masterUnits.map((u) =>
          u.id === unitId ? { ...u, active: !u.active } : u
        ),
      }));
      if (toggledUnit && auth.currentUser && firebaseAdminRef.current) {
        void saveFirestoreUnit(toggledUnit).catch(() => {});
      }
      addToast({
        type: 'info',
        title: 'Status Unit Diperbarui',
        description: 'Status aktif/nonaktif unit pada Master Data Unit telah diperbarui.',
      });
      return { ok: true };
    },
    [currentUser, state.masterUnits, addToast]
  );

  // -------------------------------------------------------------------------
  // Master Data PDF Upload, Effective Date +3yr Recalc, Review Dokumen,
  // Notification Settings, & Tahap Sosialisasi Final Workflow
  // -------------------------------------------------------------------------

  const updateNotificationSettings: AppStoreValue['updateNotificationSettings'] = useCallback(
    (patch) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang mengubah pengaturan notifikasi.' };
      }
      const days = Math.max(7, Math.min(365, Math.round(Number(patch.nearExpiryDays ?? state.notificationSettings.nearExpiryDays ?? 90))));
      const nowLabel = currentUtcTimestamp();
      const nextSettings: NotificationSettings = {
        nearExpiryDays: days,
        updatedBy: currentUser.name,
        updatedAt: nowLabel,
      };
      const auditEntry = makeAuditEntry({
        doc: { id: 'settings:notifications', docNumber: 'SETTINGS', title: 'Pengaturan Notifikasi Expired', unit: 'QR' },
        actor: currentUser,
        action: 'edit',
        timestamp: nowLabel,
        previousStatus: `${state.notificationSettings.nearExpiryDays} hari`,
        newStatus: `${days} hari`,
        details: `${currentUser.name} mengubah periode notifikasi Mendekati Expired menjadi H-${days} hari pada ${formatWibDateTime(nowLabel)}.`,
      });
      setState((prev) => ({
        ...prev,
        notificationSettings: nextSettings,
        auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
      }));
      if (auth.currentUser) {
        void saveFirestoreNotificationSettings(nextSettings).catch(() => {});
      }
      addToast({
        type: 'success',
        title: 'Pengaturan Notifikasi Disimpan',
        description: `Periode peringatan Mendekati Expired kini H-${days} hari sebelum Tanggal Expired.`,
      });
      return { ok: true };
    },
    [currentUser, state.notificationSettings, addToast]
  );

  const uploadLegacyMasterPdf: AppStoreValue['uploadLegacyMasterPdf'] = useCallback(
    async (docId, file) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang mengunggah PDF Dokumen Lama Master Data.' };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen Master Data tidak ditemukan.' };
      if (!file.name.toLowerCase().endsWith('.pdf')) {
        return { ok: false, error: 'File dokumen lama harus berformat PDF (.pdf).' };
      }
      try {
        const nowLabel = currentUtcTimestamp();
        const dataUrl = await blobToBase64DataUrl(file);
        const vaultKey = buildDocFileVaultKey(docId, 'draft_pdf');
        await putVaultFile({
          key: vaultKey,
          fileName: file.name,
          dataUrl,
          mimeType: file.type || 'application/pdf',
          updatedAt: nowLabel,
        });
        const updatedDoc: HospitalDocument = {
          ...target,
          hasUploadedPdf: true,
          legacyPdfVaultKey: vaultKey,
          legacyPdfUploadedAt: nowLabel,
          legacyPdfUploadedBy: currentUser.name,
          pdfFileName: file.name,
          pdfSyncVersion: (target.pdfSyncVersion ?? 0) + 1,
          history: [
            ...target.history,
            {
              stage: target.stage,
              actorName: currentUser.name,
              actorRole: currentUser.title,
              timestamp: nowLabel,
              note: `Admin QR mengunggah PDF Dokumen Lama (${file.name}) langsung ke data Master tanpa mengubah nomor, judul, unit, tanggal efektif, maupun versi.`,
            },
          ],
        };
        const auditEntry = makeAuditEntry({
          doc: target,
          actor: currentUser,
          action: 'edit',
          timestamp: nowLabel,
          previousStatus: target.hasUploadedPdf ? 'PDF Tersedia' : 'Belum Upload PDF',
          newStatus: 'PDF Tersedia',
          details: `${currentUser.name} mengunggah PDF dokumen lama "${file.name}" ke dokumen Master ${target.docNumber || target.title} (${target.unit}) pada ${formatWibDateTime(nowLabel)}.`,
        });
        setState((prev) => ({
          ...prev,
          documents: prev.documents.map((d) => (d.id === docId ? updatedDoc : d)),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        }));
        if (auth.currentUser) {
          void saveFirestoreDocumentMetadata(updatedDoc, true).catch(() => {});
        }
        addToast({
          type: 'success',
          title: 'PDF Dokumen Lama Tersimpan',
          description: `${file.name} berhasil dihubungkan ke "${target.title}".`,
        });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Gagal membaca file PDF.' };
      }
    },
    [currentUser, state.documents, addToast]
  );

  const updateMasterDocumentMeta: AppStoreValue['updateMasterDocumentMeta'] = useCallback(
    (docId, patch) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang memperbarui metadata Master Data Dokumen.' };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      const nowLabel = currentUtcTimestamp();
      const nextCategory = patch.category ?? target.category;
      const isAnnual = isAnnualCycleCategory(nextCategory);
      const nextEffective = patch.effectiveDate !== undefined ? patch.effectiveDate.trim() : target.effectiveDate;
      const nextExpiry = isAnnual
        ? ''
        : nextEffective
        ? calculateThreeYearExpiryDate(nextEffective)
        : '';
      const nextDocYear =
        patch.documentYear !== undefined
          ? patch.documentYear
          : nextEffective
          ? Number(nextEffective.slice(0, 4)) || target.documentYear
          : target.documentYear;

      const effectiveChanged = patch.effectiveDate !== undefined && nextEffective !== target.effectiveDate;
      const nextEffHistory = effectiveChanged
        ? [
            ...(target.effectiveDateHistory ?? []),
            {
              previousEffectiveDate: target.effectiveDate || '-',
              newEffectiveDate: nextEffective || '-',
              previousExpiryDate: target.expiryDate || '-',
              newExpiryDate: nextExpiry || '-',
              changedAt: nowLabel,
              changedBy: currentUser.name,
              reason: 'Pembaruan Tanggal Efektif Master Data oleh Admin QR',
            },
          ]
        : target.effectiveDateHistory;

      const updatedDoc: HospitalDocument = {
        ...target,
        docNumber:
          patch.docNumber !== undefined && !isAnnual
            ? patch.docNumber.trim() || target.docNumber
            : isAnnual
            ? ''
            : target.docNumber,
        title: patch.title !== undefined ? patch.title.trim() || target.title : target.title,
        unit: patch.unit ?? target.unit,
        category: nextCategory,
        version: patch.version !== undefined ? patch.version.trim() || target.version : target.version,
        description: patch.description !== undefined ? patch.description.trim() : target.description,
        effectiveDate: nextEffective,
        expiryDate: nextExpiry,
        documentYear: nextDocYear,
        effectiveDateHistory: nextEffHistory,
        history: [
          ...target.history,
          {
            stage: target.stage,
            actorName: currentUser.name,
            actorRole: currentUser.title,
            timestamp: nowLabel,
            note: effectiveChanged
              ? `Admin QR memperbarui Tanggal Efektif (${target.effectiveDate || 'kosong'} → ${nextEffective || 'kosong'}). Tanggal Expired otomatis dihitung ulang menjadi ${nextExpiry || 'tidak berlaku (siklus tahunan)'}.`
              : `Admin QR memperbarui metadata Master Data dokumen.`,
          },
        ],
      };

      const auditEntry = makeAuditEntry({
        doc: updatedDoc,
        actor: currentUser,
        action: 'edit',
        timestamp: nowLabel,
        previousStatus: `Efektif: ${target.effectiveDate || '-'} | Expired: ${target.expiryDate || '-'}`,
        newStatus: `Efektif: ${updatedDoc.effectiveDate || '-'} | Expired: ${updatedDoc.expiryDate || '-'}`,
        details: `${currentUser.name} memperbarui metadata Master Data "${updatedDoc.title}" (Efektif: ${updatedDoc.effectiveDate || '-'}, Expired: ${updatedDoc.expiryDate || '-'}) pada ${formatWibDateTime(nowLabel)}.`,
      });

      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === docId ? updatedDoc : d)),
        auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
      }));

      if (auth.currentUser) {
        void saveFirestoreDocumentMetadata(updatedDoc, true).catch(() => {});
      }

      addToast({
        type: 'success',
        title: 'Data Master Dokumen Diperbarui',
        description: nextExpiry
          ? `Tanggal Expired otomatis diperbarui menjadi ${nextExpiry} (Tanggal Efektif + 3 Tahun).`
          : `Perubahan metadata "${updatedDoc.title}" telah disimpan.`,
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const submitDocumentReview: AppStoreValue['submitDocumentReview'] = useCallback(
    async (payload) => {
      if (guardDirekturMutation()) {
        return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      }
      if (!currentUser) return { ok: false, error: 'Anda harus masuk terlebih dahulu.' };
      const target = state.documents.find((d) => d.id === payload.docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      if (!payload.reviewDate.trim() || !payload.notes.trim() || !payload.recommendation.trim() || !payload.reviewerName.trim() || !payload.reviewerTitle.trim()) {
        return { ok: false, error: 'Seluruh field Formulir Review Dokumen wajib diisi lengkap.' };
      }
      if (!payload.formFile) {
        return { ok: false, error: 'Upload Formulir Review Dokumen yang telah diisi (PDF/DOCX) bersifat wajib.' };
      }
      const needsRevision = payload.outcome === 'perlu_revisi' || payload.outcome === 'perlu_pembaruan';
      if (needsRevision && !payload.revisionFile) {
        return { ok: false, error: 'Dokumen revisi wajib diunggah apabila hasil review menyatakan Memerlukan Revisi atau Memerlukan Pembaruan.' };
      }

      try {
        const nowLabel = currentUtcTimestamp();
        const reviewId = `rev-${target.id}-${Date.now()}`;
        const formVaultKey = `doc_review_form:${reviewId}`;
        const formDataUrl = await blobToBase64DataUrl(payload.formFile);
        await putVaultFile({
          key: formVaultKey,
          fileName: payload.formFile.name,
          dataUrl: formDataUrl,
          mimeType: payload.formFile.type || 'application/pdf',
          updatedAt: nowLabel,
        });

        let revisionVaultKey: string | undefined;
        let revisionFileName: string | undefined;
        if (payload.revisionFile) {
          revisionVaultKey = `doc_review_rev:${reviewId}`;
          revisionFileName = payload.revisionFile.name;
          const revDataUrl = await blobToBase64DataUrl(payload.revisionFile);
          await putVaultFile({
            key: revisionVaultKey,
            fileName: payload.revisionFile.name,
            dataUrl: revDataUrl,
            mimeType: payload.revisionFile.type || 'application/octet-stream',
            updatedAt: nowLabel,
          });
        }

        const reviewYear = Number(payload.reviewDate.slice(0, 4)) || new Date().getFullYear();
        const reviewRecord: DocumentReviewRecord = {
          id: reviewId,
          docId: target.id,
          reviewYear,
          reviewDate: payload.reviewDate,
          reviewerName: payload.reviewerName.trim(),
          reviewerTitle: payload.reviewerTitle.trim(),
          reviewerRole: currentUser.role,
          matchesCurrentCondition: payload.matchesCurrentCondition,
          matchesLatestRegulation: payload.matchesLatestRegulation,
          outcome: payload.outcome,
          notes: payload.notes.trim(),
          recommendation: payload.recommendation.trim(),
          formFileName: payload.formFile.name,
          formVaultKey,
          revisionFileName,
          revisionVaultKey,
          submittedAt: nowLabel,
          submittedByUserId: currentUser.id,
        };

        const outcomeLabel =
          payload.outcome === 'tidak_perlu_perubahan'
            ? 'Tidak Memerlukan Perubahan'
            : payload.outcome === 'perlu_revisi'
            ? 'Memerlukan Revisi'
            : 'Memerlukan Pembaruan';

        // IMPORTANT:
        // - If "Tidak Memerlukan Perubahan": preserve effectiveDate & expiryDate, store annual review history without erasing previous years.
        // - If "Memerlukan Revisi" or "Memerlukan Pembaruan": move document cleanly into existing revision workflow without duplicating document.
        const updatedDoc: HospitalDocument = {
          ...target,
          lastReviewedAt: payload.reviewDate,
          reviewHistory: [reviewRecord, ...(target.reviewHistory ?? [])],
          ...(needsRevision
            ? {
                stage: 'draft' as LifecycleStage,
                workflowSubStatus: 'perlu_revisi' as WorkflowSubStatus,
                wordFileName:
                  revisionFileName && /\.(doc|docx)$/i.test(revisionFileName)
                    ? revisionFileName
                    : target.wordFileName,
                pdfFileName:
                  revisionFileName && /\.pdf$/i.test(revisionFileName)
                    ? revisionFileName
                    : target.pdfFileName,
                reviewFeedback: {
                  returnedBy: 'qr',
                  reviewerName: payload.reviewerName.trim(),
                  reviewerRole: payload.reviewerTitle.trim(),
                  date: nowLabel,
                  targetVersion: incrementVersion(target.version),
                  note: `[Hasil Review Tahunan ${reviewYear} — ${outcomeLabel}] ${payload.notes.trim()} | Rekomendasi: ${payload.recommendation.trim()}`,
                },
              }
            : {}),
          history: [
            ...target.history,
            {
              stage: needsRevision ? 'draft' : target.stage,
              actorName: currentUser.name,
              actorRole: currentUser.title,
              timestamp: nowLabel,
              note: needsRevision
                ? `Review Tahunan ${reviewYear}: ${outcomeLabel}. Formulir (${payload.formFile.name}) & file revisi (${revisionFileName}) diunggah. Dokumen masuk ke alur revisi.`
                : `Review Tahunan ${reviewYear}: ${outcomeLabel}. Formulir (${payload.formFile.name}) tersimpan. Tanggal Efektif (${target.effectiveDate || '-'}) & Tanggal Expired (${target.expiryDate || '-'}) tetap dipertahankan.`,
            },
          ],
        };

        const notif = makeWorkflowEvent({
          eventType: 'review_submitted',
          doc: updatedDoc,
          actorName: currentUser.name,
          actorId: currentUser.id,
          badgeLabel: `Review ${reviewYear}`,
          title: `Review Dokumen Disubmit (${outcomeLabel}): ${updatedDoc.title}`,
          description: `${payload.reviewerName.trim()} (${updatedDoc.unit}) mengirimkan Formulir Review Dokumen (${payload.formFile.name}). Rekomendasi: ${payload.recommendation.trim()}`,
          noteSummary: payload.notes.trim(),
          severity: needsRevision ? 'warning' : 'info',
          targetAction: 'review_dokumen',
          timestamp: nowLabel,
          recipientRoles: ['admin_qr'],
        });

        const auditEntry = makeAuditEntry({
          doc: updatedDoc,
          actor: currentUser,
          action: 'review',
          timestamp: nowLabel,
          previousStatus: `Review Terakhir: ${target.lastReviewedAt || '-'}`,
          newStatus: `Review ${reviewYear} · ${outcomeLabel}`,
          details: `${currentUser.name} menyelesaikan Review Dokumen "${updatedDoc.title}" (${updatedDoc.unit}) dengan hasil "${outcomeLabel}" dan mengunggah formulir ${payload.formFile.name} pada ${formatWibDateTime(nowLabel)}.`,
        });

        setState((prev) => ({
          ...prev,
          documents: prev.documents.map((d) => (d.id === target.id ? updatedDoc : d)),
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [notif, ...prev.workflowNotifications].slice(0, 120),
        }));

        if (auth.currentUser) {
          void saveFirestoreDocumentMetadata(updatedDoc, currentUser.role === 'admin_qr').catch(() => {});
          void saveFirestoreDocumentReview(reviewRecord, {
            docNumber: updatedDoc.docNumber,
            docTitle: updatedDoc.title,
            unit: updatedDoc.unit,
          }).catch(() => {});
        }

        addToast({
          type: 'success',
          title: 'Hasil Review Dokumen Tersimpan',
          description: needsRevision
            ? `Dokumen masuk ke alur revisi dengan formulir & berkas revisi terlampir.`
            : `Review tahun ${reviewYear} selesai tanpa perubahan. Tanggal efektif & expired tetap terjaga.`,
        });
        return { ok: true, record: reviewRecord };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan hasil review dokumen.' };
      }
    },
    [currentUser, state.documents, addToast, guardDirekturMutation]
  );

  const requestDocumentSocialization: AppStoreValue['requestDocumentSocialization'] = useCallback(
    (docId) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang mengirim Permintaan Sosialisasi Dokumen.' };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      const nowLabel = currentUtcTimestamp();
      const updatedDoc: HospitalDocument = {
        ...target,
        socializationStatus: 'menunggu_sosialisasi',
        socializationRequestedAt: nowLabel,
        socializationRequestedBy: currentUser.name,
        history: [
          ...target.history,
          {
            stage: target.stage,
            actorName: currentUser.name,
            actorRole: currentUser.title,
            timestamp: nowLabel,
            note: `Admin QR mengirim Permintaan Sosialisasi Dokumen ke Kanit Unit ${target.unit}. Status: MENUNGGU SOSIALISASI.`,
          },
        ],
      };

      const notif = makeWorkflowEvent({
        eventType: 'socialization_requested',
        doc: updatedDoc,
        actorName: currentUser.name,
        actorId: currentUser.id,
        badgeLabel: 'DOKUMEN MEMERLUKAN SOSIALISASI',
        title: `Dokumen Memerlukan Sosialisasi: ${updatedDoc.title}`,
        description: `Admin QR meminta Unit ${updatedDoc.unit} melaksanakan sosialisasi dokumen ${updatedDoc.docNumber || updatedDoc.title} dan mengunggah bukti sosialisasi ke Portal UMAN.`,
        severity: 'warning',
        targetAction: 'socialization',
        timestamp: nowLabel,
        recipientRoles: ['kanit'],
      });

      const auditEntry = makeAuditEntry({
        doc: updatedDoc,
        actor: currentUser,
        action: 'status_change',
        timestamp: nowLabel,
        previousStatus: target.socializationStatus || 'belum_disosialisasikan',
        newStatus: 'menunggu_sosialisasi',
        details: `${currentUser.name} mengirim Permintaan Sosialisasi Dokumen "${updatedDoc.title}" ke Unit ${updatedDoc.unit} pada ${formatWibDateTime(nowLabel)}.`,
      });

      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === docId ? updatedDoc : d)),
        auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
        workflowNotifications: [notif, ...prev.workflowNotifications].slice(0, 120),
      }));

      if (auth.currentUser) {
        void saveFirestoreDocumentMetadata(updatedDoc, true).catch(() => {});
      }

      addToast({
        type: 'success',
        title: 'Permintaan Sosialisasi Terkirim',
        description: `Notifikasi "DOKUMEN MEMERLUKAN SOSIALISASI" telah dikirim ke Kanit Unit ${target.unit}.`,
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const submitDocumentSocialization: AppStoreValue['submitDocumentSocialization'] = useCallback(
    async (docId, payload) => {
      if (guardDirekturMutation()) return { ok: false, error: DIREKTUR_READONLY_MESSAGE };
      if (!currentUser) return { ok: false, error: 'Anda harus masuk terlebih dahulu.' };
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      if (
        !payload.socializationDate.trim() ||
        !payload.method.trim() ||
        !payload.targetAudience.trim() ||
        !payload.materialSummary.trim()
      ) {
        return { ok: false, error: 'Tanggal, Metode, Sasaran, dan Ringkasan Materi Sosialisasi wajib diisi.' };
      }

      try {
        const nowLabel = currentUtcTimestamp();
        const umandId = target.linkedUmandId || `umand-soc-${target.id}-${Date.now()}`;
        let evidenceFileName = target.socializationRecord?.evidenceFileName;
        let evidenceVaultKey = target.socializationRecord?.evidenceVaultKey;

        if (payload.evidenceFile) {
          evidenceFileName = payload.evidenceFile.name;
          evidenceVaultKey = buildUmandPaketVaultKey(umandId);
          const dataUrl = await blobToBase64DataUrl(payload.evidenceFile);
          await putVaultFile({
            key: evidenceVaultKey,
            fileName: payload.evidenceFile.name,
            dataUrl,
            mimeType: payload.evidenceFile.type || 'application/pdf',
            updatedAt: nowLabel,
          });
        }

        const newUmand: UmandRecord = {
          id: umandId,
          eventTitle: `Sosialisasi ${target.category}: ${target.title}`,
          unit: target.unit,
          eventDate: payload.socializationDate,
          location: payload.location?.trim() || `${payload.method.trim()} · Unit ${target.unit}`,
          participantCount: Math.max(1, Number(payload.participantCount || 10)),
          undanganFile: evidenceFileName || `Undangan_Sosialisasi_${target.unit}.pdf`,
          materiFile: target.pdfFileName || target.wordFileName || `${target.title}.pdf`,
          absensiFile: evidenceFileName || `Absensi_Sosialisasi_${target.unit}.pdf`,
          notulenSummary: `[Metode: ${payload.method.trim()} | Sasaran: ${payload.targetAudience.trim()}] ${payload.materialSummary.trim()}${payload.notes.trim() ? ` | Catatan: ${payload.notes.trim()}` : ''}`,
          dokumentasiFile: evidenceFileName || '-',
          uploadedBundleFile: evidenceFileName,
          paketPdfVaultKey: evidenceVaultKey,
          inputMode: evidenceFileName ? 'upload' : 'input',
          sourceModule: 'document_release',
          relatedDocId: target.id,
          relatedDocNumber: target.docNumber,
          relatedDocTitle: target.title,
          relatedDocCategory: target.category,
          submittedBy: currentUser.name,
          createdAt: nowLabel,
        };

        const socRecord: DocumentSocializationRecord = {
          socializationDate: payload.socializationDate,
          method: payload.method.trim(),
          targetAudience: payload.targetAudience.trim(),
          materialSummary: payload.materialSummary.trim(),
          notes: payload.notes.trim(),
          evidenceFileName,
          evidenceVaultKey,
          submittedBy: currentUser.name,
          submittedByUserId: currentUser.id,
          submittedAt: nowLabel,
          linkedUmandId: umandId,
        };

        const updatedDoc: HospitalDocument = {
          ...target,
          socialized: true,
          socializedAt: payload.socializationDate,
          socializedBy: currentUser.name,
          linkedUmandId: umandId,
          socializationStatus: 'sosialisasi_selesai',
          socializationRecord: socRecord,
          history: [
            ...target.history,
            {
              stage: target.stage,
              actorName: currentUser.name,
              actorRole: currentUser.title,
              timestamp: nowLabel,
              note: `Tahap Sosialisasi Selesai (${payload.socializationDate} · ${payload.method.trim()} · Sasaran: ${payload.targetAudience.trim()}). Otomatis terintegrasi ke Portal UMAN.`,
            },
          ],
        };

        const notif = makeWorkflowEvent({
          eventType: 'socialization_completed',
          doc: updatedDoc,
          actorName: currentUser.name,
          actorId: currentUser.id,
          badgeLabel: 'SOSIALISASI SELESAI',
          title: `Sosialisasi Dokumen Selesai: ${updatedDoc.title}`,
          description: `${currentUser.name} (${updatedDoc.unit}) telah menyelesaikan sosialisasi (${payload.method.trim()}) pada ${payload.socializationDate} dan tersimpan di Portal UMAN.`,
          severity: 'info',
          targetAction: 'socialization',
          timestamp: nowLabel,
          recipientRoles: ['admin_qr'],
        });

        const auditEntry = makeAuditEntry({
          doc: updatedDoc,
          actor: currentUser,
          action: 'release',
          timestamp: nowLabel,
          previousStatus: target.socializationStatus || 'menunggu_sosialisasi',
          newStatus: 'sosialisasi_selesai',
          details: `${currentUser.name} menyelesaikan Tahap Sosialisasi Dokumen "${updatedDoc.title}" (${updatedDoc.unit}) dan otomatis merekam bukti ke Portal UMAN pada ${formatWibDateTime(nowLabel)}.`,
        });

        setState((prev) => ({
          ...prev,
          documents: prev.documents.map((d) => (d.id === docId ? updatedDoc : d)),
          umands: [newUmand, ...prev.umands.filter((u) => u.id !== umandId)],
          auditLogs: [auditEntry, ...prev.auditLogs].slice(0, 300),
          workflowNotifications: [notif, ...prev.workflowNotifications].slice(0, 120),
          readNotificationIds: Array.from(new Set([...prev.readNotificationIds, `notif-soc-${docId}`, `left-soc-${docId}`])),
        }));

        if (auth.currentUser) {
          void saveFirestoreDocumentMetadata(updatedDoc, currentUser.role === 'admin_qr').catch(() => {});
        }

        addToast({
          type: 'success',
          title: 'Sosialisasi Selesai & Tersimpan di Portal UMAN',
          description: `Status "${target.title}" diperbarui menjadi SOSIALISASI SELESAI dan Admin QR telah diberitahu.`,
        });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan data sosialisasi.' };
      }
    },
    [currentUser, state.documents, addToast, guardDirekturMutation]
  );

  const updateSocializationByQr: AppStoreValue['updateSocializationByQr'] = useCallback(
    (docId, patch) => {
      if (!currentUser || currentUser.role !== 'admin_qr') {
        return { ok: false, error: 'Hanya Admin QR yang berwenang mengedit data sosialisasi dokumen.' };
      }
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return { ok: false, error: 'Dokumen tidak ditemukan.' };
      const nowLabel = currentUtcTimestamp();
      const mergedRecord: DocumentSocializationRecord = {
        socializationDate: patch.socializationDate ?? target.socializationRecord?.socializationDate ?? currentWibToday(),
        method: patch.method ?? target.socializationRecord?.method ?? 'Rapat Unit / Sosialisasi Langsung',
        targetAudience: patch.targetAudience ?? target.socializationRecord?.targetAudience ?? `Seluruh Staf Unit ${target.unit}`,
        materialSummary: patch.materialSummary ?? target.socializationRecord?.materialSummary ?? '',
        notes: patch.notes ?? target.socializationRecord?.notes ?? '',
        evidenceFileName: patch.evidenceFileName ?? target.socializationRecord?.evidenceFileName,
        evidenceVaultKey: patch.evidenceVaultKey ?? target.socializationRecord?.evidenceVaultKey,
        submittedBy: target.socializationRecord?.submittedBy ?? currentUser.name,
        submittedByUserId: target.socializationRecord?.submittedByUserId ?? currentUser.id,
        submittedAt: target.socializationRecord?.submittedAt ?? nowLabel,
        linkedUmandId: target.socializationRecord?.linkedUmandId ?? target.linkedUmandId,
        updatedByQr: currentUser.name,
        updatedByQrAt: nowLabel,
      };
      const nextStatus = patch.status ?? target.socializationStatus;
      const updatedDoc: HospitalDocument = {
        ...target,
        socializationRecord: mergedRecord,
        socializationStatus: nextStatus,
        socialized: nextStatus === 'sosialisasi_selesai' ? true : target.socialized,
        socializedAt: mergedRecord.socializationDate,
      };
      setState((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === docId ? updatedDoc : d)),
        umands: prev.umands.map((u) =>
          u.id === mergedRecord.linkedUmandId
            ? {
                ...u,
                eventDate: mergedRecord.socializationDate,
                notulenSummary: `[Metode: ${mergedRecord.method} | Sasaran: ${mergedRecord.targetAudience}] ${mergedRecord.materialSummary}${mergedRecord.notes ? ` | Catatan: ${mergedRecord.notes}` : ''}`,
              }
            : u
        ),
      }));
      if (auth.currentUser) {
        void saveFirestoreDocumentMetadata(updatedDoc, true).catch(() => {});
      }
      addToast({
        type: 'success',
        title: 'Data Sosialisasi Diperbarui',
        description: `Perubahan sosialisasi "${target.title}" tersinkron ke Portal UMAN.`,
      });
      return { ok: true };
    },
    [currentUser, state.documents, addToast]
  );

  const resetDemoData = useCallback(() => {
    if (guardDirekturMutation()) return;
    if (!currentUser || currentUser.role !== 'admin_qr') return;
    const nowLabel = currentUtcTimestamp();
    const resetAudit = makeAccountAuditEntry({
      actor: currentUser,
      action: 'status_change',
      actionLabel: 'Reset Data Demo',
      targetAccount: currentUser,
      previousStatus: 'Data Demo Portal',
      newStatus: 'Reset Non-Akun',
      timestamp: nowLabel,
      details: `${currentUser.name} menjalankan Reset Data demo non-akun pada ${formatWibDateTime(nowLabel)}. Seluruh akun pengguna pada Daftar Akun tetap tersimpan permanen dan tidak berubah.`,
    });
    setState((prev) => ({
      users: prev.users,
      documents: mergeMhknPenomoranDataset(createSeedDocuments().map(normalizeDocument)),
      numberingRequests: [],
      masterUnits: DEFAULT_MASTER_UNITS,
      pokjaFiles: [],
      umands: createSeedUmands(),
      accreditation: createSeedAccreditation(),
      trainings: createSeedTrainings(),
      reminders: createSeedReminders(),
      auditLogs: [resetAudit, ...createSeedAuditLogs()].slice(0, 300),
      syncConfig: prev.syncConfig,
      syncLogs: [],
      notificationSettings: prev.notificationSettings ?? { nearExpiryDays: 90 },
      workflowNotifications: [],
      dismissedNotificationIds: [],
      readNotificationIds: [],
      activeUserId: currentUser?.id ?? prev.activeUserId,
    }));
    addToast({
      type: 'info',
      title: 'Data Demo Non-Akun Direset',
      description:
        'Dokumen dan log demo dikembalikan ke kondisi awal. Seluruh akun pengguna tetap tersimpan permanen.',
    });
  }, [currentUser, addToast, guardDirekturMutation]);

  const value: AppStoreValue = {
    users: state.users,
    documents: state.documents,
    visibleDocuments,
    numberingRequests: state.numberingRequests,
    masterUnits: state.masterUnits,
    allUnits,
    pokjaFiles: state.pokjaFiles,
    umands: state.umands,
    accreditation: state.accreditation,
    notificationSettings: state.notificationSettings,
    trainings: state.trainings,
    reminders: state.reminders,
    auditLogs: state.auditLogs,
    syncConfig: state.syncConfig,
    syncLogs: state.syncLogs,
    workflowNotifications: state.workflowNotifications,
    officialCcAsset,
    officialUcAsset,
    dismissedNotificationIds: state.dismissedNotificationIds,
    readNotificationIds: state.readNotificationIds,
    currentUser,
    activeModule,
    docSubTab,
    projectSubTab,
    filesPreset,
    focusedDocId,
    toasts,
    addToast,
    dismissToast,
    setActiveModule,
    setDocSubTab,
    setProjectSubTab,
    setFilesPreset,
    jumpToDocuments,
    jumpToProject,
    openDocumentById,
    clearFocusedDoc,
    dismissNotification,
    clearNotifications,
    restoreNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    loginWithCredentials,
    loginWithGoogle,
    isFirebaseAuthenticated,
    logout,
    createDocument,
    submitNumberingRequest,
    issueNumberingRequest,
    rejectNumberingRequest,
    updateDocument,
    updateOfficialSpoMeta,
    kanitReviseDocument,
    qrUpdateDocument,
    approverUpdateDocument,
    submitDraftToApprover,
    submitKadepDecision,
    submitKadivDecision,
    submitApproverDecision,
    submitQrReview,
    saveReviewerRevisionDraft,
    uploadSignedPackage,
    updateManualSignatureStatus,
    verifyAndReleaseDocument,
    uploadOfficialCcAsset,
    removeOfficialCcAsset,
    applyControlCopyStamp,
    downloadUncontrolledCopyPdf,
    resolveDocBinary,
    resolveVaultBinaryByKey,
    recordDocumentAccess,
    runPeriodicEvaluation,
    markAnnualReviewVerified,
    updateNotificationSettings,
    uploadLegacyMasterPdf,
    updateMasterDocumentMeta,
    submitDocumentReview,
    requestDocumentSocialization,
    submitDocumentSocialization,
    updateSocializationByQr,
    createUmand,
    saveDocumentUmand,
    updateUmandRecord,
    cancelDocumentUmand,
    linkAccreditationDocument,
    addPokjaFile,
    deletePokjaFile,
    addMasterUnit,
    updateMasterUnit,
    toggleMasterUnitActive,
    createTraining,
    updateTraining,
    toggleTrainingStatus,
    deleteTraining,
    accountStorageStatus,
    refreshAccountsFromServer,
    createUserAccount,
    updateUserAccount,
    resetUserPassword,
    deleteUserAccount,
    toggleUserActive,
    sendReminderEmail,
    updateSyncConfig,
    saveSyncConfig,
    syncWithGoogleAppsScript,
    retryFailedSync,
    clearSyncLogs,
    importDocumentsFromSpreadsheet,
    resetDemoData,
  };

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
};

export function useAppStore(): AppStoreValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppStoreProvider');
  return ctx;
}

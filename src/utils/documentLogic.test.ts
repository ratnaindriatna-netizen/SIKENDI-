import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import {
  DIREKTUR_READONLY_MESSAGE,
  PENDING_DOC_NUMBER_LABEL,
  REGULATION_FOLDER_ORDER,
  UNKNOWN_VISIT_UNIT_LABEL,
  analyzeDocumentHealth,
  applyEvaluationDecision,
  areAllManualSignaturesVerified,
  buildApprovalAgingMonitoring,
  buildControlledDocumentUrl,
  buildDepartmentActivity12m,
  buildDocumentExpiryTimeline,
  buildDocumentVisitList,
  buildLoginNotificationSummary,
  buildMonthlyUsageTrends,
  buildPortalNotifications,
  buildRoleLeftNotifications,
  buildTitleSyncedFileName,
  buildUnitBreakdownChartData,
  buildUnitComplianceChartData,
  canAccessModule,
  canApproveForUnit,
  canApproveKadep,
  canApproveKadiv,
  canCreateRegulation,
  canEditDocumentContent,
  canEditUnit,
  canFinalizeDocumentRelease,
  canInputForUnit,
  canManageCopyStamps,
  canManageDocNumber,
  canManageExpiryDate,
  canManageMasterUnits,
  canManageRevisionHistory,
  canReviewQr,
  canViewControlCopyAnalytics,
  canViewDocument,
  createDefaultManualSignatures,
  filterAuditLogs,
  getAllowedInputUnits,
  getDocumentCategoryLabel,
  getDocumentWorkflowPolicy,
  getInitialSubmissionStage,
  getNextDocumentNumber,
  getRegulationFolderLabel,
  getReleaseMilestones,
  getReturnTargetStage,
  getWorkflowStageLabel,
  hasCompleteDraftFilePair,
  hasCompleteSignedReleasePackage,
  incrementVersion,
  isDuplicateDocumentNumber,
  isValidNotulenPdfFileName,
  migrateLegacyStage,
  normalizeUserRole,
  searchGlobalEntities,
  semanticIncidentSearch,
  validateStageTransition,
} from './documentLogic';
import {
  applyCcStampToPdfBytes,
  computeProportionalCcDimensions,
  generateCcStampedEditableDocxBytes,
  processOfficialCcForDocument,
  readImageDimensionsFromBytes,
  uint8ArrayToBase64,
  type LoadedOfficialCcAsset,
} from './ccStampService';
import {
  buildDocFileVaultKey,
  deleteVaultFile,
  getVaultFile,
  putVaultFile,
} from './fileVault';
import { buildMonthlyReportJson } from './pdfService';
import {
  buildAuditLogsExcelWorkbook,
  buildDocumentsExcelWorkbook,
} from './excelService';
import {
  diffInWibCalendarDays,
  formatWibCompactClock,
  formatWibDateOnly,
  formatWibDateTime,
  formatWibFullDate,
  formatWibLiveClock,
  formatWibShortDate,
  getWibDateKey,
  getWibGreeting,
} from './wibTime';
import { generateSpoDocxBlob } from './spoGenerator';
import {
  generateOfficialTemplateDocxBlob,
  generateOfficialTemplateDocxBytes,
} from './officialTemplateDocxGenerator';
import {
  mergeUmandEvidencePdfs,
  uint8ArrayToPdfDataUrl,
} from './umanPdfMerger';
import {
  MAX_UPLOAD_FILE_BYTES,
  categoryRequiresCover,
  inspectDocxStructure,
  validateUploadFile,
} from './wordToPdfConverter';
import {
  generateKebijakanDocxBlob,
  generateKebijakanPdfDataUri,
} from './kebijakanGenerator';
import {
  DEFAULT_MASTER_UNITS,
  OFFICIAL_DEPARTMENT_UNIT_CODES,
  OFFICIAL_DIVISIONS,
  OFFICIAL_POKJA_LIST,
  getAllAvailableUnits,
} from '../data/masterData';
import {
  HOSPITAL_UNITS,
  type AccreditationItem,
  type DocumentAuditEntry,
  type HospitalDocument,
  type KebijakanDocumentData,
  type QrTraining,
  type SpoDocumentData,
  type UmandRecord,
  type UserAccount,
  type WorkflowEventNotification,
} from '../types/qr';

const refDate = new Date('2026-11-26T00:00:00.000Z');

const sampleDoc = (overrides: Partial<HospitalDocument> = {}): HospitalDocument => ({
  id: 'doc-1',
  docNumber: '005/SPO/IGD/MHKN/2025',
  sequenceNumber: 5,
  title: 'SPO Penanganan Pasien Risiko Jatuh di IGD',
  category: 'SPO',
  unit: 'IGD',
  version: 'v1.0',
  inputType: 'baru',
  description: 'Prosedur asesmen dan tindakan segera jika terjadi insiden pasien jatuh.',
  tags: ['pasien jatuh', 'risiko jatuh', 'skp 6', 'igd'],
  fileName: 'SPO_Pasien_Jatuh_IGD.pdf',
  fileType: 'PDF',
  wordFileName: 'SPO_Pasien_Jatuh_IGD.docx',
  pdfFileName: 'SPO_Pasien_Jatuh_IGD.pdf',
  finalWordFileName: 'SPO_Pasien_Jatuh_IGD_FINAL.docx',
  signedPdfFileName: 'SPO_Pasien_Jatuh_IGD_SIGNED.pdf',
  fileRevisions: [
    {
      id: 'rev-1',
      version: 'v1.0',
      stageLabel: 'Rilis Aktif',
      wordFileName: 'SPO_Pasien_Jatuh_IGD_FINAL.docx',
      pdfFileName: 'SPO_Pasien_Jatuh_IGD_SIGNED.pdf',
      isSignedScan: true,
      uploadedBy: 'Ns. Ratna Dewi, S.Kep',
      uploadedAt: '2025-01-14 14:00',
    },
  ],
  createdAt: '2025-01-10',
  effectiveDate: '2025-01-15',
  expiryDate: '2028-01-15',
  lastReviewedAt: '2026-06-01',
  createdBy: 'Ns. Ratna Dewi, S.Kep',
  stage: 'evaluation',
  workflowSubStatus: 'rilis',
  assignedReviewer: 'dr. Hendra Wijaya, MARS',
  assignedApproverUnit: 'Kadept Pelayanan Medis',
  manualSignatures: createDefaultManualSignatures(
    'IGD',
    'Ns. Ratna Dewi, S.Kep',
    'dr. Bambang Sutrisno, Sp.EM',
    'dr. Arifin Hidayat, MARS',
    'sudah_ditandatangani'
  ),
  approverWorkflowApproved: true,
  distributed: true,
  ccUnits: ['IGD', 'Keperawatan'],
  socialized: true,
  visitorsCount: 12,
  accessLogs: [],
  history: [],
  ...overrides,
});

const adminUser: UserAccount = {
  id: 'u-admin',
  name: 'dr. Hendra Wijaya',
  email: 'qr.admin@mayapadahospital.com',
  password: 'demo',
  role: 'admin_qr',
  positionLevel: 'admin_qr',
  title: 'Admin QR',
  unit: 'QR',
  active: true,
  createdAt: '2025-01-01',
};

const approverUser: UserAccount = {
  id: 'u-kadept-medis',
  name: 'dr. Bambang Sutrisno, Sp.EM',
  email: 'kadept.medis@mayapadahospital.com',
  password: 'demo',
  role: 'kadep',
  positionLevel: 'kadept',
  title: 'Kepala Departemen Medis',
  unit: 'IGD',
  managedUnits: ['IGD', 'ICU'],
  active: true,
  createdAt: '2025-01-01',
};

const kadivUserFixture: UserAccount = {
  id: 'u-kadiv-medis',
  name: 'dr. Suryani Kusuma, MARS',
  email: 'kadiv.medis@mayapadahospital.com',
  password: 'demo',
  role: 'kadiv',
  positionLevel: 'kadiv',
  title: 'Kepala Divisi Medis',
  unit: 'IGD',
  managedUnits: ['IGD', 'ICU', 'Farmasi'],
  active: true,
  createdAt: '2025-01-01',
};

const direkturUserFixture: UserAccount = {
  id: 'u-direktur-mhkn',
  name: 'dr. Deasy Sugesty, MARS',
  email: 'direktur@mayapadahospital.com',
  password: 'demo',
  role: 'direktur',
  positionLevel: 'direktur',
  title: 'Direktur Mayapada Hospital Kuningan',
  unit: 'Direksi',
  active: true,
  createdAt: '2025-01-01',
};

const kanitUser: UserAccount = {
  id: 'u-igd',
  name: 'Ns. Ratna Dewi',
  email: 'kanit.igd@mayapadahospital.com',
  password: 'demo',
  role: 'kanit',
  positionLevel: 'kanit',
  title: 'Kepala Unit IGD',
  unit: 'IGD',
  active: true,
  createdAt: '2025-01-01',
};

const nonKanitStaffUser: UserAccount = {
  id: 'u-staff-igd',
  name: 'Ns. Rina Kartika',
  email: 'staff.igd@mayapadahospital.com',
  password: 'demo',
  role: 'kanit',
  positionLevel: 'staff',
  title: 'Perawat Pelaksana IGD',
  unit: 'IGD',
  active: true,
  createdAt: '2025-01-01',
};

const otherKanitUser: UserAccount = {
  id: 'u-farmasi',
  name: 'apt. Dewi Lestari',
  email: 'kanit.farmasi@mayapadahospital.com',
  password: 'demo',
  role: 'kanit',
  positionLevel: 'kanit',
  title: 'Kepala Unit Farmasi',
  unit: 'Farmasi',
  active: true,
  createdAt: '2025-01-01',
};

test('analyzeDocumentHealth classifies active, H-6, H-3, H-1, annual review, expired, and obsolete correctly', () => {
  const active = analyzeDocumentHealth(sampleDoc({ expiryDate: '2028-06-01', lastReviewedAt: '2026-08-01' }), refDate);
  assert.equal(active.status, 'berlaku');
  assert.equal(active.colorTone, 'green');
  assert.equal(active.expiryWindow, null);
  assert.equal(active.annualReviewDue, false);

  const h6 = analyzeDocumentHealth(sampleDoc({ expiryDate: '2027-04-20', lastReviewedAt: '2026-08-01' }), refDate);
  assert.equal(h6.status, 'mendekati_expired');
  assert.equal(h6.expiryWindow, 'H-6 Bulan');
  assert.equal(h6.colorTone, 'amber');

  const h3 = analyzeDocumentHealth(sampleDoc({ expiryDate: '2027-01-30', lastReviewedAt: '2026-08-01' }), refDate);
  assert.equal(h3.status, 'mendekati_expired');
  assert.equal(h3.expiryWindow, 'H-3 Bulan');

  const h1 = analyzeDocumentHealth(sampleDoc({ expiryDate: '2026-12-15', lastReviewedAt: '2026-08-01' }), refDate);
  assert.equal(h1.status, 'mendekati_expired');
  assert.equal(h1.expiryWindow, 'H-1 Bulan');

  const annual = analyzeDocumentHealth(sampleDoc({ expiryDate: '2028-09-01', lastReviewedAt: '2025-10-01' }), refDate);
  assert.equal(annual.status, 'perlu_review');
  assert.equal(annual.annualReviewDue, true);
  assert.equal(annual.colorTone, 'amber');

  const expired = analyzeDocumentHealth(sampleDoc({ expiryDate: '2026-10-01' }), refDate);
  assert.equal(expired.status, 'expired');
  assert.equal(expired.colorTone, 'red');

  const obsolete = analyzeDocumentHealth(sampleDoc({ stage: 'archived' }), refDate);
  assert.equal(obsolete.status, 'obsolete');
  assert.equal(obsolete.colorTone, 'red');
});

test('getNextDocumentNumber continues sequence and supports Program Kerja & Laporan Evaluasi', () => {
  const existing = [
    sampleDoc({ id: '1', category: 'SPO', unit: 'IGD', docNumber: '005/SPO/IGD/MHKN/2025', sequenceNumber: 5 }),
    sampleDoc({ id: '2', category: 'SPO', unit: 'IGD', docNumber: '042/SPO/IGD/MHKN/2024', sequenceNumber: 42 }),
  ];

  const nextAuto = getNextDocumentNumber(existing, 'SPO', 'IGD', 2026);
  assert.equal(nextAuto.sequenceNumber, 43);
  assert.equal(nextAuto.docNumber, '043/SPO/IGD/MHKN/2026');

  const progja = getNextDocumentNumber(existing, 'Program Kerja', 'IGD', 2026);
  assert.equal(progja.docNumber, '001/PRK/IGD/MHKN/2026');

  const lapeval = getNextDocumentNumber(existing, 'Laporan Evaluasi', 'Farmasi', 2026);
  assert.equal(lapeval.docNumber, '001/LEV/PHA/MHKN/2026');

  const manual = getNextDocumentNumber(existing, 'SPO', 'IGD', 2026, '108/SPO/IGD/MHKN/2023');
  assert.equal(manual.sequenceNumber, 108);
  assert.equal(manual.docNumber, '108/SPO/IGD/MHKN/2023');
});

test('RBAC enforces KANIT-only creation, Approver managedUnits scoping, Admin QR exclusive modules, and ready_to_print visibility isolation', () => {
  assert.equal(canAccessModule(adminUser, 'accounts'), true);
  assert.equal(canAccessModule(adminUser, 'timesheets'), true);
  assert.equal(canAccessModule(adminUser, 'audit_log'), true);
  assert.equal(canAccessModule(adminUser, 'sync_db'), true);
  assert.equal(canViewControlCopyAnalytics(adminUser), true);

  assert.equal(canAccessModule(kanitUser, 'dashboard'), true);
  assert.equal(canAccessModule(kanitUser, 'documents'), true);
  assert.equal(canAccessModule(kanitUser, 'project'), true);
  assert.equal(canAccessModule(kanitUser, 'accounts'), false);
  assert.equal(canAccessModule(kanitUser, 'timesheets'), false);
  assert.equal(canAccessModule(kanitUser, 'audit_log'), false);
  assert.equal(canAccessModule(kanitUser, 'sync_db'), false);
  assert.equal(canViewControlCopyAnalytics(kanitUser), false);

  // Revisi Ketiga: Admin QR, Approver, and User/KANIT may all create unit regulations (non-KANIT staff still blocked)
  assert.equal(canCreateRegulation(kanitUser), true);
  assert.equal(canCreateRegulation(adminUser), true);
  assert.equal(canCreateRegulation(approverUser), true);
  assert.equal(canCreateRegulation(nonKanitStaffUser), false);
  // Expiry date & CC/UNCC management strictly Admin QR only
  assert.equal(canManageExpiryDate(adminUser), true);
  assert.equal(canManageExpiryDate(approverUser), false);
  assert.equal(canManageExpiryDate(kanitUser), false);
  assert.equal(canManageCopyStamps(adminUser), true);
  assert.equal(canManageCopyStamps(approverUser), false);
  assert.equal(canManageCopyStamps(kanitUser), false);

  // Approver only approves units in managedUnits
  assert.equal(canApproveForUnit(approverUser, 'IGD'), true);
  assert.equal(canApproveForUnit(approverUser, 'ICU'), true);
  assert.equal(canApproveForUnit(approverUser, 'Farmasi'), false);
  assert.equal(canApproveForUnit(kanitUser, 'IGD'), false);

  assert.equal(canEditUnit(kanitUser, 'IGD'), true);
  assert.equal(canEditUnit(kanitUser, 'ICU'), false);
  assert.equal(canEditUnit(adminUser, 'ICU'), true);

  // Ready-to-print ("Disetujui QR – Siap Dicetak") visible to Admin QR, owner-unit KANIT, and managing Approver
  const readyDoc = sampleDoc({ unit: 'IGD', stage: 'ready_to_print', workflowSubStatus: 'disetujui_qr_siap_cetak' });
  const readyFarmasiDoc = sampleDoc({ unit: 'Farmasi', stage: 'ready_to_print', workflowSubStatus: 'disetujui_qr_siap_cetak' });
  assert.equal(canViewDocument(adminUser, readyDoc), true);
  assert.equal(canViewDocument(kanitUser, readyDoc), true);
  assert.equal(canViewDocument(approverUser, readyDoc), true);
  assert.equal(canViewDocument(approverUser, readyFarmasiDoc), false);
  assert.equal(canViewDocument(otherKanitUser, readyDoc), false);
  assert.equal(canViewDocument(nonKanitStaffUser, readyDoc), false);
});

test('Manual 3-signature verification and mandatory Word + PDF file pairs enforce hard release gates', () => {
  const pendingDoc = sampleDoc({
    stage: 'pending_verification',
    wordFileName: 'SPO_IGD.docx',
    pdfFileName: 'SPO_IGD.pdf',
    finalWordFileName: 'SPO_IGD_FINAL.docx',
    signedPdfFileName: 'SPO_IGD_SIGNED.pdf',
    manualSignatures: createDefaultManualSignatures(
      'IGD',
      'Ns. Ratna',
      'dr. Bambang',
      'dr. Arifin',
      'menunggu_ttd'
    ),
  });

  assert.equal(hasCompleteDraftFilePair(pendingDoc), true);
  // Hard release gate blocks release until all 3 manual signatures are verified!
  assert.equal(areAllManualSignaturesVerified(pendingDoc.manualSignatures), false);
  assert.equal(hasCompleteSignedReleasePackage(pendingDoc), false);

  // Missing Word file fails draft pair check
  const missingWordDoc = sampleDoc({ wordFileName: undefined });
  assert.equal(hasCompleteDraftFilePair(missingWordDoc), false);

  // All 3 signatures verified + final Word + signed PDF passes hard release gate
  const allVerified = createDefaultManualSignatures(
    'IGD',
    'Ns. Ratna',
    'dr. Bambang',
    'dr. Arifin',
    'sudah_ditandatangani'
  );
  assert.equal(areAllManualSignaturesVerified(allVerified), true);
  assert.equal(
    hasCompleteSignedReleasePackage({ ...pendingDoc, manualSignatures: allVerified }),
    true
  );
});

test('applyEvaluationDecision handles Revision/Renewal version bump, resets 3 manual signatures, and Obsolete archival', () => {
  assert.equal(incrementVersion('v1.0'), 'v2.0');
  assert.equal(incrementVersion('v2.3'), 'v3.0');

  const base = sampleDoc({ version: 'v1.0', stage: 'evaluation' });
  const revised = applyEvaluationDecision(base, 'revision', adminUser, 'Update regulasi Kemenkes', '2026-11-26T08:00:00.000Z');
  assert.equal(revised.version, 'v2.0');
  assert.equal(revised.stage, 'draft');
  assert.equal(areAllManualSignaturesVerified(revised.manualSignatures), false);
  assert.equal(revised.history.length, 1);

  const archived = applyEvaluationDecision(base, 'obsolete', adminUser, 'Digabung ke SPO baru', '2026-11-26T08:00:00.000Z');
  assert.equal(archived.stage, 'archived');
  assert.ok(archived.obsoleteReason?.includes('Digabung'));
});

test('generateSpoDocxBlob creates a real valid editable .docx (ZIP/OOXML) binary blob', async () => {
  const spo: SpoDocumentData = {
    title: 'SPO Triase Pasien Gawat Darurat',
    docNumber: '001/SPO/IGD/MHKN/2026',
    unit: 'IGD',
    issueDate: '2026-01-10',
    effectiveDate: '2026-01-15',
    revisionNumber: '00',
    level: 'Department',
    spoCategory: 'Clinical',
    preparedBy: { name: 'Ns. Ratna Dewi, S.Kep', title: 'Kepala Unit IGD' },
    approvedBy: { name: 'dr. Bambang Sutrisno, Sp.EM', title: 'Kepala Departemen Medis' },
    establishedBy: { name: 'dr. Arifin Hidayat, MARS', title: 'Direktur Rumah Sakit' },
    definition: 'Triase adalah proses pemilahan pasien berdasarkan kegawatdaruratan klinis.',
    purpose: 'Menjamin pasien gawat darurat mendapatkan penanganan cepat dan tepat.',
    policy: 'SK Direktur MHKN tentang Pelayanan Gawat Darurat Terpadu.',
    procedure: '1. Lakukan penilaian primer ABC.\n2. Tentukan kategori ESI 1-5.\n3. Dokumentasikan di RME.',
    relatedUnits: 'IGD, ICU, Rawat Inap, Rekam Medis',
    references: 'Permenkes No. 47 Tahun 2018 tentang Pelayanan Kegawatdaruratan.',
    relatedDocuments: 'Formulir Asesmen Triase IGD.',
    revisionHistory: [
      {
        id: 'r1',
        docNumber: '001/SPO/IGD/MHKN/2026',
        revisionNumber: '00',
        changeSummary: 'Penerbitan perdana sesuai standar STARKES 2026.',
      },
    ],
  };

  const blob = await generateSpoDocxBlob(spo);
  assert.ok(blob.size > 2000, 'Generated DOCX blob must be non-trivial in size');
  const buf = new Uint8Array(await blob.arrayBuffer());
  // DOCX is an OpenXML ZIP container starting with magic bytes "PK" (0x50 0x4B)
  assert.equal(buf[0], 0x50);
  assert.equal(buf[1], 0x4b);
});

test('semanticIncidentSearch finds relevant documents and quick actions for clinical incidents', () => {
  const docs = [
    sampleDoc({ id: 'd-fall', title: 'SPO Pencegahan dan Penanganan Pasien Jatuh', tags: ['pasien jatuh', 'risiko jatuh'] }),
    sampleDoc({ id: 'd-power', unit: 'FMS/GA', title: 'SPO Kedaruratan Listrik Padam dan Aktivasi Genset', tags: ['listrik padam', 'genset', 'ups'] }),
  ];

  const fallRes = semanticIncidentSearch('pasien jatuh', docs);
  assert.equal(fallRes.matches[0]?.documentId, 'd-fall');
  assert.ok(fallRes.quickActions.length >= 2);

  const powerRes = semanticIncidentSearch('listrik padam', docs);
  assert.equal(powerRes.matches[0]?.documentId, 'd-power');
});

test('buildMonthlyUsageTrends returns 12 months and reflects live audit entries', () => {
  const docs = [sampleDoc({ id: 'd1', unit: 'IGD' })];
  const base = buildMonthlyUsageTrends(docs, [], 'ALL', refDate);
  assert.equal(base.length, 12);
  assert.equal(base[11].monthKey, '2026-11');

  const liveLogs: DocumentAuditEntry[] = [
    {
      id: 'a1',
      docId: 'd1',
      docNumber: '005/SPO/IGD/MHKN/2025',
      docTitle: 'SPO Test',
      docUnit: 'IGD',
      action: 'download',
      actionLabel: 'Unduh Salinan',
      actorId: 'u-igd',
      actorName: 'Ns. Ratna',
      actorRole: 'Kanit IGD',
      actorUnit: 'IGD',
      timestamp: '2026-11-25 10:00',
      details: 'Download test',
    },
  ];
  const withLog = buildMonthlyUsageTrends(docs, liveLogs, 'ALL', refDate);
  assert.equal(withLog[11].downloads, base[11].downloads + 1);
});

test('buildDepartmentActivity12m aggregates across all 8 hospital units and filterAuditLogs filters accurately', () => {
  const docs = [sampleDoc({ id: 'd1', unit: 'IGD', visitorsCount: 25 })];
  const logs: DocumentAuditEntry[] = [
    {
      id: 'a1',
      docId: 'd1',
      docNumber: '005/SPO/IGD/MHKN/2025',
      docTitle: 'SPO Pasien Jatuh',
      docUnit: 'IGD',
      action: 'approval',
      actionLabel: 'Persetujuan Alur',
      actorId: 'u-admin',
      actorName: 'dr. Hendra',
      actorRole: 'Admin QR',
      actorUnit: 'QR',
      timestamp: '2026-11-26 08:00',
      details: 'Disetujui Kadept Medis',
    },
    {
      id: 'a2',
      docId: 'd2',
      docNumber: '002/KEB/FMS/MHKN/2025',
      docTitle: 'Kebijakan B3',
      docUnit: 'FMS/GA',
      action: 'view',
      actionLabel: 'Melihat Dokumen',
      actorId: 'u-igd',
      actorName: 'Ns. Ratna',
      actorRole: 'Kanit IGD',
      actorUnit: 'IGD',
      timestamp: '2026-11-26 09:00',
      details: 'Melihat dokumen',
    },
  ];

  const dept = buildDepartmentActivity12m(docs, logs);
  assert.equal(dept.length, HOSPITAL_UNITS.length);
  const igd = dept.find((d) => d.unit === 'IGD');
  assert.ok(igd && igd.views >= 25 && igd.approvals >= 1);

  assert.equal(filterAuditLogs(logs, { action: 'approval' }).length, 1);
  assert.equal(filterAuditLogs(logs, { unit: 'FMS/GA' }).length, 1);
  assert.equal(filterAuditLogs(logs, { query: 'Hendra' }).length, 1);
});

test('buildPortalNotifications captures expiration and 6-stage workflow deadline alerts sorted by urgency', () => {
  const docs = [
    sampleDoc({
      id: 'doc-safe',
      stage: 'evaluation',
      expiryDate: '2029-01-01',
      lastReviewedAt: '2026-09-01',
    }),
    sampleDoc({
      id: 'doc-h1',
      stage: 'evaluation',
      expiryDate: '2026-12-10',
      lastReviewedAt: '2026-09-01',
    }),
    sampleDoc({
      id: 'doc-approver',
      stage: 'kadep_review',
      workflowSubStatus: 'menunggu_kadep',
      createdAt: '2026-11-22',
    }),
    sampleDoc({
      id: 'doc-ready',
      stage: 'ready_to_print',
      workflowSubStatus: 'disetujui_qr_siap_cetak',
      createdAt: '2026-11-24',
    }),
    sampleDoc({
      id: 'doc-archived',
      stage: 'archived',
      expiryDate: '2025-01-01',
    }),
  ];

  const notifications = buildPortalNotifications(docs, refDate);
  assert.equal(notifications.length, 3);
  assert.ok(notifications.some((n) => n.category === 'expiry' && n.docId === 'doc-h1' && n.severity === 'critical'));
  assert.ok(notifications.some((n) => n.category === 'approval' && n.docId === 'doc-approver'));
  assert.ok(notifications.some((n) => n.category === 'approval' && n.docId === 'doc-ready'));
  assert.equal(notifications[0].severity, 'critical');
});

test('searchGlobalEntities searches across documents, projects (accreditation/Portal UMAN/training), and users', () => {
  const docs = [sampleDoc({ id: 'd-igd', title: 'SPO Triase IGD', unit: 'IGD' })];
  const accreditation: AccreditationItem[] = [
    {
      id: 'acc-1',
      standardCode: 'SKP 6',
      pokja: 'SKP',
      requirementTitle: 'Pengurangan Risiko Pasien Jatuh',
      requiredCategory: 'SPO',
      ownerUnit: 'IGD',
    },
  ];
  const umands: UmandRecord[] = [
    {
      id: 'umd-1',
      eventTitle: 'Sosialisasi SPO Triase IGD',
      unit: 'IGD',
      eventDate: '2026-11-10',
      location: 'Aula Lantai 3',
      undanganFile: 'u.pdf',
      materiFile: 'm.pdf',
      absensiFile: 'a.pdf',
      notulenSummary: 'Ringkasan rapat',
      dokumentasiFile: '', // Optional photo
      participantCount: 24,
      submittedBy: 'Ns. Ratna',
      createdAt: '2026-11-10',
    },
  ];
  const trainings: QrTraining[] = [
    {
      id: 'trn-1',
      title: 'Pelatihan Audit Internal IGD',
      date: '2026-12-02',
      trainer: 'dr. Hendra Wijaya',
      targetUnits: ['IGD'],
      materialFile: 'mat.pdf',
      status: 'Terjadwal',
      participants: 30,
      notes: 'Wajib',
    },
  ];
  const users: UserAccount[] = [adminUser, kanitUser];

  const res = searchGlobalEntities({
    query: 'IGD',
    documents: docs,
    accreditation,
    umands,
    trainings,
    users,
  });

  assert.equal(res.documents.length, 1);
  assert.equal(res.projects.length, 3);
  assert.equal(res.users.length, 1);
  assert.equal(res.users[0].id, 'u-igd');
});

test('buildControlledDocumentUrl encodes unique official controlled document deep-link parameters', () => {
  const doc = sampleDoc({
    id: 'doc-42',
    docNumber: '042/SPO/IGD/MHKN/2026',
    unit: 'IGD',
    version: 'v2.0',
  });
  const url = buildControlledDocumentUrl(doc, 'https://qr-portal.mayapadahospital.com');
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://qr-portal.mayapadahospital.com');
  assert.equal(parsed.searchParams.get('doc'), 'doc-42');
  assert.equal(parsed.searchParams.get('ref'), '042/SPO/IGD/MHKN/2026');
  assert.equal(parsed.searchParams.get('unit'), 'IGD');
  assert.equal(parsed.searchParams.get('v'), 'v2.0');
});

test('buildMonthlyReportJson compiles current KPI metrics, charts datasets, and complete document statuses', () => {
  const docs = [
    sampleDoc({ id: 'd-ok', unit: 'IGD', expiryDate: '2028-06-01', lastReviewedAt: '2026-08-01', visitorsCount: 40 }),
    sampleDoc({ id: 'd-near', unit: 'ICU', category: 'Kebijakan', expiryDate: '2026-12-20', lastReviewedAt: '2026-08-01', visitorsCount: 15 }),
    sampleDoc({ id: 'd-appr', unit: 'Farmasi', stage: 'qr_review', visitorsCount: 5 }),
  ];

  const payload = buildMonthlyReportJson({
    documents: docs,
    umands: [],
    auditLogs: [],
    generatedBy: 'dr. Hendra Wijaya, MARS',
    generatedRole: 'Admin QR',
    referenceDate: refDate,
  });

  assert.equal(payload.metrics.totalDocuments, 3);
  assert.equal(payload.metrics.activeDocuments, 1);
  assert.equal(payload.metrics.nearExpiryDocuments, 1);
  assert.equal(payload.metrics.waitingApproval, 1);
  assert.equal(payload.metrics.totalVisitors, 60);
  assert.equal(payload.charts.unitBreakdown.length, HOSPITAL_UNITS.length);
  assert.equal(payload.charts.usageTrends12m.length, 12);
  assert.equal(payload.charts.departmentActivity12m.length, HOSPITAL_UNITS.length);
  assert.equal(payload.documentStatuses.length, 3);
});

test('excelService builds multi-sheet XLSX workbooks for Document Management and Audit Logs', () => {
  const docs = [sampleDoc({ id: 'd-xlsx', docNumber: '012/SPO/KEP/MHKN/2025' })];
  const docWb = buildDocumentsExcelWorkbook(docs, 'Semua Unit', refDate);
  assert.deepEqual(docWb.SheetNames, ['Daftar Dokumen', 'Ringkasan Unit']);
  assert.ok(docWb.Sheets['Daftar Dokumen']['!ref']);

  const logs: DocumentAuditEntry[] = [
    {
      id: 'log-1',
      docId: 'd-xlsx',
      docNumber: '012/SPO/KEP/MHKN/2025',
      docTitle: 'SPO Pengkajian Keperawatan',
      docUnit: 'Keperawatan',
      action: 'approval',
      actionLabel: 'Persetujuan Alur',
      actorId: 'u-admin',
      actorName: 'dr. Hendra Wijaya, MARS',
      actorRole: 'Admin QR',
      actorUnit: 'QR',
      timestamp: '2026-11-26 11:00',
      details: 'Verifikasi 3 tanda tangan manual lengkap',
    },
  ];
  const auditWb = buildAuditLogsExcelWorkbook(logs, refDate);
  assert.deepEqual(auditWb.SheetNames, ['Document Audit Log', 'Ringkasan Aksi']);
  assert.ok(auditWb.Sheets['Document Audit Log']['!ref']);
});

test('validateStageTransition enforces multi-tier workflow order and blocks skipping stages or unauthorized roles', () => {
  const draftDoc = sampleDoc({ stage: 'draft', unit: 'IGD' });
  // Cannot jump directly from draft to evaluation
  assert.equal(validateStageTransition(draftDoc, 'evaluation', adminUser).ok, false);
  // KANIT submits draft -> kadep_review (cannot jump straight to qr_review)
  assert.equal(validateStageTransition(draftDoc, 'qr_review', kanitUser).ok, false);
  assert.equal(validateStageTransition(draftDoc, 'kadep_review', kanitUser).ok, true);
  assert.equal(validateStageTransition(draftDoc, 'kadep_review', otherKanitUser).ok, false);

  const kadepDoc = sampleDoc({ stage: 'kadep_review', unit: 'IGD' });
  assert.equal(validateStageTransition(kadepDoc, 'kadiv_review', approverUser).ok, true);
  assert.equal(validateStageTransition(kadepDoc, 'kadiv_review', kanitUser).ok, false);
  assert.equal(validateStageTransition(kadepDoc, 'ready_to_print', approverUser).ok, false);

  const kadivDoc = sampleDoc({ stage: 'kadiv_review', unit: 'IGD' });
  assert.equal(validateStageTransition(kadivDoc, 'qr_review', kadivUserFixture).ok, true);
  assert.equal(validateStageTransition(kadivDoc, 'qr_review', approverUser).ok, false);

  const qrDoc = sampleDoc({ stage: 'qr_review', unit: 'IGD' });
  assert.equal(canReviewQr(adminUser), true);
  assert.equal(canReviewQr(approverUser), false);
  assert.equal(validateStageTransition(qrDoc, 'ready_to_print', adminUser).ok, true);
  assert.equal(validateStageTransition(qrDoc, 'ready_to_print', kanitUser).ok, false);

  const readyDoc = sampleDoc({ stage: 'ready_to_print', unit: 'IGD' });
  assert.equal(validateStageTransition(readyDoc, 'pending_verification', kanitUser).ok, true);
  assert.equal(validateStageTransition(readyDoc, 'pending_verification', otherKanitUser).ok, false);
  assert.equal(validateStageTransition(readyDoc, 'evaluation', adminUser).ok, false);
});

test('canFinalizeDocumentRelease blocks release on CC alone, allows optional empty UMAN photo, and tracks 5 release milestones', () => {
  const umandWithoutPhoto: UmandRecord = {
    id: 'umd-release-1',
    eventTitle: 'Sosialisasi SPO Triase IGD',
    unit: 'IGD',
    eventDate: '2026-11-26',
    location: 'Ruang Rapat IGD',
    relatedDocId: 'doc-rel',
    relatedDocNumber: '005/SPO/IGD/MHKN/2025',
    undanganFile: 'Undangan.pdf',
    materiFile: 'Materi.pdf',
    absensiFile: 'Absensi.pdf',
    notulenSummary: 'Seluruh staf IGD memahami prosedur baru.',
    dokumentasiFile: '', // Optional photo explicitly empty
    participantCount: 18,
    submittedBy: 'Ns. Ratna Dewi',
    createdAt: '2026-11-26',
  };

  // Scenario A: CC completed ONLY, without UMAN -> MUST remain blocked
  const ccOnlyDoc = sampleDoc({
    id: 'doc-rel',
    stage: 'pending_verification',
    ccCompleted: true,
    ccAppliedAt: '2026-11-26 10:00',
    ccAppliedBy: 'dr. Hendra Wijaya',
    postCcWordFileName: 'SPO_CC.docx',
    postCcPdfFileName: 'SPO_CC.pdf',
    qrReviewedAt: '2026-11-24 09:00',
    qrReviewedBy: 'dr. Hendra Wijaya',
    qrVerifiedAt: '2026-11-26 09:30',
    qrVerifiedBy: 'dr. Hendra Wijaya',
    linkedUmandId: undefined,
    socialized: false,
  });
  const blockedNoUmand = canFinalizeDocumentRelease(ccOnlyDoc, undefined);
  assert.equal(blockedNoUmand.ok, false);
  assert.ok(blockedNoUmand.missing.some((m) => m.includes('UMAN')));

  // Scenario B: UMAN recorded (with empty optional photo), but CC not done -> MUST remain blocked
  const noCcDoc = sampleDoc({
    id: 'doc-rel',
    stage: 'pending_verification',
    ccCompleted: false,
    postCcWordFileName: undefined,
    postCcPdfFileName: undefined,
    qrReviewedAt: '2026-11-24 09:00',
    linkedUmandId: umandWithoutPhoto.id,
    socialized: true,
  });
  const blockedNoCc = canFinalizeDocumentRelease(noCcDoc, umandWithoutPhoto);
  assert.equal(blockedNoCc.ok, false);
  assert.ok(blockedNoCc.missing.some((m) => m.includes('CC')));

  // Scenario C: All 3 manual TTD + QR verified + CC completed (Word & PDF) + UMAN recorded (empty optional photo) -> PASSES
  const readyDoc = {
    ...ccOnlyDoc,
    linkedUmandId: umandWithoutPhoto.id,
    socialized: true,
    socializedAt: '2026-11-26 11:00',
    socializedBy: 'Ns. Ratna Dewi',
  };
  const passed = canFinalizeDocumentRelease(readyDoc, umandWithoutPhoto);
  assert.equal(passed.ok, true);
  assert.equal(passed.missing.length, 0);

  // Verify 5-step milestone tracker outputs Tanggal, PIC, and Status for all 5 stages
  const milestones = getReleaseMilestones(readyDoc, umandWithoutPhoto);
  assert.equal(milestones.length, 5);
  assert.equal(milestones[0].label, 'Tanda Tangan Lengkap');
  assert.equal(milestones[0].completed, true);
  assert.equal(milestones[1].label, 'Verifikasi QR Selesai');
  assert.equal(milestones[1].completed, true);
  assert.equal(milestones[2].label, 'Pemberian Copy (CC / UNCC)');
  assert.equal(milestones[2].completed, true);
  assert.equal(milestones[3].label, 'Sosialisasi (UMAN)');
  assert.equal(milestones[3].completed, true);
  assert.equal(milestones[4].label, 'Dokumen Rilis');
  assert.equal(milestones[4].completed, false);
});

test('Official CC stamping preserves aspect ratio and embeds CC into both real PDF and editable DOCX (not rasterized)', async () => {
  // Valid minimal 1x1 PNG binary (transparent pixel)
  const samplePngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pngBytes = new Uint8Array(Buffer.from(samplePngBase64, 'base64'));
  const dims = readImageDimensionsFromBytes(pngBytes, 'image/png');
  assert.equal(dims.width, 1);
  assert.equal(dims.height, 1);

  // Verify exact proportional scaling (e.g. 600x240 stamp -> ratio 2.5 preserved)
  const scaled = computeProportionalCcDimensions(600, 240, 140, 62);
  assert.ok(Math.abs(scaled.width / scaled.height - 600 / 240) < 0.01);
  assert.ok(scaled.width <= 140 && scaled.height <= 62);

  const mockOfficialAsset: LoadedOfficialCcAsset = {
    fileName: 'cc-stamp-reference.png',
    mimeType: 'image/png',
    width: dims.width,
    height: dims.height,
    source: 'uploaded_slot',
    uploadedAt: '2026-11-26 10:00',
    bytes: pngBytes,
    dataUrl: `data:image/png;base64,${uint8ArrayToBase64(pngBytes)}`,
  };

  // 1. Real PDF stamping at bottom-right corner using pdf-lib
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([595.28, 841.89]); // A4
  const sourcePdfBytes = await pdfDoc.save();
  const stampedPdfBytes = await applyCcStampToPdfBytes(sourcePdfBytes, mockOfficialAsset);
  assert.ok(stampedPdfBytes.length > sourcePdfBytes.length, 'Stamped PDF must contain embedded CC image');
  const pdfHeader = Buffer.from(stampedPdfBytes.subarray(0, 5)).toString('ascii');
  assert.equal(pdfHeader, '%PDF-');

  // 2. Real Editable Word (.docx) stamping with bottom-right CC footer image
  const docWithCc = sampleDoc({
    docNumber: '012/SPO/IGD/MHKN/2026',
    title: 'SPO Pengendalian Dokumen Terkendali',
    controlCopyStampCode: 'CC-QR-2026-012',
  });
  const stampedDocxBytes = await generateCcStampedEditableDocxBytes(docWithCc, mockOfficialAsset);
  assert.ok(stampedDocxBytes.length > 2500, 'Stamped DOCX must be a valid OOXML package');
  // Verify ZIP PK header & editable OOXML XML entries (NOT rasterized image)
  assert.equal(stampedDocxBytes[0], 0x50);
  assert.equal(stampedDocxBytes[1], 0x4b);
  const rawAscii = Buffer.from(stampedDocxBytes).toString('latin1');
  assert.ok(rawAscii.includes('word/document.xml'), 'Word output must remain editable OOXML');
  assert.ok(rawAscii.includes('word/footer'), 'Word output must include footer with bottom-right CC');
});

test('buildPortalNotifications merges persisted workflow notifications and File Vault stores/retrieves binaries', async () => {
  const wfEvent: WorkflowEventNotification = {
    id: 'wf-cc_completed-doc-1',
    eventType: 'cc_completed',
    docId: 'doc-1',
    docNumber: '005/SPO/IGD/MHKN/2025',
    docTitle: 'SPO Penanganan Pasien Risiko Jatuh di IGD',
    unit: 'IGD',
    actorName: 'dr. Hendra Wijaya',
    badgeLabel: 'CC Selesai',
    title: 'Proses CC Selesai: SPO Penanganan Pasien Risiko Jatuh di IGD',
    description: 'Stempel CC resmi terpasang di kanan bawah Word & PDF.',
    severity: 'info',
    targetAction: 'approval_queue',
    createdAt: '2026-11-26 10:15',
  };

  const merged = buildPortalNotifications([sampleDoc({ expiryDate: '2029-01-01', lastReviewedAt: '2026-09-01' })], refDate, [wfEvent]);
  assert.ok(merged.some((n) => n.category === 'workflow' && n.id === wfEvent.id));

  // Verify File Vault put/get/delete round-trip
  const key = buildDocFileVaultKey('doc-1', 'post_cc_pdf');
  await putVaultFile({
    key,
    fileName: 'SPO_CC.pdf',
    mimeType: 'application/pdf',
    dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=',
    updatedAt: '2026-11-26 10:15',
  });
  const loaded = await getVaultFile(key);
  assert.equal(loaded?.fileName, 'SPO_CC.pdf');
  await deleteVaultFile(key);
  const deleted = await getVaultFile(key);
  assert.equal(deleted, null);
});

test('Revisi Ketiga & Kelima enforce category-specific manual signature matrix, Word-only non-SPO drafts, and unset expiryDate handling', () => {
  // 1. Category display labels
  assert.equal(getDocumentCategoryLabel('SK'), 'SK Tim');
  assert.equal(getDocumentCategoryLabel('Laporan Evaluasi'), 'Laporan Kerja Evaluasi');

  // 2. Signature policies per category (Revisi Kelima — ALL manual wet-ink)
  assert.deepEqual(getDocumentWorkflowPolicy('SPO').requiredSigners, ['kanit', 'kadeptKadiv', 'direktur']);
  assert.equal(getDocumentWorkflowPolicy('SPO').requiresInitialPdfPair, true);
  assert.equal(getDocumentWorkflowPolicy('SPO').requiresSignedScan, true);

  assert.deepEqual(getDocumentWorkflowPolicy('Kebijakan').requiredSigners, ['kanit', 'kadeptKadiv', 'direktur']);
  assert.equal(getDocumentWorkflowPolicy('Kebijakan').requiresInitialPdfPair, false);
  assert.equal(getDocumentWorkflowPolicy('Kebijakan').requiresSignedScan, true);

  assert.deepEqual(getDocumentWorkflowPolicy('Pedoman').requiredSigners, ['direktur']);
  assert.equal(getDocumentWorkflowPolicy('Pedoman').requiresSignedScan, true);

  assert.deepEqual(getDocumentWorkflowPolicy('Panduan').requiredSigners, ['direktur']);
  assert.equal(getDocumentWorkflowPolicy('Panduan').requiresSignedScan, true);

  assert.deepEqual(getDocumentWorkflowPolicy('SK').requiredSigners, ['direktur']);
  assert.equal(getDocumentWorkflowPolicy('SK').requiresSignedScan, true);

  assert.deepEqual(getDocumentWorkflowPolicy('Program Kerja').requiredSigners, ['programPic', 'direktur']);
  assert.equal(getDocumentWorkflowPolicy('Program Kerja').requiresSignedScan, true);

  assert.deepEqual(getDocumentWorkflowPolicy('Laporan Evaluasi').requiredSigners, ['programPic', 'direktur']);
  assert.equal(getDocumentWorkflowPolicy('Laporan Evaluasi').requiresSignedScan, true);

  // 3. Pedoman, Panduan, SK require ONLY Direktur signature
  const dirOnlySigs = createDefaultManualSignatures('IGD', 'KANIT', 'KADEPT', 'dr. Deasy Sugesty, MARS');
  dirOnlySigs.direktur.status = 'sudah_ditandatangani';
  assert.equal(areAllManualSignaturesVerified(dirOnlySigs, 'SK'), true);
  assert.equal(areAllManualSignaturesVerified(dirOnlySigs, 'Pedoman'), true);
  assert.equal(areAllManualSignaturesVerified(dirOnlySigs, 'Panduan'), true);
  assert.equal(areAllManualSignaturesVerified(dirOnlySigs, 'SPO'), false);
  assert.equal(areAllManualSignaturesVerified(dirOnlySigs, 'Kebijakan'), false);
  assert.equal(areAllManualSignaturesVerified(dirOnlySigs, 'Program Kerja'), false);

  // 4. Program Kerja & Laporan Evaluasi require Ketua Program/PIC + Direktur (2 manual signatures)
  const progSigs = createDefaultManualSignatures(
    'IGD',
    'KANIT',
    'KADEPT',
    'dr. Deasy Sugesty, MARS',
    'menunggu_ttd',
    'dr. Ketua Program'
  );
  progSigs.direktur.status = 'sudah_ditandatangani';
  assert.equal(areAllManualSignaturesVerified(progSigs, 'Program Kerja'), false);
  if (progSigs.programPic) {
    progSigs.programPic.status = 'sudah_ditandatangani';
  }
  assert.equal(areAllManualSignaturesVerified(progSigs, 'Program Kerja'), true);
  assert.equal(areAllManualSignaturesVerified(progSigs, 'Laporan Evaluasi'), true);

  const progDoc = sampleDoc({
    category: 'Program Kerja',
    stage: 'qr_review',
    wordFileName: 'PROKER_IGD.docx',
    pdfFileName: '',
    expiryDate: '',
  });
  assert.equal(hasCompleteDraftFilePair(progDoc), true);
  const adminActor: UserAccount = {
    id: 'adm-1',
    name: 'Admin QR',
    email: 'qr@mhkn.co.id',
    password: 'test',
    role: 'admin_qr',
    positionLevel: 'admin_qr',
    unit: 'IGD',
    title: 'Admin QR',
    active: true,
    createdAt: '2026-01-01',
  };
  assert.equal(canInputForUnit(adminActor, 'ICU'), true);
  assert.equal(validateStageTransition(progDoc, 'ready_to_print', adminActor).ok, true);

  // 5. Empty expiryDate (set by non-Admin at creation) does not report NaN or Expired
  const noExpiryHealth = analyzeDocumentHealth(
    sampleDoc({ expiryDate: '', stage: 'evaluation', lastReviewedAt: '2026-10-01' }),
    new Date('2026-11-15T00:00:00Z')
  );
  assert.equal(noExpiryHealth.expiryWindow, null);
  assert.equal(noExpiryHealth.colorTone, 'green');
});

test('Revisi Keempat enforces duplicate document number guard, PDF-only Notulen validation, and KANIT revisi_qr resubmission', () => {
  const existingDocs = [
    sampleDoc({ id: 'd-1', docNumber: 'SPO/MHKN/IGD/001-00' }),
    sampleDoc({ id: 'd-2', docNumber: 'DRAFT/SPO/IGD/2026/002' }),
  ];

  // 1. Duplicate document number check (case-insensitive, excludes self, ignores DRAFT/)
  assert.equal(isDuplicateDocumentNumber(existingDocs, 'spo/mhkn/igd/001-00'), true);
  assert.equal(isDuplicateDocumentNumber(existingDocs, 'SPO/MHKN/IGD/001-00', 'd-1'), false);
  assert.equal(isDuplicateDocumentNumber(existingDocs, 'SPO/MHKN/IGD/009-00'), false);
  assert.equal(isDuplicateDocumentNumber(existingDocs, 'DRAFT/SPO/IGD/2026/002'), false);

  // 2. Notulen PDF-only validation
  assert.equal(isValidNotulenPdfFileName('Notulen_Sosialisasi_SPO.pdf'), true);
  assert.equal(isValidNotulenPdfFileName('FORM_NOTULEN.PDF'), true);
  assert.equal(isValidNotulenPdfFileName('notulen.docx'), false);
  assert.equal(isValidNotulenPdfFileName('notulen.png'), false);
  assert.equal(isValidNotulenPdfFileName(''), false);

  // 3. KANIT can resubmit draft (revisi_qr) directly back to qr_review
  const kanitActor: UserAccount = {
    id: 'u-kanit-igd',
    name: 'Ns. Ratna Dewi, S.Kep',
    email: 'kanit.igd@mhkn.co.id',
    password: 'test',
    role: 'kanit',
    positionLevel: 'kanit',
    unit: 'IGD',
    title: 'Kepala Unit IGD',
    active: true,
    createdAt: '2026-01-01',
  };
  const qrReturnedDoc = sampleDoc({
    id: 'd-qr-ret',
    unit: 'IGD',
    stage: 'draft',
    workflowSubStatus: 'revisi_qr',
    wordFileName: 'SPO_Revisi.docx',
    pdfFileName: 'SPO_Revisi.pdf',
  });
  assert.equal(validateStageTransition(qrReturnedDoc, 'qr_review', kanitActor).ok, true);

  // Regular draft (not revisi_qr) cannot jump directly to qr_review
  const freshDraft = sampleDoc({
    id: 'd-fresh',
    unit: 'IGD',
    stage: 'draft',
    workflowSubStatus: 'draft_unit',
    wordFileName: 'SPO_Baru.docx',
    pdfFileName: 'SPO_Baru.pdf',
  });
  assert.equal(validateStageTransition(freshDraft, 'qr_review', kanitActor).ok, false);
});

test('Revisi Kelima verifies Kadept/Kadiv unit scoping, PERLU REVISI label, official DOCX templates, and UMAN PDF merging', async () => {
  // 1. Kadept/Kadiv input unit scoping strictly limited to managedUnits
  const allowedApproverUnits = getAllowedInputUnits(approverUser);
  assert.deepEqual(allowedApproverUnits, ['IGD', 'ICU']);
  assert.equal(canInputForUnit(approverUser, 'IGD'), true);
  assert.equal(canInputForUnit(approverUser, 'ICU'), true);
  assert.equal(canInputForUnit(approverUser, 'Farmasi'), false);

  // 2. Exact Revisi status label when returned by Kadep
  assert.equal(
    getWorkflowStageLabel({ stage: 'draft', workflowSubStatus: 'perlu_revisi' }),
    'Perlu Revisi – Kadep'
  );

  // 3. Official Word (.docx) templates generate valid OOXML ZIP containers for all categories & Pedoman subcategories
  const templateCases: Array<{ category: HospitalDocument['category']; sub?: string }> = [
    { category: 'Kebijakan' },
    { category: 'Panduan' },
    { category: 'Pedoman', sub: 'Pedoman Pelayanan' },
    { category: 'Pedoman', sub: 'Pedoman Pengorganisasian' },
    { category: 'Pedoman', sub: 'Pedoman Kerja' },
    { category: 'Program Kerja' },
    { category: 'SK' },
    { category: 'Laporan Evaluasi' },
  ];
  for (const tc of templateCases) {
    const { blob, fileName } = await generateOfficialTemplateDocxBlob({
      category: tc.category,
      subcategory: tc.sub,
      unit: 'IGD',
      title: `Uji Template ${tc.sub ?? tc.category}`,
      docNumber: '001/TEST/IGD/MHKN/2026',
      programPicName: 'dr. Hendra Wijaya, MARS',
    });
    assert.ok(fileName.endsWith('.docx'), `Template filename must end with .docx (${fileName})`);
    assert.ok(blob.size > 1500, `DOCX template for ${tc.sub ?? tc.category} must be non-empty`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
  }

  // 4. UMAN unified PDF merger ("Lihat Seluruh Bukti UMAN") combines multiple PDFs into one valid multi-page PDF
  const pdf1 = await PDFDocument.create();
  pdf1.addPage([595.28, 841.89]);
  const bytes1 = await pdf1.save();

  const pdf2 = await PDFDocument.create();
  pdf2.addPage([595.28, 841.89]);
  const bytes2 = await pdf2.save();

  const merged = await mergeUmandEvidencePdfs([
    { label: 'Undangan', fileName: 'Undangan.pdf', dataUrl: uint8ArrayToPdfDataUrl(bytes1) },
    { label: 'Notulen', fileName: 'Notulen.pdf', dataUrl: uint8ArrayToPdfDataUrl(bytes2) },
  ]);
  assert.equal(merged.ok, true);
  assert.equal(merged.mergedFileCount, 2);
  assert.equal(merged.pageCount, 2);
  assert.ok(merged.dataUrl?.startsWith('data:application/pdf;base64,'));
  assert.ok(merged.bytes && Buffer.from(merged.bytes.subarray(0, 5)).toString('ascii') === '%PDF-');
});

test('Revisi SiKENDI enforces multi-tier direct-entry workflow, Admin-only doc numbering, category CC/UMAN matrix, and title-synced filenames', () => {
  // 1. Kadep submits draft -> kadiv_review; Kadiv/Admin QR submit draft -> qr_review; Kanit -> kadep_review; Direktur -> blocked (read-only)
  const unitDraft = sampleDoc({
    id: 'doc-appr-draft',
    unit: 'IGD',
    stage: 'draft',
    workflowSubStatus: 'draft_unit',
    wordFileName: 'SPO_IGD.docx',
    pdfFileName: 'SPO_IGD.pdf',
  });
  assert.equal(validateStageTransition(unitDraft, 'kadiv_review', approverUser).ok, true);
  assert.equal(validateStageTransition(unitDraft, 'qr_review', kadivUserFixture).ok, true);
  const direkturTransition = validateStageTransition(unitDraft, 'qr_review', direkturUserFixture);
  assert.equal(direkturTransition.ok, false);
  assert.equal(direkturTransition.error, DIREKTUR_READONLY_MESSAGE);
  assert.equal(validateStageTransition(unitDraft, 'qr_review', adminUser).ok, true);
  // KANIT on a fresh draft must still go to kadep_review first
  assert.equal(validateStageTransition(unitDraft, 'qr_review', kanitUser).ok, false);
  assert.equal(validateStageTransition(unitDraft, 'kadep_review', kanitUser).ok, true);
  // Kadep cannot submit for a unit outside managedUnits
  const outsideDraft = sampleDoc({
    id: 'doc-farmasi-draft',
    unit: 'Farmasi',
    stage: 'draft',
    workflowSubStatus: 'draft_unit',
    wordFileName: 'SPO_FAR.docx',
    pdfFileName: 'SPO_FAR.pdf',
  });
  assert.equal(validateStageTransition(outsideDraft, 'kadiv_review', approverUser).ok, false);

  // 2. Document number input strictly locked to Admin QR; pending placeholder ignored by duplicate check
  assert.equal(canManageDocNumber(adminUser), true);
  assert.equal(canManageDocNumber(approverUser), false);
  assert.equal(canManageDocNumber(kanitUser), false);
  const docsWithPending = [
    sampleDoc({ id: 'd-pending', docNumber: PENDING_DOC_NUMBER_LABEL }),
  ];
  assert.equal(isDuplicateDocumentNumber(docsWithPending, PENDING_DOC_NUMBER_LABEL), false);

  // 3. Category-specific CC/UNCC & Sosialisasi (UMAN) policy matrix
  assert.equal(getDocumentWorkflowPolicy('SPO').requiresControlCopy, true);
  assert.equal(getDocumentWorkflowPolicy('SPO').requiresSocialization, true);

  assert.equal(getDocumentWorkflowPolicy('Kebijakan').requiresControlCopy, true);
  assert.equal(getDocumentWorkflowPolicy('Kebijakan').requiresSocialization, false);

  for (const cat of ['Pedoman', 'Panduan', 'Program Kerja', 'Laporan Evaluasi', 'SK'] as const) {
    assert.equal(getDocumentWorkflowPolicy(cat).requiresControlCopy, false, `${cat} must NOT require CC/UNCC`);
    assert.equal(getDocumentWorkflowPolicy(cat).requiresSocialization, false, `${cat} must NOT require UMAN`);
  }

  // Kebijakan: 4 release milestones (requires CC/UNCC, NO UMAN) -> releases without UMAN
  const kebijakanReady = sampleDoc({
    id: 'doc-keb',
    category: 'Kebijakan',
    stage: 'pending_verification',
    ccCompleted: true,
    ccAppliedAt: '2026-11-26 10:00',
    ccAppliedBy: 'dr. Hendra Wijaya',
    postCcWordFileName: 'Kebijakan_CC.docx',
    postCcPdfFileName: 'Kebijakan_CC.pdf',
    qrVerifiedAt: '2026-11-26 09:30',
    qrVerifiedBy: 'dr. Hendra Wijaya',
    linkedUmandId: undefined,
    socialized: false,
  });
  assert.equal(getReleaseMilestones(kebijakanReady, undefined).length, 4);
  assert.equal(canFinalizeDocumentRelease(kebijakanReady, undefined).ok, true);

  // Kebijakan WITHOUT CC must still be blocked
  const kebijakanNoCc = { ...kebijakanReady, ccCompleted: false, postCcPdfFileName: undefined };
  assert.equal(canFinalizeDocumentRelease(kebijakanNoCc, undefined).ok, false);

  // Pedoman / Panduan / Program Kerja / Laporan Evaluasi / SK: 3 release milestones (NO CC, NO UMAN)
  const dirOnlySigs = createDefaultManualSignatures('IGD', 'KANIT', 'KADEPT', 'dr. Deasy Sugesty, MARS');
  dirOnlySigs.direktur.status = 'sudah_ditandatangani';
  const panduanReady = sampleDoc({
    id: 'doc-panduan',
    category: 'Panduan',
    stage: 'pending_verification',
    manualSignatures: dirOnlySigs,
    qrVerifiedAt: '2026-11-26 09:30',
    qrVerifiedBy: 'dr. Hendra Wijaya',
    ccCompleted: false,
    postCcWordFileName: undefined,
    postCcPdfFileName: undefined,
    linkedUmandId: undefined,
    socialized: false,
  });
  assert.equal(getReleaseMilestones(panduanReady, undefined).length, 3);
  assert.equal(canFinalizeDocumentRelease(panduanReady, undefined).ok, true);

  // 4. Title-synced filenames for Word & PDF downloads/uploads
  assert.equal(
    buildTitleSyncedFileName('SPO Tumpah', 'SPO_Pengelolaan_Tumpahan.docx', '.docx'),
    'SPO_Tumpah.docx'
  );
  assert.equal(
    buildTitleSyncedFileName('SPO Tumpah', 'scan_signed.PDF', '.pdf'),
    'SPO_Tumpah.pdf'
  );
  assert.equal(
    buildTitleSyncedFileName('Panduan / Asesmen: IGD *2026*', 'old_file.doc', '.docx'),
    'Panduan_Asesmen_IGD_2026.doc'
  );
});

test('Revisi Tampilan verifies 7 regulation folders, audit log date filter, and role-scoped left notifications', () => {
  // 1. Exact 7 regulation folders order & display labels
  assert.deepEqual(REGULATION_FOLDER_ORDER, [
    'Kebijakan',
    'Pedoman',
    'Panduan',
    'SK',
    'SPO',
    'Program Kerja',
    'Laporan Evaluasi',
  ]);
  assert.equal(getRegulationFolderLabel('SK'), 'SK Tim');
  assert.equal(getRegulationFolderLabel('Laporan Evaluasi'), 'Laporan Evaluasi');
  assert.equal(getRegulationFolderLabel('SPO'), 'SPO');

  // 2. Audit log filtering by dateFrom & dateTo
  const datedLogs: DocumentAuditEntry[] = [
    {
      id: 'l-1',
      docId: 'doc-a',
      docNumber: '001/SPO/IGD/MHKN/2026',
      docTitle: 'SPO Triase',
      docUnit: 'IGD',
      action: 'create',
      actionLabel: 'Input Dokumen',
      actorId: 'u-igd',
      actorName: 'Ns. Ratna',
      actorRole: 'Kanit IGD',
      actorUnit: 'IGD',
      timestamp: '2026-10-05 09:00',
      details: 'Input awal',
    },
    {
      id: 'l-2',
      docId: 'doc-a',
      docNumber: '001/SPO/IGD/MHKN/2026',
      docTitle: 'SPO Triase',
      docUnit: 'IGD',
      action: 'review',
      actionLabel: 'Tinjauan QR',
      actorId: 'u-admin',
      actorName: 'dr. Hendra',
      actorRole: 'Admin QR',
      actorUnit: 'QR',
      timestamp: '2026-11-12 11:30',
      details: 'Review QR',
    },
    {
      id: 'l-3',
      docId: 'doc-b',
      docNumber: '002/KEB/FAR/MHKN/2026',
      docTitle: 'Kebijakan Farmasi',
      docUnit: 'Farmasi',
      action: 'release',
      actionLabel: 'Rilis Dokumen',
      actorId: 'u-admin',
      actorName: 'dr. Hendra',
      actorRole: 'Admin QR',
      actorUnit: 'QR',
      timestamp: '2026-11-25 14:00',
      details: 'Rilis resmi',
    },
  ];
  assert.equal(filterAuditLogs(datedLogs, { dateFrom: '2026-11-01' }).length, 2);
  assert.equal(filterAuditLogs(datedLogs, { dateTo: '2026-10-31' }).length, 1);
  assert.equal(
    filterAuditLogs(datedLogs, { dateFrom: '2026-11-01', dateTo: '2026-11-20' }).length,
    1
  );
  assert.equal(filterAuditLogs(datedLogs, { query: 'Farmasi' }).length, 1);

  // 3. Role-scoped left notifications (review + expiry)
  const testDocs: HospitalDocument[] = [
    sampleDoc({
      id: 'doc-qr-pending',
      unit: 'Farmasi',
      category: 'Pedoman',
      stage: 'qr_review',
      createdAt: '2026-11-24',
    }),
    sampleDoc({
      id: 'doc-appr-igd',
      unit: 'IGD',
      category: 'SPO',
      stage: 'kadep_review',
      createdAt: '2026-11-24',
    }),
    sampleDoc({
      id: 'doc-rev-igd',
      unit: 'IGD',
      category: 'Panduan',
      stage: 'draft',
      workflowSubStatus: 'perlu_revisi',
      createdAt: '2026-11-24',
    }),
    sampleDoc({
      id: 'doc-exp-igd',
      unit: 'IGD',
      category: 'SK',
      stage: 'evaluation',
      expiryDate: '2026-12-10',
      lastReviewedAt: '2026-08-01',
    }),
    sampleDoc({
      id: 'doc-exp-far',
      unit: 'Farmasi',
      category: 'Kebijakan',
      stage: 'evaluation',
      expiryDate: '2026-10-01',
      lastReviewedAt: '2026-08-01',
    }),
  ];

  // Admin QR sees QR review + all expiries (IGD + Farmasi), NOT approver_review/draft revisions
  const adminNotifs = buildRoleLeftNotifications(testDocs, adminUser, refDate);
  assert.ok(adminNotifs.some((n) => n.docId === 'doc-qr-pending' && n.kind === 'review'));
  assert.ok(adminNotifs.some((n) => n.docId === 'doc-exp-igd' && n.kind === 'expiry'));
  assert.ok(adminNotifs.some((n) => n.docId === 'doc-exp-far' && n.kind === 'expiry'));
  assert.ok(!adminNotifs.some((n) => n.docId === 'doc-appr-igd'));

  // Approver (IGD, ICU) sees IGD approver_review, IGD revision, and IGD expiry — NOT Farmasi
  const approverNotifs = buildRoleLeftNotifications(testDocs, approverUser, refDate);
  assert.ok(approverNotifs.some((n) => n.docId === 'doc-appr-igd' && n.targetSubTab === 'approvals'));
  assert.ok(approverNotifs.some((n) => n.docId === 'doc-rev-igd' && n.targetSubTab === 'revisions'));
  assert.ok(approverNotifs.some((n) => n.docId === 'doc-exp-igd' && n.targetSubTab === 'files'));
  assert.ok(!approverNotifs.some((n) => n.unit === 'Farmasi'));

  // KANIT IGD sees IGD revision + IGD expiry — NOT approver_review or Farmasi
  const kanitNotifs = buildRoleLeftNotifications(testDocs, kanitUser, refDate);
  assert.ok(kanitNotifs.some((n) => n.docId === 'doc-rev-igd' && n.targetSubTab === 'revisions'));
  assert.ok(kanitNotifs.some((n) => n.docId === 'doc-exp-igd' && n.targetSubTab === 'files'));
  assert.ok(!kanitNotifs.some((n) => n.docId === 'doc-appr-igd'));
  assert.ok(!kanitNotifs.some((n) => n.unit === 'Farmasi'));
});

test('Revisi Lanjutan 7 Poin verifies Expired vs Review Tahunan separation, non-SPO PDF upload, upload validation, and Dokumen Visit list', () => {
  // 1. Expired document MUST NOT also be flagged for annual review (strictly separated)
  const expiredAndOldReview = analyzeDocumentHealth(
    sampleDoc({
      expiryDate: '2026-09-01', // Expired relative to 2026-11-26
      lastReviewedAt: '2024-01-01', // > 365 days ago
      stage: 'evaluation',
    }),
    refDate
  );
  assert.equal(expiredAndOldReview.status, 'expired');
  assert.equal(expiredAndOldReview.expiryWindow, 'Expired');
  assert.equal(expiredAndOldReview.annualReviewDue, false);

  // Active non-expired document with > 365 days since last review IS flagged for annual review
  const annualOnly = analyzeDocumentHealth(
    sampleDoc({
      expiryDate: '2028-09-01',
      lastReviewedAt: '2025-06-01',
      stage: 'evaluation',
    }),
    refDate
  );
  assert.equal(annualOnly.status, 'perlu_review');
  assert.equal(annualOnly.expiryWindow, null);
  assert.equal(annualOnly.annualReviewDue, true);

  // 2. Non-SPO categories accept Word-only, PDF-only, or both; SPO still requires BOTH Word + PDF
  assert.equal(
    hasCompleteDraftFilePair(
      sampleDoc({ category: 'Kebijakan', wordFileName: undefined, pdfFileName: 'Kebijakan_IGD.pdf' })
    ),
    true
  );
  assert.equal(
    hasCompleteDraftFilePair(
      sampleDoc({ category: 'Pedoman', wordFileName: 'Pedoman.docx', pdfFileName: undefined })
    ),
    true
  );
  assert.equal(
    hasCompleteDraftFilePair(
      sampleDoc({ category: 'Panduan', wordFileName: undefined, pdfFileName: undefined })
    ),
    false
  );
  assert.equal(
    hasCompleteDraftFilePair(
      sampleDoc({ category: 'SPO', wordFileName: undefined, pdfFileName: 'SPO_Only.pdf' })
    ),
    false
  );
  assert.equal(
    hasCompleteDraftFilePair(
      sampleDoc({ category: 'SPO', wordFileName: 'SPO.docx', pdfFileName: 'SPO.pdf' })
    ),
    true
  );

  // 3. Upload file validation enforces accepted formats & 10 MB size limit
  const makeMockFile = (name: string, size: number) => ({ name, size } as File);
  assert.equal(validateUploadFile(makeMockFile('kebijakan.docx', 500_000), 'word').ok, true);
  assert.equal(validateUploadFile(makeMockFile('kebijakan.pdf', 500_000), 'pdf').ok, true);
  assert.equal(validateUploadFile(makeMockFile('salah.xlsx', 1000), 'word').ok, false);
  assert.equal(validateUploadFile(makeMockFile('salah.docx', 1000), 'pdf').ok, false);
  assert.equal(validateUploadFile(makeMockFile('kosong.pdf', 0), 'pdf').ok, false);
  assert.equal(validateUploadFile(makeMockFile('terlalu_besar.pdf', MAX_UPLOAD_FILE_BYTES + 1), 'pdf').ok, false);

  // 4. Dokumen Visit list aggregates visits, sorts by latest visit descending, and filters by query & dates
  const visitDocs: HospitalDocument[] = [
    sampleDoc({
      id: 'v-1',
      docNumber: '001/KEB/IGD/MHKN/2026',
      title: 'Kebijakan Triase IGD',
      category: 'Kebijakan',
      unit: 'IGD',
      visitorsCount: 8,
      accessLogs: [
        {
          id: 'acc-1',
          userId: 'u-1',
          userName: 'Ns. Ratna',
          userUnit: 'IGD',
          action: 'view',
          timestamp: '2026-11-20 09:00',
        },
      ],
    }),
    sampleDoc({
      id: 'v-2',
      docNumber: '002/SPO/FAR/MHKN/2026',
      title: 'SPO High Alert Medication',
      category: 'SPO',
      unit: 'Farmasi',
      visitorsCount: 3,
      accessLogs: [],
    }),
    sampleDoc({
      id: 'v-3',
      docNumber: '003/SK/ICU/MHKN/2026',
      title: 'SK Tim Code Blue',
      category: 'SK',
      unit: 'ICU',
      visitorsCount: 0,
      accessLogs: [],
    }),
  ];
  const visitAuditLogs: DocumentAuditEntry[] = [
    {
      id: 'va-1',
      docId: 'v-2',
      docNumber: '002/SPO/FAR/MHKN/2026',
      docTitle: 'SPO High Alert Medication',
      docUnit: 'Farmasi',
      action: 'preview',
      actionLabel: 'Pratinjau PDF',
      actorId: 'u-admin',
      actorName: 'dr. Hendra',
      actorRole: 'Admin QR',
      actorUnit: 'QR',
      timestamp: '2026-11-26 14:30',
      details: 'Pratinjau PDF',
    },
  ];

  const allVisits = buildDocumentVisitList(visitDocs, visitAuditLogs);
  assert.equal(allVisits.length, 2); // v-3 has 0 visits so excluded
  assert.equal(allVisits[0].docId, 'v-2'); // 2026-11-26 14:30 > 2026-11-20 09:00
  assert.equal(allVisits[0].visitCount, 3);
  assert.equal(allVisits[1].docId, 'v-1');
  assert.equal(allVisits[1].visitCount, 8);

  assert.equal(buildDocumentVisitList(visitDocs, visitAuditLogs, { query: 'Farmasi' }).length, 1);
  assert.equal(buildDocumentVisitList(visitDocs, visitAuditLogs, { dateFrom: '2026-11-25' }).length, 1);
  assert.equal(buildDocumentVisitList(visitDocs, visitAuditLogs, { dateTo: '2026-11-21' }).length, 1);
});

test('WIB greeting switches accurately across all WIB hour boundaries without reload', () => {
  const wib = (isoWib: string) => new Date(`${isoWib}+07:00`);

  assert.equal(getWibGreeting(wib('2026-12-08T03:59:59')), 'Selamat malam');
  assert.equal(getWibGreeting(wib('2026-12-08T04:00:00')), 'Selamat pagi');
  assert.equal(getWibGreeting(wib('2026-12-08T10:59:59')), 'Selamat pagi');
  assert.equal(getWibGreeting(wib('2026-12-08T11:00:00')), 'Selamat siang');
  assert.equal(getWibGreeting(wib('2026-12-08T14:59:59')), 'Selamat siang');
  assert.equal(getWibGreeting(wib('2026-12-08T15:00:00')), 'Selamat sore');
  assert.equal(getWibGreeting(wib('2026-12-08T17:59:59')), 'Selamat sore');
  assert.equal(getWibGreeting(wib('2026-12-08T18:00:00')), 'Selamat malam');
  assert.equal(getWibGreeting(wib('2026-12-08T23:59:59')), 'Selamat malam');
  assert.equal(getWibGreeting(wib('2026-12-08T00:00:00')), 'Selamat malam');
});

test('WIB top-bar date/clock and uniform document timestamp formatting handle UTC, legacy UTC, and date-only safely', () => {
  const sampleInstant = new Date('2026-12-08T08:41:30.000Z'); // 15:41:30 WIB on Tuesday, 8 Dec 2026

  assert.equal(formatWibFullDate(sampleInstant), 'Selasa, 8 Desember 2026');
  assert.equal(formatWibShortDate(sampleInstant), '08 Des 2026');
  assert.equal(formatWibLiveClock(sampleInstant), '15.41.30 WIB');
  assert.equal(formatWibCompactClock(sampleInstant), '15.41 WIB');
  assert.equal(getWibDateKey(sampleInstant), '2026-12-08');

  // Uniform WIB timestamp display from UTC ISO and legacy 'YYYY-MM-DD HH:mm' UTC
  assert.equal(formatWibDateTime('2026-12-08T08:41:30.000Z'), '08 Des 2026, 15.41 WIB');
  assert.equal(formatWibDateTime('2026-12-08 08:41'), '08 Des 2026, 15.41 WIB');

  // Late UTC evening crosses to next day in WIB (2026-12-08 20:15 UTC = 09 Des 2026, 03.15 WIB)
  assert.equal(formatWibDateTime('2026-12-08T20:15:00.000Z'), '09 Des 2026, 03.15 WIB');

  // Date-only fields NEVER shift days
  assert.equal(formatWibDateOnly('2026-12-08'), '08 Des 2026');
  assert.equal(formatWibDateTime('2026-12-08'), '08 Des 2026');
  assert.equal(formatWibDateOnly(''), '-');
  assert.equal(formatWibDateOnly('', 'Belum ditetapkan'), 'Belum ditetapkan');
});

test('Expiry and annual review calculations roll over strictly at 00:00 WIB midnight boundary', () => {
  const doc = sampleDoc({
    id: 'wib-boundary-doc',
    stage: 'evaluation',
    expiryDate: '2026-12-08',
    lastReviewedAt: '2026-06-01',
  });

  // 2026-12-07 23:59:59 WIB (= 2026-12-07T16:59:59Z) -> 1 day before expiry (still H-1 Bulan, NOT expired)
  const beforeWibMidnight = new Date('2026-12-07T16:59:59.000Z');
  assert.equal(diffInWibCalendarDays('2026-12-08', beforeWibMidnight), 1);
  assert.equal(analyzeDocumentHealth(doc, beforeWibMidnight).expiryWindow, 'H-1 Bulan');

  // 2026-12-08 00:00:00 WIB (= 2026-12-07T17:00:00Z) -> expiry day itself (0 days left)
  const atExpiryDayWib = new Date('2026-12-07T17:00:00.000Z');
  assert.equal(diffInWibCalendarDays('2026-12-08', atExpiryDayWib), 0);
  assert.equal(analyzeDocumentHealth(doc, atExpiryDayWib).expiryWindow, 'H-1 Bulan');

  // 2026-12-09 00:00:00 WIB (= 2026-12-08T17:00:00Z) -> 1 day past expiry -> Expired!
  const afterExpiryMidnightWib = new Date('2026-12-08T17:00:00.000Z');
  assert.equal(diffInWibCalendarDays('2026-12-08', afterExpiryMidnightWib), -1);
  const expiredHealth = analyzeDocumentHealth(doc, afterExpiryMidnightWib);
  assert.equal(expiredHealth.expiryWindow, 'Expired');
  assert.equal(expiredHealth.status, 'expired');
});

test('Audit Log Dokumen Visit records accessing units automatically, deduplicates events, filters by unit, and preserves legacy records as Tidak tercatat', () => {
  const docs: HospitalDocument[] = [
    sampleDoc({
      id: 'dv-multi',
      docNumber: '010/KEB/IGD/MHKN/2026',
      title: 'Kebijakan Pelayanan IGD Terpadu',
      category: 'Kebijakan',
      unit: 'IGD',
      visitorsCount: 3,
      accessLogs: [
        {
          id: 'al-1',
          userId: 'u-icu',
          userName: 'Ns. Rina Puspita, S.Kep',
          userUnit: 'ICU',
          action: 'view',
          timestamp: '2026-12-08T03:00:00.000Z',
        },
        {
          id: 'al-2',
          userId: 'u-far',
          userName: 'apt. Dimas Pratama, S.Farm',
          userUnit: 'Farmasi',
          action: 'view',
          timestamp: '2026-12-08T05:30:00.000Z',
        },
        {
          id: 'al-3',
          userId: 'u-far-2',
          userName: 'apt. Sinta Lestari, S.Farm',
          userUnit: 'Farmasi',
          action: 'view',
          timestamp: '2026-12-08T07:15:00.000Z',
        },
      ],
    }),
    sampleDoc({
      id: 'dv-legacy',
      docNumber: '011/PED/FMS/MHKN/2026',
      title: 'Pedoman Pelayanan Fasilitas & Keselamatan',
      category: 'Pedoman',
      unit: 'FMS/GA',
      visitorsCount: 42,
      lastReviewedAt: '2026-11-10',
      accessLogs: [],
    }),
  ];

  // Duplicate event (same timestamp + userName as al-3) in auditLogs must be deduplicated,
  // plus a distinct preview event from QR unit
  const logs: DocumentAuditEntry[] = [
    {
      id: 'au-dup',
      docId: 'dv-multi',
      docNumber: '010/KEB/IGD/MHKN/2026',
      docTitle: 'Kebijakan Pelayanan IGD Terpadu',
      docUnit: 'IGD',
      action: 'view',
      actionLabel: 'Melihat Dokumen',
      actorId: 'u-far-2',
      actorName: 'apt. Sinta Lestari, S.Farm',
      actorRole: 'User Farmasi',
      actorUnit: 'Farmasi',
      timestamp: '2026-12-08T07:15:00.000Z',
      details: 'Membuka detail dokumen',
    },
    {
      id: 'au-qr',
      docId: 'dv-multi',
      docNumber: '010/KEB/IGD/MHKN/2026',
      docTitle: 'Kebijakan Pelayanan IGD Terpadu',
      docUnit: 'IGD',
      action: 'preview',
      actionLabel: 'Pratinjau PDF',
      actorId: 'u-qr',
      actorName: 'dr. Hendra Wijaya, MARS',
      actorRole: 'Admin QR',
      actorUnit: 'QR',
      timestamp: '2026-12-08T08:45:00.000Z',
      details: 'Membuka pratinjau PDF',
    },
  ];

  const allRows = buildDocumentVisitList(docs, logs);
  assert.equal(allRows.length, 2);

  // Row 0: dv-multi (most recent visit at 08:45Z by QR)
  const multiRow = allRows[0];
  assert.equal(multiRow.docId, 'dv-multi');
  assert.equal(multiRow.visitCount, 4); // 3 unique accessLogs + 1 QR preview (duplicate au-dup merged)
  assert.equal(multiRow.primaryAccessingUnit, 'QR');
  assert.equal(multiRow.lastAccessedBy, 'dr. Hendra Wijaya, MARS');
  assert.equal(multiRow.distinctUserCount, 4);
  assert.deepEqual(
    multiRow.accessingUnits.map((u) => `${u.unit}:${u.visitCount}`),
    ['QR:1', 'Farmasi:2', 'ICU:1']
  );

  // Row 1: dv-legacy preserved as "Tidak tercatat" (never deleted or guessed as Radiologi)
  const legacyRow = allRows[1];
  assert.equal(legacyRow.docId, 'dv-legacy');
  assert.equal(legacyRow.visitCount, 42);
  assert.equal(legacyRow.primaryAccessingUnit, UNKNOWN_VISIT_UNIT_LABEL);
  assert.equal(legacyRow.lastAccessedBy, UNKNOWN_VISIT_UNIT_LABEL);
  assert.equal(legacyRow.accessingUnits.length, 1);
  assert.equal(legacyRow.accessingUnits[0].unit, UNKNOWN_VISIT_UNIT_LABEL);
  assert.equal(legacyRow.accessingUnits[0].visitCount, 42);

  // Unit filter isolates exact unit visits & counts
  const farmasiOnly = buildDocumentVisitList(docs, logs, { unit: 'Farmasi' });
  assert.equal(farmasiOnly.length, 1);
  assert.equal(farmasiOnly[0].docId, 'dv-multi');
  assert.equal(farmasiOnly[0].visitCount, 2);
  assert.equal(farmasiOnly[0].primaryAccessingUnit, 'Farmasi');

  const unknownOnly = buildDocumentVisitList(docs, logs, { unit: UNKNOWN_VISIT_UNIT_LABEL });
  assert.equal(unknownOnly.length, 1);
  assert.equal(unknownOnly[0].docId, 'dv-legacy');

  // Text query matches accessing unit name and accessing user name
  assert.equal(buildDocumentVisitList(docs, logs, { query: 'ICU' }).length, 1);
  assert.equal(buildDocumentVisitList(docs, logs, { query: 'Dimas Pratama' }).length, 1);
});

test('Kebijakan template tables & Cover Page 1 documents match attached MHKN reference PDFs and survive CC stamping', async () => {
  const root = process.cwd();
  const coverBgBytes = new Uint8Array(
    fs.readFileSync(path.join(root, 'public/assets/templates/mhkn-cover-bg.jpg'))
  );
  const healthcareLogoBytes = new Uint8Array(
    fs.readFileSync(path.join(root, 'public/assets/templates/mayapada-healthcare-logo.jpg'))
  );
  const hospitalLogoBytes = new Uint8Array(
    fs.readFileSync(path.join(root, 'public/assets/aistudio/LOGO_684a4f40.png'))
  );
  const assetOverrides = {
    coverBgBytes,
    healthcareLogoBytes,
    logoBytes: hospitalLogoBytes,
  };

  // 1. Kebijakan DOCX matches CONTOH_TEMPLATE_KEBIJAKAN_BESAR_c5cf4165.pdf table structure 1:1
  const kebijakanRes = await generateOfficialTemplateDocxBytes({
    category: 'Kebijakan',
    unit: 'IGD',
    title: 'KEBIJAKAN PENGENDALIAN DOKUMEN MHKN',
    docNumber: 'MHKN/KEB/001/2026',
    assetOverrides,
  });
  const kebStruct = await inspectDocxStructure(kebijakanRes.bytes.slice().buffer);
  // A4 page dimensions (11906 x 16838 twips) matching revised official MHKN Kebijakan template
  assert.equal(kebStruct.sections[0].widthTwips, 11906);
  assert.equal(kebStruct.sections[0].heightTwips, 16838);
  // Exact 5 structural tables (NO Kode Divisi table): Title Banner (1x1), Header Metadata (4 cols, merged), Riwayat Perubahan (4x8), Daftar Isi Hal (2 cols), APPROVAL (5x5)
  assert.equal(kebStruct.tables.length, 5);
  assert.equal(kebStruct.tables[0].columnCount, 1);
  assert.equal(kebStruct.tables[0].rowCount, 1);
  assert.equal(kebStruct.tables[0].hasShading, true);

  assert.equal(kebStruct.tables[1].columnCount, 4);
  assert.equal(kebStruct.tables[1].hasMergedCells, true);

  assert.equal(kebStruct.tables[2].columnCount, 4);
  assert.equal(kebStruct.tables[2].rowCount, 8);
  assert.equal(kebStruct.tables[2].hasHeaderRow, true);

  assert.equal(kebStruct.tables[3].columnCount, 2);

  assert.equal(kebStruct.tables[4].columnCount, 5);
  assert.equal(kebStruct.tables[4].rowCount, 5);
  assert.equal(kebStruct.tables[4].hasMergedCells, true);
  assert.equal(kebStruct.tables[4].hasShading, true);

  // 2. All 4 Cover-Required categories generate dedicated Cover Page 1 (titlePg + full-bleed cover image)
  const coverCases: Array<{ category: HospitalDocument['category']; sub?: string }> = [
    { category: 'Panduan' },
    { category: 'Pedoman', sub: 'Pedoman Pelayanan' },
    { category: 'Pedoman', sub: 'Pedoman Pengorganisasian' },
    { category: 'Pedoman', sub: 'Pedoman Kerja' },
    { category: 'Program Kerja' },
    { category: 'Laporan Evaluasi' },
  ];
  for (const tc of coverCases) {
    assert.equal(categoryRequiresCover(tc.category), true);
    const res = await generateOfficialTemplateDocxBytes({
      category: tc.category,
      subcategory: tc.sub,
      unit: 'IGD',
      title: `Uji Cover ${tc.sub ?? tc.category}`,
      docNumber: '001/MHKN/2026',
      assetOverrides,
    });
    const st = await inspectDocxStructure(res.bytes.slice().buffer);
    assert.equal(st.sectionCount, 2, `${tc.sub ?? tc.category} must have dedicated Cover + Body sections`);
    assert.equal(st.sections[0].titlePg, true, `${tc.sub ?? tc.category} Cover section must suppress header/footer`);
    assert.equal(st.hasCoverOnPage1, true, `${tc.sub ?? tc.category} must detect Cover on Page 1`);
  }
  assert.equal(categoryRequiresCover('SK'), false);
  assert.equal(categoryRequiresCover('Kebijakan'), false);

  // 3. Real attached multi-page PDFs keep 100% of pages & Cover Page 1 intact after CC stamping
  const samplePngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pngBytes = new Uint8Array(Buffer.from(samplePngBase64, 'base64'));
  const ccAsset: LoadedOfficialCcAsset = {
    fileName: 'cc.png',
    mimeType: 'image/png',
    width: 1,
    height: 1,
    source: 'uploaded_slot',
    uploadedAt: '2026-12-08 10:00',
    bytes: pngBytes,
    dataUrl: `data:image/png;base64,${samplePngBase64}`,
  };

  for (const pdfRel of [
    'public/assets/aistudio/FIX_Template_Panduan_5c2de61d.pdf',
    'public/assets/aistudio/CONTOH_TEMPLATE_KEBIJAKAN_BESAR_c5cf4165.pdf',
  ]) {
    const srcBytes = new Uint8Array(fs.readFileSync(path.join(root, pdfRel)));
    const srcPdf = await PDFDocument.load(srcBytes);
    const stampedBytes = await applyCcStampToPdfBytes(srcBytes, ccAsset);
    const stampedPdf = await PDFDocument.load(stampedBytes);
    assert.equal(
      stampedPdf.getPageCount(),
      srcPdf.getPageCount(),
      `CC stamping must preserve exact page count for ${pdfRel}`
    );
    const srcP1 = srcPdf.getPage(0).getSize();
    const stampedP1 = stampedPdf.getPage(0).getSize();
    assert.equal(Math.round(stampedP1.width), Math.round(srcP1.width));
    assert.equal(Math.round(stampedP1.height), Math.round(srcP1.height));
  }

  // 4. processOfficialCcForDocument preserves uploaded Kebijakan DOCX verbatim (never overwrites with synthetic 1-page doc)
  const kebPdfSrc = new Uint8Array(
    fs.readFileSync(path.join(root, 'public/assets/aistudio/CONTOH_TEMPLATE_KEBIJAKAN_BESAR_c5cf4165.pdf'))
  );
  const kebDocxDataUrl = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${uint8ArrayToBase64(kebijakanRes.bytes)}`;
  const kebPdfDataUrl = `data:application/pdf;base64,${uint8ArrayToBase64(kebPdfSrc)}`;
  const ccResult = await processOfficialCcForDocument(
    sampleDoc({
      id: 'keb-cc-preserve',
      category: 'Kebijakan',
      title: 'Kebijakan Pengendalian Dokumen MHKN',
      docNumber: 'MHKN/KEB/001/2026',
      pdfFileBase64: kebPdfDataUrl,
      wordFileBase64: kebDocxDataUrl,
    }),
    ccAsset,
    'cc'
  );
  assert.equal(ccResult.postCcWordDataUrl, kebDocxDataUrl);
  assert.ok(ccResult.postCcPdfDataUrl.startsWith('data:application/pdf;base64,'));
});

test('Bagian A: buildUnitBreakdownChartData preserves exact Aktif/Perhatian/Proses counts, excludes archived, and sorts descending by total', () => {
  const docs: HospitalDocument[] = [
    // Farmasi: 3 total (1 Aktif, 1 Perhatian/Expired, 1 Proses)
    sampleDoc({
      id: 'u-far-1',
      unit: 'Farmasi',
      stage: 'evaluation',
      expiryDate: '2028-11-26',
      lastReviewedAt: '2026-10-01',
    }),
    sampleDoc({
      id: 'u-far-2',
      unit: 'Farmasi',
      stage: 'evaluation',
      expiryDate: '2026-10-01',
      lastReviewedAt: '2026-08-01',
    }),
    sampleDoc({
      id: 'u-far-3',
      unit: 'Farmasi',
      stage: 'qr_review',
    }),
    // Farmasi archived — MUST be excluded from total
    sampleDoc({
      id: 'u-far-arch',
      unit: 'Farmasi',
      stage: 'archived',
    }),
    // IGD: 4 total (2 Aktif, 1 Perhatian/H-1 Bulan, 1 Proses)
    sampleDoc({
      id: 'u-igd-1',
      unit: 'IGD',
      stage: 'evaluation',
      expiryDate: '2028-11-26',
      lastReviewedAt: '2026-10-01',
    }),
    sampleDoc({
      id: 'u-igd-2',
      unit: 'IGD',
      stage: 'evaluation',
      expiryDate: '2028-11-26',
      lastReviewedAt: '2026-10-01',
    }),
    sampleDoc({
      id: 'u-igd-3',
      unit: 'IGD',
      stage: 'evaluation',
      expiryDate: '2026-12-10',
      lastReviewedAt: '2026-08-01',
    }),
    sampleDoc({
      id: 'u-igd-4',
      unit: 'IGD',
      stage: 'kadep_review',
    }),
    // ICU: 1 total (1 Perhatian/Annual Review)
    sampleDoc({
      id: 'u-icu-1',
      unit: 'ICU',
      stage: 'evaluation',
      expiryDate: '2028-11-26',
      lastReviewedAt: '2025-01-01',
    }),
  ];

  const rows = buildUnitBreakdownChartData(docs, refDate);
  assert.equal(rows[0].unit, 'IGD');
  assert.equal(rows[0].total, 4);
  assert.equal(rows[0].Aktif, 2);
  assert.equal(rows[0].Perhatian, 1);
  assert.equal(rows[0].Proses, 1);

  assert.equal(rows[1].unit, 'Farmasi');
  assert.equal(rows[1].total, 3);
  assert.equal(rows[1].Aktif, 1);
  assert.equal(rows[1].Perhatian, 1);
  assert.equal(rows[1].Proses, 1);

  assert.equal(rows[2].unit, 'ICU');
  assert.equal(rows[2].total, 1);
  assert.equal(rows[2].Aktif, 0);
  assert.equal(rows[2].Perhatian, 1);
  assert.equal(rows[2].Proses, 0);

  // Descending order strictly preserved across all rows
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i - 1].total >= rows[i].total);
  }
});

test('Bagian B: Role-scoped notifications, sound urgency (penting vs biasa), and login summary follow strict B1-B4 rules', () => {
  const adminQrUser: UserAccount = {
    id: 'u-qr',
    name: 'dr. Hendra Wijaya, MARS',
    email: 'qr@mhkn.co.id',
    password: 'test-password',
    role: 'admin_qr',
    positionLevel: 'admin_qr',
    unit: 'QR',
    title: 'Admin QR',
    active: true,
    createdAt: '2026-01-01',
  };
  const kadeptUser: UserAccount = {
    id: 'u-kadept',
    name: 'Ns. Budi Santoso, M.Kep',
    email: 'kadept@mhkn.co.id',
    password: 'test-password',
    role: 'kadep',
    positionLevel: 'kadept',
    unit: 'IGD',
    managedUnits: ['IGD', 'ICU'],
    title: 'Kepala Departemen Keperawatan',
    active: true,
    createdAt: '2026-01-01',
  };
  const kadivUser: UserAccount = {
    id: 'u-kadiv',
    name: 'apt. Diah Permatasari, M.Farm',
    email: 'kadiv@mhkn.co.id',
    password: 'test-password',
    role: 'kadiv',
    positionLevel: 'kadiv',
    unit: 'Farmasi',
    managedUnits: ['Farmasi'],
    title: 'Kepala Divisi Penunjang Medis',
    active: true,
    createdAt: '2026-01-01',
  };
  const kanitIgdUser: UserAccount = {
    id: 'u-kanit-igd',
    name: 'Ns. Ratna Dewi, S.Kep',
    email: 'kanit.igd@mhkn.co.id',
    password: 'test-password',
    role: 'kanit',
    positionLevel: 'kanit',
    unit: 'IGD',
    title: 'Kepala Unit IGD',
    active: true,
    createdAt: '2026-01-01',
  };

  const docs: HospitalDocument[] = [
    sampleDoc({ id: 'b-qr', unit: 'Farmasi', stage: 'qr_review', createdAt: '2026-11-24' }),
    sampleDoc({ id: 'b-verify', unit: 'IGD', stage: 'pending_verification', createdAt: '2026-11-25' }),
    sampleDoc({ id: 'b-appr-igd', unit: 'IGD', stage: 'kadep_review', createdAt: '2026-11-24' }),
    sampleDoc({ id: 'b-appr-far', unit: 'Farmasi', stage: 'kadiv_review', createdAt: '2026-11-24' }),
    sampleDoc({
      id: 'b-ret-igd',
      unit: 'IGD',
      stage: 'draft',
      workflowSubStatus: 'revisi_qr',
      createdAt: '2026-11-24',
    }),
    sampleDoc({ id: 'b-print-igd', unit: 'IGD', stage: 'ready_to_print', createdAt: '2026-11-24' }),
    sampleDoc({
      id: 'b-exp-igd',
      unit: 'IGD',
      stage: 'evaluation',
      expiryDate: '2026-10-15', // Expired -> penting
      lastReviewedAt: '2026-06-01',
    }),
    sampleDoc({
      id: 'b-h1-far',
      unit: 'Farmasi',
      stage: 'evaluation',
      expiryDate: '2026-12-10', // H-1 Bulan -> penting
      lastReviewedAt: '2026-06-01',
    }),
    sampleDoc({
      id: 'b-h3-icu',
      unit: 'ICU',
      stage: 'evaluation',
      expiryDate: '2027-02-01', // H-3 Bulan -> biasa
      lastReviewedAt: '2026-06-01',
    }),
  ];

  // 1. Admin QR: receives qr_review, pending_verification, returned doc, all-unit expiry; NEVER approver_review or ready_to_print
  const qrItems = buildRoleLeftNotifications(docs, adminQrUser, refDate);
  const qrIds = new Set(qrItems.map((n) => n.docId));
  assert.ok(qrIds.has('b-qr'));
  assert.ok(qrIds.has('b-verify'));
  assert.ok(qrIds.has('b-ret-igd'));
  assert.ok(qrIds.has('b-exp-igd'));
  assert.ok(qrIds.has('b-h1-far'));
  assert.ok(qrIds.has('b-h3-icu'));
  assert.ok(!qrIds.has('b-appr-igd'));
  assert.ok(!qrIds.has('b-appr-far'));
  assert.ok(!qrIds.has('b-print-igd'));

  // Sound urgency: Expired & H-1 Bulan => 'penting'; H-3 Bulan & review => 'biasa'
  assert.equal(qrItems.find((n) => n.docId === 'b-exp-igd')?.soundType, 'penting');
  assert.equal(qrItems.find((n) => n.docId === 'b-h1-far')?.soundType, 'penting');
  assert.equal(qrItems.find((n) => n.docId === 'b-h3-icu')?.soundType, 'biasa');
  assert.equal(qrItems.find((n) => n.docId === 'b-qr')?.soundType, 'biasa');

  // 2. Kadept (IGD, ICU): receives IGD approver_review with "Perlu persetujuan Anda", IGD/ICU items ONLY; NEVER Farmasi, qr_review, or pending_verification
  const kadeptItems = buildRoleLeftNotifications(docs, kadeptUser, refDate);
  const kadeptIds = new Set(kadeptItems.map((n) => n.docId));
  assert.equal(
    kadeptItems.find((n) => n.docId === 'b-appr-igd')?.statusLabel,
    'Perlu persetujuan Kadep'
  );
  assert.ok(kadeptIds.has('b-ret-igd'));
  assert.ok(kadeptIds.has('b-print-igd'));
  assert.ok(kadeptIds.has('b-exp-igd'));
  assert.ok(kadeptIds.has('b-h3-icu'));
  assert.ok(!kadeptIds.has('b-qr'));
  assert.ok(!kadeptIds.has('b-verify'));
  assert.ok(!kadeptIds.has('b-appr-far'));
  assert.ok(!kadeptIds.has('b-h1-far'));

  // 3. Kadiv (Farmasi): receives Farmasi approver_review & Farmasi expiry ONLY
  const kadivItems = buildRoleLeftNotifications(docs, kadivUser, refDate);
  const kadivIds = new Set(kadivItems.map((n) => n.docId));
  assert.ok(kadivIds.has('b-appr-far'));
  assert.ok(kadivIds.has('b-h1-far'));
  assert.ok(!kadivIds.has('b-qr'));
  assert.ok(!kadivIds.has('b-appr-igd'));
  assert.ok(!kadivIds.has('b-exp-igd'));

  // 4. Kanit IGD: receives returned doc ("Perlu revisi..."), ready_to_print ("Perlu tindak lanjut (Cetak & TTD)"), IGD expiry ONLY; NEVER approver_review, qr_review, pending_verification, or other units
  const kanitItems = buildRoleLeftNotifications(docs, kanitIgdUser, refDate);
  const kanitIds = new Set(kanitItems.map((n) => n.docId));
  assert.ok(kanitItems.find((n) => n.docId === 'b-ret-igd')?.statusLabel.startsWith('Perlu revisi'));
  assert.equal(
    kanitItems.find((n) => n.docId === 'b-print-igd')?.statusLabel,
    'Perlu tindak lanjut (Cetak & TTD)'
  );
  assert.ok(kanitIds.has('b-exp-igd'));
  assert.ok(!kanitIds.has('b-appr-igd'));
  assert.ok(!kanitIds.has('b-qr'));
  assert.ok(!kanitIds.has('b-verify'));
  assert.ok(!kanitIds.has('b-h1-far'));
  assert.ok(!kanitIds.has('b-h3-icu'));

  // 5. Role-scoped buildPortalNotifications also enforces strict role/unit filtering
  const kanitPortal = buildPortalNotifications(docs, refDate, [], kanitIgdUser);
  assert.ok(kanitPortal.every((n) => n.unit === 'IGD'));
  assert.ok(!kanitPortal.some((n) => n.docId === 'b-appr-igd' || n.docId === 'b-verify'));

  const qrPortal = buildPortalNotifications(docs, refDate, [], adminQrUser);
  assert.ok(qrPortal.some((n) => n.docId === 'b-qr'));
  assert.ok(qrPortal.some((n) => n.docId === 'b-verify'));
  assert.ok(!qrPortal.some((n) => n.docId === 'b-appr-igd' || n.docId === 'b-print-igd'));

  // 6. Login notification summary computes accurate counts, role-tailored text, and urgency sound
  const qrSummary = buildLoginNotificationSummary(qrItems, adminQrUser);
  assert.equal(qrSummary.reviewCount, 3);
  assert.equal(qrSummary.expiredCount, 1);
  assert.equal(qrSummary.nearExpiryCount, 2);
  assert.equal(qrSummary.soundType, 'penting');
  assert.ok(qrSummary.message.includes('3 dokumen perlu review'));
  assert.ok(qrSummary.message.includes('1 expired'));
  assert.ok(qrSummary.message.includes('2 mendekati expired'));

  // Review-only or H-3 only items produce 'biasa' summary sound
  const nonUrgentSummary = buildLoginNotificationSummary(
    qrItems.filter((n) => n.soundType === 'biasa'),
    adminQrUser
  );
  assert.equal(nonUrgentSummary.soundType, 'biasa');

  const kadeptSummary = buildLoginNotificationSummary(kadeptItems, kadeptUser);
  assert.ok(kadeptSummary.message.includes('perlu persetujuan Kadep'));
});

test('Dashboard Enhancement: Grafik Kepatuhan Dokumen per Unit computes exact mandatory-doc ratios and flags incomplete denominator honestly', () => {
  const docs: HospitalDocument[] = [
    sampleDoc({
      id: 'c-igd-ok',
      unit: 'IGD',
      stage: 'evaluation',
      expiryDate: '2028-11-26',
      lastReviewedAt: '2026-10-01',
    }),
    sampleDoc({
      id: 'c-fms-ok',
      unit: 'FMS/GA',
      stage: 'evaluation',
      expiryDate: '2028-11-26',
      lastReviewedAt: '2026-10-01',
    }),
    sampleDoc({
      id: 'c-fms-exp',
      unit: 'FMS/GA',
      stage: 'evaluation',
      expiryDate: '2026-10-01', // Expired -> does NOT satisfy requirement
      lastReviewedAt: '2026-06-01',
    }),
  ];

  const accreditation: AccreditationItem[] = [
    {
      id: 'a-1',
      standardCode: 'PPI 9',
      pokja: 'PPI',
      requirementTitle: 'SPO Pajanan Benda Tajam',
      requiredCategory: 'SPO',
      ownerUnit: 'IGD',
      linkedDocId: 'c-igd-ok',
    },
    {
      id: 'a-2',
      standardCode: 'MFK 6',
      pokja: 'MFK',
      requirementTitle: 'Panduan Kebakaran',
      requiredCategory: 'Panduan',
      ownerUnit: 'FMS/GA',
      linkedDocId: 'c-fms-ok',
    },
    {
      id: 'a-3',
      standardCode: 'MFK 8',
      pokja: 'MFK',
      requirementTitle: 'SPO Genset',
      requiredCategory: 'SPO',
      ownerUnit: 'FMS/GA',
      linkedDocId: 'c-fms-exp',
    },
    {
      id: 'a-4',
      standardCode: 'PAP 3',
      pokja: 'PAP',
      requirementTitle: 'SPO ICU Risiko Tinggi',
      requiredCategory: 'SPO',
      ownerUnit: 'ICU',
      linkedDocId: undefined,
    },
  ];

  const summary = buildUnitComplianceChartData(accreditation, docs, refDate);
  const igdRow = summary.rows.find((r) => r.unit === 'IGD');
  const fmsRow = summary.rows.find((r) => r.unit === 'FMS/GA');
  const icuRow = summary.rows.find((r) => r.unit === 'ICU');
  const labRow = summary.rows.find((r) => r.unit === 'Laboratorium');

  assert.equal(igdRow?.compliancePct, 100);
  assert.equal(igdRow?.status, 'patuh');
  assert.equal(fmsRow?.compliancePct, 50);
  assert.equal(fmsRow?.compliantCount, 1);
  assert.equal(fmsRow?.nonCompliantCount, 1);
  assert.equal(fmsRow?.status, 'sebagian');
  assert.equal(icuRow?.compliancePct, 0);
  assert.equal(icuRow?.status, 'perlu_tindak_lanjut');

  // Unit with 0 registered mandatory requirements MUST report null (never fake 0% or 100%)
  assert.equal(labRow?.mandatoryCount, 0);
  assert.equal(labRow?.compliancePct, null);
  assert.equal(labRow?.status, 'data_belum_lengkap');

  // Overall: 2 compliant out of 4 mandatory = 50%
  assert.equal(summary.totalMandatory, 4);
  assert.equal(summary.totalCompliant, 2);
  assert.equal(summary.totalNonCompliant, 2);
  assert.equal(summary.overallCompliancePct, 50);
});

test('Dashboard Enhancement: Monitoring Approval & Aging uses stage timestamps, falls back cleanly to createdAt, and flags SLA overdue', () => {
  const docs: HospitalDocument[] = [
    // Overdue kadep_review (entered stage 8 days ago vs 5-day SLA -> +3 overdue)
    sampleDoc({
      id: 'ag-overdue',
      unit: 'IGD',
      stage: 'kadep_review',
      createdAt: '2026-11-15',
      history: [
        {
          stage: 'kadep_review',
          actorName: 'Ns. Ratna',
          actorRole: 'Kanit IGD',
          timestamp: '2026-11-18',
          note: 'Diajukan',
        },
      ],
    }),
    // Fallback to createdAt when stage timestamp is absent in history
    sampleDoc({
      id: 'ag-fallback',
      unit: 'Farmasi',
      stage: 'qr_review',
      createdAt: '2026-11-23',
      history: [],
    }),
    // Ready to print uses qrReviewedAt timestamp
    sampleDoc({
      id: 'ag-print',
      unit: 'ICU',
      stage: 'ready_to_print',
      createdAt: '2026-11-10',
      qrReviewedAt: '2026-11-24',
      history: [],
    }),
    // Released & archived docs MUST be excluded
    sampleDoc({ id: 'ag-rel', unit: 'IGD', stage: 'evaluation' }),
    sampleDoc({ id: 'ag-arch', unit: 'IGD', stage: 'archived' }),
  ];

  const monitoring = buildApprovalAgingMonitoring(docs, refDate);
  assert.equal(monitoring.totalInProgress, 3);
  assert.equal(monitoring.counts.overdue, 1);

  // Overdue item sorted first
  assert.equal(monitoring.items[0].docId, 'ag-overdue');
  assert.equal(monitoring.items[0].agingSource, 'stage_timestamp');
  assert.equal(monitoring.items[0].agingDays, 8);
  assert.equal(monitoring.items[0].isOverdue, true);
  assert.equal(monitoring.items[0].overdueDays, 3);

  const fallbackItem = monitoring.items.find((i) => i.docId === 'ag-fallback');
  assert.equal(fallbackItem?.agingSource, 'created_at_fallback');
  assert.equal(fallbackItem?.agingDays, 3);
  assert.equal(fallbackItem?.isOverdue, false);

  const printItem = monitoring.items.find((i) => i.docId === 'ag-print');
  assert.equal(printItem?.agingSource, 'stage_timestamp');
  assert.equal(printItem?.agingDays, 2);
  assert.equal(printItem?.monitoringCategory, 'menunggu_ttd');
});

test('Dashboard Enhancement: Timeline Masa Berlaku Dokumen classifies all 7 buckets accurately and never invents missing expiry dates', () => {
  // refDate is 2026-11-26
  const docs: HospitalDocument[] = [
    sampleDoc({
      id: 'tl-exp',
      stage: 'evaluation',
      effectiveDate: '2023-11-01',
      expiryDate: '2026-11-01', // Expired (-25 days), even with old review MUST stay expired
      lastReviewedAt: '2024-01-01',
    }),
    sampleDoc({
      id: 'tl-1d',
      stage: 'evaluation',
      effectiveDate: '2025-11-27',
      expiryDate: '2026-11-27', // 1 day left
      lastReviewedAt: '2026-08-01',
    }),
    sampleDoc({
      id: 'tl-7d',
      stage: 'evaluation',
      effectiveDate: '2025-12-01',
      expiryDate: '2026-12-01', // 5 days left
      lastReviewedAt: '2026-08-01',
    }),
    sampleDoc({
      id: 'tl-14d',
      stage: 'evaluation',
      effectiveDate: '2025-12-08',
      expiryDate: '2026-12-08', // 12 days left
      lastReviewedAt: '2026-08-01',
    }),
    sampleDoc({
      id: 'tl-30d',
      stage: 'evaluation',
      effectiveDate: '2025-12-20',
      expiryDate: '2026-12-20', // 24 days left
      lastReviewedAt: '2026-08-01',
    }),
    sampleDoc({
      id: 'tl-annual',
      stage: 'evaluation',
      effectiveDate: '2025-01-01',
      expiryDate: '2028-01-01', // Active expiry, > 365 days since last review
      lastReviewedAt: '2025-05-01',
    }),
    sampleDoc({
      id: 'tl-active-unset',
      stage: 'evaluation',
      effectiveDate: '2026-01-01',
      expiryDate: '', // Missing expiryDate -> MUST remain null
      lastReviewedAt: '2026-09-01',
    }),
  ];

  const timeline = buildDocumentExpiryTimeline(docs, refDate);
  assert.equal(timeline.totalEvaluated, 7);
  assert.equal(timeline.counts.expired, 1);
  assert.equal(timeline.counts.exp_1d, 1);
  assert.equal(timeline.counts.exp_7d, 1);
  assert.equal(timeline.counts.exp_14d, 1);
  assert.equal(timeline.counts.exp_30d, 1);
  assert.equal(timeline.counts.annual_review, 1);
  assert.equal(timeline.counts.active, 1);

  assert.equal(timeline.items[0].docId, 'tl-exp');
  assert.equal(timeline.items[0].annualReviewDue, false);

  const unsetDoc = timeline.items.find((i) => i.docId === 'tl-active-unset');
  assert.equal(unsetDoc?.daysUntilExpiry, null);
  assert.equal(unsetDoc?.elapsedProgressPct, null);
  assert.equal(unsetDoc?.bucket, 'active');

  const annualDoc = timeline.items.find((i) => i.docId === 'tl-annual');
  assert.equal(annualDoc?.bucket, 'annual_review');
  assert.equal(annualDoc?.nextAnnualReviewDate, '2026-05-01');
  assert.ok(annualDoc && annualDoc.elapsedProgressPct !== null && annualDoc.elapsedProgressPct > 50);
});

test('Revisi SiKENDI 8 Poin: 15 Pokja (222 kode), 31+ unit + legacy, blank Laporan Evaluasi, Kebijakan Builder, 5-role RBAC & 1-tier return', async () => {
  // 1. 15 Pokja with exact 222 official accreditation standard codes
  assert.equal(OFFICIAL_POKJA_LIST.length, 15);
  const totalCodes = OFFICIAL_POKJA_LIST.reduce((sum, p) => sum + p.standardCodes.length, 0);
  assert.equal(totalCodes, 222);

  // 2. 31 official units + legacy units preserved dynamically (ICU, Keperawatan, FMS/GA)
  assert.equal(DEFAULT_MASTER_UNITS.length, 31);
  const unitNames = new Set(DEFAULT_MASTER_UNITS.map((u) => u.name));
  for (const requiredUnit of [
    'IGD',
    'Farmasi',
    'Radiologi',
    'Laboratorium',
    'Rekam Medis',
    'QR',
    'FMS & GA',
    'Hemodialisis',
    'Intensif',
    'CSSD',
    'PPI',
  ]) {
    assert.ok(unitNames.has(requiredUnit), `Unit ${requiredUnit} must exist in master units`);
  }
  const availableWithLegacy = getAllAvailableUnits(DEFAULT_MASTER_UNITS, [
    sampleDoc({ unit: 'ICU' }),
    sampleDoc({ unit: 'Keperawatan' }),
    sampleDoc({ unit: 'FMS/GA' }),
  ]);
  assert.ok(availableWithLegacy.includes('ICU'));
  assert.ok(availableWithLegacy.includes('Keperawatan'));
  assert.ok(availableWithLegacy.includes('FMS/GA'));

  // 3. Official Division (8) & Department/Unit (40) codes for Kebijakan
  assert.equal(OFFICIAL_DIVISIONS.length, 8);
  assert.equal(OFFICIAL_DEPARTMENT_UNIT_CODES.length, 40);

  // 4. Blank Laporan Evaluasi template (BAB I-IX + LAMPIRAN, ZERO TB DOTS / TBC text)
  const lapEvalRes = await generateOfficialTemplateDocxBytes({
    category: 'Laporan Evaluasi',
    unit: 'IGD',
    title: '',
    docNumber: '',
  });
  const lapEvalAscii = Buffer.from(lapEvalRes.bytes).toString('utf8');
  assert.equal(lapEvalRes.bytes[0], 0x50);
  assert.equal(lapEvalRes.bytes[1], 0x4b);
  assert.ok(!/TB\s*DOTS/i.test(lapEvalAscii), 'Blank Laporan Evaluasi template must NOT contain TB DOTS');
  assert.ok(!/Tuberkulosis/i.test(lapEvalAscii), 'Blank Laporan Evaluasi template must NOT contain Tuberkulosis');

  // 5. Kebijakan Builder DOCX & synced PDF generation
  const kebData: KebijakanDocumentData = {
    title: 'KEBIJAKAN PENGENDALIAN DOKUMEN TERINTEGRASI',
    docNumber: 'MHKN/KEB/001/2026',
    unit: 'QR',
    level: 'Organization',
    kebijakanCategory: 'Manajemen',
    issueDate: '2026-01-15',
    effectiveDate: '2026-01-20',
    reviewCycle: '3 Tahun',
    lastReviewDate: '2026-01-15',
    replacesTitle: 'Nil',
    replacesDate: '2025-01-15',
    revisionNumber: '00',
    preparedBy: { name: 'dr. Hendra Wijaya, MARS', title: 'Admin QR' },
    reviewedBy: { name: 'dr. Suryani Kusuma, MARS', title: 'Kepala Divisi Medis' },
    approvedBy: { name: 'dr. Deasy Sugesty, MARS', title: 'Direktur MHKN' },
    policyStatement: 'Setiap dokumen regulasi wajib melalui proses persetujuan berjenjang.',
    purpose: 'Menjamin tata kelola regulasi yang seragam dan terkendali.',
    scope: 'Berlaku untuk seluruh unit kerja MHKN.',
    definition: 'SiKENDI adalah Sistem Kendali Dokumen Terintegrasi MHKN.',
    responsibilities: 'Departemen QR mengendalikan penomoran dan distribusi dokumen.',
    procedure: 'Penyusunan, review berjenjang, penetapan, dan evaluasi berkala.',
    includeCodeReferenceTable: true,
    references: 'STARKES Kemenkes RI.',
    attachments: 'SPO Pengendalian Dokumen.',
    revisionHistory: [
      { id: 'kr-1', docNumber: 'MHKN/KEB/001/2026', revisionNumber: '00', changeSummary: 'Terbitan pertama' },
    ],
  };
  const kebBlob = await generateKebijakanDocxBlob(kebData);
  assert.ok(kebBlob.size > 2000);
  const kebPdfUri = await generateKebijakanPdfDataUri(kebData);
  assert.ok(kebPdfUri.startsWith('data:application/pdf;'));

  // 6. 5-role RBAC, legacy migration, multi-tier submission & 1-tier return logic
  assert.equal(normalizeUserRole('approver', 'kadept'), 'kadep');
  assert.equal(normalizeUserRole('approver', 'kadiv'), 'kadiv');
  assert.equal(normalizeUserRole('user_unit', 'kanit'), 'kanit');
  assert.equal(migrateLegacyStage('approver_review'), 'kadep_review');

  // Direct submission stages by role
  assert.equal(getInitialSubmissionStage(kanitUser), 'kadep_review');
  assert.equal(getInitialSubmissionStage(approverUser), 'kadiv_review');
  assert.equal(getInitialSubmissionStage(kadivUserFixture), 'qr_review');
  assert.equal(getInitialSubmissionStage(direkturUserFixture), 'qr_review');
  assert.equal(getInitialSubmissionStage(adminUser), 'qr_review');

  // 1-tier return logic
  const kanitOrigDoc = sampleDoc({ stage: 'qr_review', submittedByRole: 'kanit' });
  const kadivOrigDoc = sampleDoc({ stage: 'qr_review', submittedByRole: 'kadiv' });
  const kadepOrigDoc = sampleDoc({ stage: 'kadiv_review', submittedByRole: 'kadep' });
  assert.equal(getReturnTargetStage(kanitOrigDoc, 'qr'), 'kadiv_review');
  assert.equal(getReturnTargetStage(kadivOrigDoc, 'qr'), 'draft');
  assert.equal(getReturnTargetStage(sampleDoc({ stage: 'kadiv_review', submittedByRole: 'kanit' }), 'kadiv'), 'kadep_review');
  assert.equal(getReturnTargetStage(kadepOrigDoc, 'kadiv'), 'draft');
  assert.equal(getReturnTargetStage(sampleDoc({ stage: 'kadep_review', submittedByRole: 'kanit' }), 'kadep'), 'draft');

  // Separate Kadep vs Kadiv approval permissions
  assert.equal(canApproveKadep(approverUser, 'IGD'), true);
  assert.equal(canApproveKadiv(approverUser, 'IGD'), false);
  assert.equal(canApproveKadep(kadivUserFixture, 'IGD'), false);
  assert.equal(canApproveKadiv(kadivUserFixture, 'IGD'), true);

  // Direktur: strictly view & download only across all units; cannot create, edit, approve, or manage admin menus
  const otherUnitDoc = sampleDoc({ unit: 'Farmasi', stage: 'kadep_review', createdBy: 'apt. Dewi Lestari', submittedByRole: 'kanit' });
  const ownDirekturDoc = sampleDoc({ unit: 'QR', stage: 'draft', createdBy: direkturUserFixture.name, createdByUserId: direkturUserFixture.id, submittedByRole: 'direktur' });
  assert.equal(canViewDocument(direkturUserFixture, otherUnitDoc), true);
  assert.equal(canViewDocument(direkturUserFixture, ownDirekturDoc), true);
  assert.equal(canCreateRegulation(direkturUserFixture), false);
  assert.deepEqual(getAllowedInputUnits(direkturUserFixture), []);
  assert.equal(canInputForUnit(direkturUserFixture, 'IGD'), false);
  assert.equal(canInputForUnit(direkturUserFixture, 'QR'), false);
  assert.equal(canEditDocumentContent(direkturUserFixture, otherUnitDoc), false);
  assert.equal(canEditDocumentContent(direkturUserFixture, ownDirekturDoc), false);
  assert.equal(canApproveKadep(direkturUserFixture, 'Farmasi'), false);
  assert.equal(canApproveKadiv(direkturUserFixture, 'Farmasi'), false);
  assert.equal(canReviewQr(direkturUserFixture), false);
  assert.equal(canManageDocNumber(direkturUserFixture), false);
  assert.equal(canManageRevisionHistory(direkturUserFixture), false);
  assert.equal(canManageMasterUnits(direkturUserFixture), false);

  // Direktur module visibility: allowed Dashboard, Document Management, Project, Timesheets, Audit Log; denied Daftar Akun & Sinkronisasi DB
  assert.equal(canAccessModule(direkturUserFixture, 'dashboard'), true);
  assert.equal(canAccessModule(direkturUserFixture, 'documents'), true);
  assert.equal(canAccessModule(direkturUserFixture, 'project'), true);
  assert.equal(canAccessModule(direkturUserFixture, 'timesheets'), true);
  assert.equal(canAccessModule(direkturUserFixture, 'audit_log'), true);
  assert.equal(canAccessModule(direkturUserFixture, 'accounts'), false);
  assert.equal(canAccessModule(direkturUserFixture, 'sync_db'), false);

  // Non-Admin non-Direktur roles keep existing module boundaries intact
  assert.equal(canAccessModule(kanitUser, 'timesheets'), false);
  assert.equal(canAccessModule(kanitUser, 'audit_log'), false);
  assert.equal(canAccessModule(approverUser, 'timesheets'), false);
  assert.equal(canAccessModule(kadivUserFixture, 'audit_log'), false);

  // Admin QR exclusive privileges
  assert.equal(canManageDocNumber(adminUser), true);
  assert.equal(canManageRevisionHistory(adminUser), true);
  assert.equal(canManageMasterUnits(adminUser), true);
  assert.equal(canManageRevisionHistory(kanitUser), false);
  assert.equal(canManageRevisionHistory(approverUser), false);
  assert.equal(canManageRevisionHistory(kadivUserFixture), false);
});









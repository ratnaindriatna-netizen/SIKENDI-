import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DIREKTUR_READONLY_MESSAGE,
  buildLoginNotificationSummary,
  buildRoleLeftNotifications,
  buildUnitBreakdownChartData,
  buildUnitComplianceRanking,
  canUploadSignedPackage,
  createDefaultManualSignatures,
  getInitialSubmissionStage,
  validateStageTransition,
} from './documentLogic';
import { DEFAULT_MASTER_UNITS, LEGACY_UNIT_CODES } from '../data/masterData';
import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  formatIsoDateToSlash,
  resolveKebijakanApprovalDates,
  validateDocumentForReview,
  validateKebijakanFormForReview,
  validateSpoFormForReview,
} from './submissionValidation';
import {
  applyFormalListStyle,
  handleFormalEnter,
  handleFormalTab,
  parseIndentedLine,
} from './formalListHelper';
import { generateKebijakanDocxBlob, generateKebijakanPdfDataUri } from './kebijakanGenerator';
import { ServerAccountStore } from '../server/accountStore';
import type {
  AccreditationItem,
  DocumentAuditEntry,
  HospitalDocument,
  KebijakanDocumentData,
  UserAccount,
  UserRole,
} from '../types/qr';

function makeActor(role: UserRole): UserAccount {
  return {
    id: `u-${role}`,
    name: `User ${role}`,
    email: `${role}@mhkn.id`,
    password: 'test-fixture-password',
    role,
    positionLevel: role === 'kadep' ? 'kadept' : role,
    title: role.toUpperCase(),
    unit: 'IGD',
    managedUnits: role === 'kadep' || role === 'kadiv' ? ['IGD', 'ICU'] : undefined,
    active: true,
    createdAt: '2026-01-01',
  };
}

function makeCompleteKebijakanData(
  overrides: Partial<KebijakanDocumentData> = {}
): KebijakanDocumentData {
  return {
    title: 'Kebijakan Pengendalian Dokumen Terintegrasi',
    docNumber: 'KEB/MHKN/IGD/001-00',
    unit: 'IGD',
    issueDate: '2026-03-01',
    effectiveDate: '2026-03-05',
    lastReviewDate: '2026-03-01',
    reviewCycle: '3 Tahun',
    replacesTitle: 'Kebijakan Pengendalian Dokumen Versi Sebelumnya',
    replacesDate: '2025-03-01',
    replacesEffectiveDate: '2025-03-01',
    revisionNumber: '00',
    level: 'Organization',
    kebijakanCategory: 'Clinical',
    preparedBy: { name: 'Ns. Rina, S.Kep', title: 'Kepala Unit IGD' },
    reviewedBy: { name: 'dr. Budi Santoso', title: 'Kepala Departemen Medis' },
    approvedBy: {
      name: 'dr. Deasy Sugesty, MARS',
      title: 'Direktur Mayapada Hospital Kuningan',
    },
    policyStatement: 'Seluruh dokumen rumah sakit wajib dikendalikan secara terpusat.',
    purpose: 'Menjamin konsistensi dan legalitas dokumen pelayanan.',
    scope: 'Berlaku untuk seluruh unit klinis dan non-klinis MHKN.',
    definition: 'Dokumen terkendali adalah dokumen resmi yang diberi nomor oleh Departemen QR.',
    responsibility: 'Kanit menyusun, Kadep/Kadiv meninjau, QR memverifikasi, Direktur mengesahkan.',
    responsibilities: 'Kanit menyusun, Kadep/Kadiv meninjau, QR memverifikasi, Direktur mengesahkan.',
    procedure: '1. Penyusunan draf di SiKENDI.\n2. Pengajuan review berjenjang hingga pengesahan.',
    relatedUnits: 'IGD, ICU, Keperawatan, Departemen QR',
    references: 'STARKES Kemenkes RI.',
    attachments: 'Nil',
    includeUnitCodeTable: false,
    includeCodeReferenceTable: false,
    revisionHistory: [
      {
        id: 'rev-1',
        docNumber: 'KEB/MHKN/IGD/001-00',
        revisionNumber: '00',
        changeSummary: 'Penerbitan perdana kebijakan.',
      },
    ],
    ...overrides,
  };
}

function makeDraftKebijakanDoc(
  overrides: Partial<HospitalDocument> = {},
  kbOverrides: Partial<KebijakanDocumentData> = {}
): HospitalDocument {
  return {
    id: 'doc-keb-1',
    docNumber: 'Menunggu Penomoran Admin QR',
    sequenceNumber: 1,
    inputType: 'baru',
    title: 'Kebijakan Pengendalian Dokumen Terintegrasi',
    category: 'Kebijakan',
    unit: 'IGD',
    version: 'Rev. 00',
    stage: 'draft',
    workflowSubStatus: 'draft_unit',
    effectiveDate: '2026-03-05',
    expiryDate: '2029-03-05',
    lastReviewedAt: '2026-03-01',
    description: 'Draft kebijakan',
    tags: ['kebijakan', 'igd'],
    createdBy: 'Ns. Rina, S.Kep',
    picInputName: 'Ns. Rina, S.Kep',
    createdAt: '2026-03-01T08:00:00.000Z',
    assignedReviewer: 'Admin QR',
    assignedApproverUnit: 'dr. Budi Santoso',
    approverWorkflowApproved: false,
    fileName: 'Kebijakan_Pengendalian_Dokumen.docx',
    fileType: 'DOCX',
    wordFileName: 'Kebijakan_Pengendalian_Dokumen.docx',
    pdfFileName: 'Kebijakan_Pengendalian_Dokumen.pdf',
    manualSignatures: createDefaultManualSignatures('IGD'),
    distributed: false,
    ccUnits: [],
    socialized: false,
    visitorsCount: 0,
    accessLogs: [],
    fileRevisions: [],
    history: [],
    kebijakanData: makeCompleteKebijakanData(kbOverrides),
    ...overrides,
  };
}

test('Workstream 1: blocks incomplete Kebijakan draft submission across all 5 roles', () => {
  const incompleteDoc = makeDraftKebijakanDoc(
    { title: 'Draft Kebijakan (Judul Belum Diisi)', picInputName: '' },
    {
      title: '',
      purpose: '',
      scope: '',
      procedure: '',
    }
  );

  const validation = validateDocumentForReview(incompleteDoc);
  assert.equal(validation.ok, false);
  assert.equal(validation.message, INCOMPLETE_REVIEW_ERROR_MESSAGE);
  const missingKeys = new Set(validation.missingFields.map((f) => f.key));
  for (const key of ['title', 'purpose', 'scope', 'procedure']) {
    assert.ok(missingKeys.has(key), `Expected missing field key "${key}"`);
  }

  const submittingRoles: UserRole[] = ['kanit', 'kadep', 'kadiv', 'admin_qr'];
  for (const role of submittingRoles) {
    const actor = makeActor(role);
    const targetStage = getInitialSubmissionStage(actor);
    const guard = validateStageTransition(incompleteDoc, targetStage, actor);
    assert.equal(guard.ok, false, `Role ${role} must not submit incomplete draft`);
    assert.ok(guard.error?.includes(INCOMPLETE_REVIEW_ERROR_MESSAGE));
  }

  const direkturGuard = validateStageTransition(incompleteDoc, 'qr_review', makeActor('direktur'));
  assert.equal(direkturGuard.ok, false);
  assert.equal(direkturGuard.error, DIREKTUR_READONLY_MESSAGE);
});

test('Workstream 1: allows complete Kebijakan draft submission for submitting roles and blocks direktur (read-only)', () => {
  const completeDoc = makeDraftKebijakanDoc();
  assert.equal(validateDocumentForReview(completeDoc).ok, true);

  const submittingRoles: UserRole[] = ['kanit', 'kadep', 'kadiv', 'admin_qr'];
  for (const role of submittingRoles) {
    const actor = makeActor(role);
    const targetStage = getInitialSubmissionStage(actor);
    const guard = validateStageTransition(completeDoc, targetStage, actor);
    assert.equal(guard.ok, true, `Role ${role} should be able to submit complete draft`);
  }

  const direkturGuard = validateStageTransition(completeDoc, 'qr_review', makeActor('direktur'));
  assert.equal(direkturGuard.ok, false, 'Role direktur must remain view & download only');
  assert.equal(direkturGuard.error, DIREKTUR_READONLY_MESSAGE);
});

test('Workstream 1: requires manualDocNumber only when Admin QR selects manual numbering mode', () => {
  const formBase = {
    title: 'Kebijakan Mutu',
    picInputName: 'Admin QR',
    issueDate: '2026-03-01',
    effectiveDate: '2026-03-01',
    lastReviewDate: '2026-03-01',
    replacesTitle: 'Kebijakan Mutu 2023',
    replacesDate: '2023-03-01',
    preparedName: 'A',
    preparedTitle: 'Kanit',
    reviewedName: 'B',
    reviewedTitle: 'Kadep',
    approvedName: 'C',
    approvedTitle: 'Direktur',
    policyStatement: 'Isi 1',
    purpose: 'Isi 2',
    scope: 'Isi 3',
    definition: 'Isi 4',
    responsibility: 'Isi 5',
    procedure: 'Isi 6',
    relatedUnits: 'IGD, ICU, QR',
  };

  assert.equal(
    validateKebijakanFormForReview({
      ...formBase,
      isAdminQr: true,
      numberingMode: 'manual',
      manualDocNumber: '',
    }).ok,
    false
  );

  assert.equal(
    validateKebijakanFormForReview({
      ...formBase,
      isAdminQr: true,
      numberingMode: 'manual',
      manualDocNumber: 'KEB/MHKN/QR/001-00',
    }).ok,
    true
  );
});

test('Workstream 1: generates Kebijakan Word (.docx) and PDF (.pdf) without any Kode Divisi table', async () => {
  const kb = makeCompleteKebijakanData({
    includeUnitCodeTable: true,
    includeCodeReferenceTable: true,
  });

  const [docxBlob, pdfDataUri] = await Promise.all([
    generateKebijakanDocxBlob(kb),
    generateKebijakanPdfDataUri(kb),
  ]);

  assert.ok(docxBlob.size > 2000, 'Generated DOCX blob should be non-empty');
  assert.ok(pdfDataUri.startsWith('data:application/pdf'), 'Generated PDF should be valid data URI');

  const pdfBase64 = pdfDataUri.split(',')[1] ?? '';
  const pdfRawText = Buffer.from(pdfBase64, 'base64').toString('latin1');
  assert.equal(pdfRawText.includes('Kode Divisi'), false, 'PDF must not contain Kode Divisi');
  assert.equal(
    pdfRawText.includes('Kode Departemen dan Unit'),
    false,
    'PDF must not contain Kode Departemen dan Unit'
  );
  assert.ok(pdfRawText.includes('PERNYATAAN KEBIJAKAN'), 'PDF must contain section 1');
  assert.ok(pdfRawText.includes('APPROVAL:'), 'PDF must contain APPROVAL: header on single line');
});

test('Workstream 2: computes 40/30/20/10 composite compliance ranking, excludes <3 mandatory docs, and updates across periods', () => {
  const refDate = new Date('2026-06-15T05:00:00.000Z');

  function makeActiveDoc(
    id: string,
    unit: HospitalDocument['unit'],
    expired = false
  ): HospitalDocument {
    return makeDraftKebijakanDoc({
      id,
      unit,
      stage: 'evaluation',
      workflowSubStatus: 'rilis',
      effectiveDate: '2025-07-01',
      expiryDate: expired ? '2026-01-01' : '2028-07-01',
      lastReviewedAt: '2026-04-01',
      history: [
        {
          stage: 'draft',
          actorName: 'Kanit',
          actorRole: 'KANIT',
          timestamp: '2026-06-01T02:00:00.000Z',
          note: 'Draft dibuat',
        },
        {
          stage: 'kadep_review',
          actorName: 'Kadep',
          actorRole: 'KADEP',
          timestamp: '2026-06-02T02:00:00.000Z',
          note: 'Direview Kadep',
        },
      ],
    });
  }

  function makeAccItem(
    id: string,
    unit: AccreditationItem['ownerUnit'],
    linkedDocId?: string
  ): AccreditationItem {
    return {
      id,
      pokja: 'TKRS',
      standardCode: `TKRS.${id}`,
      requirementTitle: `Standar Wajib ${id}`,
      requiredCategory: 'SPO',
      ownerUnit: unit,
      linkedDocId,
    };
  }

  const docs: HospitalDocument[] = [
    makeActiveDoc('d-igd-1', 'IGD', false),
    makeActiveDoc('d-igd-2', 'IGD', false),
    makeActiveDoc('d-igd-3', 'IGD', false),
    makeActiveDoc('d-icu-1', 'ICU', true),
    makeActiveDoc('d-icu-2', 'ICU', true),
    makeActiveDoc('d-farm-1', 'Farmasi', false),
  ];

  const accreditation: AccreditationItem[] = [
    makeAccItem('1', 'IGD', 'd-igd-1'),
    makeAccItem('2', 'IGD', 'd-igd-2'),
    makeAccItem('3', 'IGD', 'd-igd-3'),
    makeAccItem('4', 'ICU', 'd-icu-1'),
    makeAccItem('5', 'ICU', 'd-icu-2'),
    makeAccItem('6', 'ICU', undefined),
    makeAccItem('7', 'Farmasi', 'd-farm-1'),
    makeAccItem('8', 'Farmasi', undefined),
  ];

  const auditLogs: DocumentAuditEntry[] = [
    ...Array.from({ length: 6 }).map((_, i) => ({
      id: `log-recent-${i}`,
      docId: 'd-igd-1',
      docNumber: 'SPO/IGD/001',
      docTitle: 'SPO IGD',
      docUnit: 'IGD' as const,
      action: 'view' as const,
      actionLabel: 'Lihat',
      actorId: 'u-igd',
      actorName: 'Staff IGD',
      actorRole: 'KANIT',
      actorUnit: 'IGD' as const,
      timestamp: `2026-06-10T0${i}:00:00.000Z`,
      details: 'Akses dokumen',
    })),
    ...Array.from({ length: 10 }).map((_, i) => ({
      id: `log-older-${i}`,
      docId: 'd-icu-1',
      docNumber: 'SPO/ICU/001',
      docTitle: 'SPO ICU',
      docUnit: 'ICU' as const,
      action: 'view' as const,
      actionLabel: 'Lihat',
      actorId: 'u-icu',
      actorName: 'Staff ICU',
      actorRole: 'KANIT',
      actorUnit: 'ICU' as const,
      timestamp: `2026-04-20T0${i % 9}:00:00.000Z`,
      details: 'Akses dokumen',
    })),
  ];

  const monthRanking = buildUnitComplianceRanking(
    accreditation,
    docs,
    auditLogs,
    'month',
    refDate,
    ['IGD', 'ICU', 'Farmasi', 'QR']
  );

  assert.deepEqual(
    monthRanking.eligibleRows.map((r) => r.unit),
    ['IGD', 'ICU']
  );
  assert.deepEqual(
    monthRanking.insufficientDataRows.map((r) => r.unit),
    ['Farmasi', 'QR']
  );
  assert.equal(monthRanking.top5[0].unit, 'IGD');
  assert.equal(monthRanking.bottom5[0].unit, 'ICU');
  assert.equal(monthRanking.top5[0].compositeScore, 100);
  assert.equal(monthRanking.top5[0].scoreBand, 'baik');

  const icuMonth = monthRanking.eligibleRows.find((r) => r.unit === 'ICU')!;
  assert.equal(icuMonth.accessCount, 0);

  const threeMonthRanking = buildUnitComplianceRanking(
    accreditation,
    docs,
    auditLogs,
    '3months',
    refDate,
    ['IGD', 'ICU', 'Farmasi', 'QR']
  );
  const icu3m = threeMonthRanking.eligibleRows.find((r) => r.unit === 'ICU')!;
  assert.equal(icu3m.accessCount, 10);
  assert.ok(icu3m.accessScore > icuMonth.accessScore);
  assert.ok((icu3m.compositeScore ?? 0) > (icuMonth.compositeScore ?? 0));
});

test('SIKENDI Revisi Lanjutan: multi-level numbering & Tab indent/outdent/Enter helper works accurately', () => {
  const styled = applyFormalListStyle('Langkah pertama\nLangkah kedua', 0, 29, 'decimal');
  assert.equal(styled.value, '1. Langkah pertama\n2. Langkah kedua');

  const afterEnter = handleFormalEnter('1. Langkah pertama', 18, 18);
  assert.ok(afterEnter);
  assert.equal(afterEnter?.value, '1. Langkah pertama\n2. ');

  const afterTab = handleFormalTab('1. Induk\n2. Sub langkah', 12, 12, false);
  assert.equal(afterTab.value, '1. Induk\n\ta. Sub langkah');
  const parsedSub = parseIndentedLine('\ta. Sub langkah');
  assert.equal(parsedSub.indentLevel, 1);
  assert.equal(parsedSub.marker, 'a.');

  const afterShiftTab = handleFormalTab(afterTab.value, 14, 14, true);
  assert.equal(afterShiftTab.value, '1. Induk\n2. Sub langkah');
});

test('SIKENDI Revisi Lanjutan: requires procedure and relatedUnits on both SPO and Kebijakan', () => {
  const spoMissing = validateSpoFormForReview({
    title: 'SPO Uji Wajib',
    picInputName: 'Kanit IGD',
    issueDate: '2026-03-01',
    effectiveDate: '2026-03-05',
    preparedName: 'Kanit',
    preparedTitle: 'Kepala Unit',
    approvedName: 'Kadep',
    approvedTitle: 'Kepala Departemen',
    establishedName: 'Direktur',
    establishedTitle: 'Direktur RS',
    definition: 'Definisi',
    purpose: 'Tujuan',
    policy: 'Kebijakan',
    procedure: '',
    relatedUnits: '',
  });
  assert.equal(spoMissing.ok, false);
  const spoKeys = new Set(spoMissing.missingFields.map((f) => f.key));
  assert.ok(spoKeys.has('procedure'));
  assert.ok(spoKeys.has('relatedUnits'));

  const kbMissingUnits = validateKebijakanFormForReview({
    title: 'Kebijakan Uji',
    picInputName: 'Kanit IGD',
    issueDate: '2026-03-01',
    effectiveDate: '2026-03-05',
    lastReviewDate: '2026-03-01',
    replacesTitle: 'Kebijakan Uji 2024',
    replacesDate: '2024-03-01',
    preparedName: 'A',
    preparedTitle: 'Kanit',
    reviewedName: 'B',
    reviewedTitle: 'Kadep',
    approvedName: 'C',
    approvedTitle: 'Direktur',
    policyStatement: '1',
    purpose: '2',
    scope: '3',
    definition: '4',
    responsibility: '5',
    procedure: '6',
    relatedUnits: '   ',
  });
  assert.equal(kbMissingUnits.ok, false);
  assert.ok(kbMissingUnits.missingFields.some((f) => f.key === 'relatedUnits'));
});

test('SIKENDI Revisi Lanjutan: enforces QR approval date gate for Kebijakan and embeds date in PDF/DOCX', async () => {
  const admin = makeActor('admin_qr');
  const kbInQrWithoutDate = makeDraftKebijakanDoc(
    { stage: 'qr_review', workflowSubStatus: 'review_qr' },
    { qrApprovalDate: undefined, approvalDates: undefined }
  );
  const blocked = validateStageTransition(kbInQrWithoutDate, 'ready_to_print', admin);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.error?.toLowerCase().includes('tanggal'));

  const kbInQrWithDate = makeDraftKebijakanDoc(
    { stage: 'qr_review', workflowSubStatus: 'review_qr' },
    { qrApprovalDate: '2026-12-09' }
  );
  const allowed = validateStageTransition(kbInQrWithDate, 'ready_to_print', admin);
  assert.equal(allowed.ok, true);

  const resolvedDates = resolveKebijakanApprovalDates(kbInQrWithDate.kebijakanData);
  assert.equal(formatIsoDateToSlash(resolvedDates.preparedDate), '09/12/2026');
  assert.equal(formatIsoDateToSlash(resolvedDates.approvedDate), '09/12/2026');

  const pdfDataUri = await generateKebijakanPdfDataUri(kbInQrWithDate.kebijakanData!);
  const pdfRawText = Buffer.from(pdfDataUri.split(',')[1] ?? '', 'base64').toString('latin1');
  assert.ok(pdfRawText.includes('09/12/2026'), 'Generated Kebijakan PDF must render QR approval date DD/MM/YYYY');
});

test('SIKENDI Revisi Lanjutan: Stage 4 Siap Cetak allows both Kanit and Admin QR to upload TTD manual scan while blocking Direktur', () => {
  const readyDoc = makeDraftKebijakanDoc({
    unit: 'IGD',
    stage: 'ready_to_print',
    workflowSubStatus: 'disetujui_qr_siap_cetak',
  });
  const kanit = makeActor('kanit');
  const adminQr = makeActor('admin_qr');
  const direktur = makeActor('direktur');
  const otherKanit: UserAccount = { ...kanit, id: 'u-other', unit: 'Farmasi' };

  assert.equal(canUploadSignedPackage(kanit, readyDoc), true);
  assert.equal(canUploadSignedPackage(adminQr, readyDoc), true);
  assert.equal(canUploadSignedPackage(direktur, readyDoc), false);
  assert.equal(canUploadSignedPackage(otherKanit, readyDoc), false);

  assert.equal(validateStageTransition(readyDoc, 'pending_verification', kanit).ok, true);
  assert.equal(validateStageTransition(readyDoc, 'pending_verification', adminQr).ok, true);
  assert.equal(validateStageTransition(readyDoc, 'pending_verification', direktur).ok, false);
});

test('SIKENDI Revisi Lanjutan: Google Apps Script templates use exact 7 sheet names, Drive archiving, and SIKENDI branding', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script/Code.gs'), 'utf8');
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script/Index.html'), 'utf8');
  const syncView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DatabaseSyncView.tsx'), 'utf8');

  const requiredSheets = [
    'Users_Roles_Units',
    'Master_Dokumen_Regulasi',
    'Proses_Persetujuan_TTD_Manual',
    'Hasil_Review_QR',
    'Metadata_Berkas_Word_PDF',
    'Data_ControlCopy_Portal_UMAN',
    'Riwayat_Revisi_Audit_Trail',
  ];
  for (const sheet of requiredSheets) {
    assert.ok(codeGs.includes(sheet), `Code.gs must include sheet ${sheet}`);
    assert.ok(indexHtml.includes(sheet), `Index.html must include sheet ${sheet}`);
  }
  assert.ok(codeGs.includes('archiveFilesToDrive_'), 'Code.gs must archive files to Google Drive');
  assert.ok(codeGs.includes('SIKENDI'), 'Code.gs must carry SIKENDI identity');
  assert.ok(indexHtml.includes('SIKENDI – Sistem Kendali Dokumen'), 'Index.html must carry SIKENDI identity');
  assert.ok(syncView.includes('SIKENDI – Sistem Kendali Dokumen'), 'DatabaseSyncView must carry SIKENDI identity');
  assert.equal(syncView.includes('MedDoc QR'), false, 'DatabaseSyncView must not contain MedDoc QR');
  assert.equal(codeGs.includes('MedDoc QR'), false, 'Code.gs must not contain MedDoc QR');
});

test('Revisi Akurasi Kebijakan: enforces required Mengganti Dokumen, Tanggal Dokumen, and Tanggal Terakhir Review without Nil auto-fill', () => {
  const baseValid = {
    title: 'Kebijakan Pengelolaan Alat Medis',
    picInputName: 'Ns. Rina, S.Kep',
    issueDate: '2026-03-01',
    effectiveDate: '2026-03-05',
    lastReviewDate: '2026-03-01',
    replacesTitle: 'Kebijakan Reuse Alat Medis 2023',
    replacesDate: '2023-06-15',
    preparedName: 'Ns. Rina',
    preparedTitle: 'Kanit IGD',
    reviewedName: 'dr. Budi',
    reviewedTitle: 'Kadep Medis',
    approvedName: 'dr. Deasy Sugesty, MARS',
    approvedTitle: 'Direktur MHKN',
    policyStatement: 'Pernyataan kebijakan.',
    purpose: 'Tujuan kebijakan.',
    scope: 'Ruang lingkup kebijakan.',
    definition: 'Definisi kebijakan.',
    responsibility: 'Tanggung jawab unit.',
    procedure: '1. Prosedur standar.',
    relatedUnits: 'IGD, ICU, Keperawatan',
  };

  // All 3 newly required fields present with valid dates -> passes
  assert.equal(validateKebijakanFormForReview(baseValid).ok, true);

  // Manual "Nil" in Mengganti Dokumen is accepted as-is
  assert.equal(
    validateKebijakanFormForReview({ ...baseValid, replacesTitle: 'Nil' }).ok,
    true,
    'Manual "Nil" typed in Mengganti Dokumen must be accepted'
  );

  // Empty Mengganti Dokumen -> rejected
  const missingReplacesTitle = validateKebijakanFormForReview({
    ...baseValid,
    replacesTitle: '',
  });
  assert.equal(missingReplacesTitle.ok, false);
  assert.ok(missingReplacesTitle.missingFields.some((f) => f.key === 'replacesTitle'));

  // Empty or "Nil" Tanggal Dokumen -> rejected
  for (const invalidDate of ['', '-', 'Nil', 'tidak-valid']) {
    const res = validateKebijakanFormForReview({
      ...baseValid,
      replacesDate: invalidDate,
    });
    assert.equal(res.ok, false, `replacesDate "${invalidDate}" must be rejected`);
    assert.ok(res.missingFields.some((f) => f.key === 'replacesDate'));
  }

  // Empty or "Nil" Tanggal Terakhir Review -> rejected
  for (const invalidDate of ['', '-', 'Nil', '2026-13-45']) {
    const res = validateKebijakanFormForReview({
      ...baseValid,
      lastReviewDate: invalidDate,
    });
    assert.equal(res.ok, false, `lastReviewDate "${invalidDate}" must be rejected`);
    assert.ok(res.missingFields.some((f) => f.key === 'lastReviewDate'));
  }

  // Document-level review gate (shared with backend API) also enforces all 3 fields
  const draftMissingFields = makeDraftKebijakanDoc(
    {},
    {
      replacesTitle: '',
      replacesDate: 'Nil',
      replacesEffectiveDate: 'Nil',
      lastReviewDate: '',
    }
  );
  const docCheck = validateDocumentForReview(draftMissingFields);
  assert.equal(docCheck.ok, false);
  const missingKeys = new Set(docCheck.missingFields.map((f) => f.key));
  assert.ok(missingKeys.has('replacesTitle'));
  assert.ok(missingKeys.has('replacesDate'));
  assert.ok(missingKeys.has('lastReviewDate'));
});

test('Revisi Akurasi Kebijakan: PDF & DOCX use exact official Tingkat/Kategori/Siklus Review checklists and never auto-fill Nil', async () => {
  const kb = makeCompleteKebijakanData({
    level: 'Department',
    kebijakanCategory: 'Regulatory',
    reviewCycle: '1 Tahun',
    replacesTitle: 'Kebijakan Lama 2023',
    replacesDate: '2023-05-10',
    replacesEffectiveDate: '2023-05-10',
    lastReviewDate: '2026-02-20',
    references: '',
    attachments: '',
  });

  const [docxBlob, pdfDataUri] = await Promise.all([
    generateKebijakanDocxBlob(kb),
    generateKebijakanPdfDataUri(kb),
  ]);

  assert.ok(docxBlob.size > 2000, 'Generated DOCX blob must be non-empty');
  assert.ok(pdfDataUri.startsWith('data:application/pdf'), 'Generated PDF must be valid data URI');

  const pdfRawText = Buffer.from(pdfDataUri.split(',')[1] ?? '', 'base64').toString('latin1');
  // Official labels from template Page 1 (including exact spelling "Departement" & "Manajemen")
  assert.ok(pdfRawText.includes('System'), 'PDF must contain System option');
  assert.ok(pdfRawText.includes('Organization'), 'PDF must contain Organization option');
  assert.ok(pdfRawText.includes('Division'), 'PDF must contain Division option');
  assert.ok(pdfRawText.includes('Departement'), 'PDF must use exact official spelling Departement');
  assert.ok(pdfRawText.includes('Clinical'), 'PDF must contain Clinical option');
  assert.ok(pdfRawText.includes('Manajemen'), 'PDF must contain Manajemen option');
  assert.ok(pdfRawText.includes('Regulatory'), 'PDF must contain Regulatory option');
  assert.ok(pdfRawText.includes('SIKLUS REVIEW'), 'PDF must contain SIKLUS REVIEW label');
  assert.equal(pdfRawText.includes('[X]'), false, 'PDF must draw crisp vector checkboxes, not ASCII [X]');
  assert.equal(pdfRawText.includes('[ ]'), false, 'PDF must draw crisp vector checkboxes, not ASCII [ ]');
  assert.equal(pdfRawText.includes('Nil'), false, 'PDF must NOT auto-fill Nil when optional fields are blank');
  assert.ok(pdfRawText.includes('10/05/2023'), 'PDF must format replacesDate as DD/MM/YYYY');
  assert.ok(pdfRawText.includes('20/02/2026'), 'PDF must format lastReviewDate as DD/MM/YYYY');
});

test('Revisi Label Kebijakan & Linked Nil: form labels stay out of preview/PDF and Mengganti Dokumen=Nil allows replacesDate=Nil', async () => {
  const baseValid = {
    title: 'Kebijakan Pengendalian Dokumen Baru',
    picInputName: 'Ns. Rina, S.Kep',
    issueDate: '2026-04-01',
    effectiveDate: '2026-04-05',
    lastReviewDate: '2026-04-01',
    replacesTitle: 'Nil',
    replacesDate: 'Nil',
    preparedName: 'Ns. Rina',
    preparedTitle: 'Kanit IGD',
    reviewedName: 'dr. Budi',
    reviewedTitle: 'Kadep Medis',
    approvedName: 'dr. Deasy Sugesty, MARS',
    approvedTitle: 'Direktur MHKN',
    policyStatement: 'Pernyataan kebijakan.',
    purpose: 'Tujuan kebijakan.',
    scope: 'Ruang lingkup kebijakan.',
    definition: 'Definisi kebijakan.',
    responsibility: 'Tanggung jawab unit.',
    procedure: '1. Prosedur standar.',
    relatedUnits: 'IGD, QR',
    tagsText: 'kebijakan, regulasi, pengendalian dokumen',
  };

  // Linked Nil: replacesTitle = 'Nil' + replacesDate = 'Nil' -> passes validation
  assert.equal(
    validateKebijakanFormForReview(baseValid).ok,
    true,
    'When Mengganti Dokumen is Nil, Tanggal Efektif Dokumen (Lama) = Nil must pass validation'
  );

  // When replacing an actual old document, replacesDate='Nil' must fail with updated form label
  const nonNilMissingDate = validateKebijakanFormForReview({
    ...baseValid,
    replacesTitle: 'Kebijakan Lama 2023',
    replacesDate: 'Nil',
  });
  assert.equal(nonNilMissingDate.ok, false);
  const dateErr = nonNilMissingDate.missingFields.find((f) => f.key === 'replacesDate');
  assert.equal(dateErr?.label, 'Tanggal Efektif Dokumen (Lama)');

  // Missing effectiveDate reports updated form label
  const missingEff = validateKebijakanFormForReview({
    ...baseValid,
    effectiveDate: '',
  });
  assert.equal(missingEff.ok, false);
  const effErr = missingEff.missingFields.find((f) => f.key === 'effectiveDate');
  assert.equal(effErr?.label, 'Tanggal Efektif (Baru)');

  // Preview component and PDF generator must NOT contain "(Baru)" or "(Lama)"
  const previewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/documents/KebijakanOfficialPreview.tsx'),
    'utf8'
  );
  assert.equal(previewSrc.includes('(Baru)'), false, 'Preview must not show (Baru)');
  assert.equal(previewSrc.includes('(Lama)'), false, 'Preview must not show (Lama)');

  const kbNil = makeCompleteKebijakanData({
    replacesTitle: 'Nil',
    replacesDate: 'Nil',
    replacesEffectiveDate: 'Nil',
  });
  const pdfDataUri = await generateKebijakanPdfDataUri(kbNil);
  const pdfRawText = Buffer.from(pdfDataUri.split(',')[1] ?? '', 'base64').toString('latin1');
  assert.equal(pdfRawText.includes('(Baru)'), false, 'PDF must not show (Baru)');
  assert.equal(pdfRawText.includes('(Lama)'), false, 'PDF must not show (Lama)');
  assert.ok(pdfRawText.includes('TANGGAL EFEKTIF'), 'PDF must keep TANGGAL EFEKTIF label');
  assert.ok(pdfRawText.includes('Nil'), 'PDF must display Nil when user explicitly selects Isi Nil');
});

test('Revisi Wajib Isi Kata Kunci Pencarian: blocks empty tags across Kebijakan, SPO, and Upload documents', () => {
  // 1. Kebijakan with empty tagsText -> rejected
  const kbRes = validateKebijakanFormForReview({
    title: 'Kebijakan Mutu',
    picInputName: 'Ns. Rina',
    issueDate: '2026-04-01',
    effectiveDate: '2026-04-05',
    lastReviewDate: '2026-04-01',
    replacesTitle: 'Nil',
    replacesDate: 'Nil',
    preparedName: 'Ns. Rina',
    preparedTitle: 'Kanit IGD',
    reviewedName: 'dr. Budi',
    reviewedTitle: 'Kadep Medis',
    approvedName: 'dr. Deasy',
    approvedTitle: 'Direktur',
    policyStatement: 'Pernyataan.',
    purpose: 'Tujuan.',
    scope: 'Ruang lingkup.',
    definition: 'Definisi.',
    responsibility: 'Tanggung jawab.',
    procedure: '1. Prosedur.',
    relatedUnits: 'IGD',
    tagsText: ' ,  , ',
  });
  assert.equal(kbRes.ok, false);
  assert.ok(kbRes.missingFields.some((f) => f.key === 'tags'));

  // 2. SPO with empty tagsText -> rejected
  const spoRes = validateSpoFormForReview({
    title: 'SPO Triase IGD',
    picInputName: 'Ns. Rina',
    issueDate: '2026-04-01',
    effectiveDate: '2026-04-05',
    preparedName: 'Ns. Rina',
    preparedTitle: 'Kanit IGD',
    approvedName: 'dr. Budi',
    approvedTitle: 'Kadep Medis',
    establishedName: 'dr. Deasy',
    establishedTitle: 'Direktur',
    definition: 'Definisi triase.',
    purpose: 'Tujuan triase.',
    procedure: '1. Lakukan triase.',
    relatedUnits: 'IGD',
    tagsText: '',
  });
  assert.equal(spoRes.ok, false);
  assert.ok(spoRes.missingFields.some((f) => f.key === 'tags'));

  // 3. Upload document (Pedoman / SPO Migrasi) with empty tags -> rejected
  const uploadMissingTags = validateDocumentForReview({
    category: 'Pedoman',
    title: 'Pedoman Pelayanan IGD',
    unit: 'IGD',
    picInputName: 'Ns. Rina',
    wordFileName: 'Pedoman_Pelayanan_IGD.docx',
    tags: [],
  });
  assert.equal(uploadMissingTags.ok, false);
  assert.ok(uploadMissingTags.missingFields.some((f) => f.key === 'tags'));

  // With valid tags -> passes
  const uploadValidTags = validateDocumentForReview({
    category: 'Pedoman',
    title: 'Pedoman Pelayanan IGD',
    unit: 'IGD',
    picInputName: 'Ns. Rina',
    wordFileName: 'Pedoman_Pelayanan_IGD.docx',
    tags: ['pedoman', 'igd'],
  });
  assert.equal(uploadValidTags.ok, true);
});

test('Revisi Dashboard Breakdown Unit: builds complete 34-unit breakdown (31 master + 3 legacy) for all roles', () => {
  const all34Units = Array.from(
    new Set([...DEFAULT_MASTER_UNITS.map((u) => u.name), ...Object.keys(LEGACY_UNIT_CODES)])
  );
  assert.equal(all34Units.length, 34, 'MHKN registered unit list must total 34 units');

  const sampleDoc = makeDraftKebijakanDoc({
    id: 'doc-igd-1',
    unit: 'IGD',
    stage: 'evaluation',
    expiryDate: '2028-12-31',
    lastReviewedAt: '2026-01-10',
  });
  const rows = buildUnitBreakdownChartData([sampleDoc], new Date('2026-04-01T05:00:00.000Z'), all34Units);
  assert.equal(rows.length, 34, 'Breakdown chart must include all 34 registered units');
  assert.equal(rows[0]?.unit, 'IGD');
  assert.equal(rows[0]?.total, 1);
  assert.equal(rows.filter((r) => r.total === 0).length, 33);
});

test('Bagian A (Banner Dashboard): removes QR Portal pill, Cari Dokumen, + Tambah Dokumen; keeps full uncut description and bottom-right row', () => {
  const heroSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/DashboardHeroBanner.tsx'),
    'utf8'
  );
  const dashSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/DashboardView.tsx'),
    'utf8'
  );

  // A1: QR Portal pill removed from banner
  assert.equal(
    dashSrc.includes('QR Portal — Mayapada Hospital Kuningan'),
    false,
    'Dashboard banner must not pass QR Portal eyebrow pill'
  );
  assert.equal(heroSrc.includes('eyebrow'), false, 'DashboardHeroBanner must not render eyebrow pill');

  // A3: Description must not be clamped or truncated
  assert.equal(heroSrc.includes('line-clamp'), false, 'Banner description must not use line-clamp');
  assert.equal(heroSrc.includes('text-ellipsis'), false, 'Banner description must not use ellipsis');
  assert.ok(
    heroSrc.includes('text-[12px]') || heroSrc.includes('text-[12.5px]'),
    'Banner description should use compact ~12–12.5px sizing'
  );

  // A4: Cari Dokumen and + Tambah Dokumen buttons removed from banner; Download Monthly Report stays
  assert.ok(dashSrc.includes('Download Monthly Report'), 'Download Monthly Report button must stay');
  assert.equal(dashSrc.includes('Tambah Dokumen'), false, '+ Tambah Dokumen must be removed from banner');

  // A5: 3 stat pills and actions share a single bottom-right row
  assert.ok(heroSrc.includes('lg:justify-end'), 'Stat pills + action row must align bottom-right on desktop');
});

test('Bagian B (B2, B3, B4, B5): role-based workflow notifications for Admin QR, Kadep, Kadiv, Kanit, and expiry urgency', () => {
  const refDate = new Date('2026-04-10T05:00:00.000Z');
  const adminQr = makeActor('admin_qr');
  const kadepIgd = makeActor('kadep');
  const kadivIgd = makeActor('kadiv');
  const kanitSubmitter: UserAccount = {
    ...makeActor('kanit'),
    id: 'u-kanit-igd',
    name: 'Ns. Rina, S.Kep',
    unit: 'IGD',
  };
  const kanitOtherUnit: UserAccount = {
    ...makeActor('kanit'),
    id: 'u-kanit-lab',
    name: 'dr. Lab',
    unit: 'Laboratorium',
  };

  const docQrReview = makeDraftKebijakanDoc({
    id: 'doc-b2-qr',
    docNumber: 'SPO/IGD/001',
    title: 'SPO Triase Pasien Gawat Darurat',
    category: 'SPO',
    unit: 'IGD',
    stage: 'qr_review',
    picInputName: 'Ns. Rina, S.Kep',
    kadivApprovedBy: 'dr. Kadiv Medis',
    history: [
      {
        stage: 'qr_review',
        timestamp: '2026-04-09T03:00:00.000Z',
        actorName: 'Ns. Rina, S.Kep',
        actorRole: 'kanit',
        note: 'Dokumen diajukan ulang setelah revisi',
      },
    ],
  });

  const docKadepReview = makeDraftKebijakanDoc({
    id: 'doc-b3-kadep',
    docNumber: 'KEB/IGD/002',
    title: 'Kebijakan Keselamatan Pasien IGD',
    category: 'Kebijakan',
    unit: 'IGD',
    stage: 'kadep_review',
    picInputName: 'Ns. Rina, S.Kep',
    history: [
      {
        stage: 'kadep_review',
        timestamp: '2026-04-09T04:00:00.000Z',
        actorName: 'Ns. Rina, S.Kep',
        actorRole: 'kanit',
        note: 'Diajukan ke Kadep',
      },
    ],
  });

  const docKadivReview = makeDraftKebijakanDoc({
    id: 'doc-b3-kadiv',
    docNumber: 'PED/ICU/003',
    title: 'Pedoman Pelayanan ICU',
    category: 'Pedoman',
    unit: 'ICU',
    stage: 'kadiv_review',
    kadepApprovedBy: 'dr. Budi Kadep',
    history: [
      {
        stage: 'kadiv_review',
        timestamp: '2026-04-09T05:00:00.000Z',
        actorName: 'dr. Budi Kadep',
        actorRole: 'kadep',
        note: 'Disetujui Kadep',
      },
    ],
  });

  const docReturnedToKanit = makeDraftKebijakanDoc({
    id: 'doc-b4-ret',
    docNumber: 'SPO/IGD/004',
    title: 'SPO Pemasangan Infus',
    category: 'SPO',
    unit: 'IGD',
    stage: 'draft',
    workflowSubStatus: 'revisi_qr',
    createdByUserId: 'u-kanit-igd',
    reviewFeedback: {
      returnedBy: 'qr',
      reviewerName: 'dr. Hendra Wijaya, MARS',
      reviewerRole: 'Admin QR',
      note: 'Lengkapi nomor dokumen dan lampiran evaluasi',
      date: '2026-04-09T06:00:00.000Z',
      targetVersion: 'v1.1',
    },
  });

  const docApprovedByQr = makeDraftKebijakanDoc({
    id: 'doc-b4-acc',
    docNumber: 'KEB/IGD/005',
    title: 'Kebijakan Pengelolaan Obat Emergensi',
    category: 'Kebijakan',
    unit: 'IGD',
    stage: 'ready_to_print',
    createdByUserId: 'u-kanit-igd',
    qrReviewedBy: 'dr. Hendra Wijaya, MARS',
    qrReviewedAt: '2026-04-09T07:00:00.000Z',
  });

  const docExpired = makeDraftKebijakanDoc({
    id: 'doc-b5-exp',
    docNumber: 'SPO/IGD/006',
    title: 'SPO Cuci Tangan Lama',
    category: 'SPO',
    unit: 'IGD',
    stage: 'evaluation',
    expiryDate: '2026-04-01',
    lastReviewedAt: '2025-04-01',
  });

  const allDocs = [
    docQrReview,
    docKadepReview,
    docKadivReview,
    docReturnedToKanit,
    docApprovedByQr,
  ];

  // B2: Admin QR sees incoming document in qr_review (including resubmission)
  const adminNotifs = buildRoleLeftNotifications(allDocs, adminQr, refDate);
  const qrIncoming = adminNotifs.find((n) => n.docId === 'doc-b2-qr');
  assert.ok(qrIncoming, 'Admin QR must receive incoming qr_review notification');
  assert.equal(qrIncoming.eventType, 'masuk');
  assert.equal(qrIncoming.tone, 'blue');
  assert.equal(qrIncoming.soundType, 'biasa');
  assert.equal(qrIncoming.isUrgentExpiry, false);
  assert.ok(qrIncoming.notificationText.startsWith('Dokumen baru masuk: SPO Triase Pasien Gawat Darurat'));
  assert.ok(qrIncoming.notificationText.includes('dr. Kadiv Medis'));

  // Resubmission creates a new unique event ID (no duplicate for same event, fresh alert on resubmit)
  const resubmittedDoc: HospitalDocument = {
    ...docQrReview,
    history: [
      ...docQrReview.history,
      {
        stage: 'qr_review',
        timestamp: '2026-04-10T01:00:00.000Z',
        actorName: 'Ns. Rina, S.Kep',
        actorRole: 'kanit',
        note: 'Diajukan ulang setelah revisi 2',
      },
    ],
  };
  const qrResubmitted = buildRoleLeftNotifications([resubmittedDoc], adminQr, refDate)[0];
  assert.notEqual(qrResubmitted.id, qrIncoming.id, 'Resubmission must generate a fresh event ID');

  // B3: Kadep & Kadiv see "Perlu persetujuan Anda" strictly in their managed unit scope
  const kadepNotifs = buildRoleLeftNotifications(allDocs, kadepIgd, refDate);
  const kadepAcc = kadepNotifs.find((n) => n.docId === 'doc-b3-kadep');
  assert.ok(kadepAcc, 'Kadep must receive approval notification for IGD doc');
  assert.equal(kadepAcc.eventType, 'perlu_acc');
  assert.equal(kadepAcc.tone, 'blue');
  assert.ok(kadepAcc.notificationText.startsWith('Perlu persetujuan Anda: Kebijakan Keselamatan Pasien IGD'));

  const kadivNotifs = buildRoleLeftNotifications(allDocs, kadivIgd, refDate);
  const kadivAcc = kadivNotifs.find((n) => n.docId === 'doc-b3-kadiv');
  assert.ok(kadivAcc, 'Kadiv must receive approval notification for ICU doc');
  assert.equal(kadivAcc.eventType, 'perlu_acc');
  assert.equal(kadivAcc.tone, 'blue');
  assert.ok(kadivAcc.notificationText.startsWith('Perlu persetujuan Anda: Pedoman Pelayanan ICU'));

  // B4: Kanit submitter receives returned (dikembalikan) & QR approved (disetujui); other unit Kanit does not
  const kanitNotifs = buildRoleLeftNotifications(allDocs, kanitSubmitter, refDate);
  const kanitRet = kanitNotifs.find((n) => n.docId === 'doc-b4-ret');
  const kanitAcc = kanitNotifs.find((n) => n.docId === 'doc-b4-acc');
  assert.ok(kanitRet, 'Kanit submitter must receive returned-for-revision notification');
  assert.equal(kanitRet.eventType, 'dikembalikan');
  assert.equal(kanitRet.targetSubTab, 'revisions');
  assert.ok(kanitRet.notificationText.startsWith('Dokumen dikembalikan: SPO Pemasangan Infus, oleh'));
  assert.ok(kanitRet.noteSummary?.includes('Lengkapi nomor dokumen'));

  assert.ok(kanitAcc, 'Kanit submitter must receive QR-approved notification');
  assert.equal(kanitAcc.eventType, 'disetujui');
  assert.equal(kanitAcc.tone, 'green');
  assert.equal(kanitAcc.notificationText, 'Dokumen disetujui QR: Kebijakan Pengelolaan Obat Emergensi');

  const otherKanitNotifs = buildRoleLeftNotifications(allDocs, kanitOtherUnit, refDate);
  assert.equal(otherKanitNotifs.length, 0, 'Kanit from another unit must not see IGD submitter notifications');

  // B5: Urgent expiry flag (Expired / H-1 stays open; normal workflow auto-dismisses)
  const workflowOnlySummary = buildLoginNotificationSummary(adminNotifs, adminQr);
  assert.equal(workflowOnlySummary.hasUrgentExpiry, false);
  assert.equal(workflowOnlySummary.soundType, 'biasa');

  const withExpiryNotifs = buildRoleLeftNotifications([...allDocs, docExpired], adminQr, refDate);
  const urgentSummary = buildLoginNotificationSummary(withExpiryNotifs, adminQr);
  assert.equal(urgentSummary.hasUrgentExpiry, true);
  assert.equal(urgentSummary.soundType, 'penting');

  // B1: Verify LeftNotificationPanel starts closed and enforces mutual exclusion with top-right card
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/LeftNotificationPanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('useState(false)'), 'LeftNotificationPanel must start closed');
  assert.ok(panelSrc.includes('AUTO_DISMISS_MS = 10_000'), 'Top-right card auto-dismiss must be 10 seconds');
  assert.ok(panelSrc.includes('!panelOpen && incomingToast !== null'), 'Top-right card and bottom-left panel must be mutually exclusive');
});

test('Cross-PC Vercel Account Sync (Upstash/KV): account created on Instance A logs in immediately on fresh Instance B and token validates on Instance C', async () => {
  const kvMemory = new Map<string, string>();
  const mockKvFetch: typeof fetch = async (_input, init) => {
    const cmd = JSON.parse(String(init?.body ?? '[]')) as string[];
    if (cmd[0] === 'GET') {
      return new Response(JSON.stringify({ result: kvMemory.get(cmd[1]) ?? null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (cmd[0] === 'SET') {
      kvMemory.set(cmd[1], cmd[2]);
      return new Response(JSON.stringify({ result: 'OK' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'unsupported' }), { status: 400 });
  };

  const kvConfig = { url: 'https://kv-test.upstash.io', token: 'test-kv-token-1234567890' };
  const lambdaA = new ServerAccountStore({ isReadOnlyRuntime: true, kvConfig, fetchImpl: mockKvFetch });
  const lambdaB = new ServerAccountStore({ isReadOnlyRuntime: true, kvConfig, fetchImpl: mockKvFetch });

  // PC A (Lambda A): Admin QR creates a new Kadiv account
  const created = await lambdaA.createAccount({
    name: 'Ns. Joan Pollatu, S.Kep',
    email: 'joan.pollatu@mayapadahospital.com',
    password: 'SamplePass#2026',
    role: 'kadiv',
    positionLevel: 'kadiv',
    title: 'Kepala Divisi Keperawatan',
    unit: 'Keperawatan',
    managedUnits: ['Keperawatan', 'IGD'],
  });
  assert.equal(created.ok, true);
  assert.equal(created.storage.mode, 'kv');
  assert.equal(created.storage.cloudSynced, true);

  // Verify stored KV payload never contains plaintext password
  const storedRaw = kvMemory.get('sikendi:accounts:v1') ?? '';
  assert.equal(storedRaw.includes('SamplePass#2026'), false, 'KV payload must never store plaintext passwords');
  assert.ok(storedRaw.includes('scrypt_v1$'), 'KV payload must store scrypt hashes');

  // PC B (Cold-start Lambda B): new Kadiv immediately logs in
  const loginB = await lambdaB.authenticate({
    email: 'joan.pollatu@mayapadahospital.com',
    password: 'SamplePass#2026',
    selectedRole: 'kadiv',
    clientKey: 'pc-b',
  });
  assert.equal(loginB.ok, true);
  assert.equal(loginB.user.email, 'joan.pollatu@mayapadahospital.com');
  assert.equal(loginB.user.role, 'kadiv');

  // Admin QR resets password on Lambda A -> Lambda B (even with warm cache!) accepts new password immediately
  const resetRes = await lambdaA.resetPassword(created.user.id, 'UpdatedPass#2026');
  assert.equal(resetRes.ok, true);

  const loginAfterReset = await lambdaB.authenticate({
    email: 'joan.pollatu@mayapadahospital.com',
    password: 'UpdatedPass#2026',
    selectedRole: 'kadiv',
    clientKey: 'pc-b',
  });
  assert.equal(loginAfterReset.ok, true);
});

test('Cross-PC Vercel Account Sync (Google Apps Script Auth Vault): shares hashed vault & cross-lambda session secret safely', async () => {
  let gasVaultAccounts: unknown[] = [];
  const sharedGasSecret = 'abcdef0123456789abcdef0123456789abcdef0123456789';

  const mockGasFetch: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      action?: string;
      accounts?: unknown[];
    };
    if (body.action === 'auth_load') {
      return new Response(
        JSON.stringify({ ok: true, accounts: gasVaultAccounts, sessionSecret: sharedGasSecret }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.action === 'auth_save') {
      gasVaultAccounts = Array.isArray(body.accounts) ? body.accounts : [];
      return new Response(
        JSON.stringify({ ok: true, count: gasVaultAccounts.length, sessionSecret: sharedGasSecret }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false, error: 'Aksi tidak dikenal' }), { status: 200 });
  };

  const gasUrl = 'https://script.google.com/macros/s/AKfycbTestVault12345/exec';
  const lambdaA = new ServerAccountStore({
    isReadOnlyRuntime: true,
    kvConfig: null,
    getGasWebAppUrl: () => gasUrl,
    fetchImpl: mockGasFetch,
  });
  const lambdaB = new ServerAccountStore({
    isReadOnlyRuntime: true,
    kvConfig: null,
    getGasWebAppUrl: () => gasUrl,
    fetchImpl: mockGasFetch,
  });

  const created = await lambdaA.createAccount({
    name: 'dr. Raka CrossPC',
    email: 'raka.crosspc@mayapadahospital.com',
    password: 'GasVaultPass#2026',
    role: 'kadep',
    positionLevel: 'kadept',
    title: 'Kadep Medis',
    unit: 'IGD',
    managedUnits: ['IGD'],
  });
  assert.equal(created.ok, true);
  assert.equal(created.storage.mode, 'gas');

  // Verify token signed on Lambda A validates on brand-new Lambda B using GAS shared sessionSecret
  const loginA = await lambdaA.authenticate({
    email: 'raka.crosspc@mayapadahospital.com',
    password: 'GasVaultPass#2026',
    selectedRole: 'kadep',
    clientKey: 'pc-a',
  });
  assert.equal(loginA.ok, true);
  const claimsOnB = await lambdaB.verifySessionTokenAsync(loginA.token);
  assert.ok(claimsOnB, 'Token signed on Lambda A must verify on fresh Lambda B via GAS shared secret');
  assert.equal(claimsOnB.email, 'raka.crosspc@mayapadahospital.com');

  // Verify PC B can also log in directly
  const loginB = await lambdaB.authenticate({
    email: 'raka.crosspc@mayapadahospital.com',
    password: 'GasVaultPass#2026',
    selectedRole: 'kadep',
    clientKey: 'pc-b',
  });
  assert.equal(loginB.ok, true);
});

test('Vercel Read-Only Safety: returns clear 503 error instead of EROFS when cloud storage is unconfigured or Code.gs is outdated', async () => {
  const unconfiguredVercel = new ServerAccountStore({
    isReadOnlyRuntime: true,
    kvConfig: null,
    getGasWebAppUrl: () => '',
  });
  const res1 = await unconfiguredVercel.createAccount({
    name: 'Test User',
    email: 'test.unconfigured@mayapadahospital.com',
    password: 'Password123',
    role: 'kanit',
    positionLevel: 'kanit',
    title: 'Kanit IGD',
    unit: 'IGD',
  });
  assert.equal(res1.ok, false);
  if (!res1.ok) {
    assert.equal(res1.status, 503);
    assert.equal(res1.errorCode, 'CLOUD_STORAGE_REQUIRED');
  }

  // Outdated Code.gs returning "Aksi tidak dikenal: auth_save"
  const outdatedGasStore = new ServerAccountStore({
    isReadOnlyRuntime: true,
    kvConfig: null,
    getGasWebAppUrl: () => 'https://script.google.com/macros/s/AKfycbOldScript/exec',
    fetchImpl: async (_u, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action?: string };
      return new Response(
        JSON.stringify({ ok: false, error: `Aksi tidak dikenal: ${body.action}` }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });
  const res2 = await outdatedGasStore.createAccount({
    name: 'Test User 2',
    email: 'test.outdated@mayapadahospital.com',
    password: 'Password123',
    role: 'kanit',
    positionLevel: 'kanit',
    title: 'Kanit IGD',
    unit: 'IGD',
  });
  assert.equal(res2.ok, false);
  if (!res2.ok) {
    assert.equal(res2.status, 503);
    assert.equal(res2.errorCode, 'GAS_SCRIPT_OUTDATED');
  }
});

test('Vercel API Routes & Code.gs Vault Integrity: all required serverless endpoints and private GAS vault actions exist', () => {
  const requiredApiFiles = [
    'api/auth/login.ts',
    'api/auth/logout.ts',
    'api/auth/me.ts',
    'api/accounts/index.ts',
    'api/accounts/[id].ts',
    'api/accounts/[id]/reset-password.ts',
    'api/accounts/import-local.ts',
    'api/documents/validate-submission.ts',
    'api/server-time.ts',
    'api/sync-config.ts',
    'api/gas-sync.ts',
    'api/health.ts',
  ];
  for (const relPath of requiredApiFiles) {
    assert.ok(
      fs.existsSync(path.resolve(process.cwd(), relPath)),
      `Missing required Vercel API route: ${relPath}`
    );
  }
  assert.ok(
    fs.existsSync(path.resolve(process.cwd(), 'public/favicon.ico')),
    'public/favicon.ico must exist to prevent 404 console errors'
  );
  assert.ok(
    fs.existsSync(path.resolve(process.cwd(), 'public/favicon.svg')),
    'public/favicon.svg must exist'
  );

  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script/Code.gs'), 'utf8');
  assert.ok(codeGs.includes("action === 'auth_load'"), 'Code.gs must handle auth_load');
  assert.ok(codeGs.includes("action === 'auth_save'"), 'Code.gs must handle auth_save');
  assert.ok(codeGs.includes('SIKENDI_AUTH_VAULT_'), 'Code.gs must store vault in private ScriptProperties');
  assert.equal(codeGs.includes('scryptHash'), false, 'Code.gs sheet sync must never expose scryptHash column');
});

test('Vercel Validate-Submission & Sync-Config Handlers: accepts complete Kanit Kebijakan and rejects 404 false positives', async () => {
  const { default: validateHandler } = await import('../../api/documents/validate-submission.ts');
  const { default: syncConfigHandler } = await import('../../api/sync-config.ts');

  // 1. GET /api/sync-config returns 200 OK
  const syncResult: { status: number; body: Record<string, unknown> | null } = {
    status: 0,
    body: null,
  };
  await syncConfigHandler(
    { method: 'GET', headers: {} },
    {
      status(code: number) {
        syncResult.status = code;
        return this;
      },
      json(payload: unknown) {
        syncResult.body = payload as Record<string, unknown>;
        return this;
      },
      setHeader() {
        return this;
      },
    }
  );
  assert.equal(syncResult.status, 200);
  assert.equal(syncResult.body?.ok, true);

  // 2. POST /api/documents/validate-submission accepts a complete Kanit Kebijakan submission
  const valResult: { status: number; body: Record<string, unknown> | null } = {
    status: 0,
    body: null,
  };
  await validateHandler(
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: {
        isNewSubmission: true,
        actor: {
          id: 'usr-kanit-keperawatan',
          role: 'kanit',
          unit: 'Keperawatan',
          managedUnits: [],
          active: true,
        },
        document: {
          category: 'Kebijakan',
          title: 'Kebijakan Pengelolaan Alat Medis',
          unit: 'Keperawatan',
          docNumber: 'Menunggu Penomoran QR',
          stage: 'draft',
          picInputName: 'Desy Tiodorty Sitompul',
          createdBy: 'Desy Tiodorty Sitompul',
          documentDate: '2026-12-11',
          effectiveDate: '2026-12-11',
          wordFileName: 'Kebijakan_Pengelolaan_Alat_Medis.docx',
          pdfFileName: 'Kebijakan_Pengelolaan_Alat_Medis.pdf',
          tags: ['kebijakan', 'keperawatan'],
          kebijakanData: {
            title: 'Kebijakan Pengelolaan Alat Medis',
            issueDate: '2026-12-11',
            effectiveDate: '2026-12-11',
            lastReviewDate: '2026-12-11',
            replacesTitle: 'Nil',
            replacesDate: 'Nil',
            preparedBy: { name: 'Desy Tiodorty Sitompul', title: 'Kanit Nursing' },
            reviewedBy: { name: 'Ns. Joan Pollatu', title: 'Kadiv Keperawatan' },
            approvedBy: { name: 'dr. Direktur MHKN', title: 'Hospital Director' },
            policyStatement: 'Pernyataan kebijakan resmi.',
            purpose: 'Tujuan kebijakan.',
            scope: 'Ruang lingkup kebijakan.',
            definition: 'Definisi istilah.',
            responsibility: 'Tanggung jawab unit.',
            responsibilities: 'Tanggung jawab unit.',
            procedure: '1. Ketentuan pelaksanaan.',
            relatedUnits: 'Keperawatan',
          },
        },
      },
    },
    {
      status(code: number) {
        valResult.status = code;
        return this;
      },
      json(payload: unknown) {
        valResult.body = payload as Record<string, unknown>;
        return this;
      },
      setHeader() {
        return this;
      },
    }
  );
  assert.equal(valResult.status, 200);
  assert.equal(valResult.body?.ok, true);

  // 3. POST /api/documents/validate-submission still blocks Direktur (read-only) with 403
  let dirStatus = 0;
  await validateHandler(
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: {
        isNewSubmission: true,
        actor: { id: 'usr-dir', role: 'direktur', unit: 'QR', active: true },
        document: { category: 'Kebijakan', title: 'Test', unit: 'QR' },
      },
    },
    {
      status(code: number) {
        dirStatus = code;
        return this;
      },
      json() {
        return this;
      },
      setHeader() {
        return this;
      },
    }
  );
  assert.equal(dirStatus, 403);
});

test('Revisi Input Dokumen & 1-Click Jump Menu: groupMissingFieldsByStep, date formats, and AppStore createDocument tags pass-through', async () => {
  const { groupMissingFieldsByStep, isValidDateInput } = await import('./submissionValidation.ts');

  // Flexible Indonesian & ISO date formats accepted
  assert.equal(isValidDateInput('2026-12-11'), true);
  assert.equal(isValidDateInput('11/12/2026'), true);
  assert.equal(isValidDateInput('11-12-2026'), true);
  assert.equal(isValidDateInput('1/5/2026'), true);
  assert.equal(isValidDateInput(''), false);

  // Grouping missing fields into 1-click tab targets
  const groups = groupMissingFieldsByStep([
    { key: 'title', label: 'Judul Kebijakan', step: 'identitas' },
    { key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' },
    { key: 'reviewedName', label: 'Nama Penelaah', step: 'persetujuan' },
    { key: 'procedure', label: 'Prosedur', step: 'isi' },
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0]?.step, 'identitas');
  assert.equal(groups[0]?.fields.length, 2);
  assert.equal(groups[1]?.step, 'persetujuan');
  assert.equal(groups[2]?.step, 'isi');

  // Ensure AppStore.createDocument passes tags: input.tags into validateDocumentForReview
  const appStoreSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppStore.tsx'), 'utf8');
  const createBlockIdx = appStoreSrc.indexOf('const completeness = validateDocumentForReview({');
  assert.ok(createBlockIdx > 0, 'createDocument validation block must exist');
  const createBlockSnippet = appStoreSrc.slice(createBlockIdx, createBlockIdx + 650);
  assert.ok(
    createBlockSnippet.includes('tags: input.tags'),
    'createDocument MUST pass tags: input.tags into validateDocumentForReview so filled forms do not fail'
  );
});

test('Revisi Cross-Device Sync & Zimbra Email Notifications: bundled GAS URL, Zimbra target dewi.waruwu@mayapadahospital.com, XSS/CRLF safety, and <= 12 Vercel API functions', async () => {
  const { BUNDLED_SYNC_CONFIG, DEFAULT_NOTIFICATION_EMAIL } = await import(
    '../config/bundledSyncConfig.ts'
  );
  const {
    buildNotificationEmailContent,
    dispatchZimbraNotificationEmail,
    escapeHtml,
    isValidEmailAddress,
    resolveNotificationRecipient,
    sanitizeHeaderText,
  } = await import('../server/emailNotifier.ts');

  assert.equal(DEFAULT_NOTIFICATION_EMAIL, 'dewi.waruwu@mayapadahospital.com');
  assert.equal(
    BUNDLED_SYNC_CONFIG.webAppUrl,
    'https://script.google.com/macros/s/AKfycbysmXLiNlGJXjH1J9bbRE-J-2y1AtCuU4odbpo1ugzn32-Vb2PktxqYWoQgHm48f9vf6g/exec'
  );
  assert.equal(resolveNotificationRecipient(), 'dewi.waruwu@mayapadahospital.com');

  // Security: email validation, CRLF stripping, and HTML escaping
  assert.equal(isValidEmailAddress('dewi.waruwu@mayapadahospital.com'), true);
  assert.equal(isValidEmailAddress('bad\r\nBcc:evil@example.com'), false);
  assert.equal(sanitizeHeaderText('Judul\r\nBcc: attacker@evil.com'), 'Judul Bcc: attacker@evil.com');
  assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');

  // Content builder escapes malicious HTML payloads
  const built = buildNotificationEmailContent({
    category: 'waiting_approval',
    headline: 'Menunggu ACC Kadiv <script>x</script>',
    summaryText: 'Dokumen menunggu persetujuan Kadiv & Admin QR.',
    items: [
      {
        docNumber: '001/SPO/IGD/MHKN/2026',
        docTitle: 'SPO Triase <img src=x onerror=alert(1)>',
        unit: 'IGD',
        statusLabel: 'Waiting Approval',
      },
    ],
  });
  assert.ok(!built.html.includes('<script>'), 'Email HTML must escape <script> tags');
  assert.ok(!built.html.includes('<img src=x'), 'Email HTML must escape injected <img> tags');
  assert.ok(built.subject.includes('[SiKENDI MHKN]'));

  // Mock GAS relay dispatch sends to dewi.waruwu@mayapadahospital.com
  const capturedBodies: Array<Record<string, unknown>> = [];
  const mockFetch = (async (_url: unknown, init?: RequestInit) => {
    capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ok: true,
          transport: 'gas_mailapp',
          recipient: 'dewi.waruwu@mayapadahospital.com',
          sentAt: '2026-12-11T07:00:00.000Z',
        }),
    } as Response;
  }) as unknown as typeof fetch;

  const dispatchRes = await dispatchZimbraNotificationEmail(
    {
      category: 'expired',
      headline: '2 Dokumen Expired',
      summaryText: 'Segera lakukan review ulang dokumen expired.',
      actorName: 'Admin QR',
      actorRole: 'admin_qr',
      actorUnit: 'QR',
      gasWebAppUrl: BUNDLED_SYNC_CONFIG.webAppUrl,
      clientIp: 'test-unit-suite',
    },
    mockFetch
  );
  assert.equal(dispatchRes.ok, true);
  assert.equal(dispatchRes.transport, 'gas');
  assert.equal(dispatchRes.recipient, 'dewi.waruwu@mayapadahospital.com');
  assert.equal(capturedBodies[0]?.action, 'send_email');

  // Verify Code.gs has send_email MailApp relay handler
  const codeGs = fs.readFileSync(
    path.resolve(process.cwd(), 'google-apps-script/Code.gs'),
    'utf8'
  );
  assert.ok(codeGs.includes("action === 'send_email'"), 'Code.gs must support send_email action');
  assert.ok(codeGs.includes('MailApp.sendEmail'), 'Code.gs must invoke MailApp.sendEmail');

  // Hard Vercel Hobby limit check: <= 12 serverless functions under api/
  const walkApiTs = (dir: string): string[] => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const out: string[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkApiTs(full));
      else if (entry.name.endsWith('.ts')) out.push(full);
    }
    return out;
  };
  const apiFiles = walkApiTs(path.resolve(process.cwd(), 'api'));
  assert.ok(
    apiFiles.length <= 12,
    `Vercel Hobby plan allows max 12 Serverless Functions in api/, found ${apiFiles.length}`
  );
});

test('Master Penomoran MHKN dataset, Excel Master (.xlsx) builder, and Admin & Google Sheets modal', async () => {
  const {
    createMhknPenomoranDocuments,
    MHKN_PENOMORAN_RECORDS,
    MHKN_MASTER_SPO_LEGEND,
  } = await import('../data/mhknMasterPenomoranData');
  const { buildSikendiExcelMasterWorkbook } = await import('./excelMasterWorkbook');
  const { OFFICIAL_UNIT_NAMES } = await import('../data/masterData');
  const { createSeedUsers, createSeedUmands, createSeedAuditLogs } = await import('../data/seedData');
  const XLSX = await import('xlsx');

  assert.equal(MHKN_PENOMORAN_RECORDS.length, 247, 'Must include all 247 named MHKN spreadsheet documents');
  assert.deepEqual([...MHKN_MASTER_SPO_LEGEND.origins], ['MHG', 'MHKN']);
  assert.deepEqual([...MHKN_MASTER_SPO_LEGEND.validityStatuses], ['EXPIRED', 'BERLAKU']);

  const docs = createMhknPenomoranDocuments();
  assert.equal(docs.length, 247);

  const officialUnitSet = new Set(OFFICIAL_UNIT_NAMES);
  let releasedCount = 0;
  for (const d of docs) {
    assert.ok(d.title.trim().length > 0, `Doc ${d.id} must have non-empty title`);
    if (d.category === 'Program Kerja' || d.category === 'Laporan Evaluasi') {
      assert.equal(d.docNumber.trim(), '', `Annual doc ${d.id} (${d.category}) must have empty docNumber`);
    } else {
      assert.ok(d.docNumber.trim().length > 0, `Doc ${d.id} must have non-empty docNumber`);
    }
    assert.ok(officialUnitSet.has(d.unit), `Doc ${d.id} unit "${d.unit}" must be in OFFICIAL_UNIT_NAMES`);
    assert.ok(Array.isArray(d.tags) && d.tags.length > 0, `Doc ${d.id} must have searchable tags`);
    if (d.stage === 'evaluation') releasedCount++;
  }
  assert.equal(releasedCount, 48, 'Exactly 48 TRUE-flagged spreadsheet rows must map to released evaluation stage');

  // Verify Excel Master (.xlsx) workbook structure, active formulas, and zero credential leaks
  const seedUsers = createSeedUsers();
  const wb = buildSikendiExcelMasterWorkbook({
    documents: docs,
    users: seedUsers,
    umands: createSeedUmands(),
    auditLogs: createSeedAuditLogs(),
    webAppUrl: 'https://script.google.com/macros/s/test/exec',
  });

  const expectedSheets = [
    'Dashboard_Ringkasan',
    'Penomoran_Dokumen_MHKN',
    'Master_Dokumen_Regulasi',
    'Users_Roles_Units',
    'Proses_Persetujuan_TTD_Manual',
    'Hasil_Review_QR',
    'Metadata_Berkas_Word_PDF',
    'Data_ControlCopy_Portal_UMAN',
    'Riwayat_Revisi_Audit_Trail',
    'Referensi_Master_SPO',
    'Panduan_&_Kode_Sync',
  ];
  for (const sheetName of expectedSheets) {
    assert.ok(wb.SheetNames.includes(sheetName), `Workbook must contain sheet "${sheetName}"`);
  }

  // Dashboard formulas exist
  const dashSheet = wb.Sheets['Dashboard_Ringkasan'];
  assert.equal(dashSheet['B6']?.f, 'COUNTA(Master_Dokumen_Regulasi!A2:A5000)');
  assert.equal(dashSheet['B7']?.f, 'COUNTA(Penomoran_Dokumen_MHKN!B2:B5000)');

  // Users sheet must NEVER contain plaintext password, passwordHash, or passwordSalt
  const usersJson = JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets['Users_Roles_Units']));
  for (const u of seedUsers) {
    if (u.password) {
      assert.equal(
        usersJson.includes(u.password),
        false,
        'Excel Master Users_Roles_Units sheet must NEVER export user passwords'
      );
    }
  }
  assert.equal(usersJson.includes('passwordHash'), false);

  // Verify AdminDatabaseSettingsModal wiring & admin_qr guard
  const modalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AdminDatabaseSettingsModal.tsx'),
    'utf8'
  );
  const layoutSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/LayoutShell.tsx'),
    'utf8'
  );
  const syncViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/DatabaseSyncView.tsx'),
    'utf8'
  );
  const appStoreSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AppStore.tsx'),
    'utf8'
  );

  assert.ok(modalSrc.includes('Pengaturan Admin &amp; Database Google Sheets'));
  assert.ok(modalSrc.includes('Download Excel Master (.xlsx)'));
  assert.ok(modalSrc.includes('Paksa Tarik (Anti-Cache)'));
  assert.ok(modalSrc.includes('Riwayat Log Sinkronisasi Terakhir (20)'));
  assert.ok(modalSrc.includes("currentUser.role !== 'admin_qr'"), 'Modal must guard admin_qr role');
  assert.ok(layoutSrc.includes('AdminDatabaseSettingsModal'));
  assert.ok(syncViewSrc.includes('AdminDatabaseSettingsModal'));
  assert.ok(appStoreSrc.includes('createMhknPenomoranDocuments'));
});

test('Anti-flicker Breakdown Jumlah Dokumen per Unit: memoized isolation, zero repeated bar animations, scroll preservation, and reduced motion', async () => {
  const { areUnitBreakdownRowsEqual } = await import(
    '../components/dashboard/UnitBreakdownChartCard'
  );

  const sampleA = [
    { unit: 'IGD', Aktif: 10, Perhatian: 2, Proses: 3, total: 15 },
    { unit: 'Farmasi', Aktif: 5, Perhatian: 0, Proses: 1, total: 6 },
  ];
  const sampleAClone = [
    { unit: 'IGD', Aktif: 10, Perhatian: 2, Proses: 3, total: 15 },
    { unit: 'Farmasi', Aktif: 5, Perhatian: 0, Proses: 1, total: 6 },
  ];
  const sampleChanged = [
    { unit: 'IGD', Aktif: 11, Perhatian: 2, Proses: 3, total: 16 },
    { unit: 'Farmasi', Aktif: 5, Perhatian: 0, Proses: 1, total: 6 },
  ];

  assert.equal(areUnitBreakdownRowsEqual(sampleA, sampleAClone), true);
  assert.equal(areUnitBreakdownRowsEqual(sampleA, sampleChanged), false);
  assert.equal(areUnitBreakdownRowsEqual(sampleA, sampleA.slice(0, 1)), false);

  const cardSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/UnitBreakdownChartCard.tsx'),
    'utf8'
  );
  const dashSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/DashboardView.tsx'),
    'utf8'
  );

  assert.ok(cardSrc.includes('React.memo('), 'Card must be memoized with React.memo');
  assert.equal(
    (cardSrc.match(/isAnimationActive=\{false\}/g) || []).length >= 4,
    true,
    'All 3 Bar series and Tooltip must disable Recharts animations (isAnimationActive={false})'
  );
  assert.equal(
    cardSrc.includes('animationDuration={650}'),
    false,
    'Must not retain 650ms bar grow animations'
  );
  assert.ok(cardSrc.includes('useReducedMotion'), 'Must honor prefers-reduced-motion');
  assert.ok(cardSrc.includes('motion-reduce:transition-none'), 'Must honor CSS prefers-reduced-motion');
  assert.ok(cardSrc.includes('scrollContainerRef'), 'Must preserve unit list scroll position');
  assert.ok(cardSrc.includes('h-[460px]'), 'Must keep stable fixed height for chart viewport');
  assert.ok(dashSrc.includes('UnitBreakdownChartCard'), 'DashboardView must render memoized UnitBreakdownChartCard');
  assert.ok(dashSrc.includes('areUnitBreakdownRowsEqual'), 'DashboardView must keep stable array ref when data is unchanged');
});

test('Tabel Riwayat Perubahan RBAC: Nomor Dokumen locked to Admin QR, Nomor Revisi & Isi Perubahan editable by Kanit/Kadep/Kadiv/Admin QR, Direktur read-only, save/backend enforcement, and Audit Log diffing', async () => {
  const {
    REVISION_DOC_NUMBER_LOCKED_TOOLTIP,
    REVISION_DOC_NUMBER_PLACEHOLDER,
    REVISION_ROW_DELETE_LOCKED_TOOLTIP,
    canDeleteRevisionRow,
    canEditRevisionContent,
    canEditRevisionDocNumber,
    diffRevisionHistoryChanges,
    formatRevisionHistoryAuditDetails,
    isOfficialRevisionDocNumber,
    validateAndSanitizeRevisionHistory,
  } = await import('./documentLogic');
  const { validateRevisionHistorySubmissionPolicy } = await import('./submissionValidation');

  const adminQr = makeActor('admin_qr');
  const kanit = makeActor('kanit');
  const kadep = makeActor('kadep');
  const kadiv = makeActor('kadiv');
  const direktur = makeActor('direktur');

  // 1. Exact column & content permissions per role
  assert.equal(canEditRevisionDocNumber(adminQr), true);
  assert.equal(canEditRevisionDocNumber(kanit), false);
  assert.equal(canEditRevisionDocNumber(kadep), false);
  assert.equal(canEditRevisionDocNumber(kadiv), false);
  assert.equal(canEditRevisionDocNumber(direktur), false);

  assert.equal(canEditRevisionContent(adminQr, 'IGD'), true);
  assert.equal(canEditRevisionContent(kanit, 'IGD'), true);
  assert.equal(canEditRevisionContent(kanit, 'Farmasi'), false, 'Kanit cannot edit outside own unit');
  assert.equal(canEditRevisionContent(kadep, 'IGD'), true);
  assert.equal(canEditRevisionContent(kadiv, 'ICU'), true);
  assert.equal(canEditRevisionContent(kadiv, 'Farmasi'), false, 'Kadiv cannot edit outside managed units');
  assert.equal(canEditRevisionContent(direktur, 'IGD'), false, 'Direktur must remain read-only');

  // 2. Official docNumber detection & row deletion lock
  assert.equal(isOfficialRevisionDocNumber('001/SPO/LGL/MHKN/2026'), true);
  assert.equal(isOfficialRevisionDocNumber(''), false);
  assert.equal(isOfficialRevisionDocNumber('Menunggu penomoran QR'), false);
  assert.equal(isOfficialRevisionDocNumber('Menunggu Penomoran QR'), false);

  const numberedRow = {
    id: 'r1',
    docNumber: '001/SPO/LGL/MHKN/2026',
    revisionNumber: '00',
    changeSummary: 'Terbitan awal',
  };
  const unnumberedRow = {
    id: 'r2',
    docNumber: '',
    revisionNumber: '01',
    changeSummary: 'Penyesuaian alur triase',
  };

  assert.equal(canDeleteRevisionRow(kanit, numberedRow, 2, 'IGD'), false, 'Kanit cannot delete QR-numbered row');
  assert.equal(canDeleteRevisionRow(kadep, numberedRow, 2, 'IGD'), false, 'Kadep cannot delete QR-numbered row');
  assert.equal(canDeleteRevisionRow(kadiv, numberedRow, 2, 'IGD'), false, 'Kadiv cannot delete QR-numbered row');
  assert.equal(canDeleteRevisionRow(adminQr, numberedRow, 2, 'IGD'), true, 'Admin QR can delete numbered row when > 1 row');
  assert.equal(canDeleteRevisionRow(kanit, unnumberedRow, 2, 'IGD'), true, 'Kanit can delete unnumbered row');
  assert.equal(canDeleteRevisionRow(kadep, unnumberedRow, 2, 'IGD'), true, 'Kadep can delete unnumbered row');
  assert.equal(canDeleteRevisionRow(kadiv, unnumberedRow, 2, 'IGD'), true, 'Kadiv can delete unnumbered row');
  assert.equal(canDeleteRevisionRow(direktur, unnumberedRow, 2, 'IGD'), false, 'Direktur cannot delete any row');

  // 3. Save-time validation: Kanit/Kadep/Kadiv editing Nomor Revisi & Isi Perubahan + adding unnumbered row succeeds
  const allowedEdit = validateAndSanitizeRevisionHistory({
    actor: kanit,
    unit: 'IGD',
    existingRows: [numberedRow],
    incomingRows: [
      { ...numberedRow, revisionNumber: '00', changeSummary: 'Terbitan awal diperjelas' },
      unnumberedRow,
    ],
  });
  assert.equal(allowedEdit.ok, true);
  if (allowedEdit.ok) {
    assert.equal(allowedEdit.rows[0].docNumber, '001/SPO/LGL/MHKN/2026');
    assert.equal(allowedEdit.rows[1].docNumber, '');
    assert.ok(allowedEdit.changes.some((c) => c.column === 'Isi Perubahan'));
    assert.ok(allowedEdit.changes.some((c) => c.column === 'Nomor Revisi' && c.changeKind === 'added'));
  }

  // 4. Save-time rejection: Kanit attempting to fill or change Nomor Dokumen or delete numbered row
  const blockedInject = validateAndSanitizeRevisionHistory({
    actor: kanit,
    unit: 'IGD',
    existingRows: [numberedRow],
    incomingRows: [
      numberedRow,
      { id: 'r2', docNumber: '002/SPO/LGL/MHKN/2026', revisionNumber: '01', changeSummary: 'Coba isi nomor' },
    ],
  });
  assert.equal(blockedInject.ok, false);

  const blockedModify = validateAndSanitizeRevisionHistory({
    actor: kadep,
    unit: 'IGD',
    existingRows: [numberedRow],
    incomingRows: [{ ...numberedRow, docNumber: '999/SPO/LGL/MHKN/2026' }],
  });
  assert.equal(blockedModify.ok, false);

  const blockedDelete = validateAndSanitizeRevisionHistory({
    actor: kadiv,
    unit: 'IGD',
    existingRows: [numberedRow, unnumberedRow],
    incomingRows: [unnumberedRow],
  });
  assert.equal(blockedDelete.ok, false);

  const blockedDirektur = validateAndSanitizeRevisionHistory({
    actor: direktur,
    unit: 'IGD',
    existingRows: [numberedRow],
    incomingRows: [{ ...numberedRow, changeSummary: 'Edit oleh direktur' }],
  });
  assert.equal(blockedDirektur.ok, false);

  // 5. Backend submission policy validation
  assert.equal(
    validateRevisionHistorySubmissionPolicy({
      actorRole: 'kanit',
      isNewSubmission: true,
      incomingRows: [{ id: 'r1', docNumber: '001/SPO/LGL/MHKN/2026' }],
    }).ok,
    false
  );
  assert.equal(
    validateRevisionHistorySubmissionPolicy({
      actorRole: 'kanit',
      isNewSubmission: true,
      incomingRows: [{ id: 'r1', docNumber: '' }],
    }).ok,
    true
  );
  assert.equal(
    validateRevisionHistorySubmissionPolicy({
      actorRole: 'admin_qr',
      isNewSubmission: true,
      incomingRows: [{ id: 'r1', docNumber: '001/SPO/LGL/MHKN/2026' }],
    }).ok,
    true
  );

  // 6. Audit Log granular diff formatting includes actor, role, column, old->new, and WIB timestamp
  const qrChanges = diffRevisionHistoryChanges(
    [{ id: 'r1', docNumber: '', revisionNumber: '00', changeSummary: 'Draft awal' }],
    [{ id: 'r1', docNumber: '001/SPO/LGL/MHKN/2026', revisionNumber: '01', changeSummary: 'Revisi akhir' }]
  );
  assert.equal(qrChanges.length, 3);
  const auditMsg = formatRevisionHistoryAuditDetails(adminQr, qrChanges, '2026-12-14T02:30:00.000Z');
  assert.ok(auditMsg.includes(adminQr.name));
  assert.ok(auditMsg.includes('Admin QR'));
  assert.ok(auditMsg.includes('[Nomor Dokumen]'));
  assert.ok(auditMsg.includes('[Nomor Revisi]'));
  assert.ok(auditMsg.includes('[Isi Perubahan]'));
  assert.ok(auditMsg.includes('001/SPO/LGL/MHKN/2026'));
  assert.ok(auditMsg.includes('WIB'));

  // 7. Exact copy & parity across SPO and Kebijakan forms
  assert.equal(REVISION_DOC_NUMBER_LOCKED_TOOLTIP, 'Penomoran diisi oleh Departemen QR');
  assert.equal(REVISION_DOC_NUMBER_PLACEHOLDER, 'Menunggu penomoran QR');
  assert.equal(REVISION_ROW_DELETE_LOCKED_TOOLTIP, 'Baris sudah bernomor, hubungi Departemen QR');

  const spoSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/documents/SpoBuilderForm.tsx'),
    'utf8'
  );
  const kebSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/documents/KebijakanBuilderForm.tsx'),
    'utf8'
  );
  for (const [name, src] of [
    ['SpoBuilderForm.tsx', spoSrc],
    ['KebijakanBuilderForm.tsx', kebSrc],
  ]) {
    assert.ok(src.includes('REVISION_DOC_NUMBER_LOCKED_TOOLTIP'), `${name} must use locked Nomor Dokumen tooltip`);
    assert.ok(src.includes('REVISION_DOC_NUMBER_PLACEHOLDER'), `${name} must use Menunggu penomoran QR placeholder`);
    assert.ok(src.includes('REVISION_ROW_DELETE_LOCKED_TOOLTIP'), `${name} must use locked Hapus tooltip`);
    assert.ok(src.includes('canEditRevisionDocNumber'), `${name} must gate Nomor Dokumen to Admin QR`);
    assert.ok(src.includes('canEditRevisionContent'), `${name} must allow Kanit/Kadep/Kadiv/Admin QR on Nomor Revisi & Isi Perubahan`);
    assert.ok(src.includes('canDeleteRevisionRow'), `${name} must enforce QR-numbered row deletion lock`);
  }
});

test('Bagian 1: Akun permanen (anti-reset pada outage, deaktif blok login tanpa hapus riwayat, Reset Data 2-langkah & Audit Log WIB)', async () => {
  const kvMemory = new Map<string, string>();
  let failKvReads = false;

  const mockKvFetch: typeof fetch = async (_input, init) => {
    const cmd = JSON.parse(String(init?.body ?? '[]')) as string[];
    if (cmd[0] === 'GET') {
      if (failKvReads) {
        return new Response(JSON.stringify({ error: 'temporary outage' }), { status: 503 });
      }
      return new Response(JSON.stringify({ result: kvMemory.get(cmd[1]) ?? null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (cmd[0] === 'SET') {
      kvMemory.set(cmd[1], cmd[2]);
      return new Response(JSON.stringify({ result: 'OK' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'unsupported' }), { status: 400 });
  };

  const kvConfig = { url: 'https://kv-perm.upstash.io', token: 'perm-test-token-123456' };
  const storeA = new ServerAccountStore({ isReadOnlyRuntime: true, kvConfig, fetchImpl: mockKvFetch });

  // 1. Admin QR creates a permanent account
  const created = await storeA.createAccount({
    name: 'dr. Permanen Test',
    email: 'permanen.test@mayapadahospital.com',
    password: 'StrongPass#2026',
    role: 'kadep',
    positionLevel: 'kadept',
    title: 'Kepala Departemen IGD',
    unit: 'IGD',
    managedUnits: ['IGD'],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  // 2. Transient cloud read outage must NOT overwrite existing cached accounts with seed data
  failKvReads = true;
  const usersDuringOutage = await storeA.listPublicAccounts(true);
  assert.ok(
    usersDuringOutage.some((u) => u.email === 'permanen.test@mayapadahospital.com'),
    'Transient cloud outage must preserve existing accounts instead of resetting to seed'
  );

  // 3. After cloud recovers & fresh instance boots (simulating reload / next day / another device), account still logs in
  failKvReads = false;
  const storeNextDay = new ServerAccountStore({ isReadOnlyRuntime: true, kvConfig, fetchImpl: mockKvFetch });
  const loginRes = await storeNextDay.authenticate({
    email: 'permanen.test@mayapadahospital.com',
    password: 'StrongPass#2026',
    selectedRole: 'kadep',
    clientKey: 'next-day-device',
  });
  assert.equal(loginRes.ok, true);

  // 4. Deactivating account blocks login while keeping record intact in storage for document & audit history
  const deactivated = await storeNextDay.updateAccount(created.user.id, 'usr-admin-qr', { active: false });
  assert.equal(deactivated.ok, true);
  const blockedLogin = await storeNextDay.authenticate({
    email: 'permanen.test@mayapadahospital.com',
    password: 'StrongPass#2026',
    selectedRole: 'kadep',
    clientKey: 'next-day-device-2',
  });
  assert.equal(blockedLogin.ok, false);
  const stillStored = (await storeNextDay.listPublicAccounts(true)).find((u) => u.id === created.user.id);
  assert.ok(stillStored, 'Deactivated account must stay in storage so document history remains intact');
  assert.equal(stillStored.active, false);

  // 5. Verify Reset Data two-step confirmation dialog and account preservation + Audit Log WIB
  const layoutSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/LayoutShell.tsx'), 'utf8');
  const appStoreSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppStore.tsx'), 'utf8');
  assert.ok(layoutSrc.includes('resetModalStep'), 'LayoutShell must enforce 2-step Reset Data confirmation');
  assert.ok(
    layoutSrc.includes('tidak menghapus') || layoutSrc.includes('tidak akan menghapus'),
    'Reset Data dialog must clearly warn that accounts are never deleted'
  );
  assert.ok(appStoreSrc.includes('users: prev.users'), 'resetDemoData must unconditionally preserve prev.users');
  assert.ok(appStoreSrc.includes('makeAccountAuditEntry'), 'AppStore must log all account mutations in Audit Log');
});

test('Bagian 2: Bagian Review memiliki 3 tombol aksi sejajar (Simpan Draft Revisi, Kembalikan ke Kanit, Setujui Dokumen + konfirmasi) dan tombol Edit Lengkap dihapus', () => {
  const queueSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/documents/ApprovalQueueTab.tsx'),
    'utf8'
  );
  const appStoreSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AppStore.tsx'),
    'utf8'
  );

  // Zero "Edit Lengkap" left in ApprovalQueueTab
  assert.equal(
    queueSrc.includes('Edit Lengkap'),
    false,
    'Tombol atau label "Edit Lengkap" tidak boleh tersisa di bagian Review'
  );

  // All 3 required action buttons present across all 3 review stages (Stage 2A, Stage 2B, Stage 3)
  assert.equal((queueSrc.match(/Simpan Draft Revisi/g) || []).length, 3);
  assert.equal((queueSrc.match(/Kembalikan ke Kanit/g) || []).length, 3);
  assert.equal((queueSrc.match(/<span>Setujui Dokumen<\/span>/g) || []).length, 3);

  // Saved draft confirmation + WIB timestamp + approval confirmation dialog
  assert.ok(queueSrc.includes('Draft tersimpan'), 'Must display Draft tersimpan confirmation');
  assert.ok(queueSrc.includes('Konfirmasi Persetujuan Dokumen'), 'Must show confirmation dialog before approving');
  assert.ok(queueSrc.includes('Ya, Setujui Dokumen'), 'Confirmation dialog must confirm before approving');

  // AppStore saveReviewerRevisionDraft keeps stage unchanged, blocks Direktur, and records Audit Log in WIB
  assert.ok(appStoreSrc.includes('const saveReviewerRevisionDraft'), 'AppStore must implement saveReviewerRevisionDraft');
  assert.ok(appStoreSrc.includes('isDirekturUser(currentUser)'), 'Direktur must remain blocked from review actions');
});

test('Bagian 3: Sinkronisasi tunggal Nomor Dokumen ke tabel riwayat perubahan, pratinjau PDF, dan unduhan Word/PDF', async () => {
  const {
    resolveCanonicalDocNumber,
    syncRevisionHistoryDocNumber,
    getSyncedSpoData,
    getSyncedKebijakanData,
  } = await import('./documentLogic');

  // 1. Draft doc still waiting for QR numbering keeps waiting label
  const draftSpoDoc = makeDraftKebijakanDoc({
    id: 'doc-sync-spo-1',
    category: 'SPO',
    docNumber: 'Menunggu Penomoran QR',
    kebijakanData: undefined,
    spoData: {
      title: 'SPO Hand Hygiene',
      docNumber: 'Menunggu Penomoran QR',
      unit: 'IGD',
      issueDate: '2026-12-10',
      effectiveDate: '2026-12-14',
      revisionNumber: '00',
      level: 'Department',
      spoCategory: 'Clinical',
      preparedBy: { name: 'Kanit IGD', title: 'Kepala Unit IGD' },
      approvedBy: { name: 'Kadep Medis', title: 'Kepala Departemen Medis' },
      establishedBy: { name: 'Direktur', title: 'Hospital Director' },
      definition: 'Definisi cuci tangan.',
      purpose: 'Mencegah infeksi.',
      policy: 'Kebijakan PPI.',
      procedure: '1. Basahi tangan.\n2. Gunakan sabun.',
      relatedUnits: 'IGD',
      references: 'WHO 2009',
      relatedDocuments: 'Nil',
      revisionHistory: [
        { id: 'r1', docNumber: '', revisionNumber: '00', changeSummary: 'Dokumen Baru' },
      ],
    },
  });
  assert.equal(resolveCanonicalDocNumber(draftSpoDoc), 'Menunggu Penomoran QR');

  // 2. Once Admin QR assigns official number, canonical docNumber & revisionHistory rows sync automatically
  const numberedSpoDoc: HospitalDocument = {
    ...draftSpoDoc,
    docNumber: '015/SPO/IGD/MHKN/2026',
  };
  const synced1 = getSyncedSpoData(numberedSpoDoc);
  assert.ok(synced1);
  assert.equal(synced1.docNumber, '015/SPO/IGD/MHKN/2026');
  assert.equal(synced1.revisionHistory[0].docNumber, '015/SPO/IGD/MHKN/2026');

  // 3. When Admin QR later changes the official number, matching revisionHistory rows update cleanly
  const updatedRows = syncRevisionHistoryDocNumber(
    synced1.revisionHistory,
    '016/SPO/IGD/MHKN/2026',
    '015/SPO/IGD/MHKN/2026'
  );
  assert.equal(updatedRows[0].docNumber, '016/SPO/IGD/MHKN/2026');

  // 4. Same single-source-of-truth guarantee for Kebijakan
  const numberedKbDoc = makeDraftKebijakanDoc({
    id: 'doc-sync-kb-1',
    category: 'Kebijakan',
    docNumber: '008/KEB/LGL/MHKN/2026',
    kebijakanData: {
      title: 'Kebijakan Kendali Dokumen',
      docNumber: 'Menunggu Penomoran QR',
      unit: 'Legal',
      issueDate: '2026-12-10',
      effectiveDate: '2026-12-14',
      lastReviewDate: '2026-12-14',
      reviewCycle: '3 Tahun',
      replacesTitle: 'Nil',
      replacesDate: 'Nil',
      revisionNumber: '00',
      level: 'Organization',
      kebijakanCategory: 'Regulatory',
      preparedBy: { name: 'Kanit Legal', title: 'Kepala Unit Legal' },
      reviewedBy: { name: 'Kadiv Legal', title: 'Kepala Divisi Legal' },
      approvedBy: { name: 'Direktur', title: 'Hospital Director' },
      policyStatement: 'Pernyataan kebijakan.',
      purpose: 'Tujuan.',
      scope: 'Ruang lingkup.',
      definition: 'Definisi.',
      responsibility: 'Tanggung jawab.',
      procedure: 'Prosedur.',
      relatedUnits: 'Semua Unit',
      references: 'Regulasi Kemenkes',
      attachments: 'Nil',
      revisionHistory: [
        { id: 'kr1', docNumber: 'Menunggu Penomoran QR', revisionNumber: '00', changeSummary: 'Terbitan awal' },
      ],
    },
  });
  const syncedKb = getSyncedKebijakanData(numberedKbDoc);
  assert.ok(syncedKb);
  assert.equal(syncedKb.docNumber, '008/KEB/LGL/MHKN/2026');
  assert.equal(syncedKb.revisionHistory[0].docNumber, '008/KEB/LGL/MHKN/2026');

  // 5. Verify all PDF viewers & downloaders use synced data and show "Memperbarui pratinjau..."
  for (const relPath of [
    'src/components/documents/EmbeddedPdfViewer.tsx',
    'src/components/documents/PdfPreviewModal.tsx',
    'src/components/documents/DocumentDetailModal.tsx',
    'src/components/documents/ApprovalQueueTab.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.ok(src.includes('getSyncedSpoData'), `${relPath} must use getSyncedSpoData`);
    assert.ok(src.includes('getSyncedKebijakanData'), `${relPath} must use getSyncedKebijakanData`);
    assert.ok(src.includes('Memperbarui pratinjau...'), `${relPath} must show Memperbarui pratinjau... indicator`);
  }
});

test('8-Poin Revisi SIKENDI: Poin 1 & 2 (Dashboard judul kategori lebih besar di tengah + Files Per Unit 5 bagian tanpa tulisan Unit)', async () => {
  const { buildFilesDivisionSections, stripUnitWordPrefix } = await import('../data/masterData');

  // Poin 1: Dashboard category cards centered & enlarged
  const dashSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DashboardView.tsx'), 'utf8');
  assert.ok(
    dashSrc.includes('text-center text-lg sm:text-[19px] font-bold'),
    'Dashboard category cards must use larger bold centered titles'
  );

  // Poin 2: Strip "Unit" prefix cleanly
  assert.equal(stripUnitWordPrefix('Unit IGD'), 'IGD');
  assert.equal(stripUnitWordPrefix('Unit Farmasi'), 'Farmasi');
  assert.equal(stripUnitWordPrefix('Rekam Medis'), 'Rekam Medis');

  // Poin 2: 5 divisions matching MHKN structure & zero dropped documents
  const sampleDocs: HospitalDocument[] = [
    makeDraftKebijakanDoc({ id: 'd-med', unit: 'MCU', category: 'SPO' }),
    makeDraftKebijakanDoc({ id: 'd-anc', unit: 'Farmasi', category: 'Pedoman' }),
    makeDraftKebijakanDoc({ id: 'd-nurs', unit: 'IGD', category: 'Panduan' }),
    makeDraftKebijakanDoc({ id: 'd-kom', unit: 'PPI', category: 'SK' }),
    makeDraftKebijakanDoc({ id: 'd-mgmt', unit: 'Legal', category: 'Kebijakan' }),
    makeDraftKebijakanDoc({ id: 'd-leg', unit: 'FMSGA', category: 'Program Kerja', docNumber: '' }),
  ];

  const sections = buildFilesDivisionSections(sampleDocs.map((d) => d.unit));
  assert.deepEqual(
    sections.map((s) => s.title),
    ['Medical', 'Ancillary', 'Nursing', 'Komite', 'Management']
  );

  // Verify no display label starts with "Unit "
  for (const sec of sections) {
    for (const slot of sec.slots) {
      assert.equal(
        /^unit\s+/i.test(slot.displayName),
        false,
        `Display label "${slot.displayName}" must not contain prefix "Unit"`
      );
    }
  }

  // Verify every sample doc's unit is matched by a slot in one of the 5 divisions
  const allMatchedUnitsLower = new Set(
    sections.flatMap((s) => s.slots.flatMap((slot) => slot.matchUnits.map((u) => u.toLowerCase())))
  );
  for (const d of sampleDocs) {
    assert.ok(
      allMatchedUnitsLower.has(d.unit.toLowerCase()),
      `Document ${d.id} (${d.unit}) must not be dropped from Files Per Unit`
    );
  }
});

test('8-Poin Revisi SIKENDI: Poin 3 & 4 (View-only tanpa download untuk unit lain + Expired/Review hanya untuk unit terkait)', async () => {
  const {
    VIEW_ONLY_OTHER_UNIT_LABEL,
    canDownloadDocument,
    canViewComplianceAlertForDocument,
    buildRoleLeftNotifications,
    buildPortalNotifications,
  } = await import('./documentLogic');

  const kanitIgd: UserAccount = { ...makeActor('kanit'), id: 'u-k-igd', unit: 'IGD', managedUnits: undefined };
  const kadepMed: UserAccount = { ...makeActor('kadep'), id: 'u-kd-med', unit: 'IGD', managedUnits: ['IGD', 'ICU'] };
  const kadivNurs: UserAccount = { ...makeActor('kadiv'), id: 'u-kv-nurs', unit: 'Keperawatan', managedUnits: ['IGD', 'CSSD'] };
  const adminQr = makeActor('admin_qr');
  const direktur = makeActor('direktur');

  const docIgd = makeDraftKebijakanDoc({
    id: 'd-igd',
    unit: 'IGD',
    stage: 'evaluation',
    expiryDate: '2026-01-01', // expired
    lastReviewedAt: '2024-01-01',
  });
  const docFarmasi = makeDraftKebijakanDoc({
    id: 'd-farmasi',
    unit: 'Farmasi',
    stage: 'evaluation',
    expiryDate: '2026-01-01', // expired
    lastReviewedAt: '2024-01-01',
  });

  // Poin 3: Download permissions
  assert.equal(canDownloadDocument(kanitIgd, docIgd), true, 'Kanit can download own unit doc');
  assert.equal(canDownloadDocument(kanitIgd, docFarmasi), false, 'Kanit cannot download other unit doc');
  assert.equal(canDownloadDocument(kadepMed, docIgd), true, 'Kadep can download supervised unit doc');
  assert.equal(canDownloadDocument(kadepMed, docFarmasi), false, 'Kadep cannot download out-of-scope unit doc');
  assert.equal(canDownloadDocument(kadivNurs, docIgd), true, 'Kadiv can download supervised unit doc');
  assert.equal(canDownloadDocument(kadivNurs, docFarmasi), false, 'Kadiv cannot download out-of-scope unit doc');
  assert.equal(canDownloadDocument(adminQr, docFarmasi), true, 'Admin QR can download any unit doc');
  assert.equal(canDownloadDocument(direktur, docFarmasi), true, 'Direktur can download any unit doc');
  assert.equal(VIEW_ONLY_OTHER_UNIT_LABEL, 'Hanya lihat · dokumen unit lain');

  // Poin 4: Expired & Perlu Review alerts strictly scoped to related units
  assert.equal(canViewComplianceAlertForDocument(kanitIgd, docIgd), true);
  assert.equal(canViewComplianceAlertForDocument(kanitIgd, docFarmasi), false);
  assert.equal(canViewComplianceAlertForDocument(kadepMed, docFarmasi), false);
  assert.equal(canViewComplianceAlertForDocument(adminQr, docFarmasi), true);
  assert.equal(canViewComplianceAlertForDocument(direktur, docFarmasi), true);

  const refDate = new Date('2026-06-15T05:00:00.000Z');
  const kanitLeftAlerts = buildRoleLeftNotifications([docIgd, docFarmasi], kanitIgd, refDate);
  assert.equal(kanitLeftAlerts.some((n) => n.docId === 'd-igd'), true, 'Kanit IGD sees own expired doc');
  assert.equal(kanitLeftAlerts.some((n) => n.docId === 'd-farmasi'), false, 'Kanit IGD must NOT see Farmasi expired doc');

  const kanitDrawerAlerts = buildPortalNotifications([docIgd, docFarmasi], refDate, [], kanitIgd);
  assert.equal(kanitDrawerAlerts.some((n) => n.docId === 'd-igd'), true);
  assert.equal(kanitDrawerAlerts.some((n) => n.docId === 'd-farmasi'), false);

  const adminDrawerAlerts = buildPortalNotifications([docIgd, docFarmasi], refDate, [], adminQr);
  assert.equal(adminDrawerAlerts.some((n) => n.docId === 'd-igd'), true);
  assert.equal(adminDrawerAlerts.some((n) => n.docId === 'd-farmasi'), true);

  // Verify UI viewers guard downloads & show view-only label
  for (const relPath of [
    'src/components/documents/DocumentDetailModal.tsx',
    'src/components/documents/PdfPreviewModal.tsx',
    'src/components/documents/EmbeddedPdfViewer.tsx',
    'src/components/documents/ApprovalQueueTab.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.ok(src.includes('canDownloadDocument'), `${relPath} must enforce canDownloadDocument`);
    assert.ok(src.includes('VIEW_ONLY_OTHER_UNIT_LABEL'), `${relPath} must show VIEW_ONLY_OTHER_UNIT_LABEL`);
  }
});

test('8-Poin Revisi SIKENDI: Poin 5 & 6 (Hapus barcode TTD + Notifikasi berurutan tidak macet)', async () => {
  const { buildRoleLeftNotifications } = await import('./documentLogic');

  // Poin 5: Signature/document QR barcode card removed from DocumentDetailModal UI
  const detailModalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/documents/DocumentDetailModal.tsx'),
    'utf8'
  );
  assert.equal(
    detailModalSrc.includes('ControlledDocumentQrCard'),
    false,
    'DocumentDetailModal must not render ControlledDocumentQrCard signature barcode'
  );

  // Poin 6: Multiple consecutive incoming workflow events each get unique IDs & never collide
  const adminQr = makeActor('admin_qr');
  const refDate = new Date('2026-06-15T05:00:00.000Z');
  const doc1 = makeDraftKebijakanDoc({ id: 'd-seq-1', title: 'SPO Masuk 1', stage: 'qr_review' });
  const doc2 = makeDraftKebijakanDoc({ id: 'd-seq-2', title: 'SPO Masuk 2', stage: 'qr_review' });
  const workflowEvents = [
    {
      id: 'wfevt_1001_1',
      eventType: 'entered_qr_review' as const,
      docId: 'd-seq-1',
      docNumber: 'Menunggu Penomoran QR',
      docTitle: 'SPO Masuk 1',
      unit: 'IGD' as const,
      actorName: 'Kanit IGD',
      badgeLabel: 'Dokumen Masuk',
      title: 'Dokumen baru masuk: SPO Masuk 1',
      description: 'Menunggu review QR',
      severity: 'info' as const,
      targetAction: 'approval_queue' as const,
      createdAt: '2026-06-15T04:58:00.000Z',
      recipientRoles: ['admin_qr' as const],
    },
    {
      id: 'wfevt_1002_2',
      eventType: 'entered_qr_review' as const,
      docId: 'd-seq-2',
      docNumber: 'Menunggu Penomoran QR',
      docTitle: 'SPO Masuk 2',
      unit: 'IGD' as const,
      actorName: 'Kanit IGD',
      badgeLabel: 'Dokumen Masuk',
      title: 'Dokumen baru masuk: SPO Masuk 2',
      description: 'Menunggu review QR',
      severity: 'info' as const,
      targetAction: 'approval_queue' as const,
      createdAt: '2026-06-15T04:59:00.000Z',
      recipientRoles: ['admin_qr' as const],
    },
  ];

  const items = buildRoleLeftNotifications([doc1, doc2], adminQr, refDate, workflowEvents, []);
  const ids = new Set(items.map((i) => i.id));
  assert.equal(ids.size, items.length, 'Every notification item must have a unique ID');
  assert.ok(items.some((i) => i.docId === 'd-seq-1'));
  assert.ok(items.some((i) => i.docId === 'd-seq-2'));

  // Verify LeftNotificationPanel merges consecutive toasts and persists dismissed IDs
  const leftPanelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/LeftNotificationPanel.tsx'),
    'utf8'
  );
  assert.ok(leftPanelSrc.includes('dokumen baru masuk'), 'LeftNotificationPanel must merge consecutive incoming toasts');
  assert.ok(leftPanelSrc.includes('sikendi_left_notif_dismissed_v1_'), 'LeftNotificationPanel must persist dismissed notification IDs per user');
});

test('8-Poin Revisi SIKENDI: Poin 7 & 8 (Pengajuan Penomoran QR untuk Pedoman/Panduan/SK + Tanpa Nomor Dokumen untuk Program Kerja/Laporan Evaluasi)', async () => {
  const {
    categoryRequiresPreNumbering,
    categoryRequiresDocNumber,
    formatDisplayDocNumber,
    resolveCanonicalDocNumber,
    canViewNumberingRequest,
    buildRoleLeftNotifications,
  } = await import('./documentLogic');

  // Poin 7: Pedoman, Panduan, SK require pre-numbering; others do not
  assert.equal(categoryRequiresPreNumbering('Pedoman'), true);
  assert.equal(categoryRequiresPreNumbering('Panduan'), true);
  assert.equal(categoryRequiresPreNumbering('SK'), true);
  assert.equal(categoryRequiresPreNumbering('SPO'), false);
  assert.equal(categoryRequiresPreNumbering('Kebijakan'), false);
  assert.equal(categoryRequiresPreNumbering('Program Kerja'), false);
  assert.equal(categoryRequiresPreNumbering('Laporan Evaluasi'), false);

  const kanitIgd: UserAccount = { ...makeActor('kanit'), id: 'u-k-igd', unit: 'IGD', managedUnits: undefined };
  const kanitLab: UserAccount = { ...makeActor('kanit'), id: 'u-k-lab', unit: 'Laboratorium', managedUnits: undefined };
  const adminQr = makeActor('admin_qr');

  const pendingReq = {
    id: 'numreq-1',
    category: 'Pedoman' as const,
    title: 'Pedoman Pelayanan IGD 2026',
    unit: 'IGD' as const,
    notes: 'Untuk akreditasi',
    status: 'menunggu' as const,
    requestedByUserId: 'u-k-igd',
    requestedByName: 'Kanit IGD',
    requestedByRole: 'kanit' as const,
    requestedAt: '2026-06-15T04:00:00.000Z',
  };

  assert.equal(canViewNumberingRequest(kanitIgd, pendingReq), true);
  assert.equal(canViewNumberingRequest(kanitLab, pendingReq), false);
  assert.equal(canViewNumberingRequest(adminQr, pendingReq), true);

  // Admin QR gets a live notification for pending numbering request
  const adminNotifs = buildRoleLeftNotifications([], adminQr, new Date('2026-06-15T05:00:00.000Z'), [], [pendingReq]);
  assert.ok(
    adminNotifs.some((n) => n.numberingRequestId === 'numreq-1' && n.targetSubTab === 'input'),
    'Admin QR must receive notification for pending numbering request pointing to Input Dokumen'
  );

  // Verify Input tab & AppStore enforce pre-numbering UI labels & gate
  const inputTabSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/documents/DocumentInputTab.tsx'),
    'utf8'
  );
  assert.ok(inputTabSrc.includes('Pengajuan Penomoran'), 'DocumentInputTab must include Pengajuan Penomoran panel');
  assert.ok(inputTabSrc.includes('Ajukan Penomoran'), 'DocumentInputTab must include Ajukan Penomoran button');
  assert.ok(inputTabSrc.includes('Menunggu penomoran dari QR'), 'DocumentInputTab must gate non-Admin QR with Menunggu penomoran dari QR');
  assert.ok(inputTabSrc.includes('Lanjut Input Dokumen'), 'DocumentInputTab must provide Lanjut Input Dokumen once issued');

  // Poin 8: Program Kerja & Laporan Evaluasi have NO document number anywhere
  assert.equal(categoryRequiresDocNumber('Program Kerja'), false);
  assert.equal(categoryRequiresDocNumber('Laporan Evaluasi'), false);
  assert.equal(categoryRequiresDocNumber('SPO'), true);
  assert.equal(categoryRequiresDocNumber('Pedoman'), true);

  const progKerjaDoc = makeDraftKebijakanDoc({
    id: 'd-prog-1',
    category: 'Program Kerja',
    docNumber: 'Menunggu Penomoran QR',
    kebijakanData: undefined,
  });
  const lapEvalDoc = makeDraftKebijakanDoc({
    id: 'd-lap-1',
    category: 'Laporan Evaluasi',
    docNumber: '',
    kebijakanData: undefined,
  });

  assert.equal(formatDisplayDocNumber(progKerjaDoc), '', 'Program Kerja must display empty docNumber (never Menunggu Penomoran QR)');
  assert.equal(formatDisplayDocNumber(lapEvalDoc), '', 'Laporan Evaluasi must display empty docNumber');
  assert.equal(resolveCanonicalDocNumber(progKerjaDoc), '', 'resolveCanonicalDocNumber must return empty string for Program Kerja');
  assert.equal(resolveCanonicalDocNumber(lapEvalDoc), '', 'resolveCanonicalDocNumber must return empty string for Laporan Evaluasi');
});

test('Prompt Final SIKENDI: Masa Berlaku 3 Tahun, Review Tahunan, Dokumen Tahunan, Penomoran Master Data, Hapus UNCC, Unit Ancillary (6), Notifikasi & Sosialisasi', async () => {
  const {
    calculateThreeYearExpiryDate,
    calculateNextAnnualReviewDate,
    analyzeDocumentHealth,
    isAnnualCycleCategory,
    recommendNextDocNumberFromMaster,
    isDuplicateDocumentNumber,
    validateDocNumberPattern,
    getDocumentWorkflowPolicy,
    getReleaseMilestones,
    isUnitInRoleScope,
    buildPortalNotifications,
  } = await import('./documentLogic');
  const {
    DEFAULT_MASTER_UNITS,
    getDivisionUnits,
    areUnitsEquivalent,
    resolveCanonicalUnitName,
  } = await import('../data/masterData');

  // 1. Strict 3-year expiry from effectiveDate + missing effectiveDate -> data_belum_lengkap
  assert.equal(calculateThreeYearExpiryDate('2024-03-15'), '2027-03-15');
  assert.equal(calculateThreeYearExpiryDate(''), '');
  assert.equal(calculateNextAnnualReviewDate('2024-03-15'), '2025-03-15');
  assert.equal(calculateNextAnnualReviewDate('2024-03-15', '2025-04-01'), '2026-04-01');

  const incompleteDoc = makeDraftKebijakanDoc({
    id: 'doc-incomplete',
    stage: 'evaluation',
    category: 'SPO',
    effectiveDate: '',
    expiryDate: '',
    lastReviewedAt: '',
  });
  const incompleteHealth = analyzeDocumentHealth(incompleteDoc, new Date('2026-06-15T05:00:00.000Z'));
  assert.equal(incompleteHealth.status, 'data_belum_lengkap');

  // 2. Configurable nearExpiryDays (e.g. 60 days vs 120 days)
  const nearExpDoc = makeDraftKebijakanDoc({
    id: 'doc-nearexp',
    stage: 'evaluation',
    category: 'SPO',
    effectiveDate: '2023-09-15',
    expiryDate: '2026-09-15', // 92 days from 2026-06-15
    lastReviewedAt: '2026-06-01',
  });
  const health60 = analyzeDocumentHealth(nearExpDoc, new Date('2026-06-15T05:00:00.000Z'), 60);
  const health120 = analyzeDocumentHealth(nearExpDoc, new Date('2026-06-15T05:00:00.000Z'), 120);
  assert.equal(health60.status, 'berlaku');
  assert.equal(health120.status, 'mendekati_expired');

  // 3. Annual cycle categories (Program Kerja & Laporan Evaluasi) -> no 3-year expiry, menunggu_pembaruan when past year
  assert.equal(isAnnualCycleCategory('Program Kerja'), true);
  assert.equal(isAnnualCycleCategory('Laporan Evaluasi'), true);
  assert.equal(isAnnualCycleCategory('SPO'), false);

  const oldProgKerja = makeDraftKebijakanDoc({
    id: 'doc-pk-2024',
    stage: 'evaluation',
    category: 'Program Kerja',
    docNumber: '',
    documentYear: 2024,
    effectiveDate: '2024-01-10',
    expiryDate: '',
  });
  const pkHealth = analyzeDocumentHealth(oldProgKerja, new Date('2026-06-15T05:00:00.000Z'));
  assert.equal(pkHealth.status, 'menunggu_pembaruan');

  // 4. Master Data numbering recommendation, duplicate detection (including numberingRequests), pattern validation
  const existingDocs = [
    makeDraftKebijakanDoc({
      id: 'd-spo-1',
      category: 'SPO',
      unit: 'IGD',
      docNumber: '001/SPO/IGD/MHKN/2026',
    }),
    makeDraftKebijakanDoc({
      id: 'd-spo-2',
      category: 'SPO',
      unit: 'IGD',
      docNumber: '002/SPO/IGD/MHKN/2026',
    }),
  ];
  const pendingSkReqs = [
    {
      id: 'req-sk-1',
      category: 'Pedoman' as const,
      title: 'Pedoman IGD',
      unit: 'IGD' as const,
      notes: '',
      status: 'diterbitkan' as const,
      requestedByUserId: 'u1',
      requestedByName: 'Kanit IGD',
      requestedByRole: 'kanit' as const,
      requestedAt: '2026-01-10T04:00:00.000Z',
      issuedDocNumber: '003/SPO/IGD/MHKN/2026',
    },
  ];
  const rec = recommendNextDocNumberFromMaster({
    documents: existingDocs,
    numberingRequests: pendingSkReqs,
    category: 'SPO',
    unit: 'IGD',
    year: 2026,
  });
  assert.ok(rec.recommendedNumber.includes('/SPO/IGD/MHKN/2026'));
  assert.equal(isDuplicateDocumentNumber(existingDocs, '003/SPO/IGD/MHKN/2026', undefined, pendingSkReqs), true);
  assert.equal(isDuplicateDocumentNumber(existingDocs, rec.recommendedNumber, undefined, pendingSkReqs), false);
  assert.equal(validateDocNumberPattern('004/SPO/IGD/MHKN/2026', 'SPO').valid, true);
  assert.equal(Boolean(validateDocNumberPattern('INVALID', 'SPO').warning), true);

  // 5. UNCC removed from workflow policy & milestones while CC preserved
  const spoPolicy = getDocumentWorkflowPolicy('SPO');
  assert.equal(spoPolicy.requiresControlCopy, true);
  assert.equal(spoPolicy.workflowSummary.toLowerCase().includes('uncc'), false);
  const milestones = getReleaseMilestones(nearExpDoc, undefined);
  assert.ok(milestones.some((m) => m.label === 'Pemberian Copy (CC)'));
  assert.equal(milestones.some((m) => m.label.toLowerCase().includes('uncc')), false);

  // 6. All 6 Ancillary units grouped under Ancillary + alias resolution + multi-unit scope
  const ancillaryUnits = getDivisionUnits('Ancillary', DEFAULT_MASTER_UNITS);
  const ancillaryNames = ancillaryUnits.map((u) => u.name);
  assert.equal(ancillaryNames.length, 6);
  for (const expectedUnit of [
    'Farmasi',
    'Laboratorium',
    'Radiologi',
    'Rehabilitasi Medik',
    'Nutrition & Dietetic',
    'Rekam Medis',
  ]) {
    assert.ok(ancillaryNames.includes(expectedUnit), `Ancillary division must include ${expectedUnit}`);
  }
  assert.equal(areUnitsEquivalent('Fisioterapi', 'Rehabilitasi Medik', DEFAULT_MASTER_UNITS), true);
  assert.equal(areUnitsEquivalent('Gizi', 'Nutrition & Dietetic', DEFAULT_MASTER_UNITS), true);
  assert.equal(resolveCanonicalUnitName('Fisioterapi', DEFAULT_MASTER_UNITS), 'Rehabilitasi Medik');

  const ancillaryKadiv: UserAccount = {
    ...makeActor('kadiv'),
    id: 'u-ancillary',
    unit: 'Farmasi',
    managedUnits: ancillaryNames,
  };
  assert.equal(isUnitInRoleScope(ancillaryKadiv, 'Laboratorium'), true);
  assert.equal(isUnitInRoleScope(ancillaryKadiv, 'Fisioterapi' as UserAccount['unit']), true);
  assert.equal(isUnitInRoleScope(ancillaryKadiv, 'IGD'), false);

  // 7. Socialization & Review notifications routed with targetAction
  const kanitIgd: UserAccount = { ...makeActor('kanit'), id: 'u-kanit-igd', unit: 'IGD', managedUnits: undefined };
  const socEvent = {
    id: 'evt-soc-1',
    eventType: 'socialization_requested' as const,
    docId: 'doc-nearexp',
    docNumber: '001/SPO/IGD/MHKN/2023',
    docTitle: 'SPO Triase IGD',
    docCategory: 'SPO' as const,
    unit: 'IGD' as const,
    actorName: 'Admin QR',
    badgeLabel: 'Permintaan Sosialisasi',
    title: 'Dokumen memerlukan sosialisasi',
    description: 'Harap lakukan sosialisasi unit',
    severity: 'warning' as const,
    targetAction: 'socialization' as const,
    createdAt: '2026-06-15T04:00:00.000Z',
    recipientRoles: ['kanit' as const],
  };
  const portalNotifs = buildPortalNotifications(
    [nearExpDoc],
    new Date('2026-06-15T05:00:00.000Z'),
    [socEvent],
    kanitIgd,
    120
  );
  assert.ok(portalNotifs.some((n) => n.targetAction === 'socialization'));
});








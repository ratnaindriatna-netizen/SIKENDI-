import * as XLSX from 'xlsx';
import type {
  DocumentAuditEntry,
  HospitalDocument,
  UmandRecord,
  UserAccount,
} from '../types/qr';
import {
  MHKN_MASTER_SPO_LEGEND,
  MHKN_PENOMORAN_RECORDS,
  mapPenomoranRecordToDocument,
  type MhknPenomoranRecord,
} from '../data/mhknMasterPenomoranData';
import { analyzeDocumentHealth, getWorkflowStageLabel } from './documentLogic';

export interface ExcelMasterBuildInput {
  documents: HospitalDocument[];
  users: UserAccount[];
  umands: UmandRecord[];
  auditLogs: DocumentAuditEntry[];
  webAppUrl?: string;
}

/**
 * Membangun Workbook Excel Master (.xlsx) Siap Connect Google Sheets.
 * Keamanan: Tidak pernah mengekspor password, passwordHash, ataupun passwordSalt pengguna.
 */
export function buildSikendiExcelMasterWorkbook(input: ExcelMasterBuildInput): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const nowIso = new Date().toISOString().slice(0, 10);

  // 1. Dashboard_Ringkasan (berformula aktif Excel & Google Sheets)
  const dashboardRows: Array<Array<string | number | { f: string }>> = [
    ['SIKENDI — Sistem Kendali Dokumen Terintegrasi (Mayapada Hospital Kuningan / MHKN)'],
    ['Workbook Master Database Siap Unggah ke Google Drive → Buka dengan Google Sheets'],
    ['Tanggal Ekspor', nowIso, 'Endpoint Apps Script', input.webAppUrl || '(Belum dikonfigurasi)'],
    [],
    ['RINGKASAN EKSEKUTIF (FORMULA OTOMATIS)', 'Jumlah', 'Keterangan Formula'],
    ['Total Dokumen Regulasi (Master_Dokumen_Regulasi)', { f: 'COUNTA(Master_Dokumen_Regulasi!A2:A5000)' }, 'Seluruh dokumen aktif & dalam proses'],
    ['Total Data Master Penomoran MHKN', { f: 'COUNTA(Penomoran_Dokumen_MHKN!B2:B5000)' }, 'Diimpor dari PENOMORAN DOKUMEN MHKN'],
    ['Dokumen Status Rilis & Berlaku', { f: 'COUNTIF(Master_Dokumen_Regulasi!J2:J5000,"Berlaku")' }, 'Siap akses unit & Control Copy'],
    ['Dokumen Dalam Proses Review / Persetujuan', { f: 'COUNTIF(Master_Dokumen_Regulasi!J2:J5000,"Dalam Proses")' }, 'Draft, Kadep, Kadiv, Review QR, TTD Manual'],
    ['Dokumen Mendekati Expired / Perlu Review', { f: 'COUNTIF(Master_Dokumen_Regulasi!J2:J5000,"Mendekati Expired")+COUNTIF(Master_Dokumen_Regulasi!J2:J5000,"Perlu Review")' }, 'Perlu evaluasi berkala / revisi'],
    ['Dokumen Expired / Obsolete', { f: 'COUNTIF(Master_Dokumen_Regulasi!J2:J5000,"Expired")+COUNTIF(Master_Dokumen_Regulasi!J2:J5000,"Obsolete")' }, 'Memerlukan pembaruan segera'],
    ['Total Akun Pengguna Terdaftar', { f: 'COUNTA(Users_Roles_Units!A2:A1000)' }, '5 Peran Resmi (tanpa kata sandi)'],
    ['Total Catatan Sosialisasi (Portal UMAN)', { f: 'COUNTA(Data_ControlCopy_Portal_UMAN!A2:A5000)' }, 'Dokumentasi sosialisasi regulasi'],
    ['Total Jejak Audit (Audit Trail)', { f: 'COUNTA(Riwayat_Revisi_Audit_Trail!A2:A5000)' }, 'Riwayat akses & persetujuan'],
    [],
    ['RINGKASAN PER KATEGORI DOKUMEN', 'Jumlah'],
    ['SK (Surat Keputusan)', { f: 'COUNTIF(Master_Dokumen_Regulasi!D2:D5000,"SK")' }],
    ['Pedoman', { f: 'COUNTIF(Master_Dokumen_Regulasi!D2:D5000,"Pedoman")' }],
    ['Panduan', { f: 'COUNTIF(Master_Dokumen_Regulasi!D2:D5000,"Panduan")' }],
    ['Kebijakan', { f: 'COUNTIF(Master_Dokumen_Regulasi!D2:D5000,"Kebijakan")' }],
    ['SPO', { f: 'COUNTIF(Master_Dokumen_Regulasi!D2:D5000,"SPO")' }],
    ['Program Kerja', { f: 'COUNTIF(Master_Dokumen_Regulasi!D2:D5000,"Program Kerja")' }],
    ['Laporan Evaluasi', { f: 'COUNTIF(Master_Dokumen_Regulasi!D2:D5000,"Laporan Evaluasi")' }],
  ];
  const wsDashboard = XLSX.utils.aoa_to_sheet(dashboardRows);
  wsDashboard['!cols'] = [{ wch: 48 }, { wch: 18 }, { wch: 42 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsDashboard, 'Dashboard_Ringkasan');

  // 2. Penomoran_Dokumen_MHKN (format 10 kolom identik dengan spreadsheet resmi user)
  const penomoranHeader = [
    'No',
    'Nama Dokumen',
    'Nomor Dokumen MHG',
    'Nomor Dokumen Baru',
    'Nomor Dokumen Lama',
    'Tanggal & Tahun Terbit',
    'Revisi',
    'Divisi/Departemen yang Mengeluarkan',
    'Status',
    'Keterangan',
  ];
  const penomoranRows = MHKN_PENOMORAN_RECORDS.map((r) => [
    r.rowNo,
    r.title,
    r.mhgNumber,
    r.newDocNumber,
    r.oldDocNumber,
    r.issueDateRaw,
    r.revisionRaw,
    r.departmentRaw,
    r.statusFlag,
    r.notes,
  ]);
  const wsPenomoran = XLSX.utils.aoa_to_sheet([penomoranHeader, ...penomoranRows]);
  wsPenomoran['!cols'] = [
    { wch: 6 },
    { wch: 46 },
    { wch: 24 },
    { wch: 28 },
    { wch: 24 },
    { wch: 24 },
    { wch: 10 },
    { wch: 26 },
    { wch: 10 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPenomoran, 'Penomoran_Dokumen_MHKN');

  // 3. Master_Dokumen_Regulasi
  const masterDocHeader = [
    'Doc_ID',
    'Nomor_Dokumen',
    'Judul_Dokumen',
    'Kategori',
    'Unit_Pemilik',
    'Versi',
    'Jenis_Input',
    'Tahap_Workflow',
    'Sub_Status',
    'Status_Kesehatan',
    'Tanggal_Efektif',
    'Tanggal_Expired',
    'Kode_Control_Copy',
    'Unit_Distribusi_CC',
    'Penyusun',
    'Ringkasan_Metadata',
  ];
  const masterDocRows = input.documents.map((doc) => {
    const health = analyzeDocumentHealth(doc);
    return [
      doc.id,
      doc.docNumber,
      doc.title,
      doc.category,
      doc.unit,
      doc.version,
      doc.inputType,
      getWorkflowStageLabel(doc),
      doc.workflowSubStatus,
      health.statusLabel,
      doc.effectiveDate,
      doc.expiryDate,
      doc.controlCopyStampCode || '-',
      (doc.ccUnits || []).join(', '),
      doc.createdBy,
      doc.description,
    ];
  });
  const wsMasterDocs = XLSX.utils.aoa_to_sheet([masterDocHeader, ...masterDocRows]);
  wsMasterDocs['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 44 },
    { wch: 16 },
    { wch: 20 },
    { wch: 10 },
    { wch: 12 },
    { wch: 24 },
    { wch: 24 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 24 },
    { wch: 24 },
    { wch: 48 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMasterDocs, 'Master_Dokumen_Regulasi');

  // 4. Users_Roles_Units (Strictly NO password / passwordHash / passwordSalt)
  const usersHeader = [
    'User_ID',
    'Nama_Lengkap',
    'Email_MHKN',
    'Peran',
    'Level_Jabatan',
    'Jabatan',
    'Unit_Utama',
    'Unit_Binaan',
    'Status_Aktif',
    'Tanggal_Dibuat',
  ];
  const usersRows = input.users.map((u) => [
    u.id,
    u.name,
    u.email,
    u.role,
    u.positionLevel,
    u.title,
    u.unit,
    (u.managedUnits || []).join(', '),
    u.active ? 'Aktif' : 'Nonaktif',
    u.createdAt,
  ]);
  const wsUsers = XLSX.utils.aoa_to_sheet([usersHeader, ...usersRows]);
  wsUsers['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 34 },
    { wch: 12 },
    { wch: 14 },
    { wch: 28 },
    { wch: 20 },
    { wch: 28 },
    { wch: 12 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsUsers, 'Users_Roles_Units');

  // 5. Proses_Persetujuan_TTD_Manual
  const ttdHeader = [
    'Doc_ID',
    'Nomor_Dokumen',
    'Judul_Dokumen',
    'Unit',
    'Tahap_Saat_Ini',
    'TTD_KANIT',
    'TTD_KADEPT_KADIV',
    'TTD_DIREKTUR',
    'Verifikasi_QR_Oleh',
    'Tanggal_Rilis',
  ];
  const ttdRows = input.documents.map((doc) => [
    doc.id,
    doc.docNumber,
    doc.title,
    doc.unit,
    getWorkflowStageLabel(doc),
    doc.manualSignatures?.kanit?.status || 'belum_diproses',
    doc.manualSignatures?.kadeptKadiv?.status || 'belum_diproses',
    doc.manualSignatures?.direktur?.status || 'belum_diproses',
    doc.qrVerifiedBy || '-',
    doc.releasedAt || '-',
  ]);
  const wsTtd = XLSX.utils.aoa_to_sheet([ttdHeader, ...ttdRows]);
  wsTtd['!cols'] = [
    { wch: 16 },
    { wch: 26 },
    { wch: 40 },
    { wch: 18 },
    { wch: 24 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 24 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTtd, 'Proses_Persetujuan_TTD_Manual');

  // 6. Hasil_Review_QR
  const qrHeader = [
    'Doc_ID',
    'Nomor_Dokumen',
    'Judul_Dokumen',
    'Reviewer_QR',
    'Tanggal_Review_QR',
    'Catatan_Review_QR',
    'Pengembalian_Terakhir',
  ];
  const qrRows = input.documents
    .filter((d) => d.qrReviewedBy || d.qrReviewNote || d.reviewFeedback)
    .map((d) => [
      d.id,
      d.docNumber,
      d.title,
      d.qrReviewedBy || '-',
      d.qrReviewedAt || '-',
      d.qrReviewNote || '-',
      d.reviewFeedback ? `${d.reviewFeedback.reviewerName}: ${d.reviewFeedback.note}` : '-',
    ]);
  const wsQr = XLSX.utils.aoa_to_sheet([qrHeader, ...qrRows]);
  XLSX.utils.book_append_sheet(wb, wsQr, 'Hasil_Review_QR');

  // 7. Metadata_Berkas_Word_PDF
  const fileMetaHeader = [
    'Doc_ID',
    'Nomor_Dokumen',
    'File_Word',
    'File_PDF',
    'File_PDF_TTD_Basah',
    'Google_Drive_URL',
    'Jumlah_Revisi_Berkas',
  ];
  const fileMetaRows = input.documents.map((d) => [
    d.id,
    d.docNumber,
    d.wordFileName || '-',
    d.pdfFileName || d.fileName || '-',
    d.signedPdfFileName || '-',
    d.signedDriveFileUrl || d.driveFileUrl || '-',
    d.fileRevisions?.length || 0,
  ]);
  const wsFiles = XLSX.utils.aoa_to_sheet([fileMetaHeader, ...fileMetaRows]);
  XLSX.utils.book_append_sheet(wb, wsFiles, 'Metadata_Berkas_Word_PDF');

  // 8. Data_ControlCopy_Portal_UMAN
  const umanHeader = [
    'UMAN_ID',
    'Judul_Kegiatan',
    'Unit',
    'Tanggal_Kegiatan',
    'Lokasi',
    'Nomor_Dokumen_Terkait',
    'Jumlah_Peserta',
    'Penginput',
  ];
  const umanRows = input.umands.map((u) => [
    u.id,
    u.eventTitle,
    u.unit,
    u.eventDate,
    u.location,
    u.relatedDocNumber || '-',
    u.participantCount,
    u.submittedBy,
  ]);
  const wsUman = XLSX.utils.aoa_to_sheet([umanHeader, ...umanRows]);
  XLSX.utils.book_append_sheet(wb, wsUman, 'Data_ControlCopy_Portal_UMAN');

  // 9. Riwayat_Revisi_Audit_Trail
  const auditHeader = [
    'Audit_ID',
    'Waktu_WIB',
    'Aksi',
    'Nomor_Dokumen',
    'Judul_Dokumen',
    'Unit',
    'Pelaku',
    'Peran',
    'Detail',
  ];
  const auditRows = input.auditLogs.slice(0, 1000).map((a) => [
    a.id,
    a.timestamp,
    a.actionLabel,
    a.docNumber,
    a.docTitle,
    a.docUnit,
    a.actorName,
    a.actorRole,
    a.details,
  ]);
  const wsAudit = XLSX.utils.aoa_to_sheet([auditHeader, ...auditRows]);
  XLSX.utils.book_append_sheet(wb, wsAudit, 'Riwayat_Revisi_Audit_Trail');

  // 10. Referensi_Master_SPO (from MASTER LIST ALL SPO MHKN)
  const refRows = [
    ['Asal_Dokumen', 'Penanda_Cek', 'Status_Nomor', 'Status_Berlaku', 'Tingkat_Revisi'],
    [
      MHKN_MASTER_SPO_LEGEND.origins[0],
      MHKN_MASTER_SPO_LEGEND.checkMarkers[0],
      MHKN_MASTER_SPO_LEGEND.docStates[0],
      MHKN_MASTER_SPO_LEGEND.validityStatuses[0],
      MHKN_MASTER_SPO_LEGEND.revisions[0],
    ],
    [
      MHKN_MASTER_SPO_LEGEND.origins[1],
      MHKN_MASTER_SPO_LEGEND.checkMarkers[1],
      MHKN_MASTER_SPO_LEGEND.docStates[1],
      MHKN_MASTER_SPO_LEGEND.validityStatuses[1],
      MHKN_MASTER_SPO_LEGEND.revisions[1],
    ],
    ['', MHKN_MASTER_SPO_LEGEND.checkMarkers[2], '', '', MHKN_MASTER_SPO_LEGEND.revisions[2]],
    ['', '', '', '', MHKN_MASTER_SPO_LEGEND.revisions[3]],
  ];
  const wsRef = XLSX.utils.aoa_to_sheet(refRows);
  XLSX.utils.book_append_sheet(wb, wsRef, 'Referensi_Master_SPO');

  // 11. Panduan_&_Kode_Sync
  const guideRows = [
    ['PANDUAN INTEGRASI GOOGLE SHEETS & GOOGLE APPS SCRIPT — SIKENDI MHKN'],
    [],
    ['Langkah', 'Instruksi Singkat'],
    ['1', 'Unggah file Excel Master (.xlsx) ini ke Google Drive Departemen Quality & Risk MHKN.'],
    ['2', 'Klik kanan file di Google Drive → Buka dengan Google Sheets → File → Simpan sebagai Google Sheets.'],
    ['3', 'Di Google Sheets, buka menu Ekstensi (Extensions) → Apps Script.'],
    ['4', 'Salin kode dari tombol "Salin Code.gs" di Panel Pengaturan Admin SiKENDI dan tempel ke editor Code.gs.'],
    ['5', 'Klik Terapkan (Deploy) → Deployment Baru → Jenis: Aplikasi Web → Jalankan sebagai: Saya → Akses: Siapa saja.'],
    ['6', 'Salin URL Web App (/exec) hasil deployment, tempel ke Bagian 2 di Panel Pengaturan Admin, lalu klik Simpan URL & Tes & Validasi URL.'],
    ['7', 'Klik "Kirim ke Sheets" untuk sinkronisasi penuh seluruh dokumen & data lintas perangkat (PC / Vercel).'],
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 10 }, { wch: 96 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan_&_Kode_Sync');

  return wb;
}

export function downloadSikendiExcelMasterWorkbook(input: ExcelMasterBuildInput): string {
  const wb = buildSikendiExcelMasterWorkbook(input);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `SIKENDI_Excel_Master_MHKN_${stamp}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

/**
 * Mengurai file .xlsx / .xls / .csv unggahan Admin QR (format PENOMORAN DOKUMEN MHKN atau Master SPO)
 * menjadi daftar HospitalDocument siap impor ke SiKENDI.
 */
export async function parseSpreadsheetFileToDocuments(
  file: File
): Promise<{ ok: boolean; documents: HospitalDocument[]; sheetName?: string; error?: string }> {
  try {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array', raw: false });
    if (!wb.SheetNames || wb.SheetNames.length === 0) {
      return { ok: false, documents: [], error: 'File spreadsheet tidak memiliki lembar kerja (sheet).' };
    }

    // Prefer sheet named Penomoran_Dokumen_MHKN or containing "Nama Dokumen" header
    let chosenSheetName = wb.SheetNames[0];
    let chosenRows: unknown[][] = [];
    let headerIdx = -1;

    for (const sName of wb.SheetNames) {
      const sheet = wb.Sheets[sName];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      const foundHeader = rows.findIndex((r) => {
        const joined = r.map((c) => String(c || '').toLowerCase()).join(' | ');
        return (
          joined.includes('nama dokumen') ||
          joined.includes('judul dokumen') ||
          joined.includes('judul_dokumen')
        );
      });
      if (foundHeader !== -1) {
        chosenSheetName = sName;
        chosenRows = rows;
        headerIdx = foundHeader;
        break;
      }
    }

    if (headerIdx === -1) {
      chosenRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[chosenSheetName], {
        header: 1,
        defval: '',
      });
      headerIdx = 0;
    }

    const headerRow = (chosenRows[headerIdx] || []).map((h) => String(h || '').trim().toLowerCase());
    const findCol = (keywords: string[], fallbackIdx: number): number => {
      const idx = headerRow.findIndex((h) => keywords.some((k) => h.includes(k)));
      return idx !== -1 ? idx : fallbackIdx;
    };

    const colNo = findCol(['no', 'row'], 0);
    const colTitle = findCol(['nama dokumen', 'judul_dokumen', 'judul dokumen', 'judul'], 1);
    const colMhg = findCol(['nomor dokumen mhg', 'mhg'], 2);
    const colNew = findCol(['nomor dokumen baru', 'nomor_dokumen', 'nomor baru'], 3);
    const colOld = findCol(['nomor dokumen lama', 'nomor lama'], 4);
    const colDate = findCol(['tanggal', 'terbit', 'efektif'], 5);
    const colRev = findCol(['revisi', 'versi'], 6);
    const colDept = findCol(['divisi', 'departemen', 'unit'], 7);
    const colStatus = findCol(['status'], 8);
    const colNotes = findCol(['keterangan', 'catatan', 'notes'], 9);

    const parsedRecords: MhknPenomoranRecord[] = [];
    for (let i = headerIdx + 1; i < chosenRows.length; i++) {
      const r = chosenRows[i] || [];
      const title = String(r[colTitle] || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      parsedRecords.push({
        rowNo: String(r[colNo] || parsedRecords.length + 1).trim(),
        title,
        mhgNumber: colMhg >= 0 ? String(r[colMhg] || '').trim() : '',
        newDocNumber: colNew >= 0 ? String(r[colNew] || '').trim() : '',
        oldDocNumber: colOld >= 0 ? String(r[colOld] || '').trim() : '',
        issueDateRaw: colDate >= 0 ? String(r[colDate] || '').trim() : '',
        revisionRaw: colRev >= 0 ? String(r[colRev] || '').trim() : '',
        departmentRaw: colDept >= 0 ? String(r[colDept] || '').trim() : '',
        statusFlag: colStatus >= 0 ? String(r[colStatus] || '').trim().toUpperCase() : '',
        notes: colNotes >= 0 ? String(r[colNotes] || '').trim() : '',
      });
    }

    if (parsedRecords.length === 0) {
      return {
        ok: false,
        documents: [],
        sheetName: chosenSheetName,
        error: `Sheet "${chosenSheetName}" tidak memiliki baris data dokumen dengan judul/nama dokumen valid.`,
      };
    }

    const prefix = `imp-${Date.now().toString(36)}`;
    const documents = parsedRecords.map((rec, idx) => mapPenomoranRecordToDocument(rec, idx, prefix));
    return { ok: true, documents, sheetName: chosenSheetName };
  } catch (err) {
    return {
      ok: false,
      documents: [],
      error: err instanceof Error ? err.message : 'Gagal membaca file spreadsheet.',
    };
  }
}

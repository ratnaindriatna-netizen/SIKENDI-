import * as XLSX from 'xlsx';
import {
  DocumentAuditEntry,
  HospitalDocument,
  LifecycleStage,
  ManualSignatureRecord,
} from '../types/qr';
import { analyzeDocumentHealth } from './documentLogic';
import { formatWibDateOnly, formatWibDateTime, getWibParts } from './wibTime';

const STAGE_LABELS: Record<LifecycleStage, string> = {
  draft: 'Tahap 1 · Penyusunan / Revisi Unit',
  kadep_review: 'Tahap 2A · Menunggu Persetujuan Kadep',
  kadiv_review: 'Tahap 2B · Menunggu Persetujuan Kadiv',
  qr_review: 'Tahap 3 · Review Departemen QR',
  ready_to_print: 'Tahap 4 · Disetujui QR – Siap Dicetak',
  pending_verification: 'Tahap 5 · Menunggu Verifikasi Dokumen Bertanda Tangan',
  evaluation: 'Tahap 6 · Rilis & Berlaku Aktif',
  archived: 'Arsip Obsolete / Usang',
};

function formatManualSignatureCell(rec?: ManualSignatureRecord): string {
  if (!rec) return 'Belum Diproses';
  if (rec.status === 'sudah_ditandatangani') {
    return `Sudah Ditandatangani (${rec.signerName || rec.roleLabel})`;
  }
  if (rec.status === 'menunggu_ttd') {
    return `Menunggu Tanda Tangan (${rec.signerName || rec.roleLabel})`;
  }
  return 'Belum Diproses';
}

function formatDateID(isoDate?: string): string {
  return formatWibDateOnly(isoDate, '-');
}

function getStageLabel(stage: LifecycleStage): string {
  return STAGE_LABELS[stage] ?? stage;
}

export interface DocumentExportRow {
  No: number;
  'Nomor Dokumen': string;
  'Judul Dokumen': string;
  Kategori: string;
  Unit: string;
  Versi: string;
  'Tipe Input': string;
  'Tahap Siklus Hidup': string;
  'Status Kesehatan': string;
  'Tanggal Efektif': string;
  'Tanggal Berakhir': string;
  'Review Terakhir': string;
  'Pembuat / PIC': string;
  'TTD Manual KANIT': string;
  'TTD Manual KADEPT/KADIV': string;
  'TTD Manual DIREKTUR': string;
  'Berkas Word (.docx)': string;
  'Berkas PDF (.pdf)': string;
  'Distribusi Control Copy': string;
  'Jenis Salinan (CC / UNCC)': string;
  'Status Sosialisasi (Portal UMAN)': string;
  'Unit CC': string;
  'Total Pengunjung': number;
  'Total Unduhan': number;
}

export interface AuditLogExportRow {
  No: number;
  Timestamp: string;
  'Tipe Aksi': string;
  'Label Aksi': string;
  'Nomor Dokumen': string;
  'Judul Dokumen': string;
  'Unit Dokumen': string;
  'Nama Pengguna': string;
  'Peran / Jabatan': string;
  'Unit Pengguna': string;
  'Status Sebelumnya': string;
  'Status Baru': string;
  'Rincian Aktivitas': string;
}

function formatFilenameTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const p = getWibParts(date);
  return `${p.year}${pad(p.month)}${pad(p.day)}_${pad(p.hour)}${pad(p.minute)}_WIB`;
}

/**
 * Pure builder for Document Management Excel Workbook (.xlsx)
 * Includes Sheet 1: Daftar Dokumen Terkendali, Sheet 2: Ringkasan Kepatuhan per Unit.
 */
export function buildDocumentsExcelWorkbook(
  documents: HospitalDocument[],
  scopeLabel = 'Seluruh Unit',
  referenceDate: Date = new Date()
): XLSX.WorkBook {
  const docRows: DocumentExportRow[] = documents.map((doc, idx) => {
    const health = analyzeDocumentHealth(doc, referenceDate);
    const downloadCount = doc.accessLogs.filter((l) => l.action === 'download').length;
    return {
      No: idx + 1,
      'Nomor Dokumen': doc.docNumber,
      'Judul Dokumen': doc.title,
      Kategori: doc.category,
      Unit: doc.unit,
      Versi: doc.version,
      'Tipe Input': doc.inputType === 'baru' ? 'Dokumen Baru' : 'Migrasi',
      'Tahap Siklus Hidup': getStageLabel(doc.stage),
      'Status Kesehatan': health.statusLabel,
      'Tanggal Efektif': formatDateID(doc.effectiveDate),
      'Tanggal Berakhir': formatDateID(doc.expiryDate),
      'Review Terakhir': formatDateID(doc.lastReviewedAt),
      'Pembuat / PIC': doc.createdBy,
      'TTD Manual KANIT': formatManualSignatureCell(doc.manualSignatures?.kanit),
      'TTD Manual KADEPT/KADIV': formatManualSignatureCell(doc.manualSignatures?.kadeptKadiv),
      'TTD Manual DIREKTUR': formatManualSignatureCell(doc.manualSignatures?.direktur),
      'Berkas Word (.docx)': doc.finalWordFileName || doc.wordFileName || '-',
      'Berkas PDF (.pdf)': doc.signedPdfFileName || doc.pdfFileName || doc.fileName || '-',
      'Distribusi Control Copy': doc.distributed ? 'Terdistribusi' : 'Belum',
      'Jenis Salinan (CC / UNCC)':
        doc.copyStampType === 'uncc' ? 'UNCC' : doc.ccCompleted ? 'CC' : 'Belum',
      'Status Sosialisasi (Portal UMAN)': doc.socialized ? 'Sudah Sosialisasi' : 'Belum',
      'Unit CC': doc.ccUnits.length > 0 ? doc.ccUnits.join(', ') : '-',
      'Total Pengunjung': doc.visitorsCount,
      'Total Unduhan': downloadCount,
    };
  });

  // Summary by Unit sheet
  const unitMap = new Map<
    string,
    {
      unit: string;
      total: number;
      berlaku: number;
      mendekatiExpired: number;
      expiredOrReview: number;
      dalamProses: number;
      obsolete: number;
    }
  >();

  documents.forEach((doc) => {
    const health = analyzeDocumentHealth(doc, referenceDate).status;
    const current = unitMap.get(doc.unit) ?? {
      unit: doc.unit,
      total: 0,
      berlaku: 0,
      mendekatiExpired: 0,
      expiredOrReview: 0,
      dalamProses: 0,
      obsolete: 0,
    };
    current.total += 1;
    if (health === 'berlaku') current.berlaku += 1;
    else if (health === 'mendekati_expired') current.mendekatiExpired += 1;
    else if (health === 'expired' || health === 'perlu_review') current.expiredOrReview += 1;
    else if (health === 'dalam_proses') current.dalamProses += 1;
    else if (health === 'obsolete') current.obsolete += 1;
    unitMap.set(doc.unit, current);
  });

  const summaryRows = Array.from(unitMap.values()).map((u) => ({
    Unit: u.unit,
    'Total Dokumen': u.total,
    'Berlaku (Aktif)': u.berlaku,
    'Mendekati Expired': u.mendekatiExpired,
    'Wajib Review / Expired': u.expiredOrReview,
    'Dalam Proses': u.dalamProses,
    'Arsip / Obsolete': u.obsolete,
    'Rasio Kepatuhan Aktif (%)':
      u.total > 0 ? Math.round(((u.berlaku + u.mendekatiExpired) / u.total) * 100) : 0,
  }));

  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: `Daftar Dokumen Terkendali MHKN (${scopeLabel})`,
    Subject: 'Laporan Manajemen Dokumen Quality & Risk',
    Author: 'QR Portal — Mayapada Hospital Kuningan (MHKN)',
    CreatedDate: referenceDate,
  };

  const docSheet = XLSX.utils.json_to_sheet(docRows);
  docSheet['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 44 },
    { wch: 13 },
    { wch: 15 },
    { wch: 8 },
    { wch: 14 },
    { wch: 22 },
    { wch: 20 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 24 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 18 },
    { wch: 20 },
    { wch: 22 },
    { wch: 26 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(workbook, docSheet, 'Daftar Dokumen');

  const summarySheet = XLSX.utils.json_to_sheet(
    summaryRows.length > 0
      ? summaryRows
      : [{ Info: `Tidak ada dokumen pada cakupan ${scopeLabel}` }]
  );
  summarySheet['!cols'] = [
    { wch: 18 },
    { wch: 15 },
    { wch: 16 },
    { wch: 20 },
    { wch: 22 },
    { wch: 15 },
    { wch: 18 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Ringkasan Unit');

  return workbook;
}

export function exportDocumentsToExcel(
  documents: HospitalDocument[],
  scopeLabel = 'Seluruh Unit'
): string {
  const wb = buildDocumentsExcelWorkbook(documents, scopeLabel);
  const safeScope = scopeLabel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Semua';
  const fileName = `MHKN_Dokumen_Terkendali_${safeScope}_${formatFilenameTimestamp()}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

/**
 * Pure builder for Document Audit Log Excel Workbook (.xlsx)
 */
export function buildAuditLogsExcelWorkbook(
  logs: DocumentAuditEntry[],
  referenceDate: Date = new Date()
): XLSX.WorkBook {
  const auditRows: AuditLogExportRow[] = logs.map((entry, idx) => ({
    No: idx + 1,
    Timestamp: formatWibDateTime(entry.timestamp),
    'Tipe Aksi': entry.action,
    'Label Aksi': entry.actionLabel,
    'Nomor Dokumen': entry.docNumber,
    'Judul Dokumen': entry.docTitle,
    'Unit Dokumen': entry.docUnit,
    'Nama Pengguna': entry.actorName,
    'Peran / Jabatan': entry.actorRole,
    'Unit Pengguna': entry.actorUnit,
    'Status Sebelumnya': entry.previousStatus || '-',
    'Status Baru': entry.newStatus || '-',
    'Rincian Aktivitas': entry.details,
  }));

  // Summary by Action Type
  const actionCounts = new Map<string, number>();
  logs.forEach((entry) => {
    actionCounts.set(entry.actionLabel, (actionCounts.get(entry.actionLabel) ?? 0) + 1);
  });
  const actionSummary = Array.from(actionCounts.entries()).map(([aksi, total]) => ({
    'Jenis Aktivitas': aksi,
    'Jumlah Event': total,
    'Proporsi (%)': logs.length > 0 ? Math.round((total / logs.length) * 100) : 0,
  }));

  const workbook = XLSX.utils.book_new();
  workbook.Props = {
    Title: 'Document Audit Trail — Mayapada Hospital Kuningan (MHKN)',
    Subject: 'Jejak Audit Kepatuhan Dokumen Rumah Sakit',
    Author: 'QR Portal — Mayapada Hospital Kuningan (MHKN)',
    CreatedDate: referenceDate,
  };

  const logSheet = XLSX.utils.json_to_sheet(
    auditRows.length > 0 ? auditRows : [{ Info: 'Belum ada entri log audit untuk filter ini.' }]
  );
  logSheet['!cols'] = [
    { wch: 5 },
    { wch: 19 },
    { wch: 15 },
    { wch: 24 },
    { wch: 28 },
    { wch: 42 },
    { wch: 15 },
    { wch: 24 },
    { wch: 22 },
    { wch: 15 },
    { wch: 20 },
    { wch: 20 },
    { wch: 56 },
  ];
  XLSX.utils.book_append_sheet(workbook, logSheet, 'Document Audit Log');

  const summarySheet = XLSX.utils.json_to_sheet(
    actionSummary.length > 0 ? actionSummary : [{ Info: 'Tidak ada ringkasan aktivitas.' }]
  );
  summarySheet['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 15 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Ringkasan Aksi');

  return workbook;
}

export function exportAuditLogsToExcel(logs: DocumentAuditEntry[]): string {
  const wb = buildAuditLogsExcelWorkbook(logs);
  const fileName = `MHKN_Document_Audit_Log_${formatFilenameTimestamp()}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

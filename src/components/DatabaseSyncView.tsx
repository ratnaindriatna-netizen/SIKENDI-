import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Check,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FolderSync,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  Table2,
  Wifi,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useAppStore } from '../context/AppStore';
import { GAS_CODE_GS, GAS_INDEX_HTML } from '../data/gasTemplates';
import { formatWibDateTime } from '../utils/wibTime';
import { AdminDatabaseSettingsModal } from './AdminDatabaseSettingsModal';
import { MasterDataLegacyPdfManager } from './MasterDataLegacyPdfManager';
import { PageHeroBanner } from './PageHeroBanner';
import { HorizontalScrollContainer } from './HorizontalScrollContainer';

type SyncTab = 'live' | 'schema' | 'code_gs' | 'index_html';

interface SheetSchemaSpec {
  sheetName: string;
  primaryKey: string;
  relations: string;
  purpose: string;
  columns: Array<{ name: string; type: string; desc: string }>;
}

const DATABASE_SCHEMA_SPECS: SheetSchemaSpec[] = [
  {
    sheetName: 'Users_Roles_Units',
    primaryKey: 'id (string unik)',
    relations: 'Direferensikan oleh Master_Dokumen_Regulasi (createdBy), Proses_Persetujuan, Audit_Trail',
    purpose: 'Master akun pengguna, 5 peran terpisah (admin_qr, kanit, kadep, kadiv, direktur), jabatan, dan unit kelolaan.',
    columns: [
      { name: 'id', type: 'STRING (PK)', desc: 'ID unik akun (usr-...)' },
      { name: 'name', type: 'STRING', desc: 'Nama lengkap & gelar petugas' },
      { name: 'email', type: 'STRING (UNIQUE)', desc: 'Email resmi MHKN (tanpa password disimpan di Sheet)' },
      { name: 'role', type: 'ENUM', desc: 'admin_qr | kanit | kadep | kadiv | direktur' },
      { name: 'positionLevel', type: 'ENUM', desc: 'ADMIN_QR | KANIT | KADEPT | KADIV | DIREKTUR | STAF' },
      { name: 'unit / managedUnits', type: 'STRING / CSV', desc: 'Unit induk & daftar unit wewenang Kadep / Kadiv' },
      { name: 'active / createdAt / updatedAt', type: 'BOOLEAN / DATETIME', desc: 'Status aktif & jejak waktu' },
    ],
  },
  {
    sheetName: 'Master_Dokumen_Regulasi',
    primaryKey: 'id (string unik) + docNumber',
    relations: 'Parent untuk Proses_Persetujuan_TTD_Manual, Hasil_Review_QR, Metadata_Berkas_Word_PDF, dan Data_ControlCopy_Portal_UMAN (FK: linkedUmandId)',
    purpose: 'Tabel induk seluruh regulasi rumah sakit (SPO, SK, Kebijakan, Pedoman, Panduan, Program Kerja, Laporan Evaluasi).',
    columns: [
      { name: 'id / docNumber / sequenceNumber', type: 'STRING (PK) / INT', desc: 'ID dokumen & nomor resmi MHKN' },
      { name: 'title / category / unit / version', type: 'STRING', desc: 'Judul, jenis regulasi, unit pemilik, versi (v1.0)' },
      { name: 'effectiveDate / expiryDate / lastReviewedAt', type: 'DATE (YYYY-MM-DD)', desc: 'Masa berlaku & evaluasi berkala' },
      { name: 'stage / workflowSubStatus', type: 'ENUM', desc: 'draft → kadep_review → kadiv_review → qr_review → ready_to_print → pending_verification → evaluation | archived' },
      { name: 'copyStampType / ccUnits / ccCompleted', type: 'ENUM / CSV / BOOL', desc: 'Jenis salinan Controlled Copy (CC), unit penerima, status selesai' },
      { name: 'ccAppliedAt / ccAppliedBy', type: 'DATETIME / STRING', desc: 'Tanggal & PIC pemasangan CC resmi' },
      { name: 'socialized / linkedUmandId / releasedAt / releasedBy', type: 'BOOL / FK / DATETIME', desc: 'Relasi UMAN & pengesahan rilis' },
    ],
  },
  {
    sheetName: 'Proses_Persetujuan_TTD_Manual',
    primaryKey: 'docId (FK → Master_Dokumen_Regulasi.id)',
    relations: '1:1 terhadap Master_Dokumen_Regulasi (docId)',
    purpose: 'Melacak proses persetujuan berjenjang (Kanit → Kadep → Kadiv → QR) serta verifikasi 3 tanda tangan manual (KANIT, KADEPT/KADIV, DIREKTUR) tanpa TTD elektronik.',
    columns: [
      { name: 'docId / docNumber / unit', type: 'STRING (PK/FK)', desc: 'Kunci dokumen induk & unit pemilik' },
      { name: 'approverWorkflowApproved / By / At', type: 'BOOL / STRING / DATETIME', desc: 'Persetujuan berjenjang Kadep & Kadiv' },
      { name: 'kanitSignerName / kanitStatus / kanitVerifiedAt', type: 'STRING / ENUM / DATETIME', desc: 'TTD Manual 1: Kepala Unit (KANIT)' },
      { name: 'kadeptSignerName / kadeptStatus / kadeptVerifiedAt', type: 'STRING / ENUM / DATETIME', desc: 'TTD Manual 2: KADEPT / KADIV' },
      { name: 'direkturSignerName / direkturStatus / direkturVerifiedAt', type: 'STRING / ENUM / DATETIME', desc: 'TTD Manual 3: Direktur RS' },
    ],
  },
  {
    sheetName: 'Hasil_Review_QR',
    primaryKey: 'docId (FK → Master_Dokumen_Regulasi.id)',
    relations: '1:1 terhadap Master_Dokumen_Regulasi (docId)',
    purpose: 'Menyimpan keputusan review Departemen QR, catatan koreksi/revisi, serta riwayat pengembalian 1 tingkat ke bawah.',
    columns: [
      { name: 'docId / docNumber / unit / version', type: 'STRING (PK/FK)', desc: 'Identitas dokumen & versi review' },
      { name: 'qrReviewedBy / qrReviewedAt / qrReviewNote', type: 'STRING / DATETIME / TEXT', desc: 'PIC Admin QR, waktu, & catatan review' },
      { name: 'returnedBy / feedbackReviewer / feedbackDate / feedbackNote', type: 'ENUM / STRING / TEXT', desc: 'Sumber revisi (kadep | kadiv | qr) & arahan perbaikan' },
    ],
  },
  {
    sheetName: 'Metadata_Berkas_Word_PDF',
    primaryKey: 'docId (FK → Master_Dokumen_Regulasi.id)',
    relations: '1:1 terhadap Master_Dokumen_Regulasi (docId) + tautan Google Drive Folder',
    purpose: 'Menyimpan seluruh nama berkas pasangan Word (.docx) & PDF (.pdf) termasuk scan bertanda tangan, versi Sebelum CC, dan versi Sesudah CC.',
    columns: [
      { name: 'docId / docNumber / version / unit', type: 'STRING (PK/FK)', desc: 'Kunci dokumen & versi aktif' },
      { name: 'wordFileName / pdfFileName', type: 'STRING', desc: 'Berkas draft awal Word & PDF' },
      { name: 'finalWordFileName / signedPdfFileName', type: 'STRING', desc: 'Word final & scan PDF 3 TTD manual' },
      { name: 'preCcWordFileName / preCcPdfFileName', type: 'STRING', desc: 'Arsip versi Sebelum CC (traceability)' },
      { name: 'postCcWordFileName / postCcPdfFileName / ccAssetFileName', type: 'STRING', desc: 'Hasil Word editable ber-CC, PDF ber-CC, & aset CC' },
      { name: 'revisionCount / driveFolderUrl', type: 'INT / URL', desc: 'Jumlah revisi berkas & folder Google Drive' },
    ],
  },
  {
    sheetName: 'Data_ControlCopy_Portal_UMAN',
    primaryKey: 'id (string unik umd-...)',
    relations: 'N:1 terhadap Master_Dokumen_Regulasi (FK: relatedDocId)',
    purpose: 'Menyimpan bukti sosialisasi Portal UMAN (Undangan, Materi, Absensi, Notulen, Foto Opsional) baik via Input UMAN maupun Upload UMAN.',
    columns: [
      { name: 'id / relatedDocId / relatedDocNumber', type: 'STRING (PK) / FK', desc: 'ID unik UMAN & relasi otomatis dokumen' },
      { name: 'relatedDocTitle / Category / Version / ccStatusSnapshot', type: 'STRING', desc: 'Snapshot metadata dokumen & status CC saat input' },
      { name: 'eventTitle / unit / eventDate / location / participantCount', type: 'STRING / DATE / INT', desc: 'Detail pelaksanaan sosialisasi' },
      { name: 'inputMode', type: 'ENUM', desc: 'input (Input UMAN Baru) | upload (Upload UMAN)' },
      { name: 'undanganFile / materiFile / absensiFile / notulenSummary', type: 'STRING / TEXT', desc: '4 elemen wajib UMAN' },
      { name: 'dokumentasiFile', type: 'STRING (OPSIONAL)', desc: 'Dokumentasi foto (boleh kosong)' },
      { name: 'submittedBy / createdAt / cancelledAt', type: 'STRING / DATETIME', desc: 'PIC penginput & status pembatalan jika ada' },
    ],
  },
  {
    sheetName: 'Riwayat_Revisi_Audit_Trail',
    primaryKey: 'id (string unik aud-...)',
    relations: 'N:1 terhadap Master_Dokumen_Regulasi (docId) & Users_Roles_Units (actorId)',
    purpose: 'Log audit terpusat yang merekam lihat, unduh, edit, persetujuan, review QR, pemasangan CC, UMAN, hingga rilis resmi.',
    columns: [
      { name: 'id / docId / docNumber / docTitle / docUnit', type: 'STRING (PK) / FK', desc: 'ID audit & dokumen terdampak' },
      { name: 'action / actionLabel', type: 'ENUM / STRING', desc: 'Jenis aksi (view, preview, download, create, edit, review, approval, release, status_change)' },
      { name: 'actorId / actorName / actorRole / actorUnit', type: 'STRING', desc: 'Identitas pelaksana aksi' },
      { name: 'timestamp / previousStatus / newStatus / details', type: 'DATETIME / TEXT', desc: 'Waktu, perubahan status, dan rincian audit' },
    ],
  },
];

export const DatabaseSyncView: React.FC = () => {
  const {
    currentUser,
    users,
    documents,
    umands,
    accreditation,
    trainings,
    auditLogs,
    reminders,
    syncConfig,
    syncLogs,
    updateSyncConfig,
    saveSyncConfig,
    syncWithGoogleAppsScript,
    retryFailedSync,
    addToast,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState<SyncTab>('live');
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [webAppUrlInput, setWebAppUrlInput] = useState(syncConfig.webAppUrl);
  const [driveFolderIdInput, setDriveFolderIdInput] = useState(syncConfig.driveFolderId ?? '');
  const [spreadsheetIdInput, setSpreadsheetIdInput] = useState(syncConfig.spreadsheetId ?? '');
  const [autoSync, setAutoSync] = useState(syncConfig.autoSyncOnChange);
  const [savingConfig, setSavingConfig] = useState(false);
  const [busyAction, setBusyAction] = useState<'test' | 'push' | 'pull' | 'retry' | null>(null);
  const [showStatusPanel, setShowStatusPanel] = useState(true);
  const [logFilterMode, setLogFilterMode] = useState<'all' | 'errors'>('all');
  const [copiedTarget, setCopiedTarget] = useState<'code_gs' | 'index_html' | 'all' | null>(null);

  useEffect(() => {
    setWebAppUrlInput(syncConfig.webAppUrl || '');
    setDriveFolderIdInput(syncConfig.driveFolderId || '');
    setSpreadsheetIdInput(syncConfig.spreadsheetId || '');
    setAutoSync(Boolean(syncConfig.autoSyncOnChange));
  }, [
    syncConfig.webAppUrl,
    syncConfig.driveFolderId,
    syncConfig.spreadsheetId,
    syncConfig.autoSyncOnChange,
  ]);

  const failedLogs = useMemo(
    () => syncLogs.filter((l) => l.status === 'error' && !l.retriedSuccess),
    [syncLogs]
  );

  const displayedLogs = useMemo(
    () => (logFilterMode === 'errors' ? syncLogs.filter((l) => l.status === 'error') : syncLogs),
    [syncLogs, logFilterMode]
  );

  const datasetCards = useMemo(
    () => [
      {
        sheet: 'Users_Roles_Units',
        label: 'Pengguna, Peran & Unit',
        count: users.length,
        detail: 'Admin QR, Kanit, Kadep, Kadiv (+ Unit Kelolaan), & Direktur (Read-Only)',
      },
      {
        sheet: 'Master_Dokumen_Regulasi',
        label: 'Master Dokumen Regulasi',
        count: documents.length,
        detail: 'SPO, SK, Kebijakan, Pedoman, Panduan, Program Kerja, Laporan Evaluasi',
      },
      {
        sheet: 'Proses_Persetujuan_TTD_Manual',
        label: 'Status 3 TTD Manual',
        count: documents.length * 3,
        detail: 'KANIT, KADEPT/KADIV, dan DIREKTUR (Verifikasi Scan PDF)',
      },
      {
        sheet: 'Hasil_Review_QR',
        label: 'Hasil Review QR & Revisi',
        count: documents.reduce(
          (sum, d) => sum + (d.reviewFeedback || d.qrReviewedAt ? 1 : 0),
          0
        ),
        detail: 'Catatan revisi, persetujuan QR, & pengembalian otomatis ke unit',
      },
      {
        sheet: 'Metadata_Berkas_Word_PDF',
        label: 'Metadata Berkas Word & PDF',
        count: documents.reduce(
          (sum, d) => sum + Math.max(1, d.fileRevisions?.length ?? 0),
          0
        ),
        detail: 'Pasangan wajib .docx + .pdf termasuk scan bertanda tangan final',
      },
      {
        sheet: 'Data_ControlCopy_Portal_UMAN',
        label: 'Control Copy, Akreditasi & Portal UMAN',
        count: umands.length + accreditation.length + trainings.length,
        detail: `${umands.length} Portal UMAN · ${accreditation.length} STARKES · ${trainings.length} Training`,
      },
      {
        sheet: 'Riwayat_Revisi_Audit_Trail',
        label: 'Riwayat Revisi & Audit Log',
        count: auditLogs.length + reminders.length,
        detail: `${auditLogs.length} jejak audit · ${reminders.length} pengingat email`,
      },
    ],
    [users, documents, umands, accreditation, trainings, auditLogs, reminders]
  );

  if (currentUser?.role !== 'admin_qr') {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50/90 p-6 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-bold text-red-900">Akses Khusus Admin QR</h2>
          <p className="mt-1 text-xs text-red-700">
            Menu Sinkronisasi Database (Google Apps Script &amp; Google Sheets) hanya dapat diakses
            oleh Admin Departemen Quality &amp; Risk.
          </p>
        </div>
      </div>
    );
  }

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = webAppUrlInput.trim();
    if (trimmed && !trimmed.startsWith('https://script.google.com/')) {
      addToast({
        type: 'warning',
        title: 'Format URL Tidak Valid',
        description:
          'URL Web App Google Apps Script wajib diawali https://script.google.com/macros/s/.../exec',
      });
      return;
    }
    setSavingConfig(true);
    try {
      await saveSyncConfig({
        webAppUrl: trimmed,
        driveFolderId: driveFolderIdInput.trim(),
        spreadsheetId: spreadsheetIdInput.trim(),
        autoSyncOnChange: autoSync,
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunAction = async (action: 'test' | 'push' | 'pull' | 'retry', logId?: string) => {
    setBusyAction(action);
    try {
      const trimmed = webAppUrlInput.trim();
      const trimmedDrive = driveFolderIdInput.trim();
      const trimmedSheet = spreadsheetIdInput.trim();
      if (
        trimmed !== (syncConfig.webAppUrl || '') ||
        trimmedDrive !== (syncConfig.driveFolderId || '') ||
        trimmedSheet !== (syncConfig.spreadsheetId || '')
      ) {
        const saved = await saveSyncConfig({
          webAppUrl: trimmed,
          driveFolderId: trimmedDrive,
          spreadsheetId: trimmedSheet,
          autoSyncOnChange: autoSync,
        });
        if (!saved.ok) return;
      }
      if (action === 'retry') {
        await retryFailedSync(logId);
      } else {
        await syncWithGoogleAppsScript(action);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyCode = async (target: 'code_gs' | 'index_html' | 'all') => {
    const content =
      target === 'code_gs'
        ? GAS_CODE_GS
        : target === 'index_html'
        ? GAS_INDEX_HTML
        : [
            '// ============================================================================',
            '// BAGIAN 1: Code.gs — SIKENDI – Sistem Kendali Dokumen',
            '// ============================================================================',
            GAS_CODE_GS,
            '',
            '<!-- ========================================================================== -->',
            '<!-- BAGIAN 2: Index.html — SIKENDI – Sistem Kendali Dokumen                      -->',
            '<!-- ========================================================================== -->',
            GAS_INDEX_HTML,
          ].join('\n');
    try {
      await navigator.clipboard.writeText(content);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 2000);
      addToast({
        type: 'success',
        title:
          target === 'all'
            ? 'Semua Kode Apps Script Disalin'
            : `${target === 'code_gs' ? 'Code.gs' : 'Index.html'} Disalin`,
        description: 'Kode lengkap siap ditempel ke proyek Google Apps Script Anda.',
      });
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Menyalin Otomatis',
        description: 'Gunakan tombol Unduh berkas untuk menyimpan kode secara lokal.',
      });
    }
  };

  const handleDownloadTextFile = (fileName: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = fileName;
    window.document.body.appendChild(a);
    a.click();
    window.document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast({
      type: 'success',
      title: `${fileName} Diunduh`,
      description: 'Berkas siap diunggah atau ditempel ke editor Google Apps Script.',
    });
  };

  const handleExportSnapshotJson = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      system: 'SIKENDI – Sistem Kendali Dokumen',
      hospital: 'Mayapada Hospital Kuningan (MHKN)',
      datasets: {
        users: users.map(
          ({ password: _pw, passwordHash: _ph, passwordSalt: _ps, ...safeUser }) => safeUser
        ),
        documents: documents.map(
          ({
            uploadedPdfBase64: _u,
            pdfFileBase64: _p,
            wordFileBase64: _w,
            finalWordBase64: _fw,
            signedPdfBase64: _s,
            ...meta
          }) => meta
        ),
        umands,
        accreditation,
        trainings,
        auditLogs,
        reminders,
      },
    };
    const stamp = new Date().toISOString().slice(0, 10);
    handleDownloadTextFile(
      `SIKENDI_MHKN_Snapshot_${stamp}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json;charset=utf-8'
    );
  };

  return (
    <div data-sikendi-corporate="true" className="space-y-6">
      <PageHeroBanner
        eyebrow="SIKENDI – Sistem Kendali Dokumen · Integrasi Google Apps Script & Google Sheets"
        icon={<Database className="w-3.5 h-3.5 text-emerald-200" />}
        title="Sinkronisasi Database — SIKENDI – Sistem Kendali Dokumen"
        subtitle="Sinkronkan 7 tabel utama (Pengguna, Master Regulasi, Proses Persetujuan & TTD Manual, Hasil Review QR, Metadata Word/PDF & Drive, Control Copy & Portal UMAN, serta Audit Trail) ke Google Sheets dan Google Drive tanpa duplikasi data."
        pills={[
          { label: 'Tabel Sinkron', value: '7 Sheet' },
          {
            label: 'Status Terakhir',
            value:
              syncConfig.lastSyncStatus === 'success'
                ? 'Tersinkron'
                : syncConfig.lastSyncStatus === 'error'
                ? 'Perlu Cek'
                : 'Belum Sinkron',
          },
          { label: 'Log Sinkronisasi', value: `${syncLogs.length} riwayat` },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {currentUser?.role === 'admin_qr' && (
              <button
                type="button"
                onClick={() => setAdminModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#00A63E] hover:bg-[#008E34] border border-emerald-300/40 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-md transition-all whitespace-nowrap shrink-0"
              >
                <Settings className="w-4 h-4" />
                <span>Pengaturan Admin &amp; Excel Master</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyCode('all')}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/30 px-3.5 py-2 text-xs font-semibold text-white transition-all whitespace-nowrap shrink-0"
            >
              {copiedTarget === 'all' ? (
                <Check className="w-3.5 h-3.5 text-emerald-200" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedTarget === 'all' ? 'Semua Kode Tersalin' : 'Salin Semua Kode'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportSnapshotJson}
              className="inline-flex items-center gap-2 rounded-full bg-white/95 hover:bg-white px-4 py-2 text-xs sm:text-sm font-bold text-[#0065A4] shadow-md transition-all whitespace-nowrap shrink-0"
            >
              <FileJson className="w-4 h-4 text-[#00A63E]" />
              <span>Ekspor Snapshot JSON</span>
            </button>
          </div>
        }
      />
      <AdminDatabaseSettingsModal open={adminModalOpen} onClose={() => setAdminModalOpen(false)} />

      {/* Apple iOS Segmented Sub-Tabs */}
      <HorizontalScrollContainer
        controlsVariant="inline"
        ariaLabel="Sub-menu Sinkronisasi Database"
        scrollerClassName="no-scrollbar"
        contentClassName="ios-segmented inline-flex items-center gap-1 p-1.5"
      >
        <div role="tablist" aria-label="Sub-menu Sinkronisasi Database" className="inline-flex items-center gap-1">
          {(
            [
              { id: 'live' as const, label: 'Status & Sinkronisasi Langsung', icon: RefreshCw },
              { id: 'schema' as const, label: 'Skema Database (7 Sheet)', icon: Table2 },
              { id: 'code_gs' as const, label: 'Kode Backend (Code.gs)', icon: Code2 },
              { id: 'index_html' as const, label: 'Panduan Vercel & Index.html', icon: FileCode2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#0065A4] shadow-[0_4px_14px_rgba(0,101,164,0.16)]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/55'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#0065A4]' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </HorizontalScrollContainer>

      {/* TAB 1: LIVE SYNC CONSOLE */}
      {activeTab === 'live' && (
        <motion.div
          key="sync-live"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="space-y-6"
        >
          {/* Endpoint Config & Action Controls */}
          <form onSubmit={handleSaveConfig} className="glass-panel p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-[14px] bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white flex items-center justify-center shadow-sm shrink-0">
                  <Link2 className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Koneksi Endpoint Google Apps Script (Web App)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Seluruh permintaan diteruskan aman melalui proxy server <code className="font-mono">/api/gas-sync</code> dengan validasi domain resmi Google.
                  </p>
                </div>
              </div>

              {syncConfig.lastSyncedAt && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white/80 px-3 py-1 text-xs font-medium text-slate-700">
                  {syncConfig.lastSyncStatus === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00A63E]" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-600" />
                  )}
                  <span className="font-mono tabular-nums">{syncConfig.lastSyncedAt}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              <div className="lg:col-span-12">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="gas-url" className="block text-xs font-semibold text-slate-700">
                    URL Web App Deployment Google Apps Script
                  </label>
                  {syncConfig.webAppUrl ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      <span>URL Aktif Tersimpan Permanen di Server</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                      <span>Belum Ada URL Tersimpan</span>
                    </span>
                  )}
                </div>
                <input
                  id="gas-url"
                  type="url"
                  value={webAppUrlInput}
                  onChange={(e) => setWebAppUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="mt-1.5 w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:outline-none focus:ring-2 focus:ring-[#0065A4]/20"
                />
              </div>

              <div className="lg:col-span-5">
                <label htmlFor="gas-drive-folder" className="block text-xs font-semibold text-slate-700">
                  Google Drive Folder ID Arsip Berkas <span className="font-normal text-slate-400">(Opsional)</span>
                </label>
                <input
                  id="gas-drive-folder"
                  type="text"
                  value={driveFolderIdInput}
                  onChange={(e) => setDriveFolderIdInput(e.target.value)}
                  placeholder="Kosongkan agar folder Arsip_Dokumen_SIKENDI_MHKN dibuat otomatis"
                  className="mt-1.5 w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:outline-none"
                />
              </div>

              <div className="lg:col-span-4">
                <label htmlFor="gas-spreadsheet-id" className="block text-xs font-semibold text-slate-700">
                  Google Spreadsheet ID <span className="font-normal text-slate-400">(Opsional)</span>
                </label>
                <input
                  id="gas-spreadsheet-id"
                  type="text"
                  value={spreadsheetIdInput}
                  onChange={(e) => setSpreadsheetIdInput(e.target.value)}
                  placeholder="Kosongkan agar DB_SIKENDI dibuat otomatis"
                  className="mt-1.5 w-full rounded-2xl border border-slate-200/90 bg-white/90 px-3.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:outline-none"
                />
              </div>

              <div className="lg:col-span-3 flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-2 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-50 transition-colors shadow-sm"
                >
                  {savingConfig ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Simpan</span>
                </button>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => {
                      setAutoSync(e.target.checked);
                      updateSyncConfig({ autoSyncOnChange: e.target.checked });
                    }}
                    className="rounded accent-[#0065A4]"
                  />
                  <span>Siap sinkron</span>
                </label>
              </div>
            </div>

            {((syncConfig.spreadsheetUrl || syncConfig.lastSpreadsheetUrl) ||
              (syncConfig.driveFolderUrl || syncConfig.lastDriveFolderUrl)) && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {(syncConfig.spreadsheetUrl || syncConfig.lastSpreadsheetUrl) && (
                  <a
                    href={syncConfig.spreadsheetUrl || syncConfig.lastSpreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>Buka Google Sheets SIKENDI</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {(syncConfig.driveFolderUrl || syncConfig.lastDriveFolderUrl) && (
                  <a
                    href={syncConfig.driveFolderUrl || syncConfig.lastDriveFolderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-3 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4]/15"
                  >
                    <FolderSync className="w-3.5 h-3.5" />
                    <span>Buka Folder Arsip Google Drive</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            {syncConfig.lastSyncMessage && (
              <div
                className={`rounded-2xl border px-4 py-2.5 text-xs flex items-center gap-2 ${
                  syncConfig.lastSyncStatus === 'error'
                    ? 'border-rose-200 bg-rose-50/80 text-rose-800'
                    : 'border-emerald-200 bg-emerald-50/80 text-emerald-800'
                }`}
              >
                {syncConfig.lastSyncStatus === 'error' ? (
                  <XCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{syncConfig.lastSyncMessage}</span>
              </div>
            )}

            {/* 5 MANDATORY SYNC CONTROL BUTTONS + PULL */}
            <div className="pt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleRunAction('test')}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0065A4] hover:text-[#0065A4] disabled:opacity-50 transition-all"
              >
                {busyAction === 'test' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wifi className="w-3.5 h-3.5 text-[#0065A4]" />
                )}
                <span>Tes Koneksi</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleRunAction('push')}
                className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white hover:opacity-95 shadow-md shadow-[#0065A4]/20 disabled:opacity-50 transition-all"
              >
                {busyAction === 'push' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span>Sinkronkan Data</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowStatusPanel((v) => !v);
                  setLogFilterMode('all');
                }}
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-all ${
                  showStatusPanel
                    ? 'border-[#0065A4] bg-[#0065A4]/10 text-[#004E82]'
                    : 'border-slate-200 bg-white/90 text-slate-700 hover:border-[#0065A4]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Lihat Status Sinkronisasi</span>
              </button>

              <button
                type="button"
                onClick={() => setLogFilterMode((cur) => (cur === 'errors' ? 'all' : 'errors'))}
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-all ${
                  logFilterMode === 'errors'
                    ? 'border-rose-500 bg-rose-50 text-rose-800'
                    : 'border-rose-200 bg-white/90 text-rose-700 hover:bg-rose-50'
                }`}
              >
                <AlertOctagon className="w-3.5 h-3.5" />
                <span>Lihat Log Error ({syncLogs.filter((l) => l.status === 'error').length})</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null || failedLogs.length === 0}
                onClick={() => handleRunAction('retry')}
                className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50/90 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-45 disabled:cursor-not-allowed transition-all"
              >
                {busyAction === 'retry' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>Sinkron Ulang Data Gagal ({failedLogs.length})</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleRunAction('pull')}
                className="inline-flex items-center gap-2 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/10 px-4 py-2 text-xs font-semibold text-[#007D2E] hover:bg-[#00A63E]/18 disabled:opacity-50 transition-all"
              >
                {busyAction === 'pull' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="w-3.5 h-3.5" />
                )}
                <span>Pull Data Sheets</span>
              </button>
            </div>
          </form>

          {/* LIVE SYNC STATUS SUMMARY PANEL */}
          {showStatusPanel && (
            <section className="glass-panel p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Status Sinkronisasi &amp; Arsitektur Integrasi Vercel
                </h3>
                <span
                  className={`rounded-full border px-3 py-0.5 text-xs font-bold ${
                    syncConfig.lastSyncStatus === 'success'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : syncConfig.lastSyncStatus === 'error'
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  {syncConfig.lastSyncStatus === 'success'
                    ? 'Terhubung & Tersinkron'
                    : syncConfig.lastSyncStatus === 'error'
                    ? 'Terdapat Error Sinkronisasi'
                    : 'Siap Dihubungkan'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3">
                  <p className="text-slate-500">Jalur Server-Side Vercel</p>
                  <p className="mt-1 font-mono font-bold text-[#0065A4]">POST /api/gas-sync</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Secret &amp; CORS dikelola di server (bukan frontend)
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3">
                  <p className="text-slate-500">Database Utama &amp; Target Sheet</p>
                  <p className="mt-1 font-bold text-slate-900 truncate">{syncConfig.spreadsheetName}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Primary storage tetap utama; Sheets sebagai lapisan integrasi
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3">
                  <p className="text-slate-500">Folder Arsip Google Drive</p>
                  <p className="mt-1 font-bold text-slate-900 truncate">{syncConfig.driveFolderName}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Arsip Word &amp; PDF (Sebelum &amp; Sesudah CC)
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white/80 p-3">
                  <p className="text-slate-500">Sinkronisasi Terakhir / Antrean Gagal</p>
                  <p className="mt-1 font-mono font-bold text-slate-900">
                    {syncConfig.lastSyncedAt || 'Belum pernah'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {failedLogs.length} antrean gagal belum diulang
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* 7 Synchronized Sheet Tables Overview */}
          <section className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 px-1">
              Pemetaan 7 Tabel Google Sheets (Mode Upsert Anti-Duplikasi)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {datasetCards.map((card) => (
                <div key={card.sheet} className="glass-panel p-4 flex flex-col justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] font-semibold text-[#0065A4] truncate">
                      {card.sheet}
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900">{card.label}</p>
                    <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">{card.detail}</p>
                  </div>
                  <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Rekord Lokal</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {card.count}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Master Data Dokumen Lama: Upload PDF per Baris, Koreksi Tanggal Efektif (+3 Tahun) & Pengaturan Notifikasi */}
          <MasterDataLegacyPdfManager />

          {/* Sync Execution History / Error Log */}
          <section className="glass-panel overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/70 bg-white/60 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                {logFilterMode === 'errors'
                  ? `Log Error Sinkronisasi (${displayedLogs.length})`
                  : `Riwayat Aktivitas Sinkronisasi (${displayedLogs.length})`}
              </h3>
              <div className="inline-flex rounded-full bg-slate-100 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setLogFilterMode('all')}
                  className={`rounded-full px-3 py-1 ${
                    logFilterMode === 'all' ? 'bg-white text-[#0065A4] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Semua ({syncLogs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilterMode('errors')}
                  className={`rounded-full px-3 py-1 ${
                    logFilterMode === 'errors' ? 'bg-white text-rose-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Log Error ({syncLogs.filter((l) => l.status === 'error').length})
                </button>
              </div>
            </div>
            {displayedLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {logFilterMode === 'errors'
                  ? 'Tidak ada log error sinkronisasi yang tercatat.'
                  : 'Belum ada riwayat sinkronisasi. Klik Tes Koneksi atau Sinkronkan Data setelah memasang URL Web App Google Apps Script.'}
              </div>
            ) : (
              <HorizontalScrollContainer
                ariaLabel="Tabel riwayat sinkronisasi database"
                hintLabel="Geser tabel riwayat sinkronisasi"
              >
                <table className="w-full min-w-[720px] text-left border-collapse text-xs">
                  <thead className="bg-white/60 border-b border-slate-200/70 text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Waktu</th>
                      <th className="py-2.5 px-3 font-semibold">Arah</th>
                      <th className="py-2.5 px-3 font-semibold">Status &amp; Kode</th>
                      <th className="py-2.5 px-3 font-semibold">Pelaksana</th>
                      <th className="py-2.5 px-4 font-semibold">Ringkasan</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedLogs.map((entry) => (
                      <tr key={entry.id} className="hover:bg-white/60">
                        <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap text-slate-600">
                          {formatWibDateTime(entry.timestamp)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold uppercase text-slate-700">
                          {entry.direction}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ${
                              entry.status === 'success'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {entry.status === 'success' ? 'Berhasil' : `Gagal${entry.errorCode ? ` · ${entry.errorCode}` : ''}`}
                          </span>
                          {entry.retriedSuccess && (
                            <span className="ml-1.5 text-[10px] font-semibold text-emerald-700">
                              (Sudah diulang)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {entry.actorName}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{entry.summary}</td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {entry.status === 'error' && !entry.retriedSuccess && (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleRunAction('retry', entry.id)}
                              className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Ulangi</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </HorizontalScrollContainer>
            )}
          </section>
        </motion.div>
      )}

      {/* TAB 2: COMPLETE 7-SHEET DATABASE SCHEMA */}
      {activeTab === 'schema' && (
        <motion.div
          key="sync-schema"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="space-y-4"
        >
          <div className="glass-panel p-5 space-y-1.5">
            <h2 className="text-sm font-bold text-slate-900">
              Struktur Database Google Sheets (7 Sheet Relasional · Anti-Duplikasi Upsert)
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Database utama aplikasi tetap dipertahankan sebagai sumber utama; Google Sheets berperan sebagai lapisan
              integrasi &amp; pelaporan yang disinkronkan melalui <code className="font-mono">POST /api/gas-sync</code>{' '}
              dengan ID unik, validasi server-side, dan tanpa penyimpanan data sensitif pasien maupun password.
            </p>
          </div>

          <div className="space-y-4">
            {DATABASE_SCHEMA_SPECS.map((spec, index) => (
              <div key={spec.sheetName} className="glass-panel overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200/70 bg-white/70 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-mono font-bold text-[#0065A4]">
                      Sheet {index + 1} · {spec.sheetName}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">{spec.purpose}</p>
                  </div>
                  <div className="text-right text-[11px]">
                    <p className="font-mono font-bold text-emerald-800">PK: {spec.primaryKey}</p>
                    <p className="text-slate-500 max-w-md">{spec.relations}</p>
                  </div>
                </div>
                <HorizontalScrollContainer
                  ariaLabel={`Tabel skema ${spec.sheetName}`}
                  hintLabel="Geser tabel skema kolom"
                >
                  <table className="w-full min-w-[600px] text-left border-collapse text-xs">
                    <thead className="bg-slate-50/70 border-b border-slate-200/60 text-slate-500">
                      <tr>
                        <th className="py-2 px-4 font-semibold">Nama Kolom</th>
                        <th className="py-2 px-3 font-semibold">Tipe Data</th>
                        <th className="py-2 px-4 font-semibold">Fungsi &amp; Relasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {spec.columns.map((col) => (
                        <tr key={col.name} className="hover:bg-white/60">
                          <td className="py-2 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {col.name}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-[#0065A4] whitespace-nowrap">
                            {col.type}
                          </td>
                          <td className="py-2 px-4 text-slate-600">{col.desc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </HorizontalScrollContainer>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* TAB 2: CODE.GS */}
      {activeTab === 'code_gs' && (
        <motion.div
          key="sync-code-gs"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="glass-panel overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200/70 bg-white/70 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                google-apps-script/Code.gs — Backend Sinkronisasi Google Sheets &amp; Drive
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Mendukung 7 tabel dengan kunci upsert unik, LockService anti-konflik, validasi token SYNC_SECRET, dan folder arsip Google Drive.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyCode('all')}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
              >
                {copiedTarget === 'all' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedTarget === 'all' ? 'Semua Kode Tersalin' : 'Salin Semua Kode'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyCode('code_gs')}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors"
              >
                {copiedTarget === 'code_gs' ? (
                  <Check className="w-3.5 h-3.5 text-[#00A63E]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedTarget === 'code_gs' ? 'Tersalin' : 'Salin Code.gs'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleDownloadTextFile('Code.gs', GAS_CODE_GS, 'text/plain;charset=utf-8')
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 shadow-sm transition-all"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Code.gs</span>
              </button>
            </div>
          </div>

          <pre className="p-5 overflow-auto max-h-[62vh] bg-slate-950 text-sky-100 font-mono text-xs leading-relaxed">
            <code>{GAS_CODE_GS}</code>
          </pre>
        </motion.div>
      )}

      {/* TAB 3: INDEX.HTML & DEPLOYMENT GUIDE */}
      {activeTab === 'index_html' && (
        <motion.div
          key="sync-index-html"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="space-y-5"
        >
          {/* 7-Step Vercel + Google Apps Script Deployment Guide */}
          <div className="glass-panel p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Instruksi Deployment Lengkap — Google Sheets, Drive, Apps Script &amp; Vercel (7 Langkah)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Komunikasi dari website Vercel dilakukan lewat Serverless API Route{' '}
                <code className="font-mono">/api/gas-sync</code> (bukan <code className="font-mono">google.script.run</code>{' '}
                di browser) agar token rahasia tetap terlindungi di server dan kendala CORS tertangani otomatis.
              </p>
            </div>
            <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-700">
              <li className="rounded-2xl border border-white/90 bg-white/80 p-3.5 space-y-1">
                <span className="font-mono font-bold text-[#0065A4]">1. Buat Spreadsheet Database</span>
                <p>
                  Buat Google Sheets baru bernama{' '}
                  <code className="font-mono">DB_SIKENDI_Mayapada_Hospital_Kuningan</code> lalu salin{' '}
                  <strong>Spreadsheet ID</strong> dari URL-nya. (Atau biarkan kosong agar dibuat otomatis oleh skrip).
                </p>
              </li>
              <li className="rounded-2xl border border-white/90 bg-white/80 p-3.5 space-y-1">
                <span className="font-mono font-bold text-[#0065A4]">2. Konfigurasi Folder Drive</span>
                <p>
                  Buat folder Google Drive <code className="font-mono">Arsip_Dokumen_SIKENDI_MHKN</code> untuk arsip
                  Word, PDF, &amp; hasil scan TTD manual, lalu salin <strong>Folder ID</strong>-nya.
                </p>
              </li>
              <li className="rounded-2xl border border-white/90 bg-white/80 p-3.5 space-y-1">
                <span className="font-mono font-bold text-[#0065A4]">3. Pasang Kode Apps Script</span>
                <p>
                  Buka <strong>Ekstensi → Apps Script</strong>, tempel seluruh isi <strong>Code.gs</strong>, buat
                  berkas HTML bernama <strong>Index</strong>, lalu tempel isi <strong>Index.html</strong>.
                </p>
              </li>
              <li className="rounded-2xl border border-white/90 bg-white/80 p-3.5 space-y-1">
                <span className="font-mono font-bold text-[#0065A4]">4. Atur Permission &amp; Deploy</span>
                <p>
                  Klik <strong>Deploy → New deployment → Web app</strong>. Pilih <em>Execute as: Me</em> dan{' '}
                  <em>Who has access: Anyone</em>, berikan izin akses Sheets &amp; Drive, lalu salin URL{' '}
                  <code className="font-mono">/exec</code>.
                </p>
              </li>
              <li className="rounded-2xl border border-white/90 bg-white/80 p-3.5 space-y-1">
                <span className="font-mono font-bold text-[#0065A4]">5. Simpan Kredensial Aman</span>
                <p>
                  Di Apps Script → <strong>Project Settings → Script Properties</strong>, isi{' '}
                  <code className="font-mono">SYNC_SECRET</code>, <code className="font-mono">SPREADSHEET_ID</code>, dan{' '}
                  <code className="font-mono">DRIVE_FOLDER_ID</code>. Jangan pernah menaruh token di kode frontend.
                </p>
              </li>
              <li className="rounded-2xl border border-white/90 bg-white/80 p-3.5 space-y-1">
                <span className="font-mono font-bold text-[#0065A4]">6. Simpan URL di SIKENDI</span>
                <p>
                  Tempel URL <code className="font-mono">/exec</code> pada tab <strong>Status &amp; Sinkronisasi Langsung</strong>{' '}
                  lalu klik <strong>Simpan</strong> agar tersimpan permanen di server SIKENDI (atau tambahkan{' '}
                  <code className="font-mono">GAS_WEB_APP_URL</code> di Environment Variables).
                </p>
              </li>
              <li className="rounded-2xl border border-white/90 bg-white/80 p-3.5 space-y-1 md:col-span-2">
                <span className="font-mono font-bold text-[#00A63E]">7. Uji Sinkronisasi</span>
                <p>
                  Masuk sebagai <strong>Admin QR</strong>, buka tab <strong>Status &amp; Sinkronisasi Langsung</strong>,
                  klik <strong>Tes Koneksi</strong> lalu <strong>Sinkronkan Data</strong>. Pantau hasil melalui{' '}
                  <strong>Lihat Status Sinkronisasi</strong>, periksa kendala pada <strong>Lihat Log Error</strong>, dan
                  gunakan <strong>Sinkron Ulang Data Gagal</strong> bila ada pengiriman tertunda.
                </p>
              </li>
            </ol>
          </div>

          <div className="glass-panel overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/70 bg-white/70 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  google-apps-script/Index.html — Konsol Web App Database SIKENDI – Sistem Kendali Dokumen
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tampilan konsol sinkronisasi &amp; verifikasi langsung dari Google Apps Script HTML Service.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyCode('all')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                >
                  {copiedTarget === 'all' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedTarget === 'all' ? 'Semua Kode Tersalin' : 'Salin Semua Kode'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyCode('index_html')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors"
                >
                  {copiedTarget === 'index_html' ? (
                    <Check className="w-3.5 h-3.5 text-[#00A63E]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedTarget === 'index_html' ? 'Tersalin' : 'Salin Index.html'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadTextFile('Index.html', GAS_INDEX_HTML, 'text/html;charset=utf-8')
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 shadow-sm transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Index.html</span>
                </button>
              </div>
            </div>

            <pre className="p-5 overflow-auto max-h-[60vh] bg-slate-950 text-emerald-100 font-mono text-xs leading-relaxed">
              <code>{GAS_INDEX_HTML}</code>
            </pre>
          </div>
        </motion.div>
      )}
    </div>
  );
};

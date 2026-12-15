import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  CloudDownload,
  CloudUpload,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  History,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import { GAS_CODE_GS, GAS_INDEX_HTML } from '../data/gasTemplates';
import { MHKN_PENOMORAN_RECORDS } from '../data/mhknMasterPenomoranData';
import {
  downloadSikendiExcelMasterWorkbook,
  parseSpreadsheetFileToDocuments,
} from '../utils/excelMasterWorkbook';
import { formatWibDateTime } from '../utils/wibTime';
import { MasterDataLegacyPdfManager } from './MasterDataLegacyPdfManager';

interface AdminDatabaseSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

function formatEndpointPreview(url?: string): string {
  if (!url) return '—';
  const trimmed = url.trim();
  const match = trimmed.match(/\/macros\/s\/([^/]+)\/exec/);
  if (match && match[1]) {
    const id = match[1];
    const shortId = id.length > 16 ? `${id.slice(0, 8)}...${id.slice(-6)}` : id;
    return `.../${shortId}/exec`;
  }
  return trimmed.length > 44 ? `${trimmed.slice(0, 22)}...${trimmed.slice(-16)}` : trimmed;
}

function formatWibShortTimeOnly(iso?: string): string {
  if (!iso) return 'Belum pernah';
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    return `${get('hour')}.${get('minute')}.${get('second')}`;
  } catch {
    return iso;
  }
}

function formatWibLogStamp(iso?: string): string {
  if (!iso) return '-';
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return formatWibDateTime(iso);
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return `${get('day')} ${get('month')}, ${get('hour')}.${get('minute')}.${get('second')}`;
  } catch {
    return iso;
  }
}

export const AdminDatabaseSettingsModal: React.FC<AdminDatabaseSettingsModalProps> = ({
  open,
  onClose,
}) => {
  const {
    currentUser,
    documents,
    users,
    umands,
    auditLogs,
    syncConfig,
    syncLogs,
    updateSyncConfig,
    saveSyncConfig,
    syncWithGoogleAppsScript,
    clearSyncLogs,
    importDocumentsFromSpreadsheet,
    addToast,
  } = useAppStore();

  const [urlInput, setUrlInput] = useState(syncConfig.webAppUrl);
  const [savingUrl, setSavingUrl] = useState(false);
  const [busyAction, setBusyAction] = useState<
    null | 'test' | 'push' | 'pull' | 'force_pull' | 'import' | 'excel'
  >(null);
  const [copiedTarget, setCopiedTarget] = useState<null | 'code_gs' | 'code_gs_bottom'>(null);
  const [inlineFeedback, setInlineFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setUrlInput(syncConfig.webAppUrl || '');
      if (syncConfig.lastSyncMessage && syncConfig.lastSyncStatus && syncConfig.lastSyncStatus !== 'idle') {
        setInlineFeedback({
          type: syncConfig.lastSyncStatus === 'success' ? 'success' : 'error',
          message: syncConfig.lastSyncMessage,
        });
      }
    }
  }, [open, syncConfig.webAppUrl, syncConfig.lastSyncMessage, syncConfig.lastSyncStatus]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !currentUser || currentUser.role !== 'admin_qr') {
    return null;
  }

  const isConfigured = Boolean(urlInput.trim().startsWith('https://script.google.com/'));
  const recentLogs = syncLogs.slice(0, 20);
  const mhknLoadedCount = documents.filter((d) => d.id.startsWith('mhkn-reg-')).length;

  const triggerTextDownload = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(href);
  };

  const handleDownloadExcelMaster = () => {
    setBusyAction('excel');
    try {
      const fileName = downloadSikendiExcelMasterWorkbook({
        documents,
        users,
        umands,
        auditLogs,
        webAppUrl: urlInput.trim() || syncConfig.webAppUrl,
      });
      setInlineFeedback({
        type: 'success',
        message: `Workbook Excel Master (${fileName}) berhasil diunduh berisi ${documents.length} dokumen & 11 sheet berformula aktif.`,
      });
      addToast({
        type: 'success',
        title: 'Excel Master Diunduh',
        description: `${fileName} siap diunggah ke Google Drive → Buka dengan Google Sheets.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat file Excel Master.';
      setInlineFeedback({ type: 'error', message: msg });
      addToast({ type: 'error', title: 'Gagal Ekspor Excel', description: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyCodeGs = async (target: 'code_gs' | 'code_gs_bottom') => {
    try {
      await navigator.clipboard.writeText(GAS_CODE_GS);
      setCopiedTarget(target);
      addToast({
        type: 'success',
        title: 'Code.gs Tersalin',
        description: 'Kode Google Apps Script siap ditempel ke Ekstensi → Apps Script di Google Sheets.',
      });
      setTimeout(() => setCopiedTarget(null), 2200);
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Menyalin Otomatis',
        description: 'Silakan gunakan tombol Unduh Code.gs untuk menyimpan skrip.',
      });
    }
  };

  const handleSaveUrl = async () => {
    const cleanUrl = urlInput.trim();
    if (!cleanUrl || !cleanUrl.startsWith('https://')) {
      setInlineFeedback({
        type: 'error',
        message: 'Masukkan URL Web App Google Apps Script yang valid (diawali https://script.google.com/.../exec).',
      });
      return;
    }
    setSavingUrl(true);
    const res = await saveSyncConfig({ webAppUrl: cleanUrl });
    setSavingUrl(false);
    if (res.ok) {
      setInlineFeedback({
        type: 'success',
        message: 'URL Web App Google Apps Script berhasil disimpan secara permanen.',
      });
    } else if (res.error) {
      setInlineFeedback({ type: 'error', message: res.error });
    }
  };

  const handleRunSync = async (mode: 'test' | 'push' | 'pull' | 'force_pull') => {
    const cleanUrl = urlInput.trim();
    if (cleanUrl && cleanUrl !== syncConfig.webAppUrl.trim()) {
      updateSyncConfig({ webAppUrl: cleanUrl });
    }
    setBusyAction(mode);
    const direction = mode === 'force_pull' ? 'pull' : mode;
    const res = await syncWithGoogleAppsScript(
      direction,
      undefined,
      mode === 'force_pull' ? { forceNoCache: true } : undefined
    );
    setBusyAction(null);
    setInlineFeedback({
      type: res.ok ? 'success' : 'error',
      message: res.message,
    });
  };

  const handleUploadSpreadsheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyAction('import');
    const parsed = await parseSpreadsheetFileToDocuments(file);
    if (!parsed.ok) {
      setBusyAction(null);
      setInlineFeedback({
        type: 'error',
        message: parsed.error || 'Gagal mengurai file spreadsheet.',
      });
      addToast({
        type: 'error',
        title: 'Impor Spreadsheet Gagal',
        description: parsed.error || 'Periksa kembali format kolom spreadsheet Anda.',
      });
      return;
    }

    const result = importDocumentsFromSpreadsheet(parsed.documents);
    setBusyAction(null);
    if (result.ok) {
      setInlineFeedback({
        type: 'success',
        message: `Berhasil mengimpor "${file.name}" (sheet: ${parsed.sheetName}): ${result.added} dokumen baru ditambahkan, ${result.updated} diperbarui.`,
      });
    } else if (result.error) {
      setInlineFeedback({ type: 'error', message: result.error });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-db-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-[920px] max-h-[92vh] rounded-2xl border border-slate-200 border-t-4 border-t-[#00A63E] shadow-[0_24px_64px_rgba(15,23,42,0.28)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#00A63E]" />
            </div>
            <div className="min-w-0">
              <h2
                id="admin-db-modal-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight truncate"
              >
                Pengaturan Admin &amp; Database Google Sheets
              </h2>
              <p className="text-[11.5px] font-medium text-slate-500 mt-0.5 truncate">
                Mode Edit Aktif · Admin QR Terverifikasi ({currentUser.name})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan admin"
            className="inline-flex items-center justify-center w-8 h-8 rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 bg-[#F8FAFC]">
          {/* SECTION 1: Download Excel Master & Paket Connect Spreadsheet */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-[13px] font-bold text-[#0B2239]">
                <FileSpreadsheet className="w-4 h-4 text-[#00A63E] shrink-0" />
                <span>1. Download Excel Master &amp; Paket Connect Spreadsheet</span>
              </div>
              <span className="text-[11px] font-bold text-[#00A63E]">
                Siap Unggah ke Google Sheets
              </span>
            </div>

            <p className="text-[11.5px] leading-relaxed text-slate-600">
              Unduh <strong className="text-slate-800">Excel Master (.xlsx)</strong> berisi seluruh sheet
              resmi berformula aktif (termasuk <strong className="text-slate-800">{MHKN_PENOMORAN_RECORDS.length} Master Penomoran MHKN</strong>{' '}
              &amp; <strong className="text-slate-800">{documents.length} total dokumen aktif</strong>) + lembar{' '}
              <strong className="text-slate-800">Panduan &amp; Kode Sync</strong>, lalu unggah ke Google Drive →{' '}
              <strong className="text-slate-800">Buka dengan Google Sheets</strong> dan masukkan{' '}
              <strong className="text-slate-800">Code.gs</strong> agar data langsung sinkron 2 arah lintas perangkat.
            </p>

            <button
              type="button"
              onClick={handleDownloadExcelMaster}
              disabled={busyAction !== null}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#00A63E] hover:bg-[#008E34] disabled:opacity-60 px-4 py-2.5 text-xs sm:text-[13px] font-bold text-white shadow-xs transition-colors"
            >
              {busyAction === 'excel' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              <span>Download Excel Master (.xlsx) — Siap Connect Sheets</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload('Code.gs', GAS_CODE_GS, 'text/plain;charset=utf-8')
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
              >
                <Code2 className="w-3.5 h-3.5 text-slate-500" />
                <span>Unduh Code.gs</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload('Index.html', GAS_INDEX_HTML, 'text/html;charset=utf-8')
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
              >
                <FileCode2 className="w-3.5 h-3.5 text-slate-500" />
                <span>Unduh File HTML</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyCodeGs('code_gs')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
              >
                {copiedTarget === 'code_gs' ? (
                  <Check className="w-3.5 h-3.5 text-[#00A63E]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>{copiedTarget === 'code_gs' ? 'Tersalin!' : 'Salin Code.gs'}</span>
              </button>
            </div>

            {/* Live Spreadsheet Dataset Status & Importer */}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-slate-600">
                Data Spreadsheet aktif di web:{' '}
                <strong className="text-[#0065A4] font-bold">
                  {mhknLoadedCount} Master Penomoran MHKN
                </strong>{' '}
                · Total{' '}
                <strong className="text-slate-800 font-bold">{documents.length} dokumen</strong>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleUploadSpreadsheet}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#0065A4]/30 bg-[#0065A4]/5 hover:bg-[#0065A4]/10 px-3 py-1.5 text-[11.5px] font-semibold text-[#0065A4] transition-colors"
                >
                  {busyAction === 'import' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Impor Spreadsheet (.xlsx / .csv)</span>
                </button>
              </div>
            </div>
          </section>

          {/* SECTION 1B: Upload PDF Dokumen Lama Master Data & Pengaturan Notifikasi Expired */}
          <MasterDataLegacyPdfManager compact />

          {/* SECTION 2: Validasi URL Web App Google Apps Script (/exec) & Sinkronisasi */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-[13px] font-bold text-[#0B2239]">
                <Link2 className="w-4 h-4 text-[#0065A4] shrink-0" />
                <span>2. Validasi URL Web App Google Apps Script (/exec) &amp; Sinkronisasi</span>
              </div>
              <span
                className={`text-[11px] font-bold ${
                  isConfigured ? 'text-[#00A63E]' : 'text-amber-600'
                }`}
              >
                {isConfigured ? 'Terkonfigurasi' : 'Belum Diatur'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:border-[#0065A4] focus:outline-none focus:ring-2 focus:ring-[#0065A4]/20"
              />
              <button
                type="button"
                onClick={() => void handleSaveUrl()}
                disabled={savingUrl || busyAction !== null}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0065A4] hover:bg-[#004E82] disabled:opacity-60 px-3.5 py-2 text-xs font-bold text-white whitespace-nowrap transition-colors"
              >
                {savingUrl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Simpan URL</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRunSync('test')}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 px-3 py-2 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors"
              >
                {busyAction === 'test' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0065A4]" />
                ) : (
                  <Activity className="w-3.5 h-3.5 text-[#0065A4]" />
                )}
                <span>Tes &amp; Validasi URL</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => void handleRunSync('push')}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00A63E] hover:bg-[#008E34] disabled:opacity-60 px-3 py-2.5 text-xs font-bold text-white transition-colors"
              >
                {busyAction === 'push' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-4 h-4" />
                )}
                <span>Kirim ke Sheets</span>
              </button>

              <button
                type="button"
                onClick={() => void handleRunSync('pull')}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 px-3 py-2.5 text-xs font-semibold text-slate-700 transition-colors"
              >
                {busyAction === 'pull' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0065A4]" />
                ) : (
                  <CloudDownload className="w-4 h-4 text-slate-600" />
                )}
                <span>Tarik Data Aktif</span>
              </button>

              <button
                type="button"
                onClick={() => void handleRunSync('force_pull')}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B2239] hover:bg-[#133252] disabled:opacity-60 px-3 py-2.5 text-xs font-bold text-white transition-colors"
              >
                {busyAction === 'force_pull' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Paksa Tarik (Anti-Cache)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px]">
              <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncConfig.autoSyncOnChange}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updateSyncConfig({ autoSyncOnChange: checked });
                    void saveSyncConfig({ autoSyncOnChange: checked });
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-[#00A63E] focus:ring-[#00A63E]"
                />
                <span>Auto-Sync otomatis setiap Admin menambah/mengubah data</span>
              </label>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                Terakhir: {formatWibShortTimeOnly(syncConfig.lastSyncedAt)}
              </span>
            </div>

            {inlineFeedback && (
              <div
                className={`rounded-lg border px-3 py-2 text-[11.5px] font-medium ${
                  inlineFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {inlineFeedback.message}
              </div>
            )}
          </section>

          {/* SYNC HISTORY CARD: Riwayat Log Sinkronisasi Terakhir (20) */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-2.5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0B2239]">
                <History className="w-3.5 h-3.5 text-[#0065A4]" />
                <span>Riwayat Log Sinkronisasi Terakhir (20)</span>
              </div>
              <button
                type="button"
                onClick={clearSyncLogs}
                disabled={recentLogs.length === 0}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-40 transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                <span>Bersihkan Log</span>
              </button>
            </div>

            {recentLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                Belum ada riwayat sinkronisasi. Klik <strong>Tes &amp; Validasi URL</strong> atau{' '}
                <strong>Kirim ke Sheets</strong> untuk mulai mencatat log.
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                {recentLogs.map((log) => {
                  const ok = log.status === 'success';
                  const dirLabel =
                    log.direction === 'push'
                      ? 'Push ke Sheets'
                      : log.direction === 'pull'
                        ? log.forceNoCache
                          ? 'Paksa Tarik (Anti-Cache)'
                          : 'Tarik Data Aktif'
                        : 'Tes & Validasi URL';
                  const docCountSuffix = log.recordCounts?.documents
                    ? ` · ${log.recordCounts.documents} dokumen`
                    : '';

                  return (
                    <div
                      key={log.id}
                      className={`rounded-lg border px-3 py-2 text-[11px] ${
                        ok
                          ? 'bg-emerald-50/45 border-emerald-200/80'
                          : 'bg-rose-50/55 border-rose-200/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                              ok
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {ok ? 'OK' : 'ERR'}
                          </span>
                          <span className="font-bold text-slate-800 truncate">
                            {dirLabel}
                            {docCountSuffix}
                          </span>
                        </div>
                        <span className="font-mono text-[10.5px] text-slate-500 tabular-nums shrink-0">
                          {typeof log.durationMs === 'number' ? `${log.durationMs}ms · ` : ''}
                          {formatWibLogStamp(log.timestamp)}
                        </span>
                      </div>
                      <p className="text-slate-700 mt-1 leading-snug">{log.summary}</p>
                      <p className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                        Endpoint: {formatEndpointPreview(log.endpointUrl || syncConfig.webAppUrl)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* SECTION 3: Kode Google Apps Script (Code.gs) & Panduan */}
          <section className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-2.5 shadow-2xs">
            <div className="flex items-center gap-2 text-xs sm:text-[13px] font-bold text-[#0B2239]">
              <Code2 className="w-4 h-4 text-[#0065A4] shrink-0" />
              <span>3. Kode Google Apps Script (Code.gs) &amp; Panduan Apps Script → GitHub → Vercel</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload('Code.gs', GAS_CODE_GS, 'text/plain;charset=utf-8')
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh .gs</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyCodeGs('code_gs_bottom')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2239] hover:bg-[#133252] px-3.5 py-1.5 text-xs font-bold text-white transition-colors"
              >
                {copiedTarget === 'code_gs_bottom' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedTarget === 'code_gs_bottom'
                    ? 'Kode Tersalin!'
                    : 'Salin Kode Apps Script'}
                </span>
              </button>
            </div>

            <pre className="rounded-xl bg-[#0F172A] text-slate-200 font-mono text-[11px] leading-relaxed p-3.5 max-h-44 overflow-auto border border-slate-800">
              <code>{GAS_CODE_GS}</code>
            </pre>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200/90 bg-white flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11.5px] text-slate-500">
            Tutup panel untuk kembali ke tampilan portal SiKENDI MHKN.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Tutup Panel</span>
          </button>
        </div>
      </div>
    </div>
  );
};

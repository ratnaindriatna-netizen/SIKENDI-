import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Eye,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Link2,
  Loader2,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import { OFFICIAL_POKJA_LIST, TOTAL_OFFICIAL_POKJA_STANDARDS } from '../data/masterData';
import type { PokjaFileRecord } from '../types/qr';
import { triggerFileDownloadFromDataUrl } from '../utils/spoGenerator';
import { formatWibDateTime } from '../utils/wibTime';
import { HorizontalScrollContainer } from './HorizontalScrollContainer';

export const AkreditasiPokjaSection: React.FC = () => {
  const {
    pokjaFiles,
    visibleDocuments,
    currentUser,
    addPokjaFile,
    deletePokjaFile,
    resolveVaultBinaryByKey,
    openDocumentById,
    addToast,
  } = useAppStore();

  const [pokjaQuery, setPokjaQuery] = useState('');
  const [selectedPokjaCode, setSelectedPokjaCode] = useState<string | null>(null);
  const [selectedStandardFilter, setSelectedStandardFilter] = useState<string>('ALL');
  const [fileSearch, setFileSearch] = useState('');
  const [showAllStandards, setShowAllStandards] = useState(true);

  // Upload / Link panel state
  const [uploadMode, setUploadMode] = useState<'none' | 'upload' | 'link'>('none');
  const [formTitle, setFormTitle] = useState('');
  const [formStandardCode, setFormStandardCode] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [pickedFile, setPickedFile] = useState<{
    name: string;
    type: string;
    size: number;
    dataUrl: string;
  } | null>(null);
  const [selectedLinkDocId, setSelectedLinkDocId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Inline PDF/Image preview modal state
  const [previewFile, setPreviewFile] = useState<{
    title: string;
    fileName: string;
    fileType: string;
    dataUrl: string;
  } | null>(null);

  const isDirektur = currentUser?.role === 'direktur';
  const isAdminQr = currentUser?.role === 'admin_qr';

  const fileCountByPokja = useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of pokjaFiles) {
      counts.set(file.pokjaCode, (counts.get(file.pokjaCode) ?? 0) + 1);
    }
    return counts;
  }, [pokjaFiles]);

  const filledStandardsByPokja = useMemo(() => {
    const standardLookup = new Map<string, Set<string>>();
    for (const pokja of OFFICIAL_POKJA_LIST) {
      standardLookup.set(
        pokja.code,
        new Set(pokja.standardCodes.map((code) => code.trim().toUpperCase()))
      );
    }

    const filledSets = new Map<string, Set<string>>();
    for (const file of pokjaFiles) {
      const code = file.standardCode?.trim().toUpperCase();
      if (!code) continue;
      const validSet = standardLookup.get(file.pokjaCode);
      if (validSet && !validSet.has(code)) continue;
      const existing = filledSets.get(file.pokjaCode) ?? new Set<string>();
      existing.add(code);
      filledSets.set(file.pokjaCode, existing);
    }

    const counts = new Map<string, number>();
    for (const [pokjaCode, set] of filledSets.entries()) {
      counts.set(pokjaCode, set.size);
    }
    return counts;
  }, [pokjaFiles]);

  const filteredPokjaList = useMemo(() => {
    const q = pokjaQuery.trim().toLowerCase();
    if (!q) return OFFICIAL_POKJA_LIST;
    return OFFICIAL_POKJA_LIST.filter(
      (p) =>
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.standardCodes.some((s) => s.toLowerCase().includes(q))
    );
  }, [pokjaQuery]);

  const activePokja = useMemo(
    () => OFFICIAL_POKJA_LIST.find((p) => p.code === selectedPokjaCode) ?? null,
    [selectedPokjaCode]
  );

  const activePokjaFiles = useMemo(() => {
    if (!activePokja) return [];
    const q = fileSearch.trim().toLowerCase();
    return pokjaFiles.filter((f) => {
      if (f.pokjaCode !== activePokja.code) return false;
      if (selectedStandardFilter !== 'ALL' && f.standardCode !== selectedStandardFilter) return false;
      if (q) {
        const hay = `${f.title} ${f.fileName} ${f.standardCode ?? ''} ${f.uploadedBy} ${f.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activePokja, pokjaFiles, selectedStandardFilter, fileSearch]);

  const fileCountByStandard = useMemo(() => {
    const map = new Map<string, number>();
    if (!activePokja) return map;
    for (const f of pokjaFiles) {
      if (f.pokjaCode === activePokja.code && f.standardCode) {
        map.set(f.standardCode, (map.get(f.standardCode) ?? 0) + 1);
      }
    }
    return map;
  }, [activePokja, pokjaFiles]);

  const resetForm = () => {
    setFormTitle('');
    setFormStandardCode(selectedStandardFilter !== 'ALL' ? selectedStandardFilter : '');
    setFormNotes('');
    setPickedFile(null);
    setSelectedLinkDocId('');
    setFormError('');
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setFormError('Ukuran berkas maksimal 15 MB per file.');
      return;
    }
    setFormError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPickedFile({
          name: file.name,
          type: file.type || 'application/octet-stream',
          size: file.size,
          dataUrl: reader.result,
        });
        if (!formTitle.trim()) {
          setFormTitle(file.name.replace(/\.[^.]+$/, ''));
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePokja) return;
    setFormError('');

    if (uploadMode === 'upload') {
      if (!pickedFile) {
        setFormError('Pilih berkas terlebih dahulu untuk diunggah ke folder Pokja.');
        return;
      }
      if (!formTitle.trim()) {
        setFormError('Judul berkas wajib diisi.');
        return;
      }
      setSubmitting(true);
      const res = await addPokjaFile({
        pokjaCode: activePokja.code,
        standardCode: formStandardCode || undefined,
        title: formTitle.trim(),
        fileName: pickedFile.name,
        fileType: pickedFile.type,
        fileSizeBytes: pickedFile.size,
        dataUrl: pickedFile.dataUrl,
        notes: formNotes.trim() || undefined,
      });
      setSubmitting(false);
      if (!res.ok) {
        setFormError(res.error ?? 'Gagal mengunggah berkas Pokja.');
        return;
      }
      resetForm();
      setUploadMode('none');
      return;
    }

    if (uploadMode === 'link') {
      const doc = visibleDocuments.find((d) => d.id === selectedLinkDocId);
      if (!doc) {
        setFormError('Pilih dokumen terkendali yang ingin ditautkan ke folder Pokja.');
        return;
      }
      setSubmitting(true);
      const res = await addPokjaFile({
        pokjaCode: activePokja.code,
        standardCode: formStandardCode || undefined,
        title: formTitle.trim() || `${doc.docNumber} — ${doc.title}`,
        fileName: doc.pdfFileName || doc.wordFileName || `${doc.docNumber}.pdf`,
        fileType: 'application/pdf',
        linkedDocId: doc.id,
        notes: formNotes.trim() || `Ditautkan dari Unit ${doc.unit} (${doc.category})`,
      });
      setSubmitting(false);
      if (!res.ok) {
        setFormError(res.error ?? 'Gagal menautkan dokumen.');
        return;
      }
      resetForm();
      setUploadMode('none');
    }
  };

  const handleOpenOrDownload = async (file: PokjaFileRecord, mode: 'preview' | 'download') => {
    if (file.linkedDocId) {
      openDocumentById(file.linkedDocId);
      return;
    }
    if (!file.vaultKey) {
      addToast({
        type: 'warning',
        title: 'Berkas Tidak Tersedia',
        description: 'File biner tidak ditemukan di penyimpanan lokal.',
      });
      return;
    }
    const dataUrl = await resolveVaultBinaryByKey(file.vaultKey);
    if (!dataUrl) {
      addToast({
        type: 'warning',
        title: 'Berkas Tidak Ditemukan',
        description: 'Silakan unggah ulang berkas ke folder Pokja ini.',
      });
      return;
    }
    if (mode === 'download') {
      triggerFileDownloadFromDataUrl(dataUrl, file.fileName);
      return;
    }
    const resolvedFileType = file.fileType ?? file.mimeType ?? 'application/octet-stream';
    const isPdf =
      resolvedFileType.includes('pdf') || file.fileName.toLowerCase().endsWith('.pdf');
    const isImg =
      resolvedFileType.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif)$/i.test(file.fileName);
    if (isPdf || isImg) {
      setPreviewFile({
        title: file.title,
        fileName: file.fileName,
        fileType: isPdf ? 'application/pdf' : resolvedFileType,
        dataUrl,
      });
    } else {
      triggerFileDownloadFromDataUrl(dataUrl, file.fileName);
    }
  };

  // DETAIL VIEW: INSIDE SELECTED POKJA FOLDER
  if (activePokja) {
    return (
      <div className="space-y-4 min-w-0 max-w-full">
        {/* Top Header Card */}
        <div className="glass-panel p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedPokjaCode(null);
                  setSelectedStandardFilter('ALL');
                  setFileSearch('');
                  setUploadMode('none');
                }}
                className="mt-0.5 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>15 Pokja</span>
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-3 py-0.5 font-mono text-xs font-bold text-white">
                    <FolderOpen className="w-3.5 h-3.5" />
                    {activePokja.code}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">
                    {activePokja.standardCodes.length} Standar Resmi ·{' '}
                    {fileCountByPokja.get(activePokja.code) ?? 0} Berkas Tersimpan
                  </span>
                </div>
                <h2 className="mt-1 text-base sm:text-lg font-extrabold text-slate-900">
                  {activePokja.name}
                </h2>
              </div>
            </div>

            {!isDirektur && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setUploadMode(uploadMode === 'upload' ? 'none' : 'upload');
                  }}
                  className="btn-shimmer inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Unggah File Pokja</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setUploadMode(uploadMode === 'link' ? 'none' : 'link');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Tautkan Dokumen</span>
                </button>
              </div>
            )}
          </div>

          {/* Official Standard Codes Filter Bar */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-[#0065A4]" />
                <span>Daftar Kode Standar Resmi {activePokja.code} ({activePokja.standardCodes.length} kode)</span>
              </p>
              <button
                type="button"
                onClick={() => setShowAllStandards((v) => !v)}
                className="text-[11px] font-semibold text-[#0065A4] hover:underline"
              >
                {showAllStandards ? 'Ringkas' : 'Tampilkan Semua'}
              </button>
            </div>
            {showAllStandards && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedStandardFilter('ALL')}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                    selectedStandardFilter === 'ALL'
                      ? 'bg-[#0065A4] text-white border-[#0065A4]'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-[#0065A4]/40'
                  }`}
                >
                  Semua ({fileCountByPokja.get(activePokja.code) ?? 0})
                </button>
                {activePokja.standardCodes.map((std) => {
                  const cnt = fileCountByStandard.get(std) ?? 0;
                  const active = selectedStandardFilter === std;
                  return (
                    <button
                      key={std}
                      type="button"
                      onClick={() => setSelectedStandardFilter(active ? 'ALL' : std)}
                      className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold border transition-colors ${
                        active
                          ? 'bg-[#0065A4] text-white border-[#0065A4]'
                          : cnt > 0
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:border-emerald-400'
                          : 'bg-white/80 text-slate-600 border-slate-200 hover:border-[#0065A4]/40'
                      }`}
                    >
                      {std}
                      {cnt > 0 ? ` (${cnt})` : ''}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Upload / Link Form */}
        {uploadMode !== 'none' && !isDirektur && (
          <form onSubmit={handleUploadSubmit} className="glass-panel p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                {uploadMode === 'upload'
                  ? `Unggah File ke Folder Pokja ${activePokja.code}`
                  : `Tautkan Dokumen Terkendali ke Pokja ${activePokja.code}`}
              </h3>
              <button
                type="button"
                onClick={() => setUploadMode('none')}
                className="rounded-full p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {uploadMode === 'link' ? (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Pilih Dokumen Terkendali <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={selectedLinkDocId}
                    onChange={(e) => {
                      setSelectedLinkDocId(e.target.value);
                      const d = visibleDocuments.find((x) => x.id === e.target.value);
                      if (d && !formTitle.trim()) {
                        setFormTitle(`${d.docNumber} — ${d.title}`);
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                  >
                    <option value="">-- Pilih dokumen dari sistem --</option>
                    {visibleDocuments
                      .filter((d) => d.stage !== 'archived')
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          [{d.unit}] {d.docNumber} — {d.title}
                        </option>
                      ))}
                  </select>
                </div>
              ) : (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Pilih Berkas (PDF / Word / Excel / Gambar) <span className="text-rose-600">*</span>
                  </label>
                  <div className="mt-1 flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#F0F6FC] px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white cursor-pointer transition-colors">
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>{pickedFile ? 'Ganti Berkas' : 'Pilih Berkas'}</span>
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg"
                        onChange={handleFilePick}
                        className="sr-only"
                      />
                    </label>
                    {pickedFile && (
                      <span className="text-xs font-mono text-emerald-700 truncate max-w-xs">
                        {pickedFile.name} ({(pickedFile.size / 1024).toFixed(1)} KB)
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Kode Standar (Opsional)
                </label>
                <select
                  value={formStandardCode}
                  onChange={(e) => setFormStandardCode(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                >
                  <option value="">Umum / Seluruh {activePokja.code}</option>
                  {activePokja.standardCodes.map((std) => (
                    <option key={std} value={std}>
                      {std}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Judul / Nama Tampilan Berkas <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={`Contoh: Bukti Dokumen ${activePokja.standardCodes[0]}`}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Catatan Singkat (Opsional)
                </label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Keterangan elemen penilaian atau versi berkas..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                />
              </div>
            </div>

            {formError && (
              <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {formError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUploadMode('none')}
                className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-5 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Simpan ke Folder {activePokja.code}</span>
              </button>
            </div>
          </form>
        )}

        {/* Search & Files List inside Pokja Folder */}
        <div className="glass-panel p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h3 className="text-sm font-bold text-slate-900">
              Berkas di Folder {activePokja.code}
              {selectedStandardFilter !== 'ALL' ? ` · ${selectedStandardFilter}` : ''} (
              {activePokjaFiles.length})
            </h3>
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                placeholder="Cari nama berkas atau kode standar..."
                className="w-full rounded-full border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs focus:border-[#0065A4] focus:outline-none"
              />
            </div>
          </div>

          {activePokjaFiles.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 py-12 px-4 text-center space-y-2">
              <Folder className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                Folder Pokja {activePokja.code} Masih Kosong
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {isDirektur ? (
                  'Belum ada dokumen akreditasi yang diunggah pada folder Pokja ini.'
                ) : (
                  <>
                    Folder ini siap menerima dokumen akreditasi asli. Klik{' '}
                    <strong>Unggah File Pokja</strong> atau <strong>Tautkan Dokumen</strong> di
                    atas untuk mulai mengisi berkas.
                  </>
                )}
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
              <HorizontalScrollContainer
                ariaLabel="Tabel berkas Pokja akreditasi"
                hintLabel="Geser tabel berkas Pokja"
              >
                <table className="w-full min-w-[680px] text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3.5 font-semibold">Judul &amp; Nama File</th>
                    <th className="py-2.5 px-3 font-semibold">Kode Standar</th>
                    <th className="py-2.5 px-3 font-semibold">Pengunggah &amp; Waktu (WIB)</th>
                    <th className="py-2.5 px-3.5 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activePokjaFiles.map((file) => {
                    const canDelete =
                      !isDirektur && (isAdminQr || file.uploadedBy === currentUser?.name);
                    return (
                      <tr key={file.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-3.5">
                          <div className="flex items-start gap-2.5">
                            <FileText className="w-4 h-4 text-[#0065A4] shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900">{file.title}</p>
                              <p className="font-mono text-[11px] text-slate-500 truncate max-w-xs">
                                {file.fileName}
                              </p>
                              {file.notes && (
                                <p className="text-[11px] text-slate-500 mt-0.5">{file.notes}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {file.standardCode ? (
                            <span className="inline-flex rounded-full bg-[#F0F6FC] border border-[#0065A4]/20 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#004E82]">
                              {file.standardCode}
                            </span>
                          ) : (
                            <span className="text-slate-400">Umum</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <p className="font-medium text-slate-800">{file.uploadedBy}</p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {formatWibDateTime(file.uploadedAt)}
                          </p>
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenOrDownload(file, 'preview')}
                              className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#F0F6FC] px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                            >
                              <Eye className="w-3 h-3" />
                              <span>{file.linkedDocId ? 'Buka Dokumen' : 'Lihat'}</span>
                            </button>
                            {!file.linkedDocId && (
                              <button
                                type="button"
                                onClick={() => void handleOpenOrDownload(file, 'download')}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors"
                              >
                                <Download className="w-3 h-3" />
                                <span>Unduh</span>
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void deletePokjaFile(file.id)}
                                aria-label="Hapus berkas Pokja"
                                className="rounded-full p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </HorizontalScrollContainer>
            </div>
          )}
        </div>

        {/* Inline Preview Modal */}
        {previewFile && (
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setPreviewFile(null)}
            className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 truncate">{previewFile.title}</h4>
                  <p className="text-[11px] font-mono text-slate-500 truncate">
                    {previewFile.fileName}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownloadFromDataUrl(previewFile.dataUrl, previewFile.fileName)
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFile(null)}
                    className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-auto bg-slate-100 p-3 flex items-center justify-center">
                {previewFile.fileType.includes('pdf') ? (
                  <iframe
                    src={previewFile.dataUrl}
                    title={previewFile.title}
                    className="w-full h-[72vh] rounded-xl border-0 bg-white"
                  />
                ) : (
                  <img
                    src={previewFile.dataUrl}
                    alt={previewFile.title}
                    className="max-h-[72vh] object-contain rounded-xl shadow"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // GRID VIEW: ALL 15 OFFICIAL POKJA FOLDERS
  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Total Pokja Resmi</span>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0065A4] tabular-nums">
            {OFFICIAL_POKJA_LIST.length}
          </p>
        </div>
        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Kode Standar Tercatat</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {TOTAL_OFFICIAL_POKJA_STANDARDS}
          </p>
        </div>
        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Total Berkas Diunggah</span>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {pokjaFiles.length}
          </p>
        </div>
        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Pokja Terisi Berkas</span>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0065A4] tabular-nums">
            {fileCountByPokja.size} / {OFFICIAL_POKJA_LIST.length}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="glass-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Struktur Folder 15 Pokja Akreditasi MHKN
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isDirektur
              ? 'Klik salah satu folder Pokja untuk melihat daftar kode standar resmi serta melihat dan mengunduh dokumen akreditasi.'
              : 'Klik salah satu folder Pokja untuk melihat daftar kode standar resmi serta mengunggah atau menautkan dokumen akreditasi.'}
          </p>
        </div>
        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={pokjaQuery}
            onChange={(e) => setPokjaQuery(e.target.value)}
            placeholder="Cari Pokja atau kode standar (mis. AKP 1)..."
            className="w-full rounded-full border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
          />
        </div>
      </div>

      {/* 15 Pokja Folder Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {filteredPokjaList.map((pokja) => {
          const totalStandards = pokja.standardCodes.length;
          const filledStandards = filledStandardsByPokja.get(pokja.code) ?? 0;
          const progressPct =
            totalStandards > 0 ? Math.min(100, Math.round((filledStandards / totalStandards) * 100)) : 0;
          const hasFilled = filledStandards > 0;

          return (
            <button
              key={pokja.code}
              type="button"
              onClick={() => {
                setSelectedPokjaCode(pokja.code);
                setSelectedStandardFilter('ALL');
                setUploadMode('none');
              }}
              aria-label={`Buka Folder Pokja ${pokja.code} — ${pokja.name}`}
              className={`glass-panel group h-full text-left p-5 hover:-translate-y-0.5 hover:border-[#0065A4]/40 hover:shadow-[0_12px_28px_rgba(0,101,164,0.12)] transition-all flex flex-col justify-between gap-4 ${
                hasFilled ? 'border-emerald-200/80' : ''
              }`}
            >
              <div className="space-y-3">
                {/* Top row: Folder Icon + Single Subtle Right Arrow */}
                <div className="flex items-start justify-between gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#0065A4] to-[#0284C7] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform shrink-0">
                    <Folder className="w-5 h-5" />
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    className="w-4 h-4 text-slate-400 group-hover:text-[#0065A4] group-hover:translate-x-1 transition-all shrink-0 mt-1"
                  />
                </div>

                {/* Primary Focal Code + Full Pokja Name + Standard Count (single sans-serif font) */}
                <div className="space-y-1">
                  <div className="text-[22px] font-extrabold tracking-tight text-[#0065A4] leading-tight">
                    {pokja.code}
                  </div>
                  <h3 className="text-[14.5px] font-semibold text-slate-800 leading-snug line-clamp-2 min-h-[2.5rem] group-hover:text-[#0065A4] transition-colors">
                    {pokja.name}
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    {totalStandards} standar
                  </p>
                </div>
              </div>

              {/* Bottom Progress Summary & Thin Progress Bar */}
              <div className="pt-3 border-t border-slate-100/90 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={hasFilled ? 'font-semibold text-[#00A63E]' : 'font-medium text-slate-500'}>
                    {filledStandards} dari {totalStandards} standar terisi
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={filledStandards}
                  aria-valuemin={0}
                  aria-valuemax={totalStandards}
                  aria-label={`Progres pengisian standar Pokja ${pokja.code}`}
                  className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden"
                >
                  <div
                    className="h-full rounded-full bg-[#00A63E] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  FileUp,
  Info,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  useAppStore,
  type UmandEvidenceUploadMap,
  type UmandEvidenceUploadPayloadItem,
} from '../context/AppStore';
import {
  type HospitalDocument,
  type HospitalUnit,
  type QrTraining,
  type UmandEvidenceCategory,
} from '../types/qr';
import { getAllowedInputUnits } from '../utils/documentLogic';
import { triggerFileDownloadFromDataUrl } from '../utils/spoGenerator';
import {
  UMAND_EVIDENCE_CATEGORY_META,
  isPdfFileName,
} from '../utils/umanPdfMerger';
import { getServerSyncedNow } from '../hooks/useServerWibClock';
import { getWibDateKey } from '../utils/wibTime';

interface UmandFormPanelProps {
  /** When provided, binds the UMAN directly to a specific document (e.g. inside Approval Queue Stage 5–6). */
  lockedDoc?: HospitalDocument;
  /** When provided from Training QR, pre-populates fields and tags sourceModule='training_qr'. */
  initialTraining?: QrTraining | null;
  /** Origin module identifier for unified UMAN database traceability. */
  sourceModule?: 'portal_uman' | 'training_qr' | 'document_release';
  /** Compact layout styling when embedded inside a document release card. */
  compact?: boolean;
  /** Callback invoked after UMAN is saved successfully. */
  onSaved?: () => void;
}

interface PendingPdfItem {
  id: string;
  fileName: string;
  dataUrl: string;
  sizeBytes: number;
}

type PendingEvidenceMap = Record<UmandEvidenceCategory, PendingPdfItem[]>;

function createEmptyEvidenceMap(): PendingEvidenceMap {
  return {
    undangan: [],
    materi: [],
    daftar_hadir: [],
    notulen: [],
    dokumentasi: [],
  };
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file PDF.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Gagal membaca file PDF.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Unified Portal UMAN Form (Revisi Kelima — Revisi 7 & Revisi 11):
 * - Shared identically across Approval Queue (Tahap 5–6), Project → Portal UMAN,
 *   and Project → Training dari QR using one unified database.
 * - Individual mode: 5 PDF-only upload categories (multiple PDFs per category, no text inputs).
 * - Paket UMAN mode: Single PDF-only upload for combined Paket UMAN (NO separate Notulen upload).
 */
export const UmandFormPanel: React.FC<UmandFormPanelProps> = ({
  lockedDoc,
  initialTraining,
  sourceModule,
  compact = false,
  onSaved,
}) => {
  const {
    currentUser,
    visibleDocuments,
    allUnits,
    createUmand,
    saveDocumentUmand,
    addToast,
  } = useAppStore();

  const allowedUnits = useMemo(() => {
    const scoped = getAllowedInputUnits(currentUser, allUnits);
    return scoped.length > 0 ? scoped : allUnits;
  }, [currentUser, allUnits]);

  const [mode, setMode] = useState<'input' | 'upload'>('input');
  const [selectedDocId, setSelectedDocId] = useState<string>(lockedDoc?.id ?? '');
  const [unit, setUnit] = useState<HospitalUnit>(
    lockedDoc?.unit ?? initialTraining?.targetUnits[0] ?? allowedUnits[0] ?? currentUser?.unit ?? 'IGD'
  );
  const [eventTitle, setEventTitle] = useState(
    lockedDoc
      ? `Sosialisasi ${lockedDoc.title}`
      : initialTraining
      ? `Training QR: ${initialTraining.title}`
      : ''
  );
  const [eventDate, setEventDate] = useState(
    initialTraining?.date || getWibDateKey(getServerSyncedNow())
  );
  const [location, setLocation] = useState(
    lockedDoc ? `Ruang Rapat Unit ${lockedDoc.unit} / Aula MHKN` : 'Aula Mayapada Hospital Kuningan'
  );
  const [participantCount, setParticipantCount] = useState(
    initialTraining ? String(initialTraining.participants) : '15'
  );

  // Revisi 7: 5 PDF-only evidence categories (multiple PDFs per category)
  const [evidenceMap, setEvidenceMap] = useState<PendingEvidenceMap>(createEmptyEvidenceMap);

  // Revisi 7 & 11: Single Paket UMAN PDF upload (NO duplicate Notulen upload)
  const [paketPdfItem, setPaketPdfItem] = useState<PendingPdfItem | null>(null);

  // Embedded PDF Preview Modal inside form
  const [previewPdf, setPreviewPdf] = useState<{ title: string; fileName: string; dataUrl: string } | null>(
    null
  );
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (initialTraining && !lockedDoc) {
      setEventTitle(`Training QR: ${initialTraining.title}`);
      setEventDate(initialTraining.date || getWibDateKey(getServerSyncedNow()));
      setUnit(initialTraining.targetUnits[0] ?? currentUser?.unit ?? 'QR');
      setParticipantCount(String(initialTraining.participants || 20));
      setLocation('Aula Mayapada Hospital Kuningan');
    }
  }, [initialTraining?.id, lockedDoc, currentUser?.unit]);

  useEffect(() => {
    if (!previewPdf) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewPdf(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewPdf]);

  const activeDoc = useMemo(() => {
    if (lockedDoc) return lockedDoc;
    if (!selectedDocId) return undefined;
    return visibleDocuments.find((d) => d.id === selectedDocId);
  }, [lockedDoc, selectedDocId, visibleDocuments]);

  const selectableDocs = useMemo(
    () =>
      visibleDocuments.filter(
        (d) =>
          d.stage !== 'archived' &&
          (currentUser?.role === 'admin_qr' ||
            d.unit === currentUser?.unit ||
            currentUser?.managedUnits?.includes(d.unit))
      ),
    [visibleDocuments, currentUser]
  );

  const handleSelectDoc = (docId: string) => {
    setSelectedDocId(docId);
    const found = visibleDocuments.find((d) => d.id === docId);
    if (found) {
      setUnit(found.unit);
      if (!eventTitle.trim() || eventTitle.startsWith('Sosialisasi ')) {
        setEventTitle(`Sosialisasi ${found.title}`);
      }
      setLocation(`Ruang Rapat Unit ${found.unit} / Aula MHKN`);
    }
  };

  const handleCategoryPdfPick = async (
    category: UmandEvidenceCategory,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const pickedFiles = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (pickedFiles.length === 0) return;

    const invalid = pickedFiles.filter((f) => !isPdfFileName(f.name));
    if (invalid.length > 0) {
      setFormError(
        `Format tidak valid (${invalid.map((f) => f.name).join(', ')}). Bukti UMAN hanya menerima file berformat PDF (.pdf).`
      );
      return;
    }

    setFormError('');
    try {
      const loaded: PendingPdfItem[] = await Promise.all(
        pickedFiles.map(async (file, idx) => ({
          id: `${category}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          fileName: file.name,
          dataUrl: await readFileAsDataUrl(file),
          sizeBytes: file.size,
        }))
      );
      setEvidenceMap((prev) => ({
        ...prev,
        [category]: [...prev[category], ...loaded],
      }));
    } catch {
      setFormError('Gagal membaca file PDF yang dipilih. Silakan coba lagi.');
    }
  };

  const handleRemoveCategoryPdf = (category: UmandEvidenceCategory, itemId: string) => {
    setEvidenceMap((prev) => ({
      ...prev,
      [category]: prev[category].filter((item) => item.id !== itemId),
    }));
  };

  const handlePaketPdfPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isPdfFileName(file.name)) {
      setFormError('Upload Paket UMAN hanya menerima file berformat PDF (.pdf).');
      return;
    }
    setFormError('');
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPaketPdfItem({
        id: `paket-${Date.now()}`,
        fileName: file.name,
        dataUrl,
        sizeBytes: file.size,
      });
    } catch {
      setFormError('Gagal membaca file PDF Paket UMAN. Silakan coba lagi.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const resolvedTitle =
      eventTitle.trim() || (activeDoc ? `Sosialisasi ${activeDoc.title}` : '');
    if (!resolvedTitle) {
      setFormError('Judul kegiatan sosialisasi / rapat wajib diisi.');
      return;
    }

    const participants = Math.max(1, Number.parseInt(participantCount, 10) || 1);
    const resolvedSource =
      sourceModule ?? (lockedDoc ? 'document_release' : initialTraining ? 'training_qr' : 'portal_uman');

    if (mode === 'upload') {
      if (!paketPdfItem) {
        setFormError('Unggah 1 file Paket UMAN berformat PDF (.pdf) terlebih dahulu.');
        return;
      }

      if (activeDoc) {
        const res = saveDocumentUmand(activeDoc.id, {
          mode: 'upload',
          eventTitle: resolvedTitle,
          eventDate,
          location: location.trim() || `Unit ${activeDoc.unit}`,
          participantCount: participants,
          undanganFile: paketPdfItem.fileName,
          materiFile: paketPdfItem.fileName,
          absensiFile: paketPdfItem.fileName,
          notulenSummary: `Paket UMAN (PDF): ${paketPdfItem.fileName} untuk dokumen ${activeDoc.docNumber}.`,
          uploadedBundleFile: paketPdfItem.fileName,
          paketPdfDataUrl: paketPdfItem.dataUrl,
        });

        if (!res.ok) {
          setFormError(res.error ?? 'Gagal menyimpan Paket UMAN.');
          return;
        }
      } else {
        createUmand({
          eventTitle: resolvedTitle,
          unit,
          eventDate,
          location: location.trim() || 'Aula Mayapada Hospital Kuningan',
          undanganFile: paketPdfItem.fileName,
          materiFile: paketPdfItem.fileName,
          absensiFile: paketPdfItem.fileName,
          notulenSummary: `Paket UMAN (PDF): ${paketPdfItem.fileName} diunggah pada ${eventDate}.`,
          sourceModule: resolvedSource,
          linkedTrainingId: initialTraining?.id,
          linkedTrainingTitle: initialTraining?.title,
          uploadedBundleFile: paketPdfItem.fileName,
          paketPdfDataUrl: paketPdfItem.dataUrl,
          inputMode: 'upload',
          participantCount: participants,
        });
        addToast({
          type: 'success',
          title: 'Paket UMAN Tersimpan',
          description: `${resolvedTitle} (${paketPdfItem.fileName}) tersimpan di Portal UMAN.`,
        });
      }
    } else {
      // Individual mode: 4 required PDF categories + 1 optional Dokumentasi PDF
      const missingCategories = UMAND_EVIDENCE_CATEGORY_META.filter(
        (cat) => cat.required && evidenceMap[cat.key].length === 0
      );
      if (missingCategories.length > 0) {
        setFormError(
          `Lengkapi unggahan PDF wajib untuk: ${missingCategories
            .map((c) => c.shortLabel)
            .join(', ')}. Kategori Dokumentasi (PDF) bersifat opsional.`
        );
        return;
      }

      const evidencePayloads: UmandEvidenceUploadMap = {};
      (Object.keys(evidenceMap) as UmandEvidenceCategory[]).forEach((cat) => {
        if (evidenceMap[cat].length > 0) {
          evidencePayloads[cat] = evidenceMap[cat].map<UmandEvidenceUploadPayloadItem>((item) => ({
            id: item.id,
            fileName: item.fileName,
            dataUrl: item.dataUrl,
            sizeBytes: item.sizeBytes,
          }));
        }
      });

      const undanganNames = evidenceMap.undangan.map((f) => f.fileName).join(', ');
      const materiNames = evidenceMap.materi.map((f) => f.fileName).join(', ');
      const absensiNames = evidenceMap.daftar_hadir.map((f) => f.fileName).join(', ');
      const primaryNotulen = evidenceMap.notulen[0];
      const dokumentasiNames =
        evidenceMap.dokumentasi.length > 0
          ? evidenceMap.dokumentasi.map((f) => f.fileName).join(', ')
          : undefined;

      if (activeDoc) {
        const res = saveDocumentUmand(activeDoc.id, {
          mode: 'input',
          eventTitle: resolvedTitle,
          eventDate,
          location: location.trim() || `Unit ${activeDoc.unit}`,
          participantCount: participants,
          undanganFile: undanganNames,
          materiFile: materiNames,
          absensiFile: absensiNames,
          notulenPdfFileName: primaryNotulen?.fileName,
          notulenPdfDataUrl: primaryNotulen?.dataUrl,
          notulenSummary: primaryNotulen
            ? `Notulen (PDF): ${evidenceMap.notulen.map((f) => f.fileName).join(', ')}`
            : `Bukti UMAN untuk dokumen ${activeDoc.docNumber}.`,
          dokumentasiFile: dokumentasiNames,
          evidencePayloads,
        });

        if (!res.ok) {
          setFormError(res.error ?? 'Gagal menyimpan catatan UMAN.');
          return;
        }
      } else {
        createUmand({
          eventTitle: resolvedTitle,
          unit,
          eventDate,
          location: location.trim() || 'Aula Mayapada Hospital Kuningan',
          undanganFile: undanganNames,
          materiFile: materiNames,
          absensiFile: absensiNames,
          notulenSummary: primaryNotulen
            ? `Notulen (PDF): ${evidenceMap.notulen.map((f) => f.fileName).join(', ')}`
            : `Bukti UMAN diunggah pada ${eventDate}.`,
          notulenPdfFileName: primaryNotulen?.fileName,
          notulenPdfDataUrl: primaryNotulen?.dataUrl,
          sourceModule: resolvedSource,
          linkedTrainingId: initialTraining?.id,
          linkedTrainingTitle: initialTraining?.title,
          dokumentasiFile: dokumentasiNames,
          inputMode: 'input',
          participantCount: participants,
          evidencePayloads,
        });
        addToast({
          type: 'success',
          title: 'UMAN Tercatat di Portal UMAN',
          description: `${resolvedTitle} beserta seluruh lampiran PDF berhasil tersimpan di Portal UMAN.`,
        });
      }
    }

    if (!lockedDoc) {
      setSelectedDocId('');
      setEventTitle('');
    }
    setEvidenceMap(createEmptyEvidenceMap());
    setPaketPdfItem(null);
    setPreviewPdf(null);
    onSaved?.();
  };

  const totalIndividualFiles = useMemo(
    () =>
      (Object.values(evidenceMap) as PendingPdfItem[][]).reduce(
        (sum, list) => sum + list.length,
        0
      ),
    [evidenceMap]
  );

  return (
    <>
      <form
        onSubmit={handleSubmit}
        className={
          compact
            ? 'rounded-2xl border border-[#0065A4]/20 bg-white/95 p-4 space-y-3'
            : 'glass-panel p-5 sm:p-6 space-y-4'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#0065A4] shrink-0" />
              <span>
                {lockedDoc
                  ? `Form UMAN Terpadu — ${lockedDoc.docNumber}`
                  : initialTraining
                  ? `Input UMAN Training QR — ${initialTraining.title}`
                  : 'Form Terpadu Portal UMAN (Unggah Bukti PDF)'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Satu database terpadu antara Portal UMAN, Training QR, dan Tahap Rilis Dokumen. Seluruh
              bukti UMAN diunggah dalam format <strong>PDF (.pdf)</strong>.
            </p>
          </div>

          <div className="inline-flex items-center rounded-full bg-slate-100 p-0.5 border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMode('input');
                setFormError('');
              }}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all ${
                mode === 'input'
                  ? 'bg-[#0065A4] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upload per Kategori (PDF)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('upload');
                setFormError('');
              }}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all ${
                mode === 'upload'
                  ? 'bg-[#00A63E] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upload Paket UMAN (PDF)
            </button>
          </div>
        </div>

        {/* Document Binding Row (only editable if not lockedDoc) */}
        {!lockedDoc && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">
                Tautkan ke Dokumen Regulasi (Otomatis sinkron status rilis)
              </label>
              <select
                value={selectedDocId}
                onChange={(e) => handleSelectDoc(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
              >
                <option value="">
                  -- Kegiatan Umum / Training QR (Opsional tautkan dokumen) --
                </option>
                {selectableDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    [{d.docNumber}] {d.title} ({d.unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">
                Unit Pelaksana
              </label>
              <select
                value={unit}
                disabled={Boolean(activeDoc)}
                onChange={(e) => setUnit(e.target.value as HospitalUnit)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
              >
                {(allowedUnits.includes(unit) ? allowedUnits : [unit, ...allowedUnits]).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Event Info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-700">
              Judul Kegiatan Sosialisasi / Rapat / Training <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Contoh: Sosialisasi SPO Pengadaan Alkes Cito Cathlab & OT"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700">
              Tanggal Pelaksanaan
            </label>
            <input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700">
              Lokasi / Ruang
            </label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Ruang Rapat / Aula MHKN"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700">
              Jumlah Peserta
            </label>
            <input
              type="number"
              min={1}
              value={participantCount}
              onChange={(e) => setParticipantCount(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        {mode === 'input' ? (
          /* Revisi 7: 5 Dedicated PDF-Only Evidence Upload Categories (Multi-PDF, Zero Text Inputs) */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0065A4]/20 bg-[#F0F6FC]/70 px-3.5 py-2 text-[11px] text-[#004E82]">
              <span className="font-semibold">
                Unggah bukti UMAN per kategori dalam format PDF (.pdf). Dapat memilih lebih dari 1
                file PDF pada setiap kategori.
              </span>
              <span className="font-mono font-bold shrink-0">
                {totalIndividualFiles} file PDF terlampir
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {UMAND_EVIDENCE_CATEGORY_META.map((cat) => {
                const files = evidenceMap[cat.key];
                const isLastOptional = !cat.required;
                return (
                  <div
                    key={cat.key}
                    className={`rounded-2xl border p-3.5 space-y-2.5 ${
                      isLastOptional
                        ? 'md:col-span-2 border-dashed border-slate-300 bg-slate-50/60'
                        : files.length > 0
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-dashed border-[#0065A4]/35 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <FileText
                            className={`w-3.5 h-3.5 shrink-0 ${
                              files.length > 0 ? 'text-[#00A63E]' : 'text-[#0065A4]'
                            }`}
                          />
                          <span>{cat.label}</span>
                          {cat.required ? (
                            <span className="text-rose-600">*</span>
                          ) : (
                            <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Opsional
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          {cat.helper}
                        </p>
                      </div>

                      <label className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white cursor-pointer transition-colors shrink-0">
                        <FileUp className="w-3.5 h-3.5" />
                        <span>{files.length > 0 ? 'Tambah PDF' : 'Pilih PDF'}</span>
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          multiple
                          onChange={(e) => void handleCategoryPdfPick(cat.key, e)}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    {files.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic">
                        Belum ada file PDF diunggah untuk kategori {cat.shortLabel}.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {files.map((item) => (
                          <li
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-white px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0 flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#00A63E] shrink-0" />
                              <span className="font-mono font-semibold text-slate-800 truncate max-w-[210px] sm:max-w-[260px]">
                                {item.fileName}
                              </span>
                              {item.sizeBytes > 0 && (
                                <span className="text-[10px] text-slate-400 font-mono shrink-0">
                                  ({formatFileSize(item.sizeBytes)})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewPdf({
                                    title: cat.label,
                                    fileName: item.fileName,
                                    dataUrl: item.dataUrl,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#F0F6FC] px-2 py-0.5 text-[10px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  triggerFileDownloadFromDataUrl(item.dataUrl, item.fileName)
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]"
                                title="Unduh file PDF"
                              >
                                <Download className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveCategoryPdf(cat.key, item.id)}
                                className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-50"
                                title="Hapus file PDF"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Revisi 7 & Revisi 11: Paket UMAN Mode — Single PDF Upload ONLY, NO separate Notulen PDF upload */
          <div className="rounded-2xl border border-dashed border-[#00A63E]/45 bg-emerald-50/45 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-[#00A63E] shrink-0" />
                  <span>
                    Unggah Paket UMAN Gabungan (PDF) <span className="text-rose-600">*</span>
                  </span>
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Unggah 1 file PDF gabungan yang telah memuat Undangan, Materi, Daftar Hadir /
                  Absensi, Notulen, dan Dokumentasi. Tidak perlu mengunggah formulir notulen secara
                  terpisah.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/35 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white cursor-pointer transition-colors shrink-0">
                <FileUp className="w-3.5 h-3.5" />
                <span>{paketPdfItem ? 'Ganti File PDF' : 'Pilih Paket UMAN (PDF)'}</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => void handlePaketPdfPick(e)}
                  className="sr-only"
                />
              </label>
            </div>

            {paketPdfItem ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs">
                <div className="min-w-0 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#00A63E] shrink-0" />
                  <span className="font-mono font-semibold text-slate-900 truncate">
                    {paketPdfItem.fileName}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    ({formatFileSize(paketPdfItem.sizeBytes)})
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewPdf({
                        title: 'Paket UMAN Gabungan (PDF)',
                        fileName: paketPdfItem.fileName,
                        dataUrl: paketPdfItem.dataUrl,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/30 bg-[#F0F6FC] px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownloadFromDataUrl(paketPdfItem.dataUrl, paketPdfItem.fileName)
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaketPdfItem(null)}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 italic">
                Belum ada file Paket UMAN (PDF) yang dipilih.
              </p>
            )}
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-center gap-2"
          >
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-all"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              {mode === 'upload' ? 'Simpan & Sinkronkan Paket UMAN' : 'Simpan Bukti UMAN ke Portal'}
            </span>
          </button>
        </div>
      </form>

      {/* Portal PDF Preview Modal for newly picked files */}
      {previewPdf &&
        typeof window !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Preview ${previewPdf.fileName}`}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPreviewPdf(null);
            }}
            className="fixed inset-0 z-[80] bg-[#003254]/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          >
            <div className="ios-sheet rounded-[24px] w-full max-w-4xl h-[86vh] flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200/80 bg-white/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0065A4]">
                    {previewPdf.title}
                  </p>
                  <p className="text-xs font-mono font-semibold text-slate-800 truncate">
                    {previewPdf.fileName}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownloadFromDataUrl(previewPdf.dataUrl, previewPdf.fileName)
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewPdf(null)}
                    aria-label="Tutup pratinjau PDF"
                    className="rounded-full p-1.5 border border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <iframe
                src={previewPdf.dataUrl}
                title={`Preview ${previewPdf.fileName}`}
                className="w-full flex-1 border-0 bg-slate-100"
              />
            </div>
          </div>,
          window.document.body
        )}
    </>
  );
};

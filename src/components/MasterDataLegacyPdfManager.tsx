import React, { useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileWarning,
  Pencil,
  Save,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import type { HospitalDocument } from '../types/qr';
import {
  analyzeDocumentHealth,
  calculateThreeYearExpiryDate,
  formatDisplayDocNumber,
  isAnnualCycleCategory,
} from '../utils/documentLogic';
import { triggerFileDownloadFromDataUrl } from '../utils/spoGenerator';
import { formatWibDateOnly } from '../utils/wibTime';
import { PdfPreviewModal } from './documents/PdfPreviewModal';

interface MasterDataLegacyPdfManagerProps {
  compact?: boolean;
}

export const MasterDataLegacyPdfManager: React.FC<MasterDataLegacyPdfManagerProps> = ({
  compact = false,
}) => {
  const {
    currentUser,
    documents,
    notificationSettings,
    updateNotificationSettings,
    uploadLegacyMasterPdf,
    updateMasterDocumentMeta,
    resolveDocBinary,
    addToast,
  } = useAppStore();

  const [search, setSearch] = useState('');
  const [pdfFilter, setPdfFilter] = useState<'all' | 'missing_pdf' | 'has_pdf' | 'incomplete_date'>('all');
  const [uploadingDocId, setUploadingDocId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<HospitalDocument | null>(null);

  // Edit metadata / effectiveDate modal state
  const [editingDoc, setEditingDoc] = useState<HospitalDocument | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDocNumber, setEditDocNumber] = useState('');
  const [editEffectiveDate, setEditEffectiveDate] = useState('');
  const [editDocumentYear, setEditDocumentYear] = useState('');
  const [editNote, setEditNote] = useState('');

  // Notification threshold input
  const [nearDaysInput, setNearDaysInput] = useState(String(notificationSettings.nearExpiryDays));

  const masterDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (doc.isObsolete || doc.stage === 'archived') return false;
      const hasPdf = Boolean(
        doc.hasUploadedPdf ||
          doc.pdfFileBase64 ||
          doc.signedPdfBase64 ||
          doc.postCcPdfBase64 ||
          doc.uploadedPdfBase64 ||
          doc.legacyPdfVaultKey
      );
      const isIncomplete = !isAnnualCycleCategory(doc.category) && !doc.effectiveDate?.trim();
      if (pdfFilter === 'missing_pdf' && hasPdf) return false;
      if (pdfFilter === 'has_pdf' && !hasPdf) return false;
      if (pdfFilter === 'incomplete_date' && !isIncomplete) return false;
      if (q) {
        const hay = `${doc.docNumber} ${doc.title} ${doc.unit} ${doc.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, search, pdfFilter]);

  const counts = useMemo(() => {
    let hasPdf = 0;
    let missingPdf = 0;
    let incompleteDate = 0;
    for (const d of documents) {
      if (d.isObsolete || d.stage === 'archived') continue;
      const pdfOk = Boolean(
        d.hasUploadedPdf ||
          d.pdfFileBase64 ||
          d.signedPdfBase64 ||
          d.postCcPdfBase64 ||
          d.uploadedPdfBase64 ||
          d.legacyPdfVaultKey
      );
      if (pdfOk) hasPdf++;
      else missingPdf++;
      if (!isAnnualCycleCategory(d.category) && !d.effectiveDate?.trim()) {
        incompleteDate++;
      }
    }
    return { hasPdf, missingPdf, incompleteDate };
  }, [documents]);

  if (currentUser?.role !== 'admin_qr') return null;

  const handleUploadPdfForRow = async (doc: HospitalDocument, file: File | undefined) => {
    if (!file) return;
    setUploadingDocId(doc.id);
    try {
      await uploadLegacyMasterPdf(doc.id, file);
    } finally {
      setUploadingDocId(null);
    }
  };

  const handleDownloadPdfForRow = async (doc: HospitalDocument) => {
    const dataUrl =
      doc.postCcPdfBase64 ||
      doc.signedPdfBase64 ||
      doc.pdfFileBase64 ||
      doc.uploadedPdfBase64 ||
      (await resolveDocBinary(doc.id, 'draft_pdf')) ||
      (await resolveDocBinary(doc.id, 'signed_pdf'));
    if (!dataUrl) {
      addToast({
        type: 'warning',
        title: 'File PDF Belum Tersedia',
        description: 'Unggah file PDF dokumen lama terlebih dahulu untuk dokumen ini.',
      });
      return;
    }
    const resolved = dataUrl.startsWith('data:')
      ? dataUrl
      : `data:application/pdf;base64,${dataUrl}`;
    triggerFileDownloadFromDataUrl(resolved, doc.pdfFileName || doc.fileName || `${doc.title}.pdf`);
  };

  const openEditMeta = (doc: HospitalDocument) => {
    setEditingDoc(doc);
    setEditTitle(doc.title);
    setEditDocNumber(doc.docNumber);
    setEditEffectiveDate(doc.effectiveDate || '');
    setEditDocumentYear(doc.documentYear ? String(doc.documentYear) : '');
    setEditNote('');
  };

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;
    const res = updateMasterDocumentMeta(editingDoc.id, {
      title: editTitle.trim(),
      docNumber: editDocNumber.trim(),
      effectiveDate: editEffectiveDate.trim(),
      documentYear: editDocumentYear.trim() ? Number(editDocumentYear.trim()) : undefined,
      note: editNote.trim() || undefined,
    });
    if (res.ok) {
      setEditingDoc(null);
    }
  };

  const handleSaveNearDays = () => {
    const parsed = Number(nearDaysInput);
    if (!Number.isFinite(parsed) || parsed < 7 || parsed > 365) {
      addToast({
        type: 'warning',
        title: 'Batas Hari Tidak Valid',
        description: 'Masukkan ambang notifikasi mendekati expired antara 7 hingga 365 hari.',
      });
      return;
    }
    updateNotificationSettings({ nearExpiryDays: Math.round(parsed) });
  };

  const visibleRows = compact ? masterDocs.slice(0, 12) : masterDocs.slice(0, 40);

  return (
    <div className="space-y-4">
      {/* Pengaturan Notifikasi Expired */}
      <div className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0B2239]">
            <Bell className="w-4 h-4 text-[#0065A4]" />
            <span>Pengaturan Ambang Notifikasi Mendekati Expired (Berdasarkan Tanggal Efektif + 3 Tahun)</span>
          </div>
          <span className="font-mono text-[11px] font-bold text-[#0065A4]">
            Aktif: H-{notificationSettings.nearExpiryDays} hari
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-600">
            Tampilkan status <strong>MENDEKATI EXPIRED</strong> mulai:
          </label>
          <input
            type="number"
            min={7}
            max={365}
            value={nearDaysInput}
            onChange={(e) => setNearDaysInput(e.target.value)}
            className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-slate-900"
          />
          <span className="text-xs text-slate-600">hari sebelum tanggal expired</span>
          <button
            type="button"
            onClick={handleSaveNearDays}
            className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82]"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </div>

      {/* Master Data Dokumen Lama & Upload PDF */}
      <div className="rounded-xl bg-white border border-slate-200/90 p-4 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-[13px] font-bold text-[#0B2239] flex items-center gap-1.5">
              <FileCheck2 className="w-4 h-4 text-[#00A63E]" />
              <span>Master Data Dokumen Lama — Upload PDF &amp; Koreksi Tanggal Efektif (Auto +3 Tahun)</span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Upload PDF langsung ke dokumen Master Data yang sudah ada tanpa membuat duplikat atau mengubah nomor, unit, dan riwayat dokumen.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-emerald-800">
              PDF Tersedia: {counts.hasPdf}
            </span>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-amber-800">
              Belum Upload PDF: {counts.missingPdf}
            </span>
            {counts.incompleteDate > 0 && (
              <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-rose-800">
                Data Belum Lengkap: {counts.incompleteDate}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor dokumen, judul, unit, atau kategori..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:border-[#0065A4] focus:outline-none"
            />
          </div>
          <select
            value={pdfFilter}
            onChange={(e) => setPdfFilter(e.target.value as typeof pdfFilter)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">Semua Dokumen ({documents.length})</option>
            <option value="missing_pdf">Belum Upload PDF ({counts.missingPdf})</option>
            <option value="has_pdf">PDF Tersedia ({counts.hasPdf})</option>
            <option value="incomplete_date">Tanggal Efektif Kosong ({counts.incompleteDate})</option>
          </select>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3 font-semibold">Nomor &amp; Judul Dokumen</th>
                <th className="py-2 px-2.5 font-semibold">Unit / Jenis</th>
                <th className="py-2 px-2.5 font-semibold">Efektif / Expired</th>
                <th className="py-2 px-2.5 font-semibold">Status PDF</th>
                <th className="py-2 px-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Tidak ada dokumen Master Data yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                visibleRows.map((doc) => {
                  const hasPdf = Boolean(
                    doc.hasUploadedPdf ||
                      doc.pdfFileBase64 ||
                      doc.signedPdfBase64 ||
                      doc.postCcPdfBase64 ||
                      doc.uploadedPdfBase64 ||
                      doc.legacyPdfVaultKey
                  );
                  const health = analyzeDocumentHealth(
                    doc,
                    new Date(),
                    notificationSettings.nearExpiryDays
                  );
                  const isAnnual = isAnnualCycleCategory(doc.category);
                  const isUploading = uploadingDocId === doc.id;

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 max-w-[260px]">
                        <p className="font-mono text-[11px] font-bold text-[#004E82] truncate">
                          {formatDisplayDocNumber(doc) || (isAnnual ? `Tahun ${doc.documentYear || '-'}` : '-')}
                        </p>
                        <p className="text-xs font-medium text-slate-900 truncate">{doc.title}</p>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <p className="font-semibold text-slate-800">{doc.unit}</p>
                        <p className="text-[10.5px] text-slate-500">{doc.category}</p>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap font-mono text-[11px]">
                        {isAnnual ? (
                          <span className="text-cyan-700 font-semibold">
                            Tahunan ({doc.documentYear || '-'})
                          </span>
                        ) : !doc.effectiveDate ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            <FileWarning className="w-3 h-3" />
                            Data Belum Lengkap
                          </span>
                        ) : (
                          <div>
                            <p className="text-slate-700">Efektif: {formatWibDateOnly(doc.effectiveDate)}</p>
                            <p className="text-slate-500">
                              Exp: {formatWibDateOnly(doc.expiryDate || calculateThreeYearExpiryDate(doc.effectiveDate))} ·{' '}
                              <span className="font-semibold">{health.statusLabel}</span>
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {hasPdf ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            PDF Tersedia
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Belum Upload PDF
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <label className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#004E82] cursor-pointer">
                            <Upload className="w-3 h-3" />
                            <span>{isUploading ? 'Mengunggah...' : hasPdf ? 'Ganti PDF' : 'Upload PDF'}</span>
                            <input
                              type="file"
                              accept=".pdf,application/pdf"
                              disabled={isUploading}
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                void handleUploadPdfForRow(doc, file);
                              }}
                            />
                          </label>
                          {hasPdf && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPreviewDoc(doc)}
                                title="Pratinjau PDF"
                                className="rounded-full border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-[#0065A4] hover:text-[#0065A4]"
                              >
                                <Eye className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadPdfForRow(doc)}
                                title="Unduh PDF"
                                className="rounded-full border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100"
                              >
                                <Download className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditMeta(doc)}
                            title="Edit Tanggal Efektif / Metadata"
                            className="rounded-full border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-[#0065A4] hover:text-[#0065A4]"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {masterDocs.length > visibleRows.length && (
          <p className="text-[11px] text-slate-500 text-right">
            Menampilkan {visibleRows.length} dari {masterDocs.length} dokumen. Gunakan kolom pencarian untuk mempersempit hasil.
          </p>
        )}
      </div>

      {/* Inline Edit Tanggal Efektif & Metadata Modal */}
      {editingDoc && (
        <form
          onSubmit={handleSaveMeta}
          className="rounded-2xl border-2 border-[#0065A4]/35 bg-white p-4 space-y-3 shadow-md"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div>
              <h4 className="text-xs font-bold text-[#004E82]">
                Edit Master Data &amp; Tanggal Efektif — {editingDoc.title}
              </h4>
              <p className="text-[11px] text-slate-500">
                Perubahan Tanggal Efektif otomatis menghitung ulang Tanggal Expired (+3 Tahun) tanpa menghapus riwayat tanggal lama.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingDoc(null)}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Judul Dokumen *
              </label>
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
              />
            </div>
            {!isAnnualCycleCategory(editingDoc.category) ? (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Nomor Dokumen
                </label>
                <input
                  type="text"
                  value={editDocNumber}
                  onChange={(e) => setEditDocNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900"
                />
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Tahun Dokumen (Siklus Tahunan)
                </label>
                <input
                  type="number"
                  min={2020}
                  max={2100}
                  value={editDocumentYear}
                  onChange={(e) => setEditDocumentYear(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Tanggal Efektif
              </label>
              <input
                type="date"
                value={editEffectiveDate}
                onChange={(e) => setEditEffectiveDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Tanggal Expired Otomatis (+3 Tahun)
              </label>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-bold text-[#004E82]">
                {isAnnualCycleCategory(editingDoc.category)
                  ? 'Tidak berlaku expired 3 tahun (Siklus Tahunan)'
                  : editEffectiveDate
                  ? formatWibDateOnly(calculateThreeYearExpiryDate(editEffectiveDate))
                  : 'Data Belum Lengkap'}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Alasan / Catatan Perubahan (Tercatat di Riwayat)
            </label>
            <input
              type="text"
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Contoh: Penyesuaian tanggal efektif sesuai dokumen fisik arsip..."
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingDoc(null)}
              className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-full bg-[#00A63E] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#008C34]"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan Perubahan</span>
            </button>
          </div>
        </form>
      )}

      <PdfPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};

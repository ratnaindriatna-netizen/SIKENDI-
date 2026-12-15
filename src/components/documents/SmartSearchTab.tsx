import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileSearch,
  Lock,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useAppStore } from '../../context/AppStore';
import {
  DOCUMENT_CATEGORIES,
  type DocumentCategory,
  type HospitalUnit,
} from '../../types/qr';
import {
  analyzeDocumentHealth,
  canDownloadDocument,
  formatDisplayDocNumber,
  getDocumentCategoryLabel,
  searchControlledDocuments,
  VIEW_ONLY_OTHER_UNIT_LABEL,
} from '../../utils/documentLogic';
import { DocumentDetailModal } from './DocumentDetailModal';
import { PdfPreviewModal } from './PdfPreviewModal';

const QUICK_DOCUMENT_FILTERS = [
  'SPO',
  'Kebijakan',
  'Pedoman',
  'Panduan',
  'SK',
  'Program Kerja',
  'Laporan Evaluasi',
];

export const SmartSearchTab: React.FC = () => {
  const { currentUser, visibleDocuments: documents, allUnits, recordDocumentAccess } = useAppStore();
  const [query, setQuery] = useState('');
  const [unitFilter, setUnitFilter] = useState<HospitalUnit | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<DocumentCategory | 'ALL'>('ALL');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);

  const nonArchivedDocs = useMemo(
    () => documents.filter((d) => d.stage !== 'archived'),
    [documents]
  );

  const matchedDocuments = useMemo(() => {
    return searchControlledDocuments(nonArchivedDocs, {
      query,
      unit: unitFilter,
      category: categoryFilter,
    }).map((hit) => hit.doc);
  }, [nonArchivedDocs, query, unitFilter, categoryFilter]);

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) ?? null,
    [documents, selectedDocId]
  );

  const previewDoc = useMemo(
    () => documents.find((d) => d.id === previewDocId) ?? null,
    [documents, previewDocId]
  );

  const hasActiveFilter = Boolean(
    query.trim() || unitFilter !== 'ALL' || categoryFilter !== 'ALL'
  );

  const handleReset = () => {
    setQuery('');
    setUnitFilter('ALL');
    setCategoryFilter('ALL');
  };

  return (
    <div className="space-y-6">
      {/* Search Hero Box */}
      <div className="glass-panel p-5 sm:p-6">
        <div className="max-w-4xl">
          <h2 className="text-lg font-bold text-slate-900">
            Cari Dokumen — Pencarian Dokumen Terkendali SiKENDI
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Cari dokumen resmi berdasarkan judul dokumen, nomor dokumen, jenis dokumen, atau unit
            pemilik sesuai hak akses akun Anda.
          </p>

          <form onSubmit={(e) => e.preventDefault()} className="mt-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ketik judul dokumen, nomor dokumen (mis. SPO/MHKN/...), jenis dokumen, atau nama unit..."
                  aria-label="Cari dokumen berdasarkan judul, nomor, jenis, atau unit"
                  className="w-full rounded-full border border-white/80 bg-white/85 pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:outline-none focus:ring-2 focus:ring-[#0065A4]/20 shadow-xs"
                />
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white/85 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter unit pencarian dokumen"
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value as HospitalUnit | 'ALL')}
                className="rounded-full border border-white/85 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
              >
                <option value="ALL">Semua Unit ({nonArchivedDocs.length})</option>
                {allUnits.map((u) => (
                  <option key={u} value={u}>
                    Unit {u}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter jenis dokumen"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as DocumentCategory | 'ALL')}
                className="rounded-full border border-white/85 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
              >
                <option value="ALL">Semua Jenis Dokumen</option>
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getDocumentCategoryLabel(c)}
                  </option>
                ))}
              </select>

              <span className="text-[11px] text-slate-500">
                Hasil ditemukan:{' '}
                <strong className="font-mono text-slate-700">{matchedDocuments.length}</strong>{' '}
                dokumen
              </span>
            </div>
          </form>

          {/* Quick Category Pills */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Jenis dokumen:</span>
            {QUICK_DOCUMENT_FILTERS.map((cat) => {
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() =>
                    setCategoryFilter(active ? 'ALL' : (cat as DocumentCategory))
                  }
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#0065A4] bg-[#0065A4] text-white'
                      : 'border-white/85 bg-white/75 text-slate-700 hover:border-[#0065A4]/40 hover:bg-[#0065A4]/10 hover:text-[#004E82]'
                  }`}
                >
                  {getDocumentCategoryLabel(cat as DocumentCategory)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Results Area */}
      <div className="glass-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">
            Daftar Dokumen Terkendali ({matchedDocuments.length})
          </h3>
          <span className="text-xs text-slate-500">
            {hasActiveFilter ? 'Disaring sesuai kriteria pencarian' : 'Menampilkan seluruh dokumen yang dapat diakses'}
          </span>
        </div>

        {matchedDocuments.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <FileSearch className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-800">
              Tidak ada dokumen yang cocok dengan pencarian Anda.
            </p>
            <p className="text-xs text-slate-500">
              Periksa kembali kata kunci judul, nomor dokumen, jenis dokumen, atau pilih unit lain.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {matchedDocuments.map((doc) => {
              const health = analyzeDocumentHealth(doc);
              const allowDownload = canDownloadDocument(currentUser, doc);
              const displayDocNumber = formatDisplayDocNumber(doc);
              return (
                <div key={doc.id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-[#0065A4]">
                        {getDocumentCategoryLabel(doc.category)}
                      </span>
                      {displayDocNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{displayDocNumber}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>Unit {doc.unit}</span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#00A63E]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {health.statusLabel}
                    </span>
                  </div>

                  <h4 className="text-sm font-bold text-slate-900">{doc.title}</h4>
                  {doc.description && (
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                      {doc.description}
                    </p>
                  )}

                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        recordDocumentAccess(doc.id, 'preview');
                        setPreviewDocId(doc.id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4]/15 transition-colors"
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      <span>Pratinjau PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        recordDocumentAccess(doc.id, 'view');
                        setSelectedDocId(doc.id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors"
                    >
                      {allowDownload ? 'Buka Detail & Unduh' : 'Buka Detail'}
                    </button>
                    {!allowDownload && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <DocumentDetailModal document={selectedDoc} onClose={() => setSelectedDocId(null)} />
      <PdfPreviewModal document={previewDoc} onClose={() => setPreviewDocId(null)} />
    </div>
  );
};

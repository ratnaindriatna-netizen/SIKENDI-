import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileText,
  History,
  Search,
  Settings2,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import type {
  DocumentCategory,
  DocumentReviewOutcome,
  DocumentReviewRecord,
  HospitalDocument,
  HospitalUnit,
} from '../types/qr';
import {
  analyzeDocumentHealth,
  getRegulationFolderLabel,
  isAnnualCycleCategory,
  isUnitInRoleScope,
  REGULATION_FOLDER_ORDER,
} from '../utils/documentLogic';
import { areUnitsEquivalent, getActiveMasterUnitNames } from '../data/masterData';
import {
  downloadReviewFormDocx,
  downloadReviewFormPdf,
} from '../utils/reviewFormGenerator';
import { formatWibDateOnly, getWibDateKey, getWibParts } from '../utils/wibTime';
import { triggerFileDownloadFromDataUrl } from '../utils/spoGenerator';
import { useServerWibClock } from '../hooks/useServerWibClock';

type ReviewStatusKey =
  | 'perlu_review'
  | 'mendekati_jatuh_tempo'
  | 'review_selesai'
  | 'menunggu_pembaruan'
  | 'data_belum_lengkap';

interface EnrichedReviewRow {
  doc: HospitalDocument;
  health: ReturnType<typeof analyzeDocumentHealth>;
  reviewStatus: ReviewStatusKey;
  reviewStatusLabel: string;
  latestReview: DocumentReviewRecord | null;
  reviewYear: number | null;
  priorityRank: number;
}

const OUTCOME_LABELS: Record<DocumentReviewOutcome, string> = {
  tidak_perlu_perubahan: 'Tidak Memerlukan Perubahan',
  perlu_revisi: 'Memerlukan Revisi',
  perlu_pembaruan: 'Memerlukan Pembaruan',
};

export const ReviewDokumenView: React.FC = () => {
  const {
    visibleDocuments,
    currentUser,
    masterUnits,
    notificationSettings,
    updateNotificationSettings,
    submitDocumentReview,
    openDocumentById,
    resolveVaultBinaryByKey,
    addToast,
  } = useAppStore();

  const serverNow = useServerWibClock();
  const nearExpiryDays = notificationSettings?.nearExpiryDays ?? 90;
  const currentYear = getWibParts(serverNow).year;
  const todayWib = getWibDateKey(serverNow);

  const isAdminQr = currentUser?.role === 'admin_qr';
  const isDirektur = currentUser?.role === 'direktur';
  const canSeeAllUnits = isAdminQr || isDirektur;

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<DocumentCategory | 'ALL'>('ALL');
  const [reviewStatusFilter, setReviewStatusFilter] = useState<ReviewStatusKey | 'ALL'>('ALL');
  const [expiryFilter, setExpiryFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');

  // Admin near-expiry days quick edit
  const [nearDaysDraft, setNearDaysDraft] = useState<string>(String(nearExpiryDays));
  const [showNearDaysConfig, setShowNearDaysConfig] = useState(false);

  // Execute Review Modal state
  const [reviewModalDoc, setReviewModalDoc] = useState<HospitalDocument | null>(null);
  const [reviewDate, setReviewDate] = useState(todayWib);
  const [matchesCurrentCondition, setMatchesCurrentCondition] = useState<boolean>(true);
  const [matchesLatestRegulation, setMatchesLatestRegulation] = useState<boolean>(true);
  const [outcome, setOutcome] = useState<DocumentReviewOutcome>('tidak_perlu_perubahan');
  const [notes, setNotes] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [reviewerName, setReviewerName] = useState(currentUser?.name ?? '');
  const [reviewerTitle, setReviewerTitle] = useState(currentUser?.title ?? '');
  const [formFile, setFormFile] = useState<File | null>(null);
  const [revisionFile, setRevisionFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // History modal
  const [historyModalDoc, setHistoryModalDoc] = useState<HospitalDocument | null>(null);

  const activeUnitOptions = useMemo(() => {
    const canonical = getActiveMasterUnitNames(masterUnits);
    if (!currentUser || canSeeAllUnits) return canonical;
    return canonical.filter((u) => isUnitInRoleScope(currentUser, u, masterUnits));
  }, [masterUnits, currentUser, canSeeAllUnits]);

  // Scope documents to active released docs within role authority
  const scopedReleasedDocs = useMemo(() => {
    return visibleDocuments.filter((doc) => {
      if (doc.stage !== 'evaluation') return false;
      if (!currentUser) return false;
      if (canSeeAllUnits) return true;
      return isUnitInRoleScope(currentUser, doc.unit, masterUnits);
    });
  }, [visibleDocuments, currentUser, canSeeAllUnits, masterUnits]);

  const enrichedRows: EnrichedReviewRow[] = useMemo(() => {
    return scopedReleasedDocs
      .map((doc) => {
        const health = analyzeDocumentHealth(doc, serverNow, nearExpiryDays);
        const historyList = doc.reviewHistory ?? [];
        const latestReview = historyList.length > 0 ? historyList[0] : null;
        const latestReviewYear = latestReview
          ? latestReview.reviewYear
          : doc.lastReviewedAt
          ? Number(doc.lastReviewedAt.slice(0, 4)) || null
          : null;

        let reviewStatus: ReviewStatusKey = 'review_selesai';
        let reviewStatusLabel = 'Review Selesai';
        let priorityRank = 4;

        if (health.missingEffectiveDate) {
          reviewStatus = 'data_belum_lengkap';
          reviewStatusLabel = 'Data Belum Lengkap';
          priorityRank = 2;
        } else if (health.isAnnualDocument) {
          if (health.annualRenewalDue) {
            reviewStatus = 'menunggu_pembaruan';
            reviewStatusLabel = `Menunggu Pembaruan ${currentYear}`;
            priorityRank = 1;
          } else {
            reviewStatus = 'review_selesai';
            reviewStatusLabel = `Aktif Tahun ${health.documentYear ?? currentYear}`;
            priorityRank = 5;
          }
        } else if (health.status === 'expired') {
          reviewStatus = 'perlu_review';
          reviewStatusLabel = 'Perlu Review (Expired)';
          priorityRank = 0;
        } else if (health.status === 'mendekati_expired') {
          reviewStatus = 'perlu_review';
          reviewStatusLabel = 'Prioritas Review (Mendekati Expired)';
          priorityRank = 1;
        } else if (health.annualReviewDue || (health.daysUntilNextReview !== null && health.daysUntilNextReview <= 0)) {
          reviewStatus = 'perlu_review';
          reviewStatusLabel = 'Perlu Review Tahunan';
          priorityRank = 2;
        } else if (health.daysUntilNextReview !== null && health.daysUntilNextReview <= 60) {
          reviewStatus = 'mendekati_jatuh_tempo';
          reviewStatusLabel = `Mendekati Jatuh Tempo (H-${health.daysUntilNextReview})`;
          priorityRank = 3;
        } else {
          reviewStatus = 'review_selesai';
          reviewStatusLabel = 'Review Selesai';
          priorityRank = 4;
        }

        return {
          doc,
          health,
          reviewStatus,
          reviewStatusLabel,
          latestReview,
          reviewYear: latestReviewYear ?? health.documentYear,
          priorityRank,
        };
      })
      .sort((a, b) => {
        if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
        return a.health.daysUntilExpiry - b.health.daysUntilExpiry;
      });
  }, [scopedReleasedDocs, serverNow, nearExpiryDays, currentYear]);

  const summary = useMemo(() => {
    let perluReview = 0;
    let mendekatiJatuhTempo = 0;
    let reviewSelesai = 0;
    let mendekatiExpired = 0;
    let expired = 0;

    for (const row of enrichedRows) {
      if (row.reviewStatus === 'perlu_review' || row.reviewStatus === 'menunggu_pembaruan') {
        perluReview += 1;
      } else if (row.reviewStatus === 'mendekati_jatuh_tempo') {
        mendekatiJatuhTempo += 1;
      } else if (row.reviewStatus === 'review_selesai') {
        reviewSelesai += 1;
      }
      if (row.health.status === 'mendekati_expired') mendekatiExpired += 1;
      if (row.health.status === 'expired') expired += 1;
    }

    return {
      perluReview,
      mendekatiJatuhTempo,
      reviewSelesai,
      mendekatiExpired,
      expired,
    };
  }, [enrichedRows]);

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear - 1, currentYear + 1]);
    enrichedRows.forEach((r) => {
      if (r.reviewYear) years.add(r.reviewYear);
      if (r.health.nextReviewDate) {
        const y = Number(r.health.nextReviewDate.slice(0, 4));
        if (y) years.add(y);
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [enrichedRows, currentYear]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedRows.filter((row) => {
      if (unitFilter !== 'ALL' && !areUnitsEquivalent(row.doc.unit, unitFilter, masterUnits)) {
        return false;
      }
      if (categoryFilter !== 'ALL' && row.doc.category !== categoryFilter) {
        return false;
      }
      if (reviewStatusFilter !== 'ALL' && row.reviewStatus !== reviewStatusFilter) {
        return false;
      }
      if (expiryFilter !== 'ALL') {
        if (expiryFilter === 'siklus_tahunan' && !row.health.isAnnualDocument) return false;
        if (expiryFilter !== 'siklus_tahunan' && row.health.status !== expiryFilter) return false;
      }
      if (yearFilter !== 'ALL') {
        const targetYr = Number(yearFilter);
        const matchesLast = row.reviewYear === targetYr;
        const matchesNext = row.health.nextReviewDate?.startsWith(String(targetYr));
        if (!matchesLast && !matchesNext) return false;
      }
      if (q) {
        const hay = `${row.doc.docNumber} ${row.doc.title} ${row.doc.unit} ${row.doc.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRows, unitFilter, categoryFilter, reviewStatusFilter, expiryFilter, yearFilter, searchQuery, masterUnits]);

  const openExecuteReview = (doc: HospitalDocument) => {
    setReviewModalDoc(doc);
    setReviewDate(todayWib);
    setMatchesCurrentCondition(true);
    setMatchesLatestRegulation(true);
    setOutcome('tidak_perlu_perubahan');
    setNotes('');
    setRecommendation('');
    setReviewerName(currentUser?.name ?? '');
    setReviewerTitle(currentUser?.title ?? '');
    setFormFile(null);
    setRevisionFile(null);
    setFormError(null);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModalDoc) return;
    setFormError(null);

    if (!reviewDate || !notes.trim() || !recommendation.trim() || !reviewerName.trim() || !reviewerTitle.trim()) {
      setFormError('Seluruh field Formulir Review Dokumen wajib diisi lengkap.');
      return;
    }
    if (!formFile) {
      setFormError('Upload Formulir Review Dokumen yang telah diisi (PDF/DOCX) wajib dilampirkan.');
      return;
    }
    const needsRevision = outcome === 'perlu_revisi' || outcome === 'perlu_pembaruan';
    if (needsRevision && !revisionFile) {
      setFormError('Hasil review Memerlukan Revisi / Pembaruan wajib disertai upload berkas dokumen revisi.');
      return;
    }

    setSubmitting(true);
    const res = await submitDocumentReview({
      docId: reviewModalDoc.id,
      reviewDate,
      matchesCurrentCondition,
      matchesLatestRegulation,
      outcome,
      notes,
      recommendation,
      reviewerName,
      reviewerTitle,
      formFile,
      revisionFile,
    });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error || 'Gagal menyimpan review dokumen.');
      return;
    }
    setReviewModalDoc(null);
  };

  const handleDownloadVaultAttachment = async (vaultKey: string | undefined, fileName: string) => {
    if (!vaultKey) {
      addToast({ type: 'warning', title: 'Berkas Tidak Ditemukan', description: 'Lampiran tidak tersedia di penyimpanan.' });
      return;
    }
    const dataUrl = await resolveVaultBinaryByKey(vaultKey);
    if (!dataUrl) {
      addToast({ type: 'warning', title: 'Berkas Tidak Ditemukan', description: 'File belum tersimpan di brankas lokal perangkat ini.' });
      return;
    }
    triggerFileDownloadFromDataUrl(dataUrl, fileName);
  };

  const handleSaveNearDays = () => {
    const parsed = Number(nearDaysDraft);
    if (!Number.isFinite(parsed) || parsed < 7 || parsed > 365) {
      addToast({ type: 'warning', title: 'Nilai Tidak Valid', description: 'Masukkan angka antara 7 sampai 365 hari.' });
      return;
    }
    const res = updateNotificationSettings({ nearExpiryDays: parsed });
    if (res.ok) {
      setShowNearDaysConfig(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner — Deep Blue Corporate to Teal */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0B2D72] via-[#0B5A8E] to-[#0E8D9B] p-6 text-white shadow-lg">
        <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15 backdrop-blur-sm border border-white/25">
              <ClipboardCheck className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Review Dokumen Tahunan</h1>
              <p className="mt-1 text-sm text-sky-100 max-w-2xl">
                Monitoring jadwal review tahunan, masa berlaku dokumen (Tanggal Efektif + 3 Tahun),
                unduh template resmi Formulir Review Dokumen MHKN, dan pelaporan hasil review lintas unit.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void downloadReviewFormDocx()}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-[#0B2D72] shadow-sm hover:bg-sky-50 transition"
            >
              <Download className="h-4 w-4" />
              Unduh Template Formulir (.docx)
            </button>
            <button
              type="button"
              onClick={() => downloadReviewFormPdf()}
              className="inline-flex items-center gap-2 rounded-xl bg-white/15 border border-white/30 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/25 transition"
            >
              <FileText className="h-4 w-4" />
              Unduh Template (.pdf)
            </button>
            {isAdminQr && (
              <button
                type="button"
                onClick={() => {
                  setNearDaysDraft(String(nearExpiryDays));
                  setShowNearDaysConfig((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/25 border border-white/25 px-3 py-2 text-xs font-medium text-white hover:bg-slate-900/40 transition"
              >
                <Settings2 className="h-4 w-4" />
                Batas Mendekati Expired: H-{nearExpiryDays} Hari
              </button>
            )}
          </div>
        </div>

        {isAdminQr && showNearDaysConfig && (
          <div className="relative z-10 mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-white/15 p-3 border border-white/25 backdrop-blur-sm">
            <span className="text-xs font-semibold">
              Atur Periode Peringatan Mendekati Expired (hari sebelum Tanggal Expired):
            </span>
            <input
              type="number"
              min={7}
              max={365}
              value={nearDaysDraft}
              onChange={(e) => setNearDaysDraft(e.target.value)}
              className="w-24 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:outline-none"
            />
            <span className="text-xs text-sky-100">hari (default: 90 hari)</span>
            <button
              type="button"
              onClick={handleSaveNearDays}
              className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-600 transition"
            >
              Simpan Pengaturan
            </button>
            <button
              type="button"
              onClick={() => setShowNearDaysConfig(false)}
              className="rounded-lg bg-white/20 px-2.5 py-1 text-xs text-white hover:bg-white/30"
            >
              Batal
            </button>
          </div>
        )}
      </div>

      {/* 5 Summary Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Dokumen Perlu Review</span>
            <ClipboardCheck className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{summary.perluReview}</p>
          <p className="mt-0.5 text-[11px] text-amber-700">Prioritas review tahunan & pembaruan</p>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Review Mendekati Jatuh Tempo</span>
            <CalendarClock className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{summary.mendekatiJatuhTempo}</p>
          <p className="mt-0.5 text-[11px] text-sky-700">Jadwal review ≤ 60 hari ke depan</p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Review Selesai</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{summary.reviewSelesai}</p>
          <p className="mt-0.5 text-[11px] text-emerald-700">Terkendali & masih dalam jadwal</p>
        </div>

        <div className="rounded-2xl border border-orange-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Dokumen Mendekati Expired</span>
            <Clock className="h-4 w-4 text-orange-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{summary.mendekatiExpired}</p>
          <p className="mt-0.5 text-[11px] text-orange-700">Dalam batas H-{nearExpiryDays} hari</p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Dokumen Expired</span>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-700">{summary.expired}</p>
          <p className="mt-0.5 text-[11px] text-rose-600">Melewati Tanggal Efektif + 3 Tahun</p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nomor dokumen, judul, atau unit..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 focus:border-[#0B5A8E] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#0B5A8E] focus:bg-white focus:outline-none"
          >
            <option value="ALL">{canSeeAllUnits ? 'Semua Unit' : 'Semua Unit Wewenang'}</option>
            {activeUnitOptions.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as DocumentCategory | 'ALL')}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#0B5A8E] focus:bg-white focus:outline-none"
          >
            <option value="ALL">Semua Jenis Dokumen</option>
            {REGULATION_FOLDER_ORDER.map((cat) => (
              <option key={cat} value={cat}>
                {getRegulationFolderLabel(cat)}
              </option>
            ))}
          </select>

          <select
            value={reviewStatusFilter}
            onChange={(e) => setReviewStatusFilter(e.target.value as ReviewStatusKey | 'ALL')}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#0B5A8E] focus:bg-white focus:outline-none"
          >
            <option value="ALL">Semua Status Review</option>
            <option value="perlu_review">Perlu Review</option>
            <option value="mendekati_jatuh_tempo">Mendekati Jatuh Tempo</option>
            <option value="review_selesai">Review Selesai</option>
            <option value="menunggu_pembaruan">Menunggu Pembaruan Tahunan</option>
            <option value="data_belum_lengkap">Data Belum Lengkap</option>
          </select>

          <div className="flex gap-2">
            <select
              value={expiryFilter}
              onChange={(e) => setExpiryFilter(e.target.value)}
              className="w-1/2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 focus:border-[#0B5A8E] focus:bg-white focus:outline-none"
            >
              <option value="ALL">Status Expired</option>
              <option value="berlaku">Berlaku</option>
              <option value="mendekati_expired">Mendekati Expired</option>
              <option value="expired">Expired</option>
              <option value="siklus_tahunan">Siklus Tahunan</option>
              <option value="data_belum_lengkap">Data Belum Lengkap</option>
            </select>
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-1/2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 focus:border-[#0B5A8E] focus:bg-white focus:outline-none"
            >
              <option value="ALL">Tahun Review</option>
              {availableYears.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main 12-Column Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="text-xs font-semibold text-slate-700">
            Menampilkan <span className="text-[#0B2D72]">{filteredRows.length}</span> dari{' '}
            {enrichedRows.length} dokumen aktif dalam wewenang Anda
          </div>
          <div className="text-[11px] text-slate-500">
            Aturan Expired: <span className="font-semibold text-slate-700">Tanggal Efektif + 3 Tahun</span> · Program Kerja &amp; Laporan Evaluasi: Siklus Tahunan
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1200px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <th className="px-4 py-3">Nomor Dokumen</th>
                <th className="px-4 py-3">Judul Dokumen</th>
                <th className="px-3 py-3">Unit</th>
                <th className="px-3 py-3">Jenis</th>
                <th className="px-3 py-3">Tgl Efektif</th>
                <th className="px-3 py-3">Review Terakhir</th>
                <th className="px-3 py-3">Jadwal Review Berikutnya</th>
                <th className="px-3 py-3">Tanggal Expired</th>
                <th className="px-3 py-3">Sisa Masa Berlaku</th>
                <th className="px-3 py-3">Status Review</th>
                <th className="px-3 py-3">Status Dokumen</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-12 text-center text-sm text-slate-500">
                    Tidak ada dokumen yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ doc, health, reviewStatus, reviewStatusLabel }) => {
                  const isAnnual = isAnnualCycleCategory(doc.category);
                  const reviewCount = doc.reviewHistory?.length ?? 0;

                  const remainingText = health.missingEffectiveDate
                    ? 'Data Belum Lengkap'
                    : isAnnual
                    ? health.annualRenewalDue
                      ? `Perlu Pembaruan ${currentYear}`
                      : `Siklus Tahun ${health.documentYear ?? currentYear}`
                    : health.daysUntilExpiry < 0
                    ? `Lewat ${Math.abs(health.daysUntilExpiry)} hari`
                    : `${health.daysUntilExpiry} hari lagi`;

                  const docStatusBadgeClass =
                    health.status === 'expired'
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : health.status === 'mendekati_expired' || health.status === 'data_belum_lengkap' || health.status === 'menunggu_pembaruan'
                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-200';

                  const reviewBadgeClass =
                    reviewStatus === 'perlu_review' || reviewStatus === 'menunggu_pembaruan'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : reviewStatus === 'mendekati_jatuh_tempo' || reviewStatus === 'data_belum_lengkap'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                  return (
                    <tr key={doc.id} className="hover:bg-sky-50/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold text-slate-800">
                        {isAnnual ? (
                          <span className="text-slate-400 italic">Tanpa Nomor ({health.documentYear ?? '-'})</span>
                        ) : (
                          doc.docNumber || <span className="text-amber-600">Belum Bernomor</span>
                        )}
                      </td>
                      <td className="px-4 py-3 max-w-[260px]">
                        <div className="font-semibold text-slate-900 line-clamp-2">{doc.title}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Versi {doc.version}
                          {reviewCount > 0 ? ` · ${reviewCount} riwayat review` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-700">{doc.unit}</td>
                      <td className="px-3 py-3 text-slate-700">{getRegulationFolderLabel(doc.category)}</td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-700">
                        {doc.effectiveDate ? (
                          formatWibDateOnly(doc.effectiveDate)
                        ) : (
                          <span className="font-semibold text-amber-700">Belum Diisi</span>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-700">
                        {doc.lastReviewedAt ? formatWibDateOnly(doc.lastReviewedAt) : '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-700">
                        {isAnnual
                          ? `Tahunan (${(health.documentYear ?? currentYear) + 1})`
                          : health.nextReviewDate
                          ? formatWibDateOnly(health.nextReviewDate)
                          : '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-medium text-slate-800">
                        {isAnnual
                          ? 'Siklus Tahunan'
                          : health.effectiveExpiryDate
                          ? formatWibDateOnly(health.effectiveExpiryDate)
                          : '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-semibold">
                        <span
                          className={
                            health.status === 'expired'
                              ? 'text-rose-700'
                              : health.status === 'mendekati_expired' || health.missingEffectiveDate
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }
                        >
                          {remainingText}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${reviewBadgeClass}`}>
                          {reviewStatusLabel}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${docStatusBadgeClass}`}>
                          {health.statusLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!isDirektur && (
                            <button
                              type="button"
                              onClick={() => openExecuteReview(doc)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0B2D72] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0B5A8E] transition"
                            >
                              <FileCheck2 className="h-3.5 w-3.5" />
                              Review
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void downloadReviewFormDocx(doc)}
                            title="Unduh Formulir Review terisi metadata dokumen (.docx)"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Form
                          </button>
                          {reviewCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setHistoryModalDoc(doc)}
                              title="Lihat Riwayat Review Tahunan"
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                            >
                              <History className="h-3.5 w-3.5" />
                              {reviewCount}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openDocumentById(doc.id)}
                            title="Buka Detail Dokumen"
                            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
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
      </div>

      {/* Modal: Laksanakan Review Dokumen */}
      {reviewModalDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-[#0B2D72] to-[#0E8D9B] px-6 py-4 text-white">
              <div>
                <h2 className="text-base font-bold">Laksanakan Review Dokumen</h2>
                <p className="text-xs text-sky-100 mt-0.5">
                  Lengkapi evaluasi tahunan &amp; unggah Formulir Review Dokumen resmi MHKN (wajib).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewModalDoc(null)}
                className="rounded-lg p-1.5 hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitReview} className="p-6 space-y-4">
              {/* Document Summary */}
              <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-4 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[#0B2D72]">
                    {reviewModalDoc.docNumber || 'Tanpa Nomor (Siklus Tahunan)'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void downloadReviewFormDocx(reviewModalDoc)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-sky-200 px-2.5 py-1 text-[11px] font-semibold text-[#0B2D72] hover:bg-sky-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh Form DOCX
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadReviewFormPdf(reviewModalDoc)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-sky-200 px-2.5 py-1 text-[11px] font-semibold text-[#0B2D72] hover:bg-sky-50"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Unduh Form PDF
                    </button>
                  </div>
                </div>
                <p className="font-semibold text-slate-900 text-sm">{reviewModalDoc.title}</p>
                <p className="text-slate-600">
                  Unit: <strong>{reviewModalDoc.unit}</strong> · Jenis:{' '}
                  <strong>{getRegulationFolderLabel(reviewModalDoc.category)}</strong> · Tanggal Efektif:{' '}
                  <strong>{reviewModalDoc.effectiveDate ? formatWibDateOnly(reviewModalDoc.effectiveDate) : 'Belum Diisi'}</strong>
                </p>
              </div>

              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Review *
                  </label>
                  <input
                    type="date"
                    required
                    value={reviewDate}
                    onChange={(e) => setReviewDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0B5A8E] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hasil Review *
                  </label>
                  <select
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value as DocumentReviewOutcome)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold focus:border-[#0B5A8E] focus:outline-none"
                  >
                    <option value="tidak_perlu_perubahan">Tidak Memerlukan Perubahan</option>
                    <option value="perlu_revisi">Memerlukan Revisi</option>
                    <option value="perlu_pembaruan">Memerlukan Pembaruan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kesesuaian dengan Kondisi Saat Ini *
                  </label>
                  <div className="flex gap-3 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="radio"
                        checked={matchesCurrentCondition}
                        onChange={() => setMatchesCurrentCondition(true)}
                      />
                      Sesuai
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="radio"
                        checked={!matchesCurrentCondition}
                        onChange={() => setMatchesCurrentCondition(false)}
                      />
                      Tidak Sesuai
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kesesuaian dengan Regulasi Terbaru *
                  </label>
                  <div className="flex gap-3 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="radio"
                        checked={matchesLatestRegulation}
                        onChange={() => setMatchesLatestRegulation(true)}
                      />
                      Sesuai
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="radio"
                        checked={!matchesLatestRegulation}
                        onChange={() => setMatchesLatestRegulation(false)}
                      />
                      Tidak Sesuai
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Reviewer *
                  </label>
                  <input
                    type="text"
                    required
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0B5A8E] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jabatan Reviewer *
                  </label>
                  <input
                    type="text"
                    required
                    value={reviewerTitle}
                    onChange={(e) => setReviewerTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0B5A8E] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Review *
                </label>
                <textarea
                  rows={3}
                  required
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Tuliskan hasil pemeriksaan isi dokumen, bagian yang sesuai, atau poin perubahan yang dibutuhkan..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0B5A8E] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Rekomendasi Tindak Lanjut *
                </label>
                <textarea
                  rows={2}
                  required
                  value={recommendation}
                  onChange={(e) => setRecommendation(e.target.value)}
                  placeholder="Contoh: Dokumen tetap berlaku sampai jadwal review tahun depan / Segera ajukan revisi bagian prosedur..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#0B5A8E] focus:outline-none"
                />
              </div>

              {/* Mandatory Filled Review Form Upload */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Upload Formulir Review Dokumen yang Telah Diisi (PDF / DOCX) * <span className="text-rose-600">(WAJIB)</span>
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-[#0B5A8E] bg-white px-4 py-3 text-xs hover:bg-sky-50/50 transition">
                    <span className="flex items-center gap-2 text-slate-700">
                      <Upload className="h-4 w-4 text-[#0B5A8E]" />
                      {formFile ? (
                        <span className="font-semibold text-emerald-700">{formFile.name}</span>
                      ) : (
                        'Pilih file Formulir Review Dokumen (.pdf, .doc, .docx)'
                      )}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx"
                      className="hidden"
                      onChange={(e) => setFormFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>

                {(outcome === 'perlu_revisi' || outcome === 'perlu_pembaruan') && (
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-xs font-bold text-amber-900 mb-1">
                      Upload Berkas Dokumen Revisi / Pembaruan (DOCX / PDF) * <span className="text-rose-600">(WAJIB untuk Revisi)</span>
                    </label>
                    <p className="text-[11px] text-amber-800 mb-2">
                      Dokumen ini akan otomatis masuk ke alur revisi yang sudah ada tanpa membuat data dokumen duplikat.
                    </p>
                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-amber-500 bg-amber-50/40 px-4 py-3 text-xs hover:bg-amber-50 transition">
                      <span className="flex items-center gap-2 text-slate-700">
                        <Upload className="h-4 w-4 text-amber-600" />
                        {revisionFile ? (
                          <span className="font-semibold text-emerald-700">{revisionFile.name}</span>
                        ) : (
                          'Pilih file Dokumen Revisi (.docx, .doc, .pdf)'
                        )}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx"
                        className="hidden"
                        onChange={(e) => setRevisionFile(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                )}
              </div>

              {outcome === 'tidak_perlu_perubahan' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[11px] text-emerald-800">
                  Hasil <strong>Tidak Memerlukan Perubahan</strong>: Tanggal Efektif dan Tanggal Expired tetap dipertahankan, riwayat review tahunan tercatat tanpa menghapus tahun sebelumnya.
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReviewModalDoc(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B2D72] to-[#0E8D9B] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? 'Menyimpan...' : 'Simpan Hasil Review Dokumen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Riwayat Review Tahunan */}
      {historyModalDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
            <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Riwayat Review Tahunan</h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {historyModalDoc.docNumber || 'Dokumen Tahunan'} · {historyModalDoc.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalDoc(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-3">
              {(historyModalDoc.reviewHistory ?? []).length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">Belum ada catatan review tahunan.</p>
              ) : (
                (historyModalDoc.reviewHistory ?? []).map((rev) => (
                  <div key={rev.id} className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#0B2D72]">
                        Review Tahun {rev.reviewYear} · {formatWibDateOnly(rev.reviewDate)}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          rev.outcome === 'tidak_perlu_perubahan'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {OUTCOME_LABELS[rev.outcome]}
                      </span>
                    </div>
                    <p className="text-slate-600">
                      Reviewer: <strong>{rev.reviewerName}</strong> ({rev.reviewerTitle}) · Kondisi saat ini:{' '}
                      <strong>{rev.matchesCurrentCondition ? 'Sesuai' : 'Tidak Sesuai'}</strong> · Regulasi:{' '}
                      <strong>{rev.matchesLatestRegulation ? 'Sesuai' : 'Tidak Sesuai'}</strong>
                    </p>
                    <p className="text-slate-800">
                      <strong>Catatan:</strong> {rev.notes}
                    </p>
                    <p className="text-slate-800">
                      <strong>Rekomendasi:</strong> {rev.recommendation}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleDownloadVaultAttachment(rev.formVaultKey, rev.formFileName)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Formulir: {rev.formFileName}
                      </button>
                      {rev.revisionFileName && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadVaultAttachment(rev.revisionVaultKey, rev.revisionFileName!)
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Revisi: {rev.revisionFileName}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => downloadReviewFormPdf(historyModalDoc, rev)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Cetak Ringkasan PDF
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

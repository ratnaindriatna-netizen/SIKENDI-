import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  Filter,
  ShieldAlert,
} from 'lucide-react';
import {
  DOCUMENT_CATEGORIES,
  HOSPITAL_UNITS,
  type DocumentCategory,
  type HospitalDocument,
  type HospitalUnit,
} from '../../types/qr';
import {
  buildDocumentExpiryTimeline,
  type ExpiryTimelineBucket,
  type ExpiryTimelineItem,
} from '../../utils/documentLogic';
import { formatWibDateOnly } from '../../utils/wibTime';

interface ExpiryTimelineSectionProps {
  documents: HospitalDocument[];
  refDate: Date;
  scopedUnits?: HospitalUnit[];
  onOpenDocument: (docId: string) => void;
  onOpenTimesheets?: () => void;
}

type BucketFilter = 'ALL' | ExpiryTimelineBucket;

const BUCKET_META: Record<
  ExpiryTimelineBucket,
  {
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
    barClass: string;
    activeChipClass: string;
  }
> = {
  expired: {
    shortLabel: 'Expired',
    badgeClass: 'bg-rose-500/14 text-rose-700 border-rose-500/30',
    dotClass: 'bg-rose-600',
    barClass: 'bg-rose-600',
    activeChipClass: 'bg-rose-600 text-white border-rose-600',
  },
  exp_1d: {
    shortLabel: '≤ 1 Hari',
    badgeClass: 'bg-rose-500/14 text-rose-700 border-rose-500/30',
    dotClass: 'bg-rose-500',
    barClass: 'bg-rose-500',
    activeChipClass: 'bg-rose-500 text-white border-rose-500',
  },
  exp_7d: {
    shortLabel: '≤ 7 Hari',
    badgeClass: 'bg-orange-500/14 text-orange-800 border-orange-500/30',
    dotClass: 'bg-orange-500',
    barClass: 'bg-orange-500',
    activeChipClass: 'bg-orange-500 text-white border-orange-500',
  },
  exp_14d: {
    shortLabel: '≤ 14 Hari',
    badgeClass: 'bg-amber-500/14 text-amber-800 border-amber-500/30',
    dotClass: 'bg-amber-500',
    barClass: 'bg-amber-500',
    activeChipClass: 'bg-amber-500 text-white border-amber-500',
  },
  exp_30d: {
    shortLabel: '≤ 30 Hari',
    badgeClass: 'bg-amber-500/12 text-amber-700 border-amber-400/30',
    dotClass: 'bg-amber-400',
    barClass: 'bg-amber-400',
    activeChipClass: 'bg-amber-600 text-white border-amber-600',
  },
  annual_review: {
    shortLabel: 'Review Tahunan',
    badgeClass: 'bg-pink-500/12 text-pink-700 border-pink-500/25',
    dotClass: 'bg-pink-500',
    barClass: 'bg-pink-500',
    activeChipClass: 'bg-pink-600 text-white border-pink-600',
  },
  active: {
    shortLabel: 'Aktif Berlaku',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25',
    dotClass: 'bg-[#00A63E]',
    barClass: 'bg-[#00A63E]',
    activeChipClass: 'bg-[#00A63E] text-white border-[#00A63E]',
  },
};

const BUCKET_ORDER: ExpiryTimelineBucket[] = [
  'expired',
  'exp_1d',
  'exp_7d',
  'exp_14d',
  'exp_30d',
  'annual_review',
  'active',
];

function formatRemainingDaysText(item: ExpiryTimelineItem): string {
  if (item.daysUntilExpiry === null) return 'Masa berlaku belum ditetapkan';
  if (item.daysUntilExpiry < 0) return `Lewat ${Math.abs(item.daysUntilExpiry)} hari`;
  if (item.daysUntilExpiry === 0) return 'Berakhir hari ini';
  return `Sisa ${item.daysUntilExpiry} hari`;
}

export const ExpiryTimelineSection: React.FC<ExpiryTimelineSectionProps> = ({
  documents,
  refDate,
  scopedUnits = HOSPITAL_UNITS,
  onOpenDocument,
  onOpenTimesheets,
}) => {
  const [bucketFilter, setBucketFilter] = useState<BucketFilter>('ALL');
  const [unitFilter, setUnitFilter] = useState<HospitalUnit | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<DocumentCategory | 'ALL'>('ALL');

  const summary = useMemo(
    () => buildDocumentExpiryTimeline(documents, refDate),
    [documents, refDate]
  );

  const filteredItems = useMemo(() => {
    return summary.items.filter((item) => {
      if (bucketFilter !== 'ALL' && item.bucket !== bucketFilter) return false;
      if (unitFilter !== 'ALL' && item.unit !== unitFilter) return false;
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      return true;
    });
  }, [summary.items, bucketFilter, unitFilter, categoryFilter]);

  return (
    <motion.section
      aria-label="Timeline Masa Berlaku Dokumen"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay: 0.28 }}
      className="ios-glass p-5 sm:p-6 transition-shadow duration-200 hover:shadow-[0_14px_38px_rgba(0,101,164,0.12)]"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200/60">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-amber-500 to-rose-500 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
            <CalendarRange className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Timeline Masa Berlaku Dokumen
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau masa berlaku dokumen terkendali, sisa hari menuju expired, serta jadwal evaluasi berkala tahunan (WIB)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Unit filter */}
          <label className="inline-flex items-center gap-1.5 rounded-full bg-white/75 border border-white/90 px-3 py-1.5 text-xs text-slate-700 shadow-xs">
            <Filter className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
            <span className="sr-only">Filter Unit</span>
            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value as HospitalUnit | 'ALL')}
              className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer pr-1"
            >
              <option value="ALL">Semua Unit</option>
              {scopedUnits.map((u) => (
                <option key={u} value={u}>
                  Unit {u}
                </option>
              ))}
            </select>
          </label>

          {/* Category filter */}
          <label className="inline-flex items-center gap-1.5 rounded-full bg-white/75 border border-white/90 px-3 py-1.5 text-xs text-slate-700 shadow-xs">
            <span className="sr-only">Filter Jenis Dokumen</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as DocumentCategory | 'ALL')}
              className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer pr-1"
            >
              <option value="ALL">Semua Jenis</option>
              {DOCUMENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>

          {onOpenTimesheets && (
            <button
              type="button"
              onClick={onOpenTimesheets}
              className="inline-flex items-center gap-1 rounded-full bg-[#0065A4]/10 hover:bg-[#0065A4]/16 text-[#0065A4] px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <span>Buka Timesheets</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 7-Bucket Timeline Filter Strip */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setBucketFilter('ALL')}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
            bucketFilter === 'ALL'
              ? 'bg-[#0065A4] text-white border-[#0065A4] shadow-sm'
              : 'bg-white/70 hover:bg-white text-slate-700 border-white/90'
          }`}
        >
          <span>Semua Dokumen</span>
          <span
            className={`font-mono text-[11px] tabular-nums rounded-full px-1.5 ${
              bucketFilter === 'ALL' ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
            }`}
          >
            {summary.totalEvaluated}
          </span>
        </button>

        {BUCKET_ORDER.map((bucket) => {
          const meta = BUCKET_META[bucket];
          const active = bucketFilter === bucket;
          const count = summary.counts[bucket];
          return (
            <button
              key={bucket}
              type="button"
              onClick={() => setBucketFilter(bucket)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
                active
                  ? `${meta.activeChipClass} shadow-sm`
                  : 'bg-white/70 hover:bg-white text-slate-700 border-white/90'
              }`}
            >
              {!active && <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />}
              <span>{meta.shortLabel}</span>
              <span
                className={`font-mono text-[11px] tabular-nums rounded-full px-1.5 ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Timeline List */}
      {filteredItems.length === 0 ? (
        <div className="mt-4 rounded-[20px] border border-dashed border-slate-300/80 bg-white/55 px-6 py-9 text-center">
          <CheckCircle2 className="w-8 h-8 text-[#00A63E] mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {summary.totalEvaluated === 0
              ? 'Belum ada dokumen rilis aktif yang tercatat pada timeline masa berlaku.'
              : 'Tidak ada dokumen pada kategori atau filter yang dipilih.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Ubah filter status, unit, atau jenis dokumen untuk meninjau dokumen lainnya.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5 max-h-[440px] overflow-y-auto dashboard-scroll pr-1">
          {filteredItems.map((item) => {
            const meta = BUCKET_META[item.bucket];
            const remainingLabel = formatRemainingDaysText(item);
            const tooltipText = [
              `${item.docNumber} · ${item.category} · Unit ${item.unit}`,
              `Terbit: ${formatWibDateOnly(item.issueDate, 'Belum dicatat')}`,
              `Berlaku: ${formatWibDateOnly(item.effectiveDate, 'Belum ditetapkan')}`,
              `Expired: ${formatWibDateOnly(item.expiryDate, 'Belum ditetapkan')}`,
              item.nextAnnualReviewDate
                ? `Jadwal Review Tahunan: ${formatWibDateOnly(item.nextAnnualReviewDate)}`
                : null,
              `Tindak Lanjut: ${item.followUpStatus}`,
            ]
              .filter(Boolean)
              .join('\n');

            return (
              <button
                key={item.docId}
                type="button"
                onClick={() => onOpenDocument(item.docId)}
                title={tooltipText}
                className="group w-full text-left rounded-[18px] border border-white/85 bg-white/68 hover:bg-white/96 hover:border-[#0065A4]/35 hover:shadow-md hover:-translate-y-0.5 p-4 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0065A4]"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  {/* Left: Timeline node + Title + Metadata */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex flex-col items-center pt-1 shrink-0" aria-hidden="true">
                      <span className={`w-3 h-3 rounded-full ring-4 ring-white shadow-xs ${meta.dotClass}`} />
                      <span className="w-px h-7 bg-slate-200/80 mt-1" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                        >
                          {item.bucket === 'expired' || item.bucket === 'exp_1d' ? (
                            <ShieldAlert className="w-3 h-3" />
                          ) : item.bucket === 'annual_review' ? (
                            <CalendarClock className="w-3 h-3" />
                          ) : null}
                          {item.bucketLabel}
                        </span>
                        <span className="rounded-full bg-slate-100/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {item.category}
                        </span>
                        <span className="rounded-full bg-[#0065A4]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0065A4]">
                          Unit {item.unit}
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm font-bold text-slate-900 group-hover:text-[#0065A4] transition-colors line-clamp-1">
                        {item.title}
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span className="font-mono font-medium text-slate-700">{item.docNumber}</span>
                        <span>Terbit: {formatWibDateOnly(item.issueDate, 'Belum dicatat')}</span>
                        <span>Berlaku: {formatWibDateOnly(item.effectiveDate, 'Belum ditetapkan')}</span>
                        <span>
                          Expired:{' '}
                          <strong className="text-slate-700">
                            {formatWibDateOnly(item.expiryDate, 'Belum ditetapkan')}
                          </strong>
                        </span>
                        {item.nextAnnualReviewDate && (
                          <span>
                            Review Tahunan: {formatWibDateOnly(item.nextAnnualReviewDate)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Remaining Days + Real Span Progress + Follow-up Status */}
                  <div className="lg:w-[270px] shrink-0 flex flex-col items-start lg:items-end gap-1.5 pl-6 lg:pl-0">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${meta.badgeClass}`}
                    >
                      {remainingLabel}
                    </span>

                    {item.elapsedProgressPct !== null ? (
                      <div className="w-full max-w-[230px]">
                        <div className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${meta.barClass}`}
                            style={{ width: `${item.elapsedProgressPct}%` }}
                          />
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
                          <span>{formatWibDateOnly(item.effectiveDate)}</span>
                          <span>{item.elapsedProgressPct}% berjalan</span>
                          <span>{formatWibDateOnly(item.expiryDate)}</span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-[10.5px] italic text-slate-400">
                        Rentang berlaku belum lengkap di database
                      </span>
                    )}

                    <p className="text-[11px] text-slate-600 lg:text-right line-clamp-1">
                      {item.followUpStatus}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </motion.section>
  );
};

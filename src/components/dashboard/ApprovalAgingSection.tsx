import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Clock3,
  FileCheck2,
  Filter,
  Hourglass,
  Info,
  UserCheck,
} from 'lucide-react';
import { HOSPITAL_UNITS, type HospitalDocument, type HospitalUnit } from '../../types/qr';
import {
  buildApprovalAgingMonitoring,
  type ApprovalAgingItem,
  type ApprovalMonitoringCategory,
} from '../../utils/documentLogic';
import { formatWibDateOnly } from '../../utils/wibTime';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';

interface ApprovalAgingSectionProps {
  documents: HospitalDocument[];
  refDate: Date;
  scopedUnits?: HospitalUnit[];
  onOpenApprovalItem: (item: ApprovalAgingItem) => void;
  onOpenApprovalQueue: () => void;
}

type CategoryFilterKey = 'ALL' | ApprovalMonitoringCategory | 'overdue';

const CATEGORY_BADGE_STYLE: Record<ApprovalMonitoringCategory, string> = {
  baru_diajukan: 'bg-slate-500/12 text-slate-700 border-slate-400/30',
  sedang_review: 'bg-[#0065A4]/12 text-[#0065A4] border-[#0065A4]/25',
  menunggu_approval: 'bg-indigo-500/12 text-indigo-700 border-indigo-500/25',
  menunggu_ttd: 'bg-amber-500/12 text-amber-800 border-amber-500/30',
};

export const ApprovalAgingSection: React.FC<ApprovalAgingSectionProps> = ({
  documents,
  refDate,
  scopedUnits = HOSPITAL_UNITS,
  onOpenApprovalItem,
  onOpenApprovalQueue,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterKey>('ALL');
  const [unitFilter, setUnitFilter] = useState<HospitalUnit | 'ALL'>('ALL');

  const summary = useMemo(
    () => buildApprovalAgingMonitoring(documents, refDate),
    [documents, refDate]
  );

  const filteredItems = useMemo(() => {
    return summary.items.filter((item) => {
      if (unitFilter !== 'ALL' && item.unit !== unitFilter) return false;
      if (categoryFilter === 'ALL') return true;
      if (categoryFilter === 'overdue') return item.isOverdue;
      return item.monitoringCategory === categoryFilter;
    });
  }, [summary.items, categoryFilter, unitFilter]);

  const filterChips: Array<{
    key: CategoryFilterKey;
    label: string;
    count: number;
    tone: string;
  }> = [
    {
      key: 'ALL',
      label: 'Semua Proses',
      count: summary.totalInProgress,
      tone: 'bg-[#0065A4] text-white border-[#0065A4]',
    },
    {
      key: 'baru_diajukan',
      label: 'Baru Diajukan / Revisi',
      count: summary.counts.baru_diajukan,
      tone: 'bg-slate-700 text-white border-slate-700',
    },
    {
      key: 'menunggu_approval',
      label: 'Menunggu Approval',
      count: summary.counts.menunggu_approval,
      tone: 'bg-indigo-600 text-white border-indigo-600',
    },
    {
      key: 'sedang_review',
      label: 'Sedang Review QR',
      count: summary.counts.sedang_review,
      tone: 'bg-[#0065A4] text-white border-[#0065A4]',
    },
    {
      key: 'menunggu_ttd',
      label: 'Menunggu TTD & Verifikasi',
      count: summary.counts.menunggu_ttd,
      tone: 'bg-amber-600 text-white border-amber-600',
    },
    {
      key: 'overdue',
      label: 'Melewati SLA',
      count: summary.counts.overdue,
      tone: 'bg-rose-600 text-white border-rose-600',
    },
  ];

  return (
    <motion.section
      aria-label="Monitoring Approval & Aging"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay: 0.24 }}
      className="ios-glass p-5 sm:p-6 transition-shadow duration-200 hover:shadow-[0_14px_38px_rgba(0,101,164,0.12)]"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200/60">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-[#0065A4] to-[#0EA5E9] text-white flex items-center justify-center shadow-md shadow-[#0065A4]/20 shrink-0">
            <Hourglass className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Monitoring Approval &amp; Aging
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau dokumen dalam proses review, persetujuan, dan tanda tangan beserta lama waktu tunggu per tahapan (WIB)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {summary.averageAgingDays !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/75 border border-white/90 px-3 py-1.5 text-xs text-slate-700 shadow-xs">
              <Clock3 className="w-3.5 h-3.5 text-[#0065A4]" />
              <span>Rata-rata aging:</span>
              <strong className="font-mono text-slate-900 tabular-nums">
                {summary.averageAgingDays} hari
              </strong>
            </span>
          )}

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

          <button
            type="button"
            onClick={onOpenApprovalQueue}
            className="inline-flex items-center gap-1 rounded-full bg-[#0065A4]/10 hover:bg-[#0065A4]/16 text-[#0065A4] px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <span>Buka Antrean Approval</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {filterChips.map((chip) => {
          const active = categoryFilter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => setCategoryFilter(chip.key)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
                active
                  ? `${chip.tone} shadow-sm`
                  : 'bg-white/70 hover:bg-white text-slate-700 border-white/90'
              }`}
            >
              <span>{chip.label}</span>
              <span
                className={`font-mono text-[11px] tabular-nums rounded-full px-1.5 py-0.25 ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {chip.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Empty State or Compact Monitoring Table */}
      {filteredItems.length === 0 ? (
        <div className="mt-4 rounded-[20px] border border-dashed border-slate-300/80 bg-white/55 px-6 py-9 text-center">
          <FileCheck2 className="w-8 h-8 text-[#00A63E] mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {summary.totalInProgress === 0
              ? 'Tidak ada dokumen yang sedang tertahan dalam proses approval.'
              : 'Tidak ada dokumen yang cocok dengan filter kategori/unit saat ini.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Seluruh dokumen pada ruang lingkup Anda berada dalam status terkendali.
          </p>
        </div>
      ) : (
        <HorizontalScrollContainer
          className="mt-4 rounded-[18px] border border-white/85 bg-white/60 overflow-hidden"
          ariaLabel="Tabel Aging dan Monitoring Approval"
        >
          <table className="w-full min-w-[780px] text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 bg-white/75 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Dokumen</th>
                <th className="py-3 px-3">Unit</th>
                <th className="py-3 px-3">Tahapan &amp; Status</th>
                <th className="py-3 px-3">PIC / Approver</th>
                <th className="py-3 px-3">Tgl Pengajuan</th>
                <th className="py-3 px-3 text-right">Aging</th>
                <th className="py-3 px-4">Tindak Lanjut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 text-xs">
              {filteredItems.map((item) => {
                const agingBadgeTone = item.isOverdue
                  ? 'bg-rose-500/14 text-rose-700 border-rose-500/30'
                  : item.agingDays !== null && item.agingDays >= 3
                  ? 'bg-amber-500/14 text-amber-800 border-amber-500/30'
                  : 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25';

                return (
                  <tr
                    key={item.docId}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenApprovalItem(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenApprovalItem(item);
                      }
                    }}
                    title={`${item.agingSourceLabel}: ${formatWibDateOnly(item.stageEnteredAt, 'Belum tercatat')}${item.slaDays ? ` · Batas SLA: ${item.slaDays} hari` : ''}`}
                    className="group cursor-pointer hover:bg-white/95 transition-colors duration-150 focus-visible:outline-none focus-visible:bg-sky-50/70"
                  >
                    <td className="py-3 px-4 max-w-[260px]">
                      <div className="flex items-start gap-2">
                        {item.isOverdue && (
                          <AlertTriangle
                            aria-label="Melewati SLA"
                            className="w-4 h-4 text-rose-600 shrink-0 mt-0.5"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 group-hover:text-[#0065A4] transition-colors line-clamp-1">
                            {item.title}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
                            {item.docNumber} · {item.category}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center rounded-full bg-slate-100/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {item.unit}
                      </span>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${CATEGORY_BADGE_STYLE[item.monitoringCategory]}`}
                      >
                        {item.monitoringCategoryLabel}
                      </span>
                      <p className="mt-1 text-[10.5px] text-slate-500">{item.stageLabel}</p>
                    </td>

                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                        <UserCheck className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
                        <span className="line-clamp-1 max-w-[165px]">{item.responsiblePic}</span>
                      </span>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600 tabular-nums">
                      {formatWibDateOnly(item.submittedDate, 'Belum dicatat')}
                    </td>

                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex flex-col items-end gap-0.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${agingBadgeTone}`}
                        >
                          {item.agingDays !== null ? `${item.agingDays} hari` : 'N/A'}
                          {item.isOverdue && ` (+${item.overdueDays}h SLA)`}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                          <Info className="w-2.5 h-2.5 shrink-0" />
                          {item.agingSource === 'stage_timestamp'
                            ? `Masuk tahap ${formatWibDateOnly(item.stageEnteredAt)}`
                            : 'Fallback tgl pengajuan'}
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-4 max-w-[210px]">
                      <p
                        className={`text-[11px] leading-snug line-clamp-2 ${
                          item.isOverdue
                            ? 'font-semibold text-rose-700'
                            : item.needsFollowUp
                            ? 'font-medium text-amber-800'
                            : 'text-slate-600'
                        }`}
                      >
                        {item.followUpReason}
                      </p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </HorizontalScrollContainer>
      )}
    </motion.section>
  );
};

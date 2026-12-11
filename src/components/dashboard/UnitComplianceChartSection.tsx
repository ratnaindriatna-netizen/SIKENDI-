import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Filter,
  HelpCircle,
  Info,
  ListOrdered,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  HOSPITAL_UNITS,
  type AccreditationItem,
  type DocumentAuditEntry,
  type HospitalDocument,
  type HospitalUnit,
} from '../../types/qr';
import {
  buildUnitComplianceChartData,
  buildUnitComplianceRanking,
  type ComplianceRankingPeriod,
  type ComplianceScoreBand,
  type UnitComplianceRankingRow,
  type UnitComplianceRow,
  type UnitComplianceStatus,
} from '../../utils/documentLogic';

interface UnitComplianceChartSectionProps {
  accreditation: AccreditationItem[];
  documents: HospitalDocument[];
  auditLogs?: DocumentAuditEntry[];
  refDate: Date;
  scopedUnits?: HospitalUnit[];
  onOpenUnitFiles: (unit: HospitalUnit) => void;
  onOpenDocument: (docId: string) => void;
  onOpenAccreditation?: () => void;
}

const SCORE_BAND_BAR_COLOR: Record<ComplianceScoreBand, string> = {
  baik: '#00A63E',
  cukup: '#D97706',
  rendah: '#E11D48',
  belum_ada_data: '#CBD5E1',
};

const SCORE_BAND_TEXT_CLASS: Record<ComplianceScoreBand, string> = {
  baik: 'text-emerald-700',
  cukup: 'text-amber-700',
  rendah: 'text-rose-700',
  belum_ada_data: 'text-slate-500',
};

const SCORE_BAND_BADGE_CLASS: Record<ComplianceScoreBand, string> = {
  baik: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25',
  cukup: 'bg-amber-500/12 text-amber-700 border-amber-500/25',
  rendah: 'bg-rose-500/12 text-rose-700 border-rose-500/25',
  belum_ada_data: 'bg-slate-200/70 text-slate-600 border-slate-300/80',
};

const FULL_STATUS_BAR_COLOR: Record<UnitComplianceStatus, string> = {
  patuh: '#00A63E',
  sebagian: '#D97706',
  perlu_tindak_lanjut: '#E11D48',
  data_belum_lengkap: '#CBD5E1',
};

const FULL_STATUS_LABEL: Record<UnitComplianceStatus, string> = {
  patuh: 'Semua terpenuhi (100%)',
  sebagian: 'Belum semua terpenuhi (50–99%)',
  perlu_tindak_lanjut: 'Banyak yang belum terpenuhi (<50%)',
  data_belum_lengkap: 'Belum ada data',
};

const FULL_STATUS_BADGE_STYLE: Record<UnitComplianceStatus, string> = {
  patuh: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25',
  sebagian: 'bg-amber-500/12 text-amber-700 border-amber-500/25',
  perlu_tindak_lanjut: 'bg-rose-500/12 text-rose-700 border-rose-500/25',
  data_belum_lengkap: 'bg-slate-200/70 text-slate-600 border-slate-300/80',
};

const PERIOD_OPTIONS: Array<{ value: ComplianceRankingPeriod; label: string }> = [
  { value: 'month', label: 'Bulan ini' },
  { value: '3months', label: '3 bulan terakhir' },
  { value: 'year', label: 'Tahun ini' },
];

export const UnitComplianceChartSection: React.FC<UnitComplianceChartSectionProps> = ({
  accreditation,
  documents,
  auditLogs = [],
  refDate,
  scopedUnits = HOSPITAL_UNITS,
  onOpenUnitFiles,
  onOpenDocument,
  onOpenAccreditation,
}) => {
  const [rankingTab, setRankingTab] = useState<'top' | 'bottom'>('top');
  const [period, setPeriod] = useState<ComplianceRankingPeriod>('month');
  const [unitFilter, setUnitFilter] = useState<HospitalUnit | 'ALL'>('ALL');
  const [showAllUnitsView, setShowAllUnitsView] = useState(false);
  const [expandedUnit, setExpandedUnit] = useState<HospitalUnit | null>(null);
  const [selectedFullUnit, setSelectedFullUnit] = useState<HospitalUnit | null>(null);
  const [showFormulaInfo, setShowFormulaInfo] = useState(false);

  const ranking = useMemo(
    () =>
      buildUnitComplianceRanking(
        accreditation,
        documents,
        auditLogs,
        period,
        refDate,
        scopedUnits
      ),
    [accreditation, documents, auditLogs, period, refDate, scopedUnits]
  );

  const fullSummary = useMemo(
    () => buildUnitComplianceChartData(accreditation, documents, refDate, scopedUnits),
    [accreditation, documents, refDate, scopedUnits]
  );

  const rankingByUnit = useMemo(() => {
    const map = new Map<HospitalUnit, UnitComplianceRankingRow>();
    for (const row of ranking.allRows) {
      map.set(row.unit, row);
    }
    return map;
  }, [ranking.allRows]);

  const activeRankedRows = useMemo(() => {
    if (unitFilter !== 'ALL') {
      const single = ranking.allRows.find((r) => r.unit === unitFilter);
      return single && single.isEligibleForRanking ? [single] : [];
    }
    return rankingTab === 'top' ? ranking.top5 : ranking.bottom5;
  }, [ranking, rankingTab, unitFilter]);

  const visibleInsufficientRows = useMemo(() => {
    if (unitFilter !== 'ALL') {
      return ranking.insufficientDataRows.filter((r) => r.unit === unitFilter);
    }
    return ranking.insufficientDataRows;
  }, [ranking.insufficientDataRows, unitFilter]);

  const displayedFullRows = useMemo(() => {
    if (unitFilter === 'ALL') return fullSummary.rows;
    return fullSummary.rows.filter((r) => r.unit === unitFilter);
  }, [fullSummary.rows, unitFilter]);

  const activeFullDetailRow = useMemo(
    () =>
      selectedFullUnit
        ? fullSummary.rows.find((r) => r.unit === selectedFullUnit) ?? null
        : null,
    [selectedFullUnit, fullSummary.rows]
  );

  const activeFullRankingMeta = useMemo(
    () => (selectedFullUnit ? rankingByUnit.get(selectedFullUnit) ?? null : null),
    [selectedFullUnit, rankingByUnit]
  );

  const toggleExpandedUnit = (unit: HospitalUnit) => {
    setExpandedUnit((prev) => (prev === unit ? null : unit));
  };

  const toggleFullUnit = (unit: HospitalUnit) => {
    setSelectedFullUnit((prev) => (prev === unit ? null : unit));
  };

  return (
    <motion.section
      aria-label="Peringkat kepatuhan unit"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay: 0.2 }}
      className="ios-glass p-5 sm:p-6 transition-shadow duration-200 hover:shadow-[0_14px_38px_rgba(0,101,164,0.12)]"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200/60">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-[#00A63E] to-[#0065A4] text-white flex items-center justify-center shadow-md shadow-[#0065A4]/20 shrink-0">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-900">Peringkat kepatuhan unit</h2>
              <button
                type="button"
                onClick={() => setShowFormulaInfo((v) => !v)}
                aria-expanded={showFormulaInfo}
                aria-label="Lihat rumus perhitungan skor kepatuhan unit"
                title="Lihat rumus skor gabungan"
                className="inline-flex items-center gap-1 rounded-full bg-slate-100/90 hover:bg-[#0065A4]/12 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-[#0065A4] transition-colors"
              >
                <Info className="w-3.5 h-3.5" />
                <span>Rumus skor</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Skor gabungan: dokumen wajib, ketepatan review, dan aktivitas akses
            </p>
          </div>
        </div>

        {/* Right Controls: Period Filter + Unit Filter + Manage Mandatory Standards */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Period Filter */}
          <label className="inline-flex items-center gap-1.5 rounded-full bg-white/80 border border-white/95 px-3 py-1.5 text-xs text-slate-700 shadow-xs">
            <Calendar className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
            <span className="sr-only">Filter Periode</span>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as ComplianceRankingPeriod)}
              className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer pr-1"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Compact Unit Filter */}
          <label className="inline-flex items-center gap-1.5 rounded-full bg-white/80 border border-white/95 px-3 py-1.5 text-xs text-slate-700 shadow-xs">
            <Filter className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
            <span className="sr-only">Filter Unit</span>
            <select
              value={unitFilter}
              onChange={(e) => {
                const next = e.target.value as HospitalUnit | 'ALL';
                setUnitFilter(next);
                if (next !== 'ALL') {
                  setExpandedUnit(next);
                  setSelectedFullUnit(next);
                } else {
                  setExpandedUnit(null);
                }
              }}
              className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer pr-1"
            >
              <option value="ALL">Semua Unit ({scopedUnits.length})</option>
              {scopedUnits.map((u) => (
                <option key={u} value={u}>
                  Unit {u}
                </option>
              ))}
            </select>
          </label>

          {onOpenAccreditation && (
            <button
              type="button"
              onClick={onOpenAccreditation}
              className="inline-flex items-center gap-1 rounded-full bg-[#0065A4]/10 hover:bg-[#0065A4]/16 text-[#0065A4] px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <span>Kelola Standar Wajib</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Formula Popover / Info Bar */}
      {showFormulaInfo && (
        <div className="mt-3 rounded-[18px] border border-[#0065A4]/20 bg-[#F0F7FC]/90 px-4 py-3 text-xs text-slate-700 flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="font-bold text-[#004E82]">
              Komponen Skor Gabungan Kepatuhan Unit (skala 0–100 · periode {ranking.periodLabel}):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-0.5 text-[11px]">
              <div className="rounded-xl bg-white/85 border border-slate-200/70 px-2.5 py-1.5">
                <span className="font-mono font-bold text-[#0065A4]">40%</span>{' '}
                <span className="font-semibold text-slate-800">Dokumen wajib STARKES</span>
              </div>
              <div className="rounded-xl bg-white/85 border border-slate-200/70 px-2.5 py-1.5">
                <span className="font-mono font-bold text-[#0065A4]">30%</span>{' '}
                <span className="font-semibold text-slate-800">Ketepatan review &amp; tidak expired</span>
              </div>
              <div className="rounded-xl bg-white/85 border border-slate-200/70 px-2.5 py-1.5">
                <span className="font-mono font-bold text-[#0065A4]">20%</span>{' '}
                <span className="font-semibold text-slate-800">Aktivitas akses (Audit Log)</span>
              </div>
              <div className="rounded-xl bg-white/85 border border-slate-200/70 px-2.5 py-1.5">
                <span className="font-mono font-bold text-[#0065A4]">10%</span>{' '}
                <span className="font-semibold text-slate-800">Kecepatan menanggapi review</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Unit dengan kurang dari 3 dokumen wajib STARKES dikelompokkan terpisah pada bagian
              &ldquo;Belum ada data&rdquo; agar peringkat tetap adil dan representatif.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFormulaInfo(false)}
            aria-label="Tutup informasi rumus skor"
            className="p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-white/70 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tabs + View Switcher + Legend */}
      <div className="mt-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!showAllUnitsView && (
            <div
              role="tablist"
              aria-label="Tab peringkat kepatuhan unit"
              className="inline-flex items-center rounded-full bg-slate-100/90 border border-slate-200/80 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={rankingTab === 'top'}
                onClick={() => setRankingTab('top')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  rankingTab === 'top'
                    ? 'bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Award className="w-3.5 h-3.5" />
                <span>5 terbaik</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rankingTab === 'bottom'}
                onClick={() => setRankingTab('bottom')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  rankingTab === 'bottom'
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>5 perlu perhatian</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowAllUnitsView((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/85 hover:bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0065A4] shadow-xs transition-colors"
          >
            {showAllUnitsView ? (
              <>
                <ListOrdered className="w-3.5 h-3.5" />
                <span>Kembali ke peringkat</span>
              </>
            ) : (
              <>
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Lihat semua unit ({fullSummary.rows.length})</span>
              </>
            )}
          </button>
        </div>

        {/* Context-appropriate Legend */}
        {!showAllUnitsView ? (
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#00A63E]" />
              Baik (skor ≥90)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
              Cukup (skor 50–89)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E11D48]" />
              Rendah (skor &lt;50)
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#00A63E]" />
              Semua terpenuhi (100%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
              Belum semua terpenuhi (50–99%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E11D48]" />
              Banyak yang belum terpenuhi (&lt;50%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
              Belum ada data
            </span>
          </div>
        )}
      </div>

      {/* ================= VIEW 1: COMPACT RANKED LIST (5 TERBAIK / 5 PERLU PERHATIAN) ================= */}
      {!showAllUnitsView ? (
        <div className="mt-4 space-y-4">
          {activeRankedRows.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-slate-300/80 bg-white/55 px-6 py-8 text-center">
              <HelpCircle className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="mt-2 text-sm font-semibold text-slate-700">
                {unitFilter !== 'ALL'
                  ? `Unit ${unitFilter} belum memenuhi syarat minimal peringkat`
                  : 'Belum ada unit dengan minimal 3 dokumen wajib STARKES'}
              </p>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                Unit membutuhkan minimal 3 persyaratan dokumen wajib pada Akreditasi STARKES untuk
                masuk ke daftar peringkat. Anda dapat membuka tampilan semua unit atau melengkapi
                standar wajib terlebih dahulu.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {activeRankedRows.map((row, idx) => {
                const score = row.compositeScore ?? 0;
                const isExpanded = expandedUnit === row.unit;
                const barColor = SCORE_BAND_BAR_COLOR[row.scoreBand];
                const rankLabel = `#${idx + 1}`;
                const tooltipText = `${row.unit}: skor ${score}/100 (${row.compliantCount} dari ${row.mandatoryCount} dokumen wajib terpenuhi, ${row.reviewTimelinessPct}% review tepat waktu, ${row.accessCount} akses pada periode ${ranking.periodLabel})`;

                return (
                  <div
                    key={row.unit}
                    className={`rounded-[18px] border transition-all ${
                      isExpanded
                        ? 'border-[#0065A4]/35 bg-white/95 shadow-md'
                        : 'border-white/85 bg-white/70 hover:bg-white/92 hover:border-[#0065A4]/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpandedUnit(row.unit)}
                      aria-expanded={isExpanded}
                      title={tooltipText}
                      className="w-full px-3.5 sm:px-4 py-3 flex items-center gap-3 sm:gap-4 text-left"
                    >
                      {/* Rank Badge */}
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs font-extrabold shrink-0 ${
                          rankingTab === 'top' && idx === 0
                            ? 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/30'
                            : rankingTab === 'bottom' && idx === 0
                            ? 'bg-rose-500/15 text-rose-700 border border-rose-500/30'
                            : 'bg-slate-100 text-slate-700 border border-slate-200/80'
                        }`}
                      >
                        {rankLabel}
                      </span>

                      {/* Unit Name */}
                      <div className="w-28 sm:w-36 shrink-0 min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          {row.unit}
                        </p>
                        <p className="text-[10.5px] text-slate-500 truncate">
                          {row.compliantCount}/{row.mandatoryCount} wajib terpenuhi
                        </p>
                      </div>

                      {/* Horizontal Colored Bar */}
                      <div className="flex-1 min-w-0">
                        <div className="h-3 w-full rounded-full bg-slate-200/75 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.max(4, Math.min(100, score))}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                      </div>

                      {/* Numeric Score + Chevron */}
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right min-w-[54px]">
                          <span
                            className={`font-mono text-sm sm:text-base font-extrabold tabular-nums ${SCORE_BAND_TEXT_CLASS[row.scoreBand]}`}
                          >
                            {score}
                          </span>
                          <span className="font-mono text-[10.5px] text-slate-400">/100</span>
                        </div>
                        <span className="text-slate-400">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </div>
                    </button>

                    {/* Expanded Breakdown */}
                    {isExpanded && (
                      <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-3">
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2">
                          <div className="rounded-[14px] border border-slate-200/70 bg-slate-50/75 p-2.5">
                            <p className="text-[11px] font-medium text-slate-500">
                              Dokumen wajib (40%)
                            </p>
                            <p className="mt-1 font-mono text-base font-extrabold text-slate-900 tabular-nums">
                              {row.mandatoryPct ?? 0}%
                            </p>
                            <p className="text-[10.5px] text-slate-500">
                              {row.compliantCount} dari {row.mandatoryCount} terpenuhi
                            </p>
                          </div>

                          <div className="rounded-[14px] border border-slate-200/70 bg-slate-50/75 p-2.5">
                            <p className="text-[11px] font-medium text-slate-500">
                              Review tepat waktu (30%)
                            </p>
                            <p className="mt-1 font-mono text-base font-extrabold text-slate-900 tabular-nums">
                              {row.reviewTimelinessPct}%
                            </p>
                            <p className="text-[10.5px] text-slate-500">
                              {row.expiredCount === 0
                                ? `${row.onTimeReviewCount}/${row.activeDocCount} dokumen tidak expired`
                                : `${row.expiredCount} dokumen expired`}
                            </p>
                          </div>

                          <div className="rounded-[14px] border border-slate-200/70 bg-slate-50/75 p-2.5">
                            <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                              <Activity className="w-3 h-3 text-[#0065A4]" />
                              <span>Akses dokumen (20%)</span>
                            </p>
                            <p className="mt-1 font-mono text-base font-extrabold text-slate-900 tabular-nums">
                              {row.accessCount}{' '}
                              <span className="text-xs font-semibold text-slate-500">akses</span>
                            </p>
                            <p className="text-[10.5px] text-slate-500">
                              Skor {row.accessScore}/100 ({ranking.periodLabel})
                            </p>
                          </div>

                          <div className="rounded-[14px] border border-slate-200/70 bg-slate-50/75 p-2.5">
                            <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-[#0065A4]" />
                              <span>Kecepatan menanggapi (10%)</span>
                            </p>
                            <p className="mt-1 font-mono text-base font-extrabold text-slate-900 tabular-nums">
                              {row.avgResponseDays !== null ? `${row.avgResponseDays} hari` : '—'}
                            </p>
                            <p className="text-[10.5px] text-slate-500">
                              {row.avgResponseDays !== null
                                ? `Skor ${row.responseSpeedScore}/100`
                                : 'Belum ada riwayat review'}
                            </p>
                          </div>
                        </div>

                        {/* Linked STARKES Mandatory Requirements */}
                        {row.requirements.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold text-slate-600">
                              Rincian Dokumen Wajib STARKES — Unit {row.unit}
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                              {row.requirements.map((req) => (
                                <div
                                  key={req.accreditationId}
                                  className="rounded-[12px] border border-slate-200/75 bg-white px-3 py-2 text-xs space-y-0.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-[11px] font-bold text-[#0065A4]">
                                      {req.standardCode} · {req.requiredCategory}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                        req.isCompliant
                                          ? 'bg-emerald-500/12 text-emerald-700'
                                          : 'bg-rose-500/12 text-rose-700'
                                      }`}
                                    >
                                      {req.isCompliant ? (
                                        <CheckCircle2 className="w-3 h-3" />
                                      ) : (
                                        <AlertCircle className="w-3 h-3" />
                                      )}
                                      {req.reasonLabel}
                                    </span>
                                  </div>
                                  <p className="font-medium text-slate-800 line-clamp-1">
                                    {req.requirementTitle}
                                  </p>
                                  {req.linkedDocId && req.linkedDocNumber ? (
                                    <button
                                      type="button"
                                      onClick={() => onOpenDocument(req.linkedDocId!)}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0065A4] hover:text-[#004E82]"
                                    >
                                      <span className="font-mono">{req.linkedDocNumber}</span>
                                      <span>— Buka dokumen</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </button>
                                  ) : (
                                    <p className="text-[10.5px] text-slate-400">
                                      Belum ada dokumen aktif tertaut.
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${SCORE_BAND_BADGE_CLASS[row.scoreBand]}`}
                          >
                            Kategori: {row.scoreBandLabel} (skor {score}/100)
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenUnitFiles(row.unit)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0065A4] hover:text-[#004E82]"
                          >
                            <span>Buka Files Unit {row.unit}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Separate "Belum ada data" Section for Units with < 3 Mandatory Docs */}
          {visibleInsufficientRows.length > 0 && (
            <div className="rounded-[18px] border border-slate-200/80 bg-slate-50/75 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-700">
                    Belum ada data ({visibleInsufficientRows.length} unit)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Unit dengan kurang dari 3 dokumen wajib STARKES ditampilkan terpisah di luar
                    daftar peringkat.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {visibleInsufficientRows.map((row) => (
                  <button
                    key={row.unit}
                    type="button"
                    onClick={() => onOpenUnitFiles(row.unit)}
                    title={
                      row.mandatoryCount > 0
                        ? `${row.unit}: ${row.compliantCount} dari ${row.mandatoryCount} dokumen wajib terpenuhi (belum mencapai minimal 3 dokumen wajib untuk peringkat)`
                        : `${row.unit}: belum ada dokumen wajib yang terdaftar`
                    }
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4] transition-colors shadow-2xs"
                  >
                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                    <span className="font-semibold">{row.unit}</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {row.mandatoryCount > 0
                        ? `${row.compliantCount}/${row.mandatoryCount} wajib`
                        : '0 wajib'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ================= VIEW 2: FULL UNIT LIST ("LIHAT SEMUA UNIT") ================= */
        <div className="mt-4">
          {fullSummary.totalMandatory === 0 ? (
            <div className="rounded-[20px] border border-dashed border-slate-300/80 bg-white/55 px-6 py-10 text-center">
              <HelpCircle className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="mt-2 text-sm font-semibold text-slate-700">
                Belum ada data dokumen wajib STARKES
              </p>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                Tambahkan persyaratan dokumen wajib per unit pada menu Akreditasi agar kepatuhan
                seluruh unit tampil di sini.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Horizontal Bar Chart of All Units */}
              <div
                className={
                  activeFullDetailRow ? 'xl:col-span-7 min-w-0' : 'xl:col-span-12 min-w-0'
                }
              >
                <div
                  className="w-full min-w-0 max-h-[520px] overflow-y-auto pr-1"
                >
                  <div
                    className="w-full min-w-[420px]"
                    style={{ height: `${Math.max(260, displayedFullRows.length * 40)}px` }}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        layout="vertical"
                        data={displayedFullRows}
                        margin={{ top: 6, right: 124, left: 4, bottom: 6 }}
                        barCategoryGap="24%"
                        onClick={(state) => {
                          const activePayload = (
                            state as { activePayload?: Array<{ payload?: UnitComplianceRow }> }
                          )?.activePayload;
                          const clickedUnit = activePayload?.[0]?.payload?.unit;
                          if (clickedUnit) {
                            toggleFullUnit(clickedUnit);
                          }
                        }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="rgba(148,163,184,0.22)"
                          horizontal={false}
                        />
                        <XAxis
                          type="number"
                          domain={[0, 100]}
                          tickFormatter={(v: number) => `${v}%`}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={{ stroke: 'rgba(148,163,184,0.35)', strokeWidth: 1 }}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="unit"
                          width={126}
                          interval={0}
                          axisLine={{ stroke: 'rgba(148,163,184,0.35)', strokeWidth: 1 }}
                          tickLine={false}
                          tick={(props) => {
                            const x = Number(props.x ?? 0);
                            const y = Number(props.y ?? 0);
                            const unitName = String(props.payload?.value ?? '') as HospitalUnit;
                            const rowMeta = displayedFullRows.find((r) => r.unit === unitName);
                            const isSelected = selectedFullUnit === unitName;
                            const label =
                              unitName.length > 17 ? `${unitName.slice(0, 16)}…` : unitName;
                            return (
                              <g
                                transform={`translate(${x},${y})`}
                                role="button"
                                tabIndex={0}
                                aria-label={`Lihat rincian kepatuhan Unit ${unitName}`}
                                style={{ cursor: 'pointer' }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFullUnit(unitName);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    toggleFullUnit(unitName);
                                  }
                                }}
                              >
                                <title>{unitName}</title>
                                <text
                                  x={-8}
                                  y={0}
                                  dy={4}
                                  textAnchor="end"
                                  fill={isSelected ? '#0065A4' : '#334155'}
                                  fontSize={11.5}
                                  fontWeight={isSelected ? 700 : 600}
                                  className="hover:fill-[#0065A4] transition-colors"
                                >
                                  {label}
                                </text>
                                {rowMeta && rowMeta.compliancePct === null && (
                                  <text
                                    x={8}
                                    y={0}
                                    dy={4}
                                    textAnchor="start"
                                    fill="#64748b"
                                    fontSize={11}
                                    fontStyle="italic"
                                    fontWeight={500}
                                  >
                                    Belum ada data
                                  </text>
                                )}
                                {rowMeta && rowMeta.compliancePct === 0 && (
                                  <text
                                    x={8}
                                    y={0}
                                    dy={4}
                                    textAnchor="start"
                                    fill="#E11D48"
                                    fontSize={11}
                                    fontWeight={700}
                                    style={{ fontVariantNumeric: 'tabular-nums' }}
                                  >
                                    0% (0/{rowMeta.mandatoryCount})
                                  </text>
                                )}
                              </g>
                            );
                          }}
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(0, 101, 164, 0.06)', radius: 8 }}
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const row = payload[0]?.payload as UnitComplianceRow | undefined;
                            if (!row) return null;
                            const rankMeta = rankingByUnit.get(row.unit);
                            return (
                              <div className="rounded-[18px] border border-white/95 bg-white/96 backdrop-blur-xl px-3.5 py-2.5 shadow-[0_14px_32px_rgba(0,101,164,0.16)] text-xs space-y-1.5 max-w-[280px]">
                                <p className="font-bold text-slate-900 leading-snug">
                                  {row.compliancePct !== null
                                    ? `${row.unit}: ${row.compliantCount} dari ${row.mandatoryCount} dokumen wajib terpenuhi (${row.compliancePct}%)`
                                    : `${row.unit}: belum ada dokumen wajib yang terdaftar`}
                                </p>
                                <span
                                  className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${FULL_STATUS_BADGE_STYLE[row.status]}`}
                                >
                                  {FULL_STATUS_LABEL[row.status]}
                                </span>
                                {rankMeta && rankMeta.compositeScore !== null && (
                                  <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                                    Skor gabungan ({ranking.periodLabel}):{' '}
                                    <span className="font-mono font-bold text-slate-900">
                                      {rankMeta.compositeScore}/100
                                    </span>{' '}
                                    · {rankMeta.accessCount} akses
                                  </p>
                                )}
                                <p className="text-[10.5px] font-semibold text-[#0065A4]">
                                  Klik untuk melihat rincian Unit {row.unit} →
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Bar
                          dataKey="chartPct"
                          barSize={20}
                          radius={[0, 8, 8, 0]}
                          cursor="pointer"
                          isAnimationActive
                          animationDuration={600}
                          animationEasing="ease-out"
                          onClick={(barData) => {
                            const clickedUnit = (barData as { unit?: HospitalUnit })?.unit;
                            if (clickedUnit) {
                              toggleFullUnit(clickedUnit);
                            }
                          }}
                        >
                          {displayedFullRows.map((entry) => (
                            <Cell
                              key={`cell-${entry.unit}`}
                              fill={FULL_STATUS_BAR_COLOR[entry.status]}
                              stroke={selectedFullUnit === entry.unit ? '#0065A4' : '#ffffff'}
                              strokeWidth={selectedFullUnit === entry.unit ? 2 : 1.5}
                            />
                          ))}
                          <LabelList
                            dataKey="chartPct"
                            content={(props) => {
                              const idx = typeof props.index === 'number' ? props.index : -1;
                              const row = idx >= 0 ? displayedFullRows[idx] : undefined;
                              if (!row || row.compliancePct === null || row.compliancePct === 0) {
                                return null;
                              }
                              const x = Number(props.x ?? 0);
                              const y = Number(props.y ?? 0);
                              const w = Number(props.width ?? 0);
                              const h = Number(props.height ?? 0);
                              return (
                                <text
                                  x={x + Math.max(0, w) + 8}
                                  y={y + h / 2}
                                  dy={4}
                                  textAnchor="start"
                                  fill="#0f172a"
                                  fontSize={11.5}
                                  fontWeight={700}
                                  style={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {`${row.compliancePct}% (${row.compliantCount}/${row.mandatoryCount})`}
                                </text>
                              );
                            }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Unit Detail Drawer in Full View */}
              {activeFullDetailRow && (
                <div className="xl:col-span-5 rounded-[20px] border border-white/90 bg-white/80 backdrop-blur-xl p-4 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200/70">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900">
                          Rincian Kepatuhan · Unit {activeFullDetailRow.unit}
                        </h3>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${FULL_STATUS_BADGE_STYLE[activeFullDetailRow.status]}`}
                        >
                          {FULL_STATUS_LABEL[activeFullDetailRow.status]}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {activeFullDetailRow.compliancePct !== null
                          ? `${activeFullDetailRow.unit}: ${activeFullDetailRow.compliantCount} dari ${activeFullDetailRow.mandatoryCount} dokumen wajib terpenuhi (${activeFullDetailRow.compliancePct}%)`
                          : 'Belum ada dokumen wajib yang terdaftar untuk unit ini'}
                      </p>
                      {activeFullRankingMeta && activeFullRankingMeta.compositeScore !== null && (
                        <p className="text-[11px] text-[#0065A4] font-semibold mt-1">
                          Skor gabungan ({ranking.periodLabel}):{' '}
                          <span className="font-mono font-bold">
                            {activeFullRankingMeta.compositeScore}/100
                          </span>{' '}
                          · Review tepat waktu {activeFullRankingMeta.reviewTimelinessPct}% ·{' '}
                          {activeFullRankingMeta.accessCount} akses
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedFullUnit(null)}
                      aria-label="Tutup rincian unit"
                      className="p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {activeFullDetailRow.requirements.length === 0 ? (
                    <div className="py-5 text-center text-xs text-slate-500">
                      Belum ada persyaratan dokumen wajib di database Akreditasi untuk Unit{' '}
                      {activeFullDetailRow.unit}.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto dashboard-scroll pr-1">
                      {activeFullDetailRow.requirements.map((req) => (
                        <div
                          key={req.accreditationId}
                          className="rounded-[14px] border border-slate-200/70 bg-white/85 p-3 text-xs space-y-1 hover:border-[#0065A4]/35 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[#0065A4]">
                              {req.standardCode} · {req.requiredCategory}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                req.isCompliant
                                  ? 'bg-emerald-500/12 text-emerald-700'
                                  : 'bg-rose-500/12 text-rose-700'
                              }`}
                            >
                              {req.isCompliant ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <AlertCircle className="w-3 h-3" />
                              )}
                              {req.reasonLabel}
                            </span>
                          </div>
                          <p className="font-semibold text-slate-800 leading-snug">
                            {req.requirementTitle}
                          </p>
                          {req.linkedDocId && req.linkedDocTitle ? (
                            <button
                              type="button"
                              onClick={() => onOpenDocument(req.linkedDocId!)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0065A4] hover:text-[#004E82] pt-0.5"
                            >
                              <span className="font-mono">{req.linkedDocNumber}</span>
                              <span>— Buka dokumen</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            <p className="text-[11px] text-slate-500">
                              Belum ada dokumen aktif tertaut pada standar ini.
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenUnitFiles(activeFullDetailRow.unit)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0065A4] hover:text-[#004E82]"
                    >
                      <span>Buka Files Unit {activeFullDetailRow.unit}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {onOpenAccreditation && (
                      <button
                        type="button"
                        onClick={onOpenAccreditation}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Buka Akreditasi →
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </motion.section>
  );
};

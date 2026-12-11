import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Compass,
  FileBarChart2,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Scale,
  ScrollText,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppStore } from '../context/AppStore';
import {
  DOCUMENT_CATEGORIES,
  type DocumentCategory,
  type HospitalUnit,
} from '../types/qr';
import {
  analyzeDocumentHealth,
  buildUnitBreakdownChartData,
  canAccessModule,
  type UnitBreakdownChartRow,
} from '../utils/documentLogic';
import { LEGACY_UNIT_CODES } from '../data/masterData';
import {
  buildMonthlyReportJson,
  exportMonthlyReportFromJsonPdf,
} from '../utils/pdfService';
import { DashboardHeroBanner } from './dashboard/DashboardHeroBanner';
import { useServerWibClock } from '../hooks/useServerWibClock';
import { formatWibDateOnly, getWibDateKey } from '../utils/wibTime';
import { UnitComplianceChartSection } from './dashboard/UnitComplianceChartSection';

const CATEGORY_ICON_STYLE: Record<
  DocumentCategory,
  { gradient: string; icon: React.ComponentType<{ className?: string }> }
> = {
  SPO: { gradient: 'from-[#0065A4] to-[#0EA5E9]', icon: FileText },
  Kebijakan: { gradient: 'from-indigo-500 to-blue-600', icon: Scale },
  Pedoman: { gradient: 'from-amber-400 to-orange-500', icon: BookOpen },
  Panduan: { gradient: 'from-[#00A63E] to-[#16A34A]', icon: Compass },
  SK: { gradient: 'from-rose-500 to-pink-600', icon: ScrollText },
  'Program Kerja': { gradient: 'from-cyan-500 to-sky-600', icon: ClipboardList },
  'Laporan Evaluasi': { gradient: 'from-violet-500 to-indigo-600', icon: FileBarChart2 },
};

export const DashboardView: React.FC = () => {
  const {
    documents: allHospitalDocuments,
    visibleDocuments: documents,
    allUnits,
    accreditation,
    umands,
    auditLogs,
    currentUser,
    jumpToDocuments,
    jumpToProject,
    setActiveModule,
    setProjectSubTab,
    openDocumentById,
    addToast,
  } = useAppStore();

  const serverNow = useServerWibClock();
  const wibDateKey = getWibDateKey(serverNow);

  const stats = useMemo(() => {
    const refDate = new Date(`${wibDateKey}T05:00:00.000Z`);
    const analyzed = documents.map((doc) => ({
      doc,
      health: analyzeDocumentHealth(doc, refDate),
    }));

    const categoryCounts = DOCUMENT_CATEGORIES.map((cat) => ({
      category: cat,
      count: documents.filter((d) => d.category === cat && d.stage !== 'archived').length,
    }));

    const activeNormal = analyzed.filter((a) => a.health.status === 'berlaku');
    const nearExpiry = analyzed.filter(
      (a) => a.health.status === 'mendekati_expired' || a.health.status === 'expired'
    );
    const annualReviewDue = analyzed.filter(
      (a) => a.doc.stage === 'evaluation' && a.health.annualReviewDue
    );
    const waitingApproval = documents.filter(
      (d) =>
        d.stage === 'kadep_review' ||
        d.stage === 'kadiv_review' ||
        d.stage === 'qr_review' ||
        d.stage === 'ready_to_print' ||
        d.stage === 'pending_verification'
    );

    // Tampilkan seluruh 34 unit terdaftar (31 master unit + 3 unit legacy) untuk semua akun login
    const allChartUnits = Array.from(
      new Set<HospitalUnit>([
        ...allUnits,
        ...(Object.keys(LEGACY_UNIT_CODES) as HospitalUnit[]),
      ])
    );

    const unitBreakdown = buildUnitBreakdownChartData(
      allHospitalDocuments,
      refDate,
      allChartUnits
    );

    const earlyWarnings = analyzed
      .filter(
        (a) =>
          a.doc.stage === 'evaluation' &&
          (a.health.expiryWindow !== null || a.health.annualReviewDue)
      )
      .sort((a, b) => a.health.daysUntilExpiry - b.health.daysUntilExpiry);

    const nonArchivedCount = Math.max(
      1,
      documents.filter((d) => d.stage !== 'archived').length
    );
    const compliancePct = Math.round((activeNormal.length / nonArchivedCount) * 100);

    return {
      categoryCounts,
      activeNormal,
      nearExpiry,
      annualReviewDue,
      waitingApproval,
      unitBreakdown,
      earlyWarnings,
      compliancePct,
    };
  }, [documents, allHospitalDocuments, wibDateKey, allUnits]);

  const canOpenTimesheets = currentUser ? canAccessModule(currentUser, 'timesheets') : false;
  const canOpenProject = currentUser ? canAccessModule(currentUser, 'project') : false;

  const monitoringRefDate = useMemo(
    () => new Date(`${wibDateKey}T05:00:00.000Z`),
    [wibDateKey]
  );

  const scopedUnits = useMemo<HospitalUnit[]>(() => {
    if (!currentUser || currentUser.role === 'admin_qr' || currentUser.role === 'direktur') {
      return allUnits;
    }
    if (currentUser.role === 'kadep' || currentUser.role === 'kadiv') {
      return currentUser.managedUnits && currentUser.managedUnits.length > 0
        ? currentUser.managedUnits
        : [currentUser.unit];
    }
    return [currentUser.unit];
  }, [currentUser, allUnits]);

  const handleDownloadMonthlyReport = () => {
    try {
      const reportJson = buildMonthlyReportJson({
        documents,
        umands,
        auditLogs,
        generatedBy: currentUser?.name ?? 'Tim QR Mayapada Hospital Kuningan',
        generatedRole: currentUser?.title ?? 'Departemen Quality & Risk',
      });
      const { fileName } = exportMonthlyReportFromJsonPdf(reportJson);
      addToast({
        type: 'success',
        title: 'Monthly Report (JSON → PDF) Diunduh',
        description: `${fileName} memuat metrik KPI, grafik unit & tren 12 bulan, serta status ${reportJson.documentStatuses.length} dokumen.`,
      });
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Membuat Monthly Report',
        description: 'Terjadi kendala saat mengonversi JSON laporan ke PDF. Silakan coba kembali.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Bright Frosted Glass Mayapada Hero Banner with Time-of-Day WIB Illustration */}
      <DashboardHeroBanner
        serverNow={serverNow}
        userName={currentUser?.name}
        title="Dashboard Pengendalian Dokumen Terintegrasi"
        subtitle="Pantau kepatuhan dokumen terkendali, proses persetujuan berjenjang & verifikasi tanda tangan manual, serta peringatan dini masa berlaku secara real-time."
        pills={[
          { label: 'Total Dokumen', value: documents.length },
          { label: 'Kepatuhan Aktif', value: `${stats.compliancePct}%` },
          { label: 'Portal UMAN', value: umands.length },
        ]}
        actions={
          <button
            type="button"
            onClick={handleDownloadMonthlyReport}
            className="inline-flex items-center gap-1.5 h-8 rounded-full bg-white/92 backdrop-blur-md border border-white/90 px-3.5 text-xs font-semibold text-[#004E82] hover:bg-white shadow-[0_4px_14px_rgba(0,45,85,0.18)] transition-all whitespace-nowrap shrink-0"
          >
            <FileDown className="w-3.5 h-3.5 text-[#0065A4]" />
            <span>Download Monthly Report</span>
          </button>
        }
      />

      {/* 4 Luminous Apple Glass Operational KPI Cards */}
      <section aria-label="Metrik Operasional Utama" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Mayapada Green (Active Controlled Docs) */}
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.05 }}
          onClick={() =>
            jumpToDocuments('files', { unit: 'ALL', category: 'ALL', statusFilter: 'berlaku' })
          }
          className="animate-kpi-breathe group relative overflow-hidden text-left rounded-[26px] bg-gradient-to-br from-[#00A63E]/92 via-[#16A34A]/90 to-emerald-500/90 backdrop-blur-xl border border-white/45 p-5 text-white shadow-[0_12px_32px_rgba(0,166,62,0.22),inset_0_1px_1px_rgba(255,255,255,0.45)] hover:shadow-[0_18px_40px_rgba(0,166,62,0.3)] hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between gap-4"
        >
          <CheckCircle2
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 w-28 h-28 text-white/15 rotate-12 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10">
            <span className="text-xs font-semibold text-emerald-50/95">
              Dokumen Berlaku (Aktif)
            </span>
            <p className="mt-2 font-mono text-4xl font-extrabold tracking-tight tabular-nums">
              {stats.activeNormal.length}
            </p>
          </div>
          <div className="relative z-10 flex items-center justify-between text-xs text-emerald-50 pt-3 border-t border-white/25">
            <span>Kepatuhan {stats.compliancePct}% terkendali</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </motion.button>

        {/* Card 2: Mayapada Blue (Waiting Approval & Release) */}
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.12 }}
          style={{ animationDelay: '0.8s' }}
          onClick={() => jumpToDocuments('approvals')}
          className="animate-kpi-breathe group relative overflow-hidden text-left rounded-[26px] bg-gradient-to-br from-[#0065A4]/94 via-[#0284C7]/90 to-[#0EA5E9]/90 backdrop-blur-xl border border-white/45 p-5 text-white shadow-[0_12px_32px_rgba(0,101,164,0.24),inset_0_1px_1px_rgba(255,255,255,0.45)] hover:shadow-[0_18px_40px_rgba(0,101,164,0.32)] hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between gap-4"
        >
          <Clock
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 w-28 h-28 text-white/15 -rotate-12 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10">
            <span className="text-xs font-semibold text-sky-50/95">
              Waiting Approval &amp; Rilis
            </span>
            <p className="mt-2 font-mono text-4xl font-extrabold tracking-tight tabular-nums">
              {stats.waitingApproval.length}
            </p>
          </div>
          <div className="relative z-10 flex items-center justify-between text-xs text-sky-50 pt-3 border-t border-white/25">
            <span>Antrean Review QR &amp; TTD</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </motion.button>

        {/* Card 3: Warm Amber (Near Expiry <6 Months) */}
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.19 }}
          style={{ animationDelay: '1.6s' }}
          onClick={() => {
            if (canOpenTimesheets) {
              setActiveModule('timesheets');
            } else {
              jumpToDocuments('files', { unit: 'ALL', category: 'ALL', statusFilter: 'warning' });
            }
          }}
          className="animate-kpi-breathe group relative overflow-hidden text-left rounded-[26px] bg-gradient-to-br from-amber-500/92 via-orange-500/90 to-amber-600/90 backdrop-blur-xl border border-white/45 p-5 text-white shadow-[0_12px_32px_rgba(245,158,11,0.22),inset_0_1px_1px_rgba(255,255,255,0.45)] hover:shadow-[0_18px_40px_rgba(245,158,11,0.3)] hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between gap-4"
        >
          <AlertTriangle
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 w-28 h-28 text-white/15 rotate-6 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10">
            <span className="text-xs font-semibold text-amber-50/95">
              Mendekati Expired (&lt;6 bln)
            </span>
            <p className="mt-2 font-mono text-4xl font-extrabold tracking-tight tabular-nums">
              {stats.nearExpiry.length}
            </p>
          </div>
          <div className="relative z-10 flex items-center justify-between text-xs text-amber-50 pt-3 border-t border-white/25">
            <span>H-6, H-3, H-1 bulan &amp; Expired</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </motion.button>

        {/* Card 4: Rose Alert (Mandatory Annual Review) */}
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.26 }}
          style={{ animationDelay: '2.4s' }}
          onClick={() => {
            if (canOpenTimesheets) {
              setActiveModule('timesheets');
            } else {
              jumpToDocuments('files', {
                unit: 'ALL',
                category: 'ALL',
                statusFilter: 'annual_review',
              });
            }
          }}
          className="animate-kpi-breathe group relative overflow-hidden text-left rounded-[26px] bg-gradient-to-br from-rose-500/92 via-pink-500/90 to-rose-600/90 backdrop-blur-xl border border-white/45 p-5 text-white shadow-[0_12px_32px_rgba(244,63,94,0.22),inset_0_1px_1px_rgba(255,255,255,0.45)] hover:shadow-[0_18px_40px_rgba(244,63,94,0.3)] hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between gap-4"
        >
          <CalendarClock
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 -bottom-4 w-28 h-28 text-white/15 -rotate-6 group-hover:scale-110 transition-transform duration-300"
          />
          <div className="relative z-10">
            <span className="text-xs font-semibold text-rose-50/95">
              Wajib Review Tahunan
            </span>
            <p className="mt-2 font-mono text-4xl font-extrabold tracking-tight tabular-nums">
              {stats.annualReviewDue.length}
            </p>
          </div>
          <div className="relative z-10 flex items-center justify-between text-xs text-rose-50 pt-3 border-t border-white/25">
            <span>Evaluasi berkala ≥ 1 tahun</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </motion.button>
      </section>

      {/* iOS Liquid Glass Category KPI Grid */}
      <section aria-label="Jumlah Dokumen per Kategori">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {stats.categoryCounts.map((item, idx) => {
            const visual = CATEGORY_ICON_STYLE[item.category];
            const CatIcon = visual.icon;
            return (
              <motion.button
                key={item.category}
                type="button"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.08 + idx * 0.04 }}
                onClick={() =>
                  jumpToDocuments('files', {
                    unit: 'ALL',
                    category: item.category,
                    statusFilter: 'ALL',
                  })
                }
                className="ios-glass group text-left px-4 py-4 hover:-translate-y-1 hover:bg-white/80 hover:shadow-[0_12px_30px_rgba(0,101,164,0.14)] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0065A4]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">{item.category}</span>
                  <span
                    className={`w-9 h-9 rounded-[14px] bg-gradient-to-br ${visual.gradient} text-white flex items-center justify-center shadow-md shrink-0 group-hover:scale-105 transition-transform`}
                  >
                    <CatIcon className="w-4 h-4" />
                  </span>
                </div>
                <span className="mt-2.5 block font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
                  {item.count}
                </span>
                <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-[#0065A4] font-semibold group-hover:translate-x-0.5 transition-transform">
                  Lihat daftar →
                </span>
              </motion.button>
            );
          })}

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.28 }}
            onClick={() => {
              setActiveModule('project');
              setProjectSubTab('umand');
            }}
            className="ios-glass group text-left px-4 py-4 hover:-translate-y-1 hover:bg-white/80 hover:shadow-[0_12px_30px_rgba(0,166,62,0.14)] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A63E]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Portal UMAN</span>
              <span className="w-9 h-9 rounded-[14px] bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white flex items-center justify-center shadow-md shrink-0 group-hover:scale-105 transition-transform">
                <FolderKanban className="w-4 h-4" />
              </span>
            </div>
            <span className="mt-2.5 block font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
              {umands.length}
            </span>
            <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-[#00A63E] font-semibold group-hover:translate-x-0.5 transition-transform">
              Buka Portal UMAN →
            </span>
          </motion.button>
        </div>
      </section>

      {/* Main Analytics Split: Early Warnings Panel (Left) + Breakdown Dokumen per Unit (Rightmost, Scrollable) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Early Warning & Synced Timesheets Panel */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.16 }}
          className="lg:col-span-5 ios-glass p-5 sm:p-6 flex flex-col transition-shadow duration-200 hover:shadow-[0_14px_38px_rgba(0,101,164,0.12)]"
        >
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-200/60">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-[14px] bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                <BellRing className="w-4 h-4" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                Notifikasi &amp; Peringatan Dini
              </h2>
            </div>
            {canOpenTimesheets && (
              <button
                type="button"
                onClick={() => setActiveModule('timesheets')}
                className="text-xs font-semibold text-[#0065A4] hover:text-[#004E82] whitespace-nowrap shrink-0"
              >
                Timesheets →
              </button>
            )}
          </div>

          <div className="mt-3 space-y-2.5 flex-1 overflow-y-auto max-h-[380px] no-scrollbar pr-0.5">
            {stats.earlyWarnings.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Seluruh dokumen aktif berada dalam masa berlaku aman.
              </div>
            ) : (
              stats.earlyWarnings.map(({ doc, health }) => {
                const isRed = health.colorTone === 'red' || health.status === 'perlu_review';
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => openDocumentById(doc.id)}
                    className="w-full text-left rounded-[18px] border border-white/85 bg-white/65 hover:bg-white/95 hover:border-[#0065A4]/30 hover:shadow-md hover:-translate-y-0.5 p-3.5 transition-all duration-200"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                          isRed
                            ? 'bg-rose-500/12 text-rose-700 border-rose-500/25'
                            : 'bg-amber-500/12 text-amber-700 border-amber-500/25'
                        }`}
                      >
                        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                          <span
                            className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                              isRed ? 'bg-rose-400' : 'bg-amber-400'
                            }`}
                          />
                          <span
                            className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
                              isRed ? 'bg-rose-500' : 'bg-amber-500'
                            }`}
                          />
                        </span>
                        {health.statusLabel}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        Exp: {formatWibDateOnly(doc.expiryDate, 'Belum ditetapkan')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-slate-900 line-clamp-1">
                      {doc.title}
                    </p>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono">{doc.docNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>Unit {doc.unit}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="mt-3 pt-3 border-t border-slate-200/60 flex items-center justify-between text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#00A63E]" />
              <span>Siap ekspor laporan bulanan JSON → PDF</span>
            </span>
            <button
              type="button"
              onClick={handleDownloadMonthlyReport}
              className="font-semibold text-[#0065A4] hover:text-[#004E82] whitespace-nowrap"
            >
              Unduh PDF →
            </button>
          </div>
        </motion.div>

        {/* Rightmost Column: Horizontal Stacked Bar Chart — Breakdown Jumlah Dokumen per Unit (Scrollable for 31+ Units) */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.22 }}
          className="lg:col-span-7 ios-glass p-5 sm:p-6 flex flex-col transition-shadow duration-200 hover:shadow-[0_14px_38px_rgba(0,101,164,0.12)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200/60">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Breakdown Jumlah Dokumen per Unit ({stats.unitBreakdown.length} Unit)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Diurutkan dari dokumen terbanyak · gulir untuk melihat seluruh unit · klik batang atau nama unit
              </p>
            </div>
            <div className="flex items-center gap-3.5 text-xs font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00A63E] ring-1 ring-black/10" />
                Aktif
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626] ring-1 ring-black/10" />
                Perhatian
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0065A4] ring-1 ring-black/10" />
                Proses
              </span>
            </div>
          </div>

          <div className="mt-4 w-full min-w-0 max-h-[460px] overflow-y-auto overflow-x-auto pr-1">
            <div
              className="w-full min-w-[440px]"
              style={{ height: `${Math.max(320, stats.unitBreakdown.length * 36)}px` }}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={stats.unitBreakdown}
                  margin={{ top: 6, right: 38, left: 4, bottom: 6 }}
                  barCategoryGap="22%"
                  onClick={(state) => {
                    const activePayload = (
                      state as { activePayload?: Array<{ payload?: UnitBreakdownChartRow }> }
                    )?.activePayload;
                    const clickedUnit = activePayload?.[0]?.payload?.unit;
                    if (clickedUnit) {
                      jumpToDocuments('files', {
                        unit: clickedUnit,
                        category: 'ALL',
                        statusFilter: 'ALL',
                      });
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
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: 'rgba(148,163,184,0.35)', strokeWidth: 1 }}
                    tickLine={false}
                    domain={[0, (dataMax: number) => Math.max(dataMax + 1, 2)]}
                  />
                  <YAxis
                    type="category"
                    dataKey="unit"
                    width={148}
                    interval={0}
                    axisLine={{ stroke: 'rgba(148,163,184,0.35)', strokeWidth: 1 }}
                    tickLine={false}
                    tick={(props) => {
                      const x = Number(props.x ?? 0);
                      const y = Number(props.y ?? 0);
                      const unitName = String(props.payload?.value ?? '') as HospitalUnit;
                      const displayLabel =
                        unitName.length > 20 ? `${unitName.slice(0, 19)}…` : unitName;
                      const rowMeta = stats.unitBreakdown.find((r) => r.unit === unitName);
                      return (
                        <g
                          transform={`translate(${x},${y})`}
                          role="button"
                          tabIndex={0}
                          aria-label={`Buka dokumen Unit ${unitName}`}
                          style={{ cursor: 'pointer' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            jumpToDocuments('files', {
                              unit: unitName,
                              category: 'ALL',
                              statusFilter: 'ALL',
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              jumpToDocuments('files', {
                                unit: unitName,
                                category: 'ALL',
                                statusFilter: 'ALL',
                              });
                            }
                          }}
                        >
                          <title>{unitName}</title>
                          <text
                            x={-8}
                            y={0}
                            dy={4}
                            textAnchor="end"
                            fill="#334155"
                            fontSize={11}
                            fontWeight={600}
                            className="hover:fill-[#0065A4] transition-colors"
                          >
                            {displayLabel}
                          </text>
                          {rowMeta && rowMeta.total === 0 && (
                            <text
                              x={8}
                              y={0}
                              dy={4}
                              textAnchor="start"
                              fill="#94a3b8"
                              fontSize={11}
                              fontWeight={700}
                              style={{ fontVariantNumeric: 'tabular-nums' }}
                            >
                              0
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
                      const row = payload[0]?.payload as UnitBreakdownChartRow | undefined;
                      if (!row) return null;
                      return (
                        <div className="rounded-[18px] border border-white/95 bg-white/96 backdrop-blur-xl px-3.5 py-2.5 shadow-[0_14px_32px_rgba(0,101,164,0.16)] text-xs space-y-1.5 min-w-[210px]">
                          <p className="font-bold text-slate-900">
                            {row.unit}: {row.total} dokumen
                          </p>
                          <p className="text-[11px] text-slate-500">
                            (Aktif {row.Aktif}, Perhatian {row.Perhatian}, Proses {row.Proses})
                          </p>
                          <div className="pt-1 border-t border-slate-100 space-y-1">
                            <div className="flex items-center justify-between gap-4">
                              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                                <span className="w-2 h-2 rounded-full bg-[#00A63E]" />
                                Aktif
                              </span>
                              <span className="font-mono font-bold text-slate-900 tabular-nums">
                                {row.Aktif}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                                <span className="w-2 h-2 rounded-full bg-[#DC2626]" />
                                Perhatian
                              </span>
                              <span className="font-mono font-bold text-[#DC2626] tabular-nums">
                                {row.Perhatian}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                                <span className="w-2 h-2 rounded-full bg-[#0065A4]" />
                                Proses
                              </span>
                              <span className="font-mono font-bold text-[#0065A4] tabular-nums">
                                {row.Proses}
                              </span>
                            </div>
                          </div>
                          <p className="pt-1 text-[10.5px] font-semibold text-[#0065A4]">
                            Klik untuk buka Files Unit {row.unit} →
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="Aktif"
                    stackId="a"
                    fill="#00A63E"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                    barSize={20}
                    cursor="pointer"
                    isAnimationActive
                    animationDuration={650}
                    animationEasing="ease-out"
                    onClick={(barData) => {
                      const clickedUnit = (barData as { unit?: HospitalUnit })?.unit;
                      if (clickedUnit) {
                        jumpToDocuments('files', {
                          unit: clickedUnit,
                          category: 'ALL',
                          statusFilter: 'ALL',
                        });
                      }
                    }}
                  >
                    <LabelList
                      dataKey="Aktif"
                      content={(props) => {
                        const val = Number(props.value ?? 0);
                        const w = Number(props.width ?? 0);
                        const x = Number(props.x ?? 0);
                        const y = Number(props.y ?? 0);
                        const h = Number(props.height ?? 0);
                        const idx = typeof props.index === 'number' ? props.index : -1;
                        const row = idx >= 0 ? stats.unitBreakdown[idx] : undefined;
                        const isRightmost = Boolean(
                          row && row.Aktif > 0 && row.Perhatian === 0 && row.Proses === 0
                        );
                        if (val <= 0) return null;
                        return (
                          <g pointerEvents="none">
                            {w >= 22 && (
                              <text
                                x={x + w / 2}
                                y={y + h / 2}
                                dy={4}
                                textAnchor="middle"
                                fill="#ffffff"
                                fontSize={11}
                                fontWeight={700}
                              >
                                {val}
                              </text>
                            )}
                            {isRightmost && row && (
                              <text
                                x={x + Math.max(0, w) + 8}
                                y={y + h / 2}
                                dy={4}
                                textAnchor="start"
                                fill="#0f172a"
                                fontSize={11}
                                fontWeight={800}
                                style={{ fontVariantNumeric: 'tabular-nums' }}
                              >
                                {row.total}
                              </text>
                            )}
                          </g>
                        );
                      }}
                    />
                  </Bar>
                  <Bar
                    dataKey="Perhatian"
                    stackId="a"
                    fill="#DC2626"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                    barSize={20}
                    cursor="pointer"
                    isAnimationActive
                    animationDuration={650}
                    animationEasing="ease-out"
                    onClick={(barData) => {
                      const clickedUnit = (barData as { unit?: HospitalUnit })?.unit;
                      if (clickedUnit) {
                        jumpToDocuments('files', {
                          unit: clickedUnit,
                          category: 'ALL',
                          statusFilter: 'ALL',
                        });
                      }
                    }}
                  >
                    <LabelList
                      dataKey="Perhatian"
                      content={(props) => {
                        const val = Number(props.value ?? 0);
                        const w = Number(props.width ?? 0);
                        const x = Number(props.x ?? 0);
                        const y = Number(props.y ?? 0);
                        const h = Number(props.height ?? 0);
                        const idx = typeof props.index === 'number' ? props.index : -1;
                        const row = idx >= 0 ? stats.unitBreakdown[idx] : undefined;
                        const isRightmost = Boolean(row && row.Perhatian > 0 && row.Proses === 0);
                        if (val <= 0) return null;
                        return (
                          <g pointerEvents="none">
                            {w >= 22 && (
                              <text
                                x={x + w / 2}
                                y={y + h / 2}
                                dy={4}
                                textAnchor="middle"
                                fill="#ffffff"
                                fontSize={11}
                                fontWeight={700}
                              >
                                {val}
                              </text>
                            )}
                            {isRightmost && row && (
                              <text
                                x={x + Math.max(0, w) + 8}
                                y={y + h / 2}
                                dy={4}
                                textAnchor="start"
                                fill="#0f172a"
                                fontSize={11}
                                fontWeight={800}
                                style={{ fontVariantNumeric: 'tabular-nums' }}
                              >
                                {row.total}
                              </text>
                            )}
                          </g>
                        );
                      }}
                    />
                  </Bar>
                  <Bar
                    dataKey="Proses"
                    stackId="a"
                    fill="#0065A4"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                    radius={[0, 6, 6, 0]}
                    barSize={20}
                    cursor="pointer"
                    isAnimationActive
                    animationDuration={650}
                    animationEasing="ease-out"
                    onClick={(barData) => {
                      const clickedUnit = (barData as { unit?: HospitalUnit })?.unit;
                      if (clickedUnit) {
                        jumpToDocuments('files', {
                          unit: clickedUnit,
                          category: 'ALL',
                          statusFilter: 'ALL',
                        });
                      }
                    }}
                  >
                    <LabelList
                      dataKey="Proses"
                      content={(props) => {
                        const val = Number(props.value ?? 0);
                        const w = Number(props.width ?? 0);
                        const x = Number(props.x ?? 0);
                        const y = Number(props.y ?? 0);
                        const h = Number(props.height ?? 0);
                        const idx = typeof props.index === 'number' ? props.index : -1;
                        const row = idx >= 0 ? stats.unitBreakdown[idx] : undefined;
                        if (val <= 0) return null;
                        return (
                          <g pointerEvents="none">
                            {w >= 22 && (
                              <text
                                x={x + w / 2}
                                y={y + h / 2}
                                dy={4}
                                textAnchor="middle"
                                fill="#ffffff"
                                fontSize={11}
                                fontWeight={700}
                              >
                                {val}
                              </text>
                            )}
                            {row && (
                              <text
                                x={x + Math.max(0, w) + 8}
                                y={y + h / 2}
                                dy={4}
                                textAnchor="start"
                                fill="#0f172a"
                                fontSize={11}
                                fontWeight={800}
                                style={{ fontVariantNumeric: 'tabular-nums' }}
                              >
                                {row.total}
                              </text>
                            )}
                          </g>
                        );
                      }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </motion.div>
      </section>

      {/* Peringkat Kepatuhan Unit */}
      <UnitComplianceChartSection
        accreditation={accreditation}
        documents={documents}
        auditLogs={auditLogs}
        refDate={monitoringRefDate}
        scopedUnits={scopedUnits}
        onOpenUnitFiles={(unit) =>
          jumpToDocuments('files', {
            unit,
            category: 'ALL',
            statusFilter: 'ALL',
          })
        }
        onOpenDocument={openDocumentById}
        onOpenAccreditation={
          canOpenProject && currentUser?.role !== 'direktur'
            ? () => jumpToProject('akreditasi')
            : undefined
        }
      />
    </div>
  );
};

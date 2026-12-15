import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppStore } from '../../context/AppStore';
import { type HospitalUnit } from '../../types/qr';
import {
  analyzeDocumentHealth,
  buildDepartmentActivity12m,
  buildMonthlyUsageTrends,
  formatDisplayDocNumber,
} from '../../utils/documentLogic';

export const DocumentAnalyticsTab: React.FC = () => {
  const { visibleDocuments: documents, auditLogs, allUnits } = useAppStore();
  const [trendUnit, setTrendUnit] = useState<HospitalUnit | 'ALL'>('ALL');
  const [deptMetric, setDeptMetric] = useState<'all' | 'views' | 'downloads' | 'approvals'>('all');

  const monthlyData = useMemo(
    () => buildMonthlyUsageTrends(documents, auditLogs, trendUnit),
    [documents, auditLogs, trendUnit]
  );

  const deptData = useMemo(
    () => buildDepartmentActivity12m(documents, auditLogs),
    [documents, auditLogs]
  );

  const kpis = useMemo(() => {
    const totalViews12m = monthlyData.reduce((s, m) => s + m.views, 0);
    const totalDownloads12m = monthlyData.reduce((s, m) => s + m.downloads, 0);
    const totalUpdates12m = monthlyData.reduce((s, m) => s + m.updates, 0);
    const mostActiveDept = [...deptData].sort((a, b) => b.totalActivity - a.totalActivity)[0];
    const nonArchived = documents.filter((d) => d.stage !== 'archived');
    const compliantCount = nonArchived.filter(
      (d) => analyzeDocumentHealth(d).status === 'berlaku'
    ).length;
    const compliancePct =
      nonArchived.length > 0 ? Math.round((compliantCount / nonArchived.length) * 100) : 0;

    return {
      totalViews12m,
      totalDownloads12m,
      totalUpdates12m,
      mostActiveDept,
      compliancePct,
    };
  }, [monthlyData, deptData, documents]);

  const topDocuments = useMemo(() => {
    return [...documents]
      .filter((d) => d.stage !== 'archived')
      .sort((a, b) => b.visitorsCount - a.visitorsCount)
      .slice(0, 6);
  }, [documents]);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section aria-label="Ringkasan Analitik 12 Bulan" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Total Akses Lihat (12 Bln)</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.totalViews12m.toLocaleString('id-ID')}
          </p>
          <span className="mt-0.5 block text-[11px] text-slate-500">
            {trendUnit === 'ALL' ? 'Seluruh unit RS' : `Filter Unit ${trendUnit}`}
          </span>
        </div>

        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Unduhan Control Copy (12 Bln)</span>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0065A4] tabular-nums">
            {kpis.totalDownloads12m.toLocaleString('id-ID')}
          </p>
          <span className="mt-0.5 block text-[11px] text-slate-500">
            Termasuk pratinjau &amp; salinan PDF
          </span>
        </div>

        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Unit Paling Aktif</span>
          <p className="mt-1 text-xl font-bold text-[#00A63E] truncate">
            {kpis.mostActiveDept?.unit ?? '-'}
          </p>
          <span className="mt-0.5 block font-mono text-[11px] text-slate-500 tabular-nums">
            {kpis.mostActiveDept?.totalActivity ?? 0} aktivitas tercatat
          </span>
        </div>

        <div className="glass-panel p-4">
          <span className="text-xs font-semibold text-slate-500">Revisi &amp; Pembaruan (12 Bln)</span>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {kpis.totalUpdates12m}
          </p>
          <span className="mt-0.5 block text-[11px] text-slate-500">
            Kepatuhan dokumen aktif: {kpis.compliancePct}%
          </span>
        </div>
      </section>

      {/* Chart 1: 12-Month Document Usage Trend */}
      <section className="glass-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Tren Penggunaan Dokumen (12 Bulan Terakhir)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Perbandingan bulanan aktivitas akses lihat, unduhan Control Copy, dan pembaruan/review
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0065A4]" />
                Dilihat
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00A63E]" />
                Diunduh
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                Revisi / Review
              </span>
            </div>

            <select
              aria-label="Filter unit untuk tren 12 bulan"
              value={trendUnit}
              onChange={(e) => setTrendUnit(e.target.value as HospitalUnit | 'ALL')}
              className="rounded-full border border-slate-200/90 bg-white/85 px-3.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
            >
              <option value="ALL">Semua Unit</option>
              {allUnits.map((u) => (
                <option key={u} value={u}>
                  Unit {u}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="h-72 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={monthlyData}
              margin={{ top: 8, right: 16, left: -12, bottom: 4 }}
            >
              <defs>
                <linearGradient id="gradViews" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0065A4" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#0065A4" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gradDownloads" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#00A63E" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#00A63E" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="monthLabel"
                interval={0}
                tick={{ fontSize: 10, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#475569' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: '16px',
                  border: '1px solid rgba(255,255,255,0.8)',
                  backgroundColor: 'rgba(255,255,255,0.92)',
                  backdropFilter: 'blur(12px)',
                  fontSize: '12px',
                  boxShadow: '0 8px 24px rgba(0, 101, 164, 0.12)',
                }}
              />
              <Area
                type="monotone"
                dataKey="views"
                name="Dilihat / Pratinjau"
                stroke="#0065A4"
                strokeWidth={2.5}
                fill="url(#gradViews)"
              />
              <Area
                type="monotone"
                dataKey="downloads"
                name="Unduhan Control Copy"
                stroke="#00A63E"
                strokeWidth={2.5}
                fill="url(#gradDownloads)"
              />
              <Area
                type="monotone"
                dataKey="updates"
                name="Revisi / Approval"
                stroke="#f59e0b"
                strokeWidth={2}
                fill="none"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Bottom Split: Department-Specific Activity (12m) + Top Accessed Documents */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Department-Specific Activity Chart */}
        <div className="lg:col-span-7 glass-panel p-5 sm:p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Aktivitas Dokumen per Departemen (12 Bulan)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Rincian kunjungan, unduhan, persetujuan, dan pembaruan masing-masing unit kerja
              </p>
            </div>

            <div className="ios-segmented flex items-center gap-1 p-1 shrink-0">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'views', label: 'Lihat' },
                  { id: 'downloads', label: 'Unduh' },
                  { id: 'approvals', label: 'Approval' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDeptMetric(opt.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-all whitespace-nowrap ${
                    deptMetric === opt.id
                      ? 'bg-white text-[#0065A4] shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={deptData}
                margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="shortUnit"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  labelFormatter={(_label, payload) => payload?.[0]?.payload?.unit ?? _label}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                  }}
                />
                {(deptMetric === 'all' || deptMetric === 'views') && (
                  <Bar
                    dataKey="views"
                    name="Kunjungan / Lihat"
                    stackId={deptMetric === 'all' ? 'a' : undefined}
                    fill="#0065A4"
                    maxBarSize={32}
                  />
                )}
                {(deptMetric === 'all' || deptMetric === 'downloads') && (
                  <Bar
                    dataKey="downloads"
                    name="Unduhan"
                    stackId={deptMetric === 'all' ? 'a' : undefined}
                    fill="#00A63E"
                    maxBarSize={32}
                  />
                )}
                {(deptMetric === 'all' || deptMetric === 'approvals') && (
                  <Bar
                    dataKey="approvals"
                    name="Review & Approval"
                    stackId={deptMetric === 'all' ? 'a' : undefined}
                    fill="#f59e0b"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={32}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Top Accessed Documents */}
        <div className="lg:col-span-5 glass-panel p-5 sm:p-6 flex flex-col">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-900">Dokumen Paling Sering Diakses</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Peringkat regulasi rujukan utama berdasarkan total kunjungan staf rumah sakit
            </p>
          </div>

          <div className="mt-3 divide-y divide-slate-100 flex-1">
            {topDocuments.map((doc, idx) => {
              const maxVisitors = Math.max(1, topDocuments[0]?.visitorsCount ?? 1);
              const pct = Math.round((doc.visitorsCount / maxVisitors) * 100);
              return (
                <div key={doc.id} className="py-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 line-clamp-1">
                        {idx + 1}. {doc.title}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {formatDisplayDocNumber(doc)
                          ? `${formatDisplayDocNumber(doc)} · `
                          : ''}
                        {doc.unit}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#0065A4] tabular-nums whitespace-nowrap shrink-0">
                      {doc.visitorsCount}x
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200/70 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};

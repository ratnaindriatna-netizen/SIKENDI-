import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileSearch,
  FileSpreadsheet,
  FileText,
  History,
  RotateCcw,
  Search,
  User,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import {
  type AuditActionType,
  type DocumentAuditEntry,
  type HospitalUnit,
} from '../types/qr';
import {
  buildDocumentVisitList,
  filterAuditLogs,
  UNKNOWN_VISIT_UNIT_LABEL,
} from '../utils/documentLogic';
import { exportAuditLogsToExcel } from '../utils/excelService';
import {
  compareTimestampsAsc,
  compareTimestampsDesc,
  formatWibDateTime,
  getWibDateKey,
} from '../utils/wibTime';
import { PageHeroBanner } from './PageHeroBanner';
import { HorizontalScrollContainer } from './HorizontalScrollContainer';

const ACTION_OPTIONS: Array<{ value: AuditActionType | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Semua Aktivitas' },
  { value: 'view', label: 'Melihat Dokumen' },
  { value: 'preview', label: 'Pratinjau PDF' },
  { value: 'download', label: 'Unduh Salinan' },
  { value: 'create', label: 'Input Dokumen' },
  { value: 'edit', label: 'Edit Dokumen' },
  { value: 'review', label: 'Tinjauan QR' },
  { value: 'approval', label: 'Persetujuan & TTD' },
  { value: 'release', label: 'Rilis & Distribusi' },
  { value: 'status_change', label: 'Perubahan Status' },
];

const ACTION_STYLE: Record<AuditActionType, string> = {
  view: 'bg-slate-500/10 text-slate-700 border-slate-500/20',
  preview: 'bg-[#0065A4]/12 text-[#004E82] border-[#0065A4]/25',
  download: 'bg-sky-500/12 text-sky-800 border-sky-500/25',
  create: 'bg-[#00A63E]/12 text-[#008532] border-[#00A63E]/25',
  edit: 'bg-amber-500/12 text-amber-700 border-amber-500/25',
  review: 'bg-[#0065A4]/12 text-[#004E82] border-[#0065A4]/25',
  approval: 'bg-[#00A63E]/12 text-[#008532] border-[#00A63E]/25',
  release: 'bg-[#00A63E]/12 text-[#008532] border-[#00A63E]/25',
  status_change: 'bg-rose-500/12 text-rose-700 border-rose-500/25',
};

const ACTION_DOT_STYLE: Record<AuditActionType, string> = {
  view: 'bg-slate-400',
  preview: 'bg-[#0065A4]',
  download: 'bg-sky-500',
  create: 'bg-[#00A63E]',
  edit: 'bg-amber-500',
  review: 'bg-[#0065A4]',
  approval: 'bg-[#00A63E]',
  release: 'bg-[#00A63E]',
  status_change: 'bg-rose-500',
};

interface GroupedDocumentAudit {
  groupKey: string;
  docId: string;
  docNumber: string;
  docTitle: string;
  docUnit: HospitalUnit;
  entries: DocumentAuditEntry[];
  latestEntry: DocumentAuditEntry;
}

export const AuditLogView: React.FC = () => {
  const { currentUser, documents, auditLogs, allUnits, addToast } = useAppStore();
  const [activeTab, setActiveTab] = useState<'visits' | 'activity'>('visits');
  const [visitQuery, setVisitQuery] = useState('');
  const [visitUnitFilter, setVisitUnitFilter] = useState<string>('ALL');
  const [visitDateFrom, setVisitDateFrom] = useState('');
  const [visitDateTo, setVisitDateTo] = useState('');
  const [expandedVisitDocIds, setExpandedVisitDocIds] = useState<Record<string, boolean>>({});
  const [actionFilter, setActionFilter] = useState<AuditActionType | 'ALL'>('ALL');
  const [unitFilter, setUnitFilter] = useState<HospitalUnit | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const allVisitedDocuments = useMemo(
    () => buildDocumentVisitList(documents, auditLogs),
    [documents, auditLogs]
  );

  const availableVisitUnits = useMemo(() => {
    const unitSet = new Set<string>(allUnits);
    let hasUnknown = false;
    for (const row of allVisitedDocuments) {
      for (const u of row.accessingUnits) {
        if (u.unit === UNKNOWN_VISIT_UNIT_LABEL) {
          hasUnknown = true;
        } else {
          unitSet.add(u.unit);
        }
      }
      if (row.legacyUnattributedCount > 0) {
        hasUnknown = true;
      }
    }
    const list = Array.from(unitSet);
    if (hasUnknown) {
      list.push(UNKNOWN_VISIT_UNIT_LABEL);
    }
    return list;
  }, [allVisitedDocuments, allUnits]);

  const filteredVisits = useMemo(
    () =>
      buildDocumentVisitList(documents, auditLogs, {
        query: visitQuery,
        unit: visitUnitFilter,
        dateFrom: visitDateFrom,
        dateTo: visitDateTo,
      }),
    [documents, auditLogs, visitQuery, visitUnitFilter, visitDateFrom, visitDateTo]
  );

  const filtered = useMemo(
    () =>
      filterAuditLogs(auditLogs, {
        action: actionFilter,
        unit: unitFilter,
        query,
        dateFrom,
        dateTo,
      }),
    [auditLogs, actionFilter, unitFilter, query, dateFrom, dateTo]
  );

  // Group audit log entries per document; timeline inside each document is chronological ascending
  const groupedDocuments = useMemo<GroupedDocumentAudit[]>(() => {
    const map = new Map<string, DocumentAuditEntry[]>();
    for (const entry of filtered) {
      const key = entry.docId || entry.docNumber || entry.docTitle;
      const existing = map.get(key);
      if (existing) {
        existing.push(entry);
      } else {
        map.set(key, [entry]);
      }
    }

    const groups: GroupedDocumentAudit[] = [];
    for (const [groupKey, list] of map.entries()) {
      const chronological = [...list].sort((a, b) => compareTimestampsAsc(a.timestamp, b.timestamp));
      const latestEntry = chronological[chronological.length - 1];
      groups.push({
        groupKey,
        docId: latestEntry.docId,
        docNumber: latestEntry.docNumber,
        docTitle: latestEntry.docTitle,
        docUnit: latestEntry.docUnit,
        entries: chronological,
        latestEntry,
      });
    }

    // Sort document groups so most recently active documents appear first
    return groups.sort((a, b) =>
      compareTimestampsDesc(a.latestEntry.timestamp, b.latestEntry.timestamp)
    );
  }, [filtered]);

  const summary = useMemo(() => {
    const viewPreview = auditLogs.filter(
      (l) => l.action === 'view' || l.action === 'preview'
    ).length;
    const editsCreates = auditLogs.filter(
      (l) => l.action === 'create' || l.action === 'edit'
    ).length;
    const approvals = auditLogs.filter(
      (l) => l.action === 'review' || l.action === 'approval' || l.action === 'release'
    ).length;
    const statusChanges = auditLogs.filter((l) => l.action === 'status_change').length;
    return { viewPreview, editsCreates, approvals, statusChanges };
  }, [auditLogs]);

  // Visible to Admin QR and Direktur (view & download only)
  if (currentUser?.role !== 'admin_qr' && currentUser?.role !== 'direktur') {
    return null;
  }

  const hasActiveFilter =
    actionFilter !== 'ALL' ||
    unitFilter !== 'ALL' ||
    query.trim() !== '' ||
    dateFrom !== '' ||
    dateTo !== '';

  const hasActiveVisitFilter =
    visitQuery.trim() !== '' ||
    visitUnitFilter !== 'ALL' ||
    visitDateFrom !== '' ||
    visitDateTo !== '';

  const resetFilters = () => {
    setActionFilter('ALL');
    setUnitFilter('ALL');
    setQuery('');
    setDateFrom('');
    setDateTo('');
  };

  const resetVisitFilters = () => {
    setVisitQuery('');
    setVisitUnitFilter('ALL');
    setVisitDateFrom('');
    setVisitDateTo('');
  };

  const toggleVisitRow = (docId: string) => {
    setExpandedVisitDocIds((prev) => ({ ...prev, [docId]: !prev[docId] }));
  };

  const toggleGroup = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allExpanded =
    groupedDocuments.length > 0 &&
    groupedDocuments.every((g) => Boolean(expandedKeys[g.groupKey]));

  const toggleAllGroups = () => {
    if (allExpanded) {
      setExpandedKeys({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of groupedDocuments) {
        next[g.groupKey] = true;
      }
      setExpandedKeys(next);
    }
  };

  const handleExportExcel = () => {
    try {
      const fileName = exportAuditLogsToExcel(filtered);
      addToast({
        type: 'success',
        title: 'Audit Log Diekspor ke Excel (.xlsx)',
        description: `${fileName} berhasil diunduh (${filtered.length} baris log + Ringkasan Aksi).`,
      });
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Mengekspor Excel',
        description: 'Terjadi kendala saat membuat berkas .xlsx Audit Log.',
      });
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Waktu',
      'Pengguna',
      'Jabatan',
      'Unit Pengguna',
      'Aksi',
      'Nomor Dokumen',
      'Judul Dokumen',
      'Unit Dokumen',
      'Status Sebelum',
      'Status Sesudah',
      'Keterangan',
    ];
    const escapeCell = (val?: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((e) =>
      [
        formatWibDateTime(e.timestamp),
        e.actorName,
        e.actorRole,
        e.actorUnit,
        e.actionLabel,
        e.docNumber,
        e.docTitle,
        e.docUnit,
        e.previousStatus ?? '',
        e.newStatus ?? '',
        e.details,
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `MHKN_Document_Audit_Log_${getWibDateKey(new Date())}.csv`;
    window.document.body.appendChild(a);
    a.click();
    window.document.body.removeChild(a);
    URL.revokeObjectURL(url);

    addToast({
      type: 'success',
      title: 'Audit Log Diekspor (CSV)',
      description: `${filtered.length} catatan jejak audit berhasil diunduh.`,
    });
  };

  return (
    <div data-sikendi-corporate="true" className="space-y-6 min-w-0 max-w-full">
      <PageHeroBanner
        eyebrow="Kepatuhan & Jejak Audit Sistem · Khusus Admin QR MHKN"
        title="Document Audit Log"
        subtitle="Jejak aktivitas dikelompokkan per dokumen dengan urutan timeline kronologis. Klik nama dokumen untuk menelusuri seluruh riwayat melihat, pratinjau PDF, edit, persetujuan, hingga rilis."
        pills={[
          { label: 'Total Catatan', value: `${auditLogs.length} log` },
          { label: 'Dokumen Tampil', value: `${groupedDocuments.length} dokumen` },
          { label: 'Aktivitas Tampil', value: `${filtered.length} entri` },
        ]}
        actions={
          <>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 rounded-full bg-white/18 backdrop-blur-md border border-white/35 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/28 transition-all whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-white/95 hover:bg-white px-5 py-2 text-xs sm:text-sm font-bold text-[#0065A4] shadow-lg shadow-[#004E82]/20 hover:-translate-y-0.5 transition-all whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#00A63E]" />
              <span>Ekspor Excel (.xlsx)</span>
            </button>
          </>
        }
      />

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="ios-glass p-4">
          <span className="text-xs font-semibold text-slate-500">Dokumen Dikunjungi</span>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#0065A4] tabular-nums">
            {allVisitedDocuments.length}
          </p>
        </div>
        <div className="ios-glass p-4">
          <span className="text-xs font-semibold text-slate-500">Total Catatan Audit</span>
          <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
            {auditLogs.length}
          </p>
        </div>
        <div className="ios-glass p-4">
          <span className="text-xs font-semibold text-slate-500">Review, Approval &amp; Rilis</span>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#00A63E] tabular-nums">
            {summary.approvals}
          </p>
        </div>
        <div className="ios-glass p-4">
          <span className="text-xs font-semibold text-slate-500">Edit &amp; Perubahan Status</span>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-600 tabular-nums">
            {summary.editsCreates + summary.statusChanges}
          </p>
        </div>
      </div>

      {/* View Switcher: Dokumen Visit (List Table) vs Jejak Aktivitas per Dokumen */}
      <div className="ios-glass p-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('visits')}
          aria-pressed={activeTab === 'visits'}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-all ${
            activeTab === 'visits'
              ? 'bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
              : 'text-slate-700 hover:bg-white/80'
          }`}
        >
          <Eye className="w-4 h-4" />
          <span>Dokumen Visit</span>
          <span
            className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
              activeTab === 'visits'
                ? 'bg-white/25 text-white'
                : 'bg-[#0065A4]/10 text-[#004E82]'
            }`}
          >
            {allVisitedDocuments.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('activity')}
          aria-pressed={activeTab === 'activity'}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-all ${
            activeTab === 'activity'
              ? 'bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
              : 'text-slate-700 hover:bg-white/80'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Jejak Aktivitas per Dokumen</span>
          <span
            className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
              activeTab === 'activity'
                ? 'bg-white/25 text-white'
                : 'bg-slate-200/80 text-slate-700'
            }`}
          >
            {groupedDocuments.length}
          </span>
        </button>
      </div>

      {/* TAB 1: DOKUMEN VISIT (CLEAN LIST / TABLE — NO BAR CHART) */}
      {activeTab === 'visits' && (
        <div className="space-y-4">
          <div className="ios-glass p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#0065A4] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={visitQuery}
                  onChange={(e) => setVisitQuery(e.target.value)}
                  placeholder="Cari judul dokumen, kode, jenis, unit yang mengakses, atau nama pengguna..."
                  aria-label="Cari daftar Dokumen Visit"
                  className="w-full rounded-full border border-white/90 bg-white/80 pl-10 pr-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0065A4]/20"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative inline-flex items-center">
                  <Building2 className="w-3.5 h-3.5 text-[#0065A4] absolute left-3 pointer-events-none" />
                  <select
                    aria-label="Filter unit yang mengakses dokumen"
                    value={visitUnitFilter}
                    onChange={(e) => setVisitUnitFilter(e.target.value)}
                    className="rounded-full border border-white/90 bg-white/85 pl-8 pr-3.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-[#0065A4] focus:outline-none"
                  >
                    <option value="ALL">Semua Unit Pengakses</option>
                    {availableVisitUnits.map((unitName) => (
                      <option key={unitName} value={unitName}>
                        {unitName === UNKNOWN_VISIT_UNIT_LABEL
                          ? UNKNOWN_VISIT_UNIT_LABEL
                          : `Unit ${unitName}`}
                      </option>
                    ))}
                  </select>
                </div>

                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <Calendar className="w-3.5 h-3.5 text-[#0065A4]" />
                  <span>Tanggal:</span>
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <span>Dari</span>
                  <input
                    type="date"
                    value={visitDateFrom}
                    onChange={(e) => setVisitDateFrom(e.target.value)}
                    aria-label="Filter tanggal kunjungan mulai"
                    className="rounded-full border border-white/90 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <span>Sampai</span>
                  <input
                    type="date"
                    value={visitDateTo}
                    onChange={(e) => setVisitDateTo(e.target.value)}
                    aria-label="Filter tanggal kunjungan akhir"
                    className="rounded-full border border-white/90 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
                  />
                </label>
                {hasActiveVisitFilter && (
                  <button
                    type="button"
                    onClick={resetVisitFilters}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-semibold text-[#0065A4] hover:bg-slate-50 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="ios-glass overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/70 bg-white/60 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Daftar Dokumen Visit ({filteredVisits.length} dokumen)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Diurutkan dari waktu kunjungan terbaru (WIB). Unit pengakses dicatat otomatis dari akun yang login — klik baris untuk melihat rincian per unit.
                </p>
              </div>
            </div>

            {filteredVisits.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2.5">
                <FileSearch className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">
                  Belum ada data kunjungan dokumen yang sesuai filter saat ini.
                </p>
                <p className="text-xs text-slate-500">
                  Coba ubah kata kunci pencarian, pilihan unit pengakses, atau rentang tanggal kunjungan.
                </p>
                {hasActiveVisitFilter && (
                  <button
                    type="button"
                    onClick={resetVisitFilters}
                    className="rounded-full border border-white/90 bg-white px-4 py-1.5 text-xs font-semibold text-[#0065A4] hover:shadow-xs"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
            ) : (
              <HorizontalScrollContainer
                ariaLabel="Tabel kunjungan dokumen"
                hintLabel="Geser tabel audit kunjungan"
              >
                <table className="w-full min-w-[960px] text-left border-collapse">
                  <thead className="bg-white/60 border-b border-slate-200/70 text-xs text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Judul Dokumen</th>
                      <th className="py-3 px-3 font-semibold">Kode</th>
                      <th className="py-3 px-3 font-semibold">Jenis</th>
                      <th className="py-3 px-3 font-semibold">Unit yang Mengakses</th>
                      <th className="py-3 px-3 font-semibold">Pengguna</th>
                      <th className="py-3 px-3 font-semibold text-right">Kunjungan</th>
                      <th className="py-3 px-4 font-semibold text-right">Kunjungan Terakhir (WIB)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                    {filteredVisits.map((row) => {
                      const isExpanded = Boolean(expandedVisitDocIds[row.docId]);
                      const extraUnitsCount = Math.max(0, row.accessingUnits.length - 1);
                      const isUnknownPrimary =
                        row.primaryAccessingUnit === UNKNOWN_VISIT_UNIT_LABEL;
                      const isUnknownUser = row.lastAccessedBy === UNKNOWN_VISIT_UNIT_LABEL;
                      const extraUsersCount = Math.max(0, row.distinctUserCount - 1);

                      return (
                        <React.Fragment key={row.docId}>
                          <tr
                            onClick={() => toggleVisitRow(row.docId)}
                            role="button"
                            tabIndex={0}
                            aria-expanded={isExpanded}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleVisitRow(row.docId);
                              }
                            }}
                            className={`cursor-pointer transition-colors ${
                              isExpanded ? 'bg-[#0065A4]/[0.04]' : 'hover:bg-white/75'
                            }`}
                          >
                            <td className="py-3.5 px-4 max-w-xs">
                              <div className="flex items-start gap-2">
                                <span className="mt-0.5 text-slate-400 shrink-0">
                                  {isExpanded ? (
                                    <ChevronDown className="w-4 h-4 text-[#0065A4]" />
                                  ) : (
                                    <ChevronRight className="w-4 h-4" />
                                  )}
                                </span>
                                <FileText className="w-4 h-4 text-[#0065A4] shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 leading-snug">
                                    {row.docTitle}
                                  </p>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    Pemilik: Unit {row.unit}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-3 font-mono text-xs font-semibold text-[#004E82] whitespace-nowrap">
                              {row.docNumber}
                            </td>
                            <td className="py-3.5 px-3 whitespace-nowrap">
                              <span className="inline-flex items-center rounded-full border border-[#0065A4]/20 bg-[#0065A4]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#004E82]">
                                {row.categoryLabel}
                              </span>
                            </td>
                            <td className="py-3.5 px-3 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                    isUnknownPrimary
                                      ? 'border-slate-200 bg-slate-100/80 text-slate-500 italic'
                                      : 'border-[#0065A4]/25 bg-sky-50/90 text-[#004E82]'
                                  }`}
                                >
                                  <Building2 className="w-3 h-3 shrink-0" />
                                  <span>
                                    {isUnknownPrimary
                                      ? UNKNOWN_VISIT_UNIT_LABEL
                                      : `Unit ${row.primaryAccessingUnit}`}
                                  </span>
                                </span>
                                {extraUnitsCount > 0 && (
                                  <span
                                    title="Klik baris untuk melihat seluruh unit yang mengakses"
                                    className="inline-flex items-center rounded-full border border-[#00A63E]/25 bg-[#00A63E]/10 px-2 py-0.5 text-[11px] font-bold text-[#008532]"
                                  >
                                    +{extraUnitsCount} unit
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span
                                  className={`text-xs truncate max-w-[170px] ${
                                    isUnknownUser
                                      ? 'text-slate-400 italic'
                                      : 'font-medium text-slate-800'
                                  }`}
                                  title={row.lastAccessedBy}
                                >
                                  {row.lastAccessedBy}
                                </span>
                                {extraUsersCount > 0 && (
                                  <span className="text-[11px] font-semibold text-slate-500">
                                    +{extraUsersCount}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-right whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-800 tabular-nums">
                                <Eye className="w-3 h-3" />
                                <span>{row.visitCount}</span>
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                              {formatWibDateTime(row.lastVisitedAt)}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/75">
                              <td colSpan={7} className="px-5 py-3.5 border-t border-slate-200/60">
                                <div className="space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                                      <Building2 className="w-3.5 h-3.5 text-[#0065A4]" />
                                      <span>
                                        Rincian Unit yang Mengakses ({row.accessingUnits.length}{' '}
                                        {row.accessingUnits.length === 1 &&
                                        row.accessingUnits[0].unit === UNKNOWN_VISIT_UNIT_LABEL
                                          ? 'catatan historis'
                                          : 'unit'}
                                        )
                                      </span>
                                    </p>
                                    <span className="text-[11px] text-slate-500">
                                      Unit diambil otomatis dari akun pengguna saat dokumen dibuka/dipratinjau
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                    {row.accessingUnits.map((unitItem) => {
                                      const unknownUnit =
                                        unitItem.unit === UNKNOWN_VISIT_UNIT_LABEL;
                                      return (
                                        <div
                                          key={`${row.docId}-${unitItem.unit}`}
                                          className="rounded-xl border border-slate-200/80 bg-white/90 p-3 space-y-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                                        >
                                          <div className="flex items-center justify-between gap-2">
                                            <span
                                              className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                                                unknownUnit
                                                  ? 'text-slate-500 italic'
                                                  : 'text-[#004E82]'
                                              }`}
                                            >
                                              <Building2 className="w-3.5 h-3.5 shrink-0" />
                                              <span>
                                                {unknownUnit
                                                  ? UNKNOWN_VISIT_UNIT_LABEL
                                                  : `Unit ${unitItem.unit}`}
                                              </span>
                                            </span>
                                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800 tabular-nums">
                                              {unitItem.visitCount}x
                                            </span>
                                          </div>

                                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 font-mono">
                                            <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                            <span>
                                              Terakhir:{' '}
                                              {formatWibDateTime(unitItem.lastVisitedAt)}
                                            </span>
                                          </div>

                                          {unitItem.users.length > 0 ? (
                                            <div className="pt-1 border-t border-slate-100 space-y-1">
                                              {unitItem.users.map((usr) => (
                                                <div
                                                  key={`${unitItem.unit}-${usr.userName}`}
                                                  className="flex items-center justify-between gap-2 text-[11px]"
                                                >
                                                  <span className="inline-flex items-center gap-1 text-slate-700 font-medium truncate">
                                                    <User className="w-3 h-3 text-slate-400 shrink-0" />
                                                    <span className="truncate">{usr.userName}</span>
                                                  </span>
                                                  <span className="font-mono text-slate-500 shrink-0 tabular-nums">
                                                    {usr.visitCount}x
                                                  </span>
                                                </div>
                                              ))}
                                            </div>
                                          ) : (
                                            <p className="pt-1 border-t border-slate-100 text-[11px] text-slate-400 italic">
                                              Data kunjungan lama sebelum pencatatan unit &amp; pengguna aktif.
                                            </p>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>

                                  {row.legacyUnattributedCount > 0 &&
                                    !(
                                      row.accessingUnits.length === 1 &&
                                      row.accessingUnits[0].unit === UNKNOWN_VISIT_UNIT_LABEL
                                    ) && (
                                      <p className="text-[11px] text-slate-500 bg-white/70 border border-slate-200/70 rounded-lg px-3 py-1.5">
                                        Selain kunjungan tercatat di atas, terdapat{' '}
                                        <span className="font-mono font-semibold text-slate-700">
                                          {row.legacyUnattributedCount}
                                        </span>{' '}
                                        kunjungan historis sebelumnya dengan unit pengakses{' '}
                                        <span className="italic font-medium">
                                          {UNKNOWN_VISIT_UNIT_LABEL}
                                        </span>
                                        .
                                      </p>
                                    )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </HorizontalScrollContainer>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: EXISTING PER-DOCUMENT ACTIVITY TIMELINE */}
      {activeTab === 'activity' && (
      <>
      {/* Filters: Search per dokumen + Tanggal + Aksi + Unit */}
      <div className="ios-glass p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#0065A4] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari judul dokumen, kode/nomor dokumen MHKN, nama pengguna, atau detail aktivitas..."
              aria-label="Cari catatan audit log per dokumen"
              className="w-full rounded-full border border-white/90 bg-white/80 pl-10 pr-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0065A4]/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter jenis aksi audit"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as AuditActionType | 'ALL')}
              className="rounded-full border border-white/90 bg-white/80 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
            >
              {ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter unit dokumen audit"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value as HospitalUnit | 'ALL')}
              className="rounded-full border border-white/90 bg-white/80 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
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

        {/* Date Filter Row & Group Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/60">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Calendar className="w-3.5 h-3.5 text-[#0065A4]" />
              <span>Filter Tanggal:</span>
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <span>Dari</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Filter tanggal mulai"
                className="rounded-full border border-white/90 bg-white/85 px-3 py-1 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <span>Sampai</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label="Filter tanggal akhir"
                className="rounded-full border border-white/90 bg-white/85 px-3 py-1 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
              />
            </label>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white px-3 py-1 text-xs font-semibold text-[#0065A4] hover:bg-slate-50 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Filter</span>
              </button>
            )}
          </div>

          {groupedDocuments.length > 0 && (
            <button
              type="button"
              onClick={toggleAllGroups}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white/85 px-3.5 py-1 text-xs font-semibold text-[#0065A4] hover:bg-white transition-colors"
            >
              {allExpanded ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Tutup Semua Dokumen</span>
                </>
              ) : (
                <>
                  <ChevronRight className="w-3.5 h-3.5" />
                  <span>Buka Semua ({groupedDocuments.length})</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Grouped Audit Log Per Document */}
      <div className="ios-glass overflow-hidden">
        {groupedDocuments.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2.5">
            <FileSearch className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              Tidak ada catatan audit dokumen yang cocok dengan filter saat ini.
            </p>
            <p className="text-xs text-slate-500">
              Coba ubah kata kunci pencarian dokumen, rentang tanggal, jenis aktivitas, atau unit.
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-full border border-white/90 bg-white px-4 py-1.5 text-xs font-semibold text-[#0065A4] hover:shadow-xs"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200/60">
            {groupedDocuments.map((group) => {
              const isOpen = Boolean(expandedKeys[group.groupKey]);
              return (
                <div key={group.groupKey} className="transition-colors">
                  {/* Compact 1-row Document Accordion Header */}
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.groupKey)}
                    aria-expanded={isOpen}
                    className={`w-full text-left px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                      isOpen ? 'bg-[#0065A4]/[0.05]' : 'hover:bg-white/75'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <span
                        className={`mt-0.5 sm:mt-0 w-7 h-7 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isOpen
                            ? 'bg-[#0065A4] text-white border-[#0065A4]'
                            : 'bg-white/85 text-[#0065A4] border-white/90'
                        }`}
                      >
                        {isOpen ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <FileText className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
                          <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {group.docTitle}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="font-mono text-slate-600">{group.docNumber}</span>
                          <span>·</span>
                          <span>Unit {group.docUnit}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-10 sm:pl-0 shrink-0">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${ACTION_STYLE[group.latestEntry.action]}`}
                      >
                        Terakhir: {group.latestEntry.actionLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0065A4]/10 text-[#004E82] border border-[#0065A4]/20 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums">
                        {group.entries.length} aktivitas
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {formatWibDateTime(group.latestEntry.timestamp)}
                      </span>
                    </div>
                  </button>

                  {/* Expanded Chronological Activity Timeline */}
                  {isOpen && (
                    <div className="bg-white/65 border-t border-slate-200/60 px-4 sm:px-6 py-4">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Timeline Aktivitas Kronologis ({group.entries.length} catatan)
                        </p>
                        <span className="text-[11px] text-slate-500">
                          Urutan dari aktivitas awal hingga terbaru
                        </span>
                      </div>

                      <ol className="relative border-l-2 border-[#0065A4]/20 ml-2.5 space-y-3.5">
                        {group.entries.map((entry, idx) => (
                          <li key={entry.id} className="pl-5 relative">
                            <span
                              aria-hidden="true"
                              className={`absolute -left-[7px] top-1.5 w-3 h-3 rounded-full ring-2 ring-white ${ACTION_DOT_STYLE[entry.action]}`}
                            />
                            <div className="rounded-2xl bg-white/90 border border-slate-200/70 px-3.5 py-3 shadow-[0_1px_4px_rgba(15,23,42,0.03)]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-[11px] font-bold text-slate-400 tabular-nums">
                                    #{idx + 1}
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${ACTION_STYLE[entry.action]}`}
                                  >
                                    {entry.actionLabel}
                                  </span>
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800">
                                    <User className="w-3 h-3 text-slate-400" />
                                    {entry.actorName}
                                  </span>
                                  <span className="text-[11px] text-slate-500">
                                    ({entry.actorRole} · Unit {entry.actorUnit})
                                  </span>
                                </div>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                  {formatWibDateTime(entry.timestamp)}
                                </span>
                              </div>

                              <p className="mt-1.5 text-xs text-slate-700 leading-relaxed">
                                {entry.details}
                              </p>

                              {entry.previousStatus && entry.newStatus && (
                                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-[#0065A4]/8 border border-[#0065A4]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#004E82]">
                                  <span>{entry.previousStatus}</span>
                                  <ArrowRight className="w-3 h-3 shrink-0" />
                                  <span className="font-semibold">{entry.newStatus}</span>
                                </p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
};

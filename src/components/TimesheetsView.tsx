import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  CheckCircle2,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useAppStore } from '../context/AppStore';
import { type HospitalDocument, type HospitalUnit } from '../types/qr';
import {
  analyzeDocumentHealth,
  canViewComplianceAlertForDocument,
  formatDisplayDocNumber,
  incrementVersion,
} from '../utils/documentLogic';
import { useServerWibClock } from '../hooks/useServerWibClock';
import { formatWibDateOnly, formatWibDateTime, getWibDateKey } from '../utils/wibTime';
import { PageHeroBanner } from './PageHeroBanner';
import { HorizontalScrollContainer } from './HorizontalScrollContainer';

type ExclusiveTimesheetBucket =
  | 'Expired'
  | 'H-1 Bulan'
  | 'H-3 Bulan'
  | 'H-6 Bulan'
  | 'annual'
  | 'berlaku';

function getExclusiveTimesheetBucket(
  health: ReturnType<typeof analyzeDocumentHealth>
): ExclusiveTimesheetBucket {
  if (health.expiryWindow === 'Expired') return 'Expired';
  if (health.expiryWindow === 'H-1 Bulan') return 'H-1 Bulan';
  if (health.expiryWindow === 'H-3 Bulan') return 'H-3 Bulan';
  if (health.expiryWindow === 'H-6 Bulan') return 'H-6 Bulan';
  if (health.annualReviewDue) return 'annual';
  return 'berlaku';
}

export const TimesheetsView: React.FC = () => {
  const {
    currentUser,
    documents,
    users,
    allUnits,
    reminders,
    sendReminderEmail,
    runPeriodicEvaluation,
    markAnnualReviewVerified,
  } = useAppStore();

  const serverNow = useServerWibClock();
  const wibDateKey = getWibDateKey(serverNow);
  const [unitFilter, setUnitFilter] = useState<HospitalUnit | 'ALL'>('ALL');
  const [windowFilter, setWindowFilter] = useState<
    'ALL' | 'H-1 Bulan' | 'H-3 Bulan' | 'H-6 Bulan' | 'Expired' | 'annual'
  >('ALL');

  // Email Preview Modal State
  const [reminderModalDoc, setReminderModalDoc] = useState<{
    doc: HospitalDocument;
    alertType: string;
    recipientEmail: string;
    subject: string;
  } | null>(null);

  // Periodic Evaluation Gateway Modal State
  const [evalModalDoc, setEvalModalDoc] = useState<HospitalDocument | null>(null);
  const [evalDecision, setEvalDecision] = useState<'revision' | 'obsolete' | 'keep'>('revision');
  const [evalReason, setEvalReason] = useState('');

  useEffect(() => {
    if (!reminderModalDoc && !evalModalDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setReminderModalDoc(null);
        setEvalModalDoc(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reminderModalDoc, evalModalDoc]);

  const isAdminQr = currentUser?.role === 'admin_qr';
  const canViewTimesheets = isAdminQr || currentUser?.role === 'direktur';

  if (!canViewTimesheets) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-bold text-red-900">Akses Khusus Admin QR</h2>
          <p className="mt-1 text-xs text-red-700">
            Menu Timesheets Monitoring Masa Berlaku &amp; Evaluasi Berkala khusus untuk Admin
            Departemen QR.
          </p>
        </div>
      </div>
    );
  }

  const monitored = useMemo(() => {
    const refDate = new Date(`${wibDateKey}T05:00:00.000Z`);
    return documents
      .filter((d) => d.stage === 'evaluation' && canViewComplianceAlertForDocument(currentUser, d))
      .map((doc) => {
        const health = analyzeDocumentHealth(doc, refDate);
        const bucket = getExclusiveTimesheetBucket(health);
        return { doc, health, bucket };
      })
      .sort((a, b) => a.health.daysUntilExpiry - b.health.daysUntilExpiry);
  }, [documents, wibDateKey, currentUser]);

  // Every document belongs to exactly ONE status bucket at a time (Expired is strictly separated from Review Tahunan)
  const counts = useMemo(() => {
    return {
      expired: monitored.filter((m) => m.bucket === 'Expired').length,
      h1: monitored.filter((m) => m.bucket === 'H-1 Bulan').length,
      h3: monitored.filter((m) => m.bucket === 'H-3 Bulan').length,
      h6: monitored.filter((m) => m.bucket === 'H-6 Bulan').length,
      annual: monitored.filter((m) => m.bucket === 'annual').length,
    };
  }, [monitored]);

  const unitExpiryGroups = useMemo(() => {
    return allUnits.map((unit) => {
      const items = monitored.filter((m) => m.doc.unit === unit && m.bucket !== 'berlaku');
      return { unit, count: items.length };
    }).filter((g) => g.count > 0);
  }, [monitored, allUnits]);

  const filteredRows = useMemo(() => {
    return monitored.filter(({ doc, bucket }) => {
      if (unitFilter !== 'ALL' && doc.unit !== unitFilter) return false;
      if (windowFilter !== 'ALL') return bucket === windowFilter;
      return true;
    });
  }, [monitored, unitFilter, windowFilter]);

  const openReminderModal = (doc: HospitalDocument, alertType: string) => {
    const unitOwner =
      users.find((u) => u.unit === doc.unit && u.active) ??
      users.find((u) => u.role === 'admin_qr');
    const recipientEmail = unitOwner?.email ?? 'admin.qr@mayapadahospital.com';
    const displayNum = formatDisplayDocNumber(doc);
    setReminderModalDoc({
      doc,
      alertType,
      recipientEmail,
      subject: `[Pengingat QR] ${alertType}: ${displayNum ? `${displayNum} — ` : ''}${doc.title}`,
    });
  };

  const handleConfirmSendReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderModalDoc) return;
    sendReminderEmail({
      docId: reminderModalDoc.doc.id,
      recipientEmail: reminderModalDoc.recipientEmail,
      alertType: reminderModalDoc.alertType,
      subject: reminderModalDoc.subject,
    });
    setReminderModalDoc(null);
  };

  const handleConfirmEvaluation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalModalDoc) return;
    if (evalDecision === 'keep') {
      markAnnualReviewVerified(evalModalDoc.id, evalReason);
    } else {
      runPeriodicEvaluation(evalModalDoc.id, evalDecision, evalReason);
    }
    setEvalModalDoc(null);
    setEvalReason('');
  };

  return (
    <div data-sikendi-corporate="true" className="space-y-6 min-w-0 max-w-full">
      <PageHeroBanner
        eyebrow="Evaluasi Berkala &amp; Pengingat Otomatis"
        title="Timesheets — Monitoring Masa Berlaku &amp; Evaluasi"
        subtitle="Pantau aturan peringatan H-6 bulan, H-3 bulan, H-1 bulan, serta kewajiban review tahunan (minimal 1 tahun sekali) tersinkronisasi dengan Dashboard."
        pills={[
          { label: 'Dipantau', value: `${monitored.length} dokumen` },
          { label: 'Expired', value: `${counts.expired} dok` },
          { label: 'Review 1 Thn', value: `${counts.annual} dok` },
        ]}
      />

      {/* Monitoring Threshold KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
        {[
          { key: 'Expired' as const, label: 'Expired', val: counts.expired, tone: 'text-rose-700' },
          { key: 'H-1 Bulan' as const, label: 'H-1 Bulan', val: counts.h1, tone: 'text-amber-700' },
          { key: 'H-3 Bulan' as const, label: 'H-3 Bulan', val: counts.h3, tone: 'text-amber-700' },
          { key: 'H-6 Bulan' as const, label: 'H-6 Bulan', val: counts.h6, tone: 'text-amber-700' },
          {
            key: 'annual' as const,
            label: 'Wajib Review 1 Thn',
            val: counts.annual,
            tone: 'text-sky-700',
          },
        ].map((item) => {
          const active = windowFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setWindowFilter(active ? 'ALL' : item.key)}
              className={`text-left rounded-[22px] px-4 py-3.5 transition-all hover:-translate-y-0.5 ${
                active
                  ? 'bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white shadow-[0_10px_24px_rgba(0,101,164,0.28)] border border-white/40'
                  : 'glass-panel hover:border-[#0065A4]/35'
              }`}
            >
              <span className={`block text-xs font-semibold ${active ? 'text-white/85' : 'text-slate-500'}`}>
                {item.label}
              </span>
              <span
                className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                  active ? 'text-white' : item.tone
                }`}
              >
                {item.val}
              </span>
            </button>
          );
        })}
      </div>

      {/* Unit Grouping Summary Bar (Synced with Dashboard) */}
      <div className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-700">
            Pengelompokan Per Unit (Perlu Perhatian):
          </span>
          <button
            type="button"
            onClick={() => setUnitFilter('ALL')}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${
              unitFilter === 'ALL'
                ? 'border-transparent bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
                : 'border-white/80 bg-white/75 text-slate-600 hover:bg-white'
            }`}
          >
            Semua Unit
          </button>
          {unitExpiryGroups.map((g) => (
            <button
              key={g.unit}
              type="button"
              onClick={() => setUnitFilter(unitFilter === g.unit ? 'ALL' : g.unit)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
                unitFilter === g.unit
                  ? 'border-transparent bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
                  : 'border-white/80 bg-white/75 text-slate-700 hover:bg-white'
              }`}
            >
              {g.unit}{' '}
              <span className={`font-mono font-semibold ${unitFilter === g.unit ? 'text-white/90' : 'text-amber-700'}`}>
                ({g.count})
              </span>
            </button>
          ))}
        </div>

        {(unitFilter !== 'ALL' || windowFilter !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setUnitFilter('ALL');
              setWindowFilter('ALL');
            }}
            className="text-xs font-semibold text-[#0065A4] hover:underline whitespace-nowrap"
          >
            Reset Filter
          </button>
        )}
      </div>

      {/* Monitoring Schedule Table */}
      <div className="glass-panel overflow-hidden">
        <HorizontalScrollContainer
          ariaLabel="Tabel jadwal monitoring dokumen"
          hintLabel="Geser tabel monitoring jadwal"
        >
          <table className="w-full min-w-[740px] text-left border-collapse">
            <thead className="bg-white/60 border-b border-slate-200/70 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold">Dokumen &amp; Unit</th>
                <th className="py-3 px-3 font-semibold">Tgl Expired &amp; Sisa Hari</th>
                <th className="py-3 px-3 font-semibold">Review Tahunan</th>
                <th className="py-3 px-3 font-semibold">Status Peringatan</th>
                {isAdminQr && (
                  <th className="py-3 px-4 font-semibold text-right">Pengingat &amp; Evaluasi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={isAdminQr ? 5 : 4} className="py-10 text-center text-sm text-slate-500">
                    Tidak ada dokumen pada kategori filter jadwal ini.
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ doc, health, bucket }) => {
                  const statusTone = {
                    green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                    amber: 'bg-amber-50 text-amber-800 border-amber-200',
                    red: 'bg-red-50 text-red-800 border-red-200',
                    blue: 'bg-sky-50 text-sky-800 border-sky-200',
                  }[health.colorTone];

                  const alertType =
                    bucket === 'annual'
                      ? 'Wajib Review Tahunan'
                      : health.expiryWindow ?? 'Evaluasi Berkala';

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 max-w-md">
                        <p className="font-semibold text-slate-900 leading-snug">{doc.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          {formatDisplayDocNumber(doc) && (
                            <span className="font-mono whitespace-nowrap">
                              {formatDisplayDocNumber(doc)} ·
                            </span>
                          )}
                          <span className="whitespace-nowrap">Unit {doc.unit}</span>
                          <span className="font-mono whitespace-nowrap">· {doc.version}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {formatWibDateOnly(doc.expiryDate, 'Belum ditetapkan')}
                        </p>
                        <p
                          className={`text-xs font-mono tabular-nums ${
                            !doc.expiryDate
                              ? 'text-slate-400'
                              : health.daysUntilExpiry < 0
                              ? 'text-red-700 font-semibold'
                              : health.daysUntilExpiry <= 180
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {!doc.expiryDate
                            ? 'Menunggu Admin QR'
                            : health.daysUntilExpiry < 0
                            ? `Lewat ${Math.abs(health.daysUntilExpiry)} hari`
                            : `${health.daysUntilExpiry} hari lagi`}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <p className="font-mono text-xs text-slate-700 tabular-nums">
                          {formatWibDateOnly(doc.lastReviewedAt)}
                        </p>
                        <p
                          className={`text-xs ${
                            bucket === 'Expired'
                              ? 'text-rose-700 font-medium'
                              : bucket === 'annual'
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-500'
                          }`}
                        >
                          {bucket === 'Expired'
                            ? 'Sudah Expired'
                            : bucket === 'annual'
                            ? `Jatuh tempo (${health.daysSinceLastReview} hr)`
                            : 'Sesuai jadwal'}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${statusTone}`}
                        >
                          {health.statusLabel}
                        </span>
                      </td>
                      {isAdminQr && (
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openReminderModal(doc, alertType)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>Kirim Reminder</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEvalModalDoc(doc);
                                setEvalDecision('revision');
                                setEvalReason('');
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82] shadow-sm transition-colors"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Evaluasi Berkala</span>
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </HorizontalScrollContainer>
      </div>

      {/* Email Reminder History Log */}
      <section className="glass-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/70 bg-white/60 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            Log Pengiriman Reminder Email ({reminders.length})
          </h2>
          <span className="text-xs text-slate-500">Riwayat notifikasi ke PIC Unit</span>
        </div>
        <div className="divide-y divide-slate-100">
          {reminders.map((r) => (
            <div
              key={r.id}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 truncate">{r.subject}</p>
                <p className="text-slate-500 mt-0.5">
                  Kepada: <span className="font-mono text-slate-700">{r.recipientEmail}</span> ·
                  Unit {r.unit} · Jenis: <strong className="text-amber-700">{r.alertType}</strong>
                </p>
              </div>
              <span className="font-mono text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                {formatWibDateTime(r.sentAt)}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Email Reminder Preview Modal */}
      {reminderModalDoc &&
        typeof window !== 'undefined' &&
        createPortal(
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reminder-modal-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setReminderModalDoc(null);
            }}
            className="fixed inset-0 z-[60] bg-[#003254]/30 backdrop-blur-md flex items-center justify-center p-4"
          >
          <motion.form
            onSubmit={handleConfirmSendReminder}
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="ios-sheet rounded-[32px] w-full max-w-lg overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200/70 flex items-center justify-between">
              <h3 id="reminder-modal-title" className="text-base font-bold text-slate-900">
                Preview Kirim Reminder via Email
              </h3>
              <button
                type="button"
                onClick={() => setReminderModalDoc(null)}
                aria-label="Tutup modal reminder"
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3.5 text-sm">
              <div>
                <label htmlFor="rem-to" className="block text-xs font-semibold text-slate-700">
                  Email Penerima (PIC / Kanit Unit)
                </label>
                <input
                  id="rem-to"
                  type="email"
                  required
                  value={reminderModalDoc.recipientEmail}
                  onChange={(e) =>
                    setReminderModalDoc((prev) =>
                      prev ? { ...prev, recipientEmail: e.target.value } : null
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 font-mono text-xs focus:border-[#0065A4] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="rem-subj" className="block text-xs font-semibold text-slate-700">
                  Subjek Email
                </label>
                <input
                  id="rem-subj"
                  type="text"
                  required
                  value={reminderModalDoc.subject}
                  onChange={(e) =>
                    setReminderModalDoc((prev) =>
                      prev ? { ...prev, subject: e.target.value } : null
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-xs focus:border-[#0065A4] focus:outline-none"
                />
              </div>

              <div className="rounded-2xl border border-[#0065A4]/15 bg-[#F0F6FC]/70 p-4 text-xs text-slate-700 space-y-2 leading-relaxed">
                <p>Yth. Kepala Unit {reminderModalDoc.doc.unit},</p>
                <p>
                  Melalui sistem QR Portal Mayapada Hospital Kuningan (MHKN), kami menginformasikan bahwa dokumen{' '}
                  <strong>
                    {formatDisplayDocNumber(reminderModalDoc.doc)
                      ? `${formatDisplayDocNumber(reminderModalDoc.doc)} — `
                      : ''}
                    {reminderModalDoc.doc.title}
                  </strong>{' '}
                  masuk kategori peringatan <strong>{reminderModalDoc.alertType}</strong> (Masa
                  berlaku hingga {formatWibDateOnly(reminderModalDoc.doc.expiryDate, 'Belum ditetapkan')}).
                </p>
                <p>
                  Mohon segera lakukan evaluasi berkala bersama Departemen QR untuk menentukan
                  Revisi/Renewal atau Obsolete/Archived.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-white/60 border-t border-slate-200/70 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReminderModalDoc(null)}
                className="rounded-full border border-slate-200 bg-white/85 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white"
              >
                Batal
              </button>
              <button
                type="submit"
                className="sikendi-btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold text-white transition-all"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim Reminder Sekarang</span>
              </button>
            </div>
          </motion.form>
        </motion.div>,
          window.document.body
        )}

      {/* Stage 6: Periodic Evaluation Gateway Modal */}
      {evalModalDoc &&
        typeof window !== 'undefined' &&
        createPortal(
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="eval-modal-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setEvalModalDoc(null);
            }}
            className="fixed inset-0 z-[60] bg-[#003254]/30 backdrop-blur-md flex items-center justify-center p-4"
          >
          <motion.form
            onSubmit={handleConfirmEvaluation}
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="ios-sheet rounded-[32px] w-full max-w-lg overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200/70 flex items-center justify-between">
              <div>
                <h3 id="eval-modal-title" className="text-base font-bold text-slate-900">
                  Tahap 6 · Gateway Evaluasi Berkala
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {formatDisplayDocNumber(evalModalDoc)
                    ? `${formatDisplayDocNumber(evalModalDoc)} `
                    : ''}
                  ({evalModalDoc.version})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEvalModalDoc(null)}
                aria-label="Tutup modal evaluasi"
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm font-semibold text-slate-900">{evalModalDoc.title}</p>

              <div className="space-y-2.5">
                <label className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white/75 p-3.5 cursor-pointer hover:bg-white transition-colors">
                  <input
                    type="radio"
                    name="evalDecision"
                    checked={evalDecision === 'revision'}
                    onChange={() => setEvalDecision('revision')}
                    className="mt-1 accent-[#0065A4]"
                  />
                  <div>
                    <span className="text-sm font-semibold text-[#0065A4] inline-flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5" />
                      Revisi / Renewal ({evalModalDoc.version} →{' '}
                      {incrementVersion(evalModalDoc.version)})
                    </span>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Naikkan versi dokumen, perpanjang masa berlaku 3 tahun, dan kembalikan ke
                      antrean Review QR &amp; Approval.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white/75 p-3.5 cursor-pointer hover:bg-white transition-colors">
                  <input
                    type="radio"
                    name="evalDecision"
                    checked={evalDecision === 'obsolete'}
                    onChange={() => setEvalDecision('obsolete')}
                    className="mt-1 accent-red-700"
                  />
                  <div>
                    <span className="text-sm font-semibold text-red-700 inline-flex items-center gap-1.5">
                      <Archive className="w-3.5 h-3.5" />
                      Obsolete / Archived (Arsip Usang)
                    </span>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Tandai dokumen tidak lagi berlaku / digantikan regulasi baru dan pindahkan ke
                      arsip usang (Status Merah).
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white/75 p-3.5 cursor-pointer hover:bg-white transition-colors">
                  <input
                    type="radio"
                    name="evalDecision"
                    checked={evalDecision === 'keep'}
                    onChange={() => setEvalDecision('keep')}
                    className="mt-1 accent-[#00A63E]"
                  />
                  <div>
                    <span className="text-sm font-semibold text-[#00A63E] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Verifikasi Review Tahunan (Tetap Berlaku Tanpa Perubahan)
                    </span>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Catat hasil evaluasi tahunan bahwa isi dokumen masih sesuai standar saat ini.
                    </p>
                  </div>
                </label>
              </div>

              <div>
                <label htmlFor="eval-reason" className="block text-xs font-semibold text-slate-700">
                  Catatan / Alasan Keputusan Evaluasi
                </label>
                <textarea
                  id="eval-reason"
                  rows={2}
                  value={evalReason}
                  onChange={(e) => setEvalReason(e.target.value)}
                  placeholder="Contoh: Penyesuaian standar Kemenkes 2026 / Digantikan oleh SPO terpadu baru..."
                  className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-xs focus:border-[#0065A4] focus:outline-none"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-white/60 border-t border-slate-200/70 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEvalModalDoc(null)}
                className="rounded-full border border-slate-200 bg-white/85 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white"
              >
                Batal
              </button>
              <button
                type="submit"
                className={`rounded-full px-5 py-2 text-xs font-semibold text-white shadow-sm transition-all ${
                  evalDecision === 'obsolete'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'sikendi-btn-primary'
                }`}
              >
                Terapkan Keputusan Evaluasi
              </button>
            </div>
          </motion.form>
        </motion.div>,
          window.document.body
        )}
    </div>
  );
};

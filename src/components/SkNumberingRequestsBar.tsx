import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileBadge2,
  Hash,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import type { NumberingRequest } from '../types/qr';
import {
  getDocumentCategoryLabel,
  isDuplicateDocumentNumber,
  isUnitInRoleScope,
  recommendNextDocNumberFromMaster,
  validateDocNumberPattern,
} from '../utils/documentLogic';
import { formatWibDateOnly } from '../utils/wibTime';

interface SkNumberingRequestsBarProps {
  compact?: boolean;
  onContinueInput?: (req: NumberingRequest) => void;
}

function getRequestBadge(req: NumberingRequest): { label: string; className: string } {
  if (req.status === 'menunggu') {
    return {
      label: 'MENUNGGU NOMOR SK',
      className: 'border-amber-200 bg-amber-50 text-amber-800',
    };
  }
  if (req.status === 'diterbitkan') {
    if (req.usedDocumentId) {
      return {
        label: 'NOMOR SK DIBERIKAN · DOKUMEN SUDAH DIINPUT',
        className: 'border-sky-200 bg-sky-50 text-[#004E82]',
      };
    }
    return {
      label: 'NOMOR SK DIBERIKAN · MENUNGGU INPUT DOKUMEN',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    };
  }
  return {
    label: 'DITOLAK QR',
    className: 'border-rose-200 bg-rose-50 text-rose-800',
  };
}

export const SkNumberingRequestsBar: React.FC<SkNumberingRequestsBarProps> = ({
  compact = false,
  onContinueInput,
}) => {
  const {
    currentUser,
    documents,
    masterUnits,
    numberingRequests,
    issueNumberingRequest,
    rejectNumberingRequest,
    jumpToDocuments,
  } = useAppStore();

  const isAdminQr = currentUser?.role === 'admin_qr';
  const [draftNumbers, setDraftNumbers] = useState<Record<string, string>>({});
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [errorById, setErrorById] = useState<Record<string, string>>({});

  const visibleRequests = useMemo(() => {
    const filtered = numberingRequests.filter((req) => {
      if (isAdminQr || currentUser?.role === 'direktur') return true;
      if (!currentUser) return false;
      return isUnitInRoleScope(currentUser, req.unit);
    });
    const getOrder = (r: NumberingRequest) => {
      if (r.status === 'menunggu') return 0;
      if (r.status === 'diterbitkan' && !r.usedDocumentId) return 1;
      if (r.status === 'diterbitkan') return 2;
      return 3;
    };
    return [...filtered].sort((a, b) => {
      const oa = getOrder(a);
      const ob = getOrder(b);
      if (oa !== ob) return oa - ob;
      return b.requestedAt.localeCompare(a.requestedAt);
    });
  }, [numberingRequests, currentUser, isAdminQr]);

  const pendingCount = visibleRequests.filter((r) => r.status === 'menunggu').length;
  const issuedWaitingInputCount = visibleRequests.filter(
    (r) => r.status === 'diterbitkan' && !r.usedDocumentId
  ).length;

  if (!currentUser) return null;
  if (compact && visibleRequests.length === 0) return null;

  const displayed = compact ? visibleRequests.slice(0, 6) : visibleRequests;

  const getRecommendation = (req: NumberingRequest) =>
    recommendNextDocNumberFromMaster({
      documents,
      numberingRequests,
      category: req.category,
      unit: req.unit,
      masterUnits,
    });

  const handleIssue = (req: NumberingRequest) => {
    const rec = getRecommendation(req);
    const value = (draftNumbers[req.id] ?? rec.recommendedNumber).trim();
    if (!value) {
      setErrorById((prev) => ({ ...prev, [req.id]: 'Nomor SK wajib diisi.' }));
      return;
    }
    if (isDuplicateDocumentNumber(documents, value, undefined, numberingRequests, req.id)) {
      setErrorById((prev) => ({
        ...prev,
        [req.id]: `Nomor "${value}" sudah digunakan pada Master Data / dokumen aktif. Gunakan nomor lain.`,
      }));
      return;
    }
    const res = issueNumberingRequest(req.id, value);
    if (!res.ok) {
      setErrorById((prev) => ({
        ...prev,
        [req.id]: res.error || 'Gagal menerbitkan Nomor SK.',
      }));
      return;
    }
    setErrorById((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });
  };

  const handleReject = (reqId: string) => {
    const reason = rejectReason.trim() || 'Permintaan nomor SK belum memenuhi ketentuan.';
    const res = rejectNumberingRequest(reqId, reason);
    if (res.ok) {
      setRejectingId(null);
      setRejectReason('');
    }
  };

  return (
    <div className="rounded-3xl border border-[#0065A4]/25 bg-gradient-to-br from-[#F0F7FC]/95 via-white to-emerald-50/40 p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-[#0065A4] text-white flex items-center justify-center shrink-0">
            <FileBadge2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              PERMINTAAN NOMOR SK (PEDOMAN · PANDUAN · SK TIM)
            </h3>
            <p className="text-xs text-slate-600">
              Alur permintaan nomor SK pra-upload berbasis Master Data Penomoran. Setelah Nomor SK diterbitkan QR, pengaju menginput dokumen dengan nomor resmi yang otomatis terisi.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
            Menunggu Nomor SK: {pendingCount}
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800">
            Menunggu Input Dokumen: {issuedWaitingInputCount}
          </span>
        </div>
      </div>

      {displayed.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white/80 px-4 py-5 text-center text-xs text-slate-500">
          Belum ada permintaan nomor SK (Pedoman, Panduan, SK Tim) saat ini.
        </div>
      ) : (
        <div className="space-y-2.5">
          {displayed.map((req) => {
            const badge = getRequestBadge(req);
            const rec = req.status === 'menunggu' ? getRecommendation(req) : null;
            const currentInput = draftNumbers[req.id] ?? rec?.recommendedNumber ?? '';
            const isDup =
              req.status === 'menunggu' && currentInput.trim()
                ? isDuplicateDocumentNumber(documents, currentInput, undefined, numberingRequests, req.id)
                : false;
            const patternCheck =
              req.status === 'menunggu' && currentInput.trim()
                ? validateDocNumberPattern(currentInput, req.category)
                : { valid: true };

            return (
              <div
                key={req.id}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#0065A4]/10 border border-[#0065A4]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#004E82]">
                        {getDocumentCategoryLabel(req.category)}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-[11px] text-slate-500">Unit {req.unit}</span>
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-slate-900">{req.title}</p>
                    <p className="text-[11px] text-slate-500">
                      Pengaju: <strong className="text-slate-700">{req.requestedByName}</strong> · Tanggal:{' '}
                      <span className="font-mono">{formatWibDateOnly(req.requestedAt)}</span>
                      {req.notes ? ` · Catatan: ${req.notes}` : ''}
                    </p>
                  </div>

                  {req.issuedDocNumber && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 shrink-0">
                      <p className="text-[10px] font-semibold text-emerald-700 uppercase">
                        Nomor SK Resmi Diterbitkan
                      </p>
                      <p className="font-mono text-xs font-bold text-emerald-950">
                        {req.issuedDocNumber}
                      </p>
                    </div>
                  )}
                </div>

                {/* Admin QR Issue Controls for Pending Requests */}
                {isAdminQr && req.status === 'menunggu' && rec && (
                  <div className="rounded-xl border border-[#0065A4]/20 bg-[#F4F9FD] p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#004E82]">
                        <Sparkles className="w-3.5 h-3.5 text-[#0065A4]" />
                        <span>
                          Rekomendasi Master Data:{' '}
                          <strong className="font-mono">{rec.recommendedNumber}</strong>
                        </span>
                      </span>
                      <span className="text-slate-500">
                        Nomor terakhir:{' '}
                        <strong className="font-mono">{rec.lastMasterNumber || 'Belum ada'}</strong>
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Hash className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={currentInput}
                          onChange={(e) => {
                            setDraftNumbers((prev) => ({ ...prev, [req.id]: e.target.value }));
                            setErrorById((prev) => {
                              const next = { ...prev };
                              delete next[req.id];
                              return next;
                            });
                          }}
                          placeholder="Masukkan / edit Nomor SK resmi MHKN..."
                          className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftNumbers((prev) => ({ ...prev, [req.id]: rec.recommendedNumber }))
                          }
                          className="rounded-full border border-[#0065A4]/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4]/10"
                        >
                          Gunakan Rekomendasi
                        </button>
                        <button
                          type="button"
                          disabled={isDup || !currentInput.trim()}
                          onClick={() => handleIssue(req)}
                          className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-45"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Terbitkan Nomor SK</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(rejectingId === req.id ? null : req.id);
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Tolak</span>
                        </button>
                      </div>
                    </div>

                    {isDup && (
                      <p className="text-[11px] font-semibold text-rose-700 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Nomor duplikat terdeteksi pada Master Data / dokumen aktif. Tidak dapat diterbitkan.
                        </span>
                      </p>
                    )}

                    {!isDup && !patternCheck.valid && patternCheck.warning && (
                      <p className="text-[11px] font-medium text-amber-800 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{patternCheck.warning}</span>
                      </p>
                    )}

                    {errorById[req.id] && (
                      <p className="text-[11px] font-semibold text-rose-700">{errorById[req.id]}</p>
                    )}

                    {rejectingId === req.id && (
                      <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Alasan penolakan permintaan nomor SK..."
                          className="flex-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleReject(req.id)}
                          className="rounded-full bg-rose-600 px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                        >
                          Konfirmasi Tolak
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Requester action when SK number is already issued and waiting document input */}
                {req.status === 'diterbitkan' &&
                  !req.usedDocumentId &&
                  !isAdminQr &&
                  currentUser.role !== 'direktur' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          if (onContinueInput) {
                            onContinueInput(req);
                          } else {
                            jumpToDocuments('input');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:opacity-95"
                      >
                        <span>Lanjutkan Input Dokumen dengan Nomor SK Ini</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

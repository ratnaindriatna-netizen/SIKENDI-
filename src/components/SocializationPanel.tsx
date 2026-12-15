import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Megaphone,
  Pencil,
  Search,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import type { HospitalDocument, SocializationStatus } from '../types/qr';
import {
  formatDisplayDocNumber,
  getDocumentWorkflowPolicy,
  isUnitInRoleScope,
} from '../utils/documentLogic';
import { currentWibToday, formatWibDateOnly } from '../utils/wibTime';

interface SocializationPanelProps {
  compact?: boolean;
  onOpenDocument?: (doc: HospitalDocument) => void;
}

function getEffectiveSocializationStatus(doc: HospitalDocument): SocializationStatus {
  if (doc.socializationStatus === 'sosialisasi_selesai' || doc.socialized) {
    return 'sosialisasi_selesai';
  }
  if (doc.socializationStatus === 'menunggu_sosialisasi') {
    return 'menunggu_sosialisasi';
  }
  return 'belum_disosialisasikan';
}

const STATUS_BADGE: Record<SocializationStatus, { label: string; className: string }> = {
  belum_disosialisasikan: {
    label: 'BELUM DISOSIALISASIKAN',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  menunggu_sosialisasi: {
    label: 'MENUNGGU SOSIALISASI',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  sosialisasi_selesai: {
    label: 'SOSIALISASI SELESAI',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
};

export const SocializationPanel: React.FC<SocializationPanelProps> = ({
  compact = false,
  onOpenDocument,
}) => {
  const {
    currentUser,
    documents,
    umands,
    requestDocumentSocialization,
    submitDocumentSocialization,
    updateSocializationByQr,
    jumpToDocuments,
  } = useAppStore();

  const isAdminQr = currentUser?.role === 'admin_qr';
  const isDirektur = currentUser?.role === 'direktur';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Kanit Socialization Modal state
  const [activeKanitDoc, setActiveKanitDoc] = useState<HospitalDocument | null>(null);
  const [socDate, setSocDate] = useState(currentWibToday());
  const [socMethod, setSocMethod] = useState('Rapat Unit & Briefing Tim');
  const [socTarget, setSocTarget] = useState('');
  const [socMaterial, setSocMaterial] = useState('');
  const [socNotes, setSocNotes] = useState('');
  const [socParticipants, setSocParticipants] = useState('10');
  const [socLocation, setSocLocation] = useState('Ruang Pertemuan Unit MHKN');
  const [socEvidenceFile, setSocEvidenceFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Admin QR Edit Socialization Modal state
  const [editingQrDoc, setEditingQrDoc] = useState<HospitalDocument | null>(null);
  const [qrEditDate, setQrEditDate] = useState('');
  const [qrEditMethod, setQrEditMethod] = useState('');
  const [qrEditTarget, setQrEditTarget] = useState('');
  const [qrEditMaterial, setQrEditMaterial] = useState('');
  const [qrEditNotes, setQrEditNotes] = useState('');
  const [qrEditStatus, setQrEditStatus] = useState<SocializationStatus>('menunggu_sosialisasi');

  // Documents eligible for socialization (active/approved or pending verification/release)
  const eligibleDocs = useMemo(() => {
    return documents
      .filter((doc) => {
        if (doc.isObsolete || doc.stage === 'archived') return false;
        const policy = getDocumentWorkflowPolicy(doc.category);
        if (!policy.requiresSocialization) return false;
        // Released or in final stages
        const isFinalStage =
          doc.stage === 'evaluation' ||
          doc.stage === 'pending_verification' ||
          doc.stage === 'ready_to_print' ||
          doc.socializationStatus === 'menunggu_sosialisasi';
        if (!isFinalStage) return false;
        if (isAdminQr || isDirektur) return true;
        return isUnitInRoleScope(currentUser, doc.unit);
      })
      .sort((a, b) => {
        const order: Record<SocializationStatus, number> = {
          menunggu_sosialisasi: 0,
          belum_disosialisasikan: 1,
          sosialisasi_selesai: 2,
        };
        const sa = order[getEffectiveSocializationStatus(a)];
        const sb = order[getEffectiveSocializationStatus(b)];
        if (sa !== sb) return sa - sb;
        return b.effectiveDate.localeCompare(a.effectiveDate);
      });
  }, [documents, currentUser, isAdminQr, isDirektur]);

  const kanitPendingDocs = useMemo(() => {
    if (isAdminQr || isDirektur) return [];
    return eligibleDocs.filter(
      (doc) => getEffectiveSocializationStatus(doc) === 'menunggu_sosialisasi'
    );
  }, [eligibleDocs, isAdminQr, isDirektur]);

  const filteredQrDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return eligibleDocs.filter((doc) => {
      const st = getEffectiveSocializationStatus(doc);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (q) {
        const hay = `${doc.docNumber} ${doc.title} ${doc.unit} ${doc.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [eligibleDocs, search, statusFilter]);

  const counts = useMemo(() => {
    let belum = 0;
    let menunggu = 0;
    let selesai = 0;
    for (const d of eligibleDocs) {
      const st = getEffectiveSocializationStatus(d);
      if (st === 'belum_disosialisasikan') belum++;
      else if (st === 'menunggu_sosialisasi') menunggu++;
      else selesai++;
    }
    return { belum, menunggu, selesai };
  }, [eligibleDocs]);

  const openKanitForm = (doc: HospitalDocument) => {
    setActiveKanitDoc(doc);
    setSocDate(currentWibToday());
    setSocMethod('Rapat Unit & Briefing Tim');
    setSocTarget(`Seluruh Staf Unit ${doc.unit}`);
    setSocMaterial(`Sosialisasi isi dan implementasi ${doc.category} "${doc.title}"`);
    setSocNotes('');
    setSocParticipants('10');
    setSocLocation(`Unit ${doc.unit} — MHKN`);
    setSocEvidenceFile(null);
  };

  const handleSubmitKanitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeKanitDoc) return;
    setSubmitting(true);
    try {
      const res = await submitDocumentSocialization(activeKanitDoc.id, {
        socializationDate: socDate,
        method: socMethod,
        targetAudience: socTarget,
        materialSummary: socMaterial,
        notes: socNotes,
        participantCount: Number(socParticipants) || 10,
        location: socLocation,
        evidenceFile: socEvidenceFile,
      });
      if (res.ok) {
        setActiveKanitDoc(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openQrEditModal = (doc: HospitalDocument) => {
    setEditingQrDoc(doc);
    setQrEditDate(doc.socializationRecord?.socializationDate || doc.socializedAt?.slice(0, 10) || currentWibToday());
    setQrEditMethod(doc.socializationRecord?.method || 'Rapat Unit & Briefing Tim');
    setQrEditTarget(doc.socializationRecord?.targetAudience || `Seluruh Staf Unit ${doc.unit}`);
    setQrEditMaterial(doc.socializationRecord?.materialSummary || '');
    setQrEditNotes(doc.socializationRecord?.notes || '');
    setQrEditStatus(getEffectiveSocializationStatus(doc));
  };

  const handleSaveQrEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQrDoc) return;
    const res = updateSocializationByQr(editingQrDoc.id, {
      socializationDate: qrEditDate,
      method: qrEditMethod,
      targetAudience: qrEditTarget,
      materialSummary: qrEditMaterial,
      notes: qrEditNotes,
      status: qrEditStatus,
    });
    if (res.ok) {
      setEditingQrDoc(null);
    }
  };

  if (!currentUser) return null;

  // Non-QR view: prominent Kanit Alert for DOKUMEN MEMERLUKAN SOSIALISASI
  if (!isAdminQr && !isDirektur) {
    if (kanitPendingDocs.length === 0 && compact) return null;

    return (
      <div className="rounded-3xl border border-amber-200/90 bg-gradient-to-br from-amber-50/90 via-white to-sky-50/40 p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/15 border border-amber-300/60 flex items-center justify-center text-amber-700 shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                DOKUMEN MEMERLUKAN SOSIALISASI
              </h3>
              <p className="text-xs text-slate-600">
                Admin QR telah mengirim permintaan sosialisasi. Lengkapi form sosialisasi agar otomatis tercatat di Portal UMAN.
              </p>
            </div>
          </div>
          <span className="rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
            {kanitPendingDocs.length} Menunggu Sosialisasi
          </span>
        </div>

        {kanitPendingDocs.length === 0 ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Seluruh permintaan sosialisasi dokumen untuk unit Anda sudah selesai dan tercatat di Portal UMAN.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {(compact ? kanitPendingDocs.slice(0, 5) : kanitPendingDocs).map((doc) => (
              <div
                key={doc.id}
                className="rounded-2xl border border-amber-200/80 bg-white/95 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#0065A4]">
                      {formatDisplayDocNumber(doc) || 'Nomor Dokumen'}
                    </span>
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      MENUNGGU SOSIALISASI
                    </span>
                    <span className="text-[11px] text-slate-500">Unit {doc.unit}</span>
                  </div>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 mt-0.5 truncate">
                    {doc.title}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onOpenDocument && (
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc)}
                      className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]"
                    >
                      Lihat Dokumen
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openKanitForm(doc)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Isi Form Sosialisasi</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Modal Form Sosialisasi (Kanit) */}
        {activeKanitDoc &&
          typeof window !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[75] bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setActiveKanitDoc(null);
              }}
            >
              <form
                onSubmit={(e) => void handleSubmitKanitForm(e)}
                className="w-full max-w-xl rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto"
              >
                <div className="px-5 py-4 bg-gradient-to-r from-[#0065A4] via-[#0077B6] to-[#00A63E] text-white flex items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm sm:text-base font-bold">Form Sosialisasi Dokumen</h4>
                    <p className="text-[11px] text-sky-100 mt-0.5">
                      Otomatis tersimpan ke Portal UMAN &amp; mengubah status menjadi SOSIALISASI SELESAI.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveKanitDoc(null)}
                    className="rounded-full p-1.5 bg-white/15 hover:bg-white/25"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                    <p>
                      <span className="text-slate-500">Nomor Dokumen:</span>{' '}
                      <strong className="font-mono text-[#004E82]">
                        {formatDisplayDocNumber(activeKanitDoc) || '-'}
                      </strong>
                    </p>
                    <p>
                      <span className="text-slate-500">Judul Dokumen:</span>{' '}
                      <strong className="text-slate-900">{activeKanitDoc.title}</strong>
                    </p>
                    <p>
                      <span className="text-slate-500">Unit:</span>{' '}
                      <strong className="text-slate-800">{activeKanitDoc.unit}</strong>
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tanggal Sosialisasi *
                      </label>
                      <input
                        type="date"
                        required
                        value={socDate}
                        onChange={(e) => setSocDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Metode Sosialisasi *
                      </label>
                      <select
                        value={socMethod}
                        onChange={(e) => setSocMethod(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      >
                        <option value="Rapat Unit & Briefing Tim">Rapat Unit &amp; Briefing Tim</option>
                        <option value="Pelatihan / Workshop Internal">Pelatihan / Workshop Internal</option>
                        <option value="Sosialisasi Daring (Online Meeting)">Sosialisasi Daring (Online Meeting)</option>
                        <option value="Distribusi & Pengarahan Langsung">Distribusi &amp; Pengarahan Langsung</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Sasaran Sosialisasi *
                      </label>
                      <input
                        type="text"
                        required
                        value={socTarget}
                        onChange={(e) => setSocTarget(e.target.value)}
                        placeholder="Contoh: Seluruh Perawat & Staf Unit"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Jumlah Peserta
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={socParticipants}
                        onChange={(e) => setSocParticipants(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Lokasi Kegiatan
                    </label>
                    <input
                      type="text"
                      value={socLocation}
                      onChange={(e) => setSocLocation(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ringkasan Materi Sosialisasi *
                    </label>
                    <textarea
                      required
                      rows={2}
                      value={socMaterial}
                      onChange={(e) => setSocMaterial(e.target.value)}
                      placeholder="Ringkas poin utama regulasi/prosedur yang disosialisasikan..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Keterangan / Tindak Lanjut
                    </label>
                    <textarea
                      rows={2}
                      value={socNotes}
                      onChange={(e) => setSocNotes(e.target.value)}
                      placeholder="Catatan pelaksanaan, pertanyaan peserta, atau tindak lanjut..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Upload Bukti Sosialisasi (PDF / Foto Daftar Hadir — Opsional)
                    </label>
                    <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 hover:border-[#0065A4] cursor-pointer">
                      <Upload className="w-4 h-4 text-[#0065A4]" />
                      <span>
                        {socEvidenceFile
                          ? `Terpilih: ${socEvidenceFile.name}`
                          : 'Klik untuk pilih file bukti sosialisasi (PDF/JPG/PNG)'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,image/*"
                        className="hidden"
                        onChange={(e) => setSocEvidenceFile(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                </div>

                <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveKanitDoc(null)}
                    className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{submitting ? 'Menyimpan...' : 'Simpan & Catat ke Portal UMAN'}</span>
                  </button>
                </div>
              </form>
            </div>,
            window.document.body
          )}
      </div>
    );
  }

  // Admin QR & Direktur view: SOSIALISASI DOKUMEN bar/table
  const visibleRows = compact ? filteredQrDocs.slice(0, 8) : filteredQrDocs;

  return (
    <div className="rounded-3xl border border-[#0065A4]/20 bg-white/90 backdrop-blur-md p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white flex items-center justify-center shrink-0">
            <Megaphone className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              SOSIALISASI DOKUMEN
            </h3>
            <p className="text-xs text-slate-500">
              Tahap akhir siklus dokumen. Kirim permintaan sosialisasi ke Kanit unit terkait dan pantau pencatatan otomatis ke Portal UMAN.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-slate-700">
            Belum: {counts.belum}
          </span>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
            Menunggu: {counts.menunggu}
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800">
            Selesai: {counts.selesai}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor dokumen, judul, atau unit..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 py-2 text-xs text-slate-900 focus:bg-white focus:border-[#0065A4] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
        >
          <option value="all">Semua Status Sosialisasi</option>
          <option value="belum_disosialisasikan">BELUM DISOSIALISASIKAN</option>
          <option value="menunggu_sosialisasi">MENUNGGU SOSIALISASI</option>
          <option value="sosialisasi_selesai">SOSIALISASI SELESAI</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full min-w-[740px] text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-3 font-semibold">Nomor Dokumen</th>
              <th className="py-2.5 px-3 font-semibold">Judul Dokumen</th>
              <th className="py-2.5 px-3 font-semibold">Unit</th>
              <th className="py-2.5 px-3 font-semibold">Status Sosialisasi</th>
              <th className="py-2.5 px-3 font-semibold">Tanggal Sosialisasi</th>
              <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-500">
                  Tidak ada dokumen yang sesuai filter sosialisasi.
                </td>
              </tr>
            ) : (
              visibleRows.map((doc) => {
                const st = getEffectiveSocializationStatus(doc);
                const badge = STATUS_BADGE[st];
                const linkedUmand = umands.find(
                  (u) => (u.id === doc.linkedUmandId || u.relatedDocId === doc.id) && !u.cancelledAt
                );
                const socDateDisplay =
                  doc.socializationRecord?.socializationDate ||
                  linkedUmand?.eventDate ||
                  doc.socializedAt;

                return (
                  <tr key={doc.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#004E82] whitespace-nowrap">
                      {formatDisplayDocNumber(doc) || '-'}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 max-w-[260px] truncate">
                      {onOpenDocument ? (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc)}
                          className="text-left hover:text-[#0065A4] hover:underline truncate max-w-full block"
                        >
                          {doc.title}
                        </button>
                      ) : (
                        doc.title
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{doc.unit}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                      {socDateDisplay ? formatWibDateOnly(socDateDisplay) : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {isAdminQr && st === 'belum_disosialisasikan' && (
                          <button
                            type="button"
                            onClick={() => requestDocumentSocialization(doc.id)}
                            className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3 py-1 text-[11px] font-semibold text-white hover:opacity-95 shadow-xs"
                          >
                            <Send className="w-3 h-3" />
                            <span>KIRIM PERMINTAAN SOSIALISASI</span>
                          </button>
                        )}
                        {isAdminQr && st !== 'belum_disosialisasikan' && (
                          <button
                            type="button"
                            onClick={() => openQrEditModal(doc)}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                        {(linkedUmand || st === 'sosialisasi_selesai') && (
                          <button
                            type="button"
                            onClick={() => jumpToDocuments('umand')}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Portal UMAN</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {compact && filteredQrDocs.length > 8 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => jumpToDocuments('approvals')}
            className="text-xs font-semibold text-[#0065A4] hover:underline"
          >
            Lihat seluruh {filteredQrDocs.length} dokumen sosialisasi →
          </button>
        </div>
      )}

      {/* Modal Edit Sosialisasi (Khusus Admin QR) */}
      {editingQrDoc &&
        typeof window !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[75] bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setEditingQrDoc(null);
            }}
          >
            <form
              onSubmit={handleSaveQrEdit}
              className="w-full max-w-lg rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto"
            >
              <div className="px-5 py-4 bg-gradient-to-r from-[#0065A4] to-[#0077B6] text-white flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold">Edit Catatan Sosialisasi (Admin QR)</h4>
                  <p className="text-[11px] text-sky-100 truncate">{editingQrDoc.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingQrDoc(null)}
                  className="rounded-full p-1.5 bg-white/15 hover:bg-white/25"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Status Sosialisasi
                    </label>
                    <select
                      value={qrEditStatus}
                      onChange={(e) => setQrEditStatus(e.target.value as SocializationStatus)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
                    >
                      <option value="belum_disosialisasikan">BELUM DISOSIALISASIKAN</option>
                      <option value="menunggu_sosialisasi">MENUNGGU SOSIALISASI</option>
                      <option value="sosialisasi_selesai">SOSIALISASI SELESAI</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tanggal Sosialisasi
                    </label>
                    <input
                      type="date"
                      value={qrEditDate}
                      onChange={(e) => setQrEditDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Sosialisasi
                  </label>
                  <input
                    type="text"
                    value={qrEditMethod}
                    onChange={(e) => setQrEditMethod(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sasaran Sosialisasi
                  </label>
                  <input
                    type="text"
                    value={qrEditTarget}
                    onChange={(e) => setQrEditTarget(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ringkasan Materi
                  </label>
                  <textarea
                    rows={2}
                    value={qrEditMaterial}
                    onChange={(e) => setQrEditMaterial(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan
                  </label>
                  <textarea
                    rows={2}
                    value={qrEditNotes}
                    onChange={(e) => setQrEditNotes(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingQrDoc(null)}
                  className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-[#0065A4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82]"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>,
          window.document.body
        )}
    </div>
  );
};

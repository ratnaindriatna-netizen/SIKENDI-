import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSearch,
  FileText,
  History,
  Loader2,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Stamp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppStore, type DocBinarySlot } from '../../context/AppStore';
import type {
  CopyStampType,
  HospitalDocument,
  LifecycleStage,
  ManualSignatureStatus,
  SpoRevisionRow,
} from '../../types/qr';
import {
  analyzeDocumentHealth,
  buildTitleSyncedFileName,
  canDownloadDocument,
  canEditDocumentContent,
  canViewControlCopyAnalytics,
  categoryRequiresDocNumber,
  formatDisplayDocNumber,
  getDocumentCategoryLabel,
  getDocumentWorkflowPolicy,
  getReleaseMilestones,
  getSyncedKebijakanData,
  getSyncedSpoData,
  isOfficialRevisionDocNumber,
  MANUAL_SIGNATURE_STATUS_LABELS,
  resolveCanonicalDocNumber,
  VIEW_ONLY_OTHER_UNIT_LABEL,
} from '../../utils/documentLogic';
import {
  generateSpoDocxBlob,
  generateSpoPdfDataUri,
  triggerBlobDownload,
  triggerFileDownloadFromDataUrl,
} from '../../utils/spoGenerator';
import {
  generateKebijakanDocxBlob,
  generateKebijakanPdfDataUri,
} from '../../utils/kebijakanGenerator';
import {
  loadOfficialCcAsset,
  loadOfficialUcAsset,
  processOfficialCcForDocument,
} from '../../utils/ccStampService';
import { EmbeddedPdfViewer } from './EmbeddedPdfViewer';
import { formatWibDateOnly, formatWibDateTime } from '../../utils/wibTime';
import {
  formatIsoDateToSlash,
  resolveKebijakanApprovalDates,
} from '../../utils/submissionValidation';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';

interface DocumentDetailModalProps {
  document: HospitalDocument | null;
  initialTab?: 'detail' | 'preview' | 'control-copy' | 'history';
  onClose: () => void;
}

const LIFECYCLE_STEPS: Array<{ key: LifecycleStage; label: string }> = [
  { key: 'draft', label: '1. Draft' },
  { key: 'kadep_review', label: '2. KADEP' },
  { key: 'kadiv_review', label: '3. KADIV' },
  { key: 'qr_review', label: '4. Review QR' },
  { key: 'ready_to_print', label: '5. Siap Dicetak' },
  { key: 'pending_verification', label: '6. Verifikasi TTD' },
  { key: 'evaluation', label: '7. Rilis Aktif' },
];

function getStageIndex(stage: LifecycleStage): number {
  if (stage === 'archived') return 6;
  const idx = LIFECYCLE_STEPS.findIndex((s) => s.key === stage);
  return idx >= 0 ? idx : 0;
}

const SIG_BADGE_CLASS: Record<ManualSignatureStatus, string> = {
  belum_diproses: 'bg-slate-100 text-slate-600 border-slate-200',
  menunggu_ttd: 'bg-amber-50 text-amber-800 border-amber-200',
  sudah_ditandatangani: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

export const DocumentDetailModal: React.FC<DocumentDetailModalProps> = ({
  document: doc,
  initialTab = 'detail',
  onClose,
}) => {
  const {
    currentUser,
    umands,
    officialCcAsset,
    officialUcAsset,
    recordDocumentAccess,
    updateDocument,
    updateOfficialSpoMeta,
    applyControlCopyStamp,
    downloadUncontrolledCopyPdf,
    resolveDocBinary,
    resolveVaultBinaryByKey,
    addToast,
  } = useAppStore();
  const [activeTab, setActiveTab] = useState<'detail' | 'preview' | 'control-copy' | 'history'>(
    initialTab
  );

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editExpiry, setEditExpiry] = useState('');

  // Revisi 2 & 3: Admin QR Official Numbering, Revision Number & Revision History editor
  const [editingQrMeta, setEditingQrMeta] = useState(false);
  const [qrDocNumber, setQrDocNumber] = useState('');
  const [qrRevisionNumber, setQrRevisionNumber] = useState('00');
  const [qrRevisionRows, setQrRevisionRows] = useState<SpoRevisionRow[]>([]);
  const [savingQrMeta, setSavingQrMeta] = useState(false);
  const [downloadingUc, setDownloadingUc] = useState(false);

  // Revisi 10: Admin QR-only CC / UNCC Finalization & External Copy panel (unselected by default)
  const [selectedCopyChoice, setSelectedCopyChoice] = useState<CopyStampType | null>(null);
  const [copyPreviewLoading, setCopyPreviewLoading] = useState(false);
  const [copyPreviewBlobUrl, setCopyPreviewBlobUrl] = useState<string | null>(null);
  const [copySaving, setCopySaving] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState('');

  useEffect(() => {
    return () => {
      if (copyPreviewBlobUrl) {
        URL.revokeObjectURL(copyPreviewBlobUrl);
      }
    };
  }, [copyPreviewBlobUrl]);

  useEffect(() => {
    if (doc) {
      setActiveTab(initialTab);
      setEditing(false);
      setEditingQrMeta(false);
      setSelectedCopyChoice(null);
      setCopyFeedback('');
      setCopyPreviewBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setEditTitle(doc.title);
      setEditDesc(doc.description);
      setEditExpiry(doc.expiryDate);
      const canonicalNum = resolveCanonicalDocNumber(doc);
      setQrDocNumber(canonicalNum);
      const revNum = doc.spoData?.revisionNumber ?? doc.kebijakanData?.revisionNumber ?? '00';
      const syncedSpo = getSyncedSpoData(doc);
      const syncedKb = getSyncedKebijakanData(doc);
      const existingRows =
        syncedSpo?.revisionHistory?.length
          ? syncedSpo.revisionHistory
          : syncedKb?.revisionHistory?.length
          ? syncedKb.revisionHistory
          : null;
      setQrRevisionNumber(revNum);
      setQrRevisionRows(
        existingRows
          ? existingRows.map((r) => ({ ...r }))
          : [
              {
                id: `rev-${Date.now()}`,
                docNumber: isOfficialRevisionDocNumber(canonicalNum) ? canonicalNum : '',
                revisionNumber: revNum,
                changeSummary: 'Dokumen Baru',
              },
            ]
      );
    }
  }, [doc?.id, doc?.docNumber, doc?.pdfSyncVersion, doc?.docNumberUpdatedAt, initialTab]);

  // Escape key closes modal
  useEffect(() => {
    if (!doc) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [doc, onClose]);

  const isAdminQr = currentUser?.role === 'admin_qr';
  const docRequiresCc = doc ? getDocumentWorkflowPolicy(doc.category).requiresControlCopy : false;
  const canSeeControlCopy =
    currentUser && docRequiresCc ? canViewControlCopyAnalytics(currentUser) : false;
  const canEditThisDoc = currentUser && doc ? canEditDocumentContent(currentUser, doc) : false;
  const allowDownload = doc ? canDownloadDocument(currentUser, doc) : false;
  const hasDocNumber = doc ? categoryRequiresDocNumber(doc.category) : true;
  const displayDocNumber = doc ? formatDisplayDocNumber(doc) : '';

  const analytics = useMemo(() => {
    if (!doc) return { uniqueViewers: 0, downloads: 0, viewersList: [] as string[] };
    const viewersSet = new Set<string>();
    let downloads = 0;
    for (const log of doc.accessLogs) {
      viewersSet.add(`${log.userName} (${log.userUnit})`);
      if (log.action === 'download') downloads++;
    }
    return {
      uniqueViewers: viewersSet.size,
      downloads,
      viewersList: Array.from(viewersSet),
    };
  }, [doc]);

  if (!doc || typeof window === 'undefined') return null;

  const health = analyzeDocumentHealth(doc);
  const policy = getDocumentWorkflowPolicy(doc.category);
  const currentIdx = getStageIndex(doc.stage);
  const linkedUmand = umands.find(
    (u) => (u.id === doc.linkedUmandId || u.relatedDocId === doc.id) && !u.cancelledAt
  );
  const milestones = getReleaseMilestones(doc, linkedUmand);

  const handleOpenPreviewTab = () => {
    if (activeTab !== 'preview') {
      recordDocumentAccess(doc.id, 'preview');
      setActiveTab('preview');
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim() || !editDesc.trim()) return;
    updateDocument(doc.id, {
      title: editTitle.trim(),
      description: editDesc.trim(),
      expiryDate: isAdminQr ? editExpiry.trim() : doc.expiryDate,
    });
    setEditing(false);
  };

  const handleDownloadSlot = async (
    slot: DocBinarySlot,
    inlineVal: string | undefined,
    fileName: string,
    mime: string
  ) => {
    if (!allowDownload) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    recordDocumentAccess(doc.id, 'download');
    const resolved = inlineVal || (await resolveDocBinary(doc.id, slot));
    if (resolved) {
      const dataUrl = resolved.startsWith('data:') ? resolved : `data:${mime};base64,${resolved}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      addToast({
        type: 'success',
        title: 'Berkas Diunduh',
        description: `${fileName} dicatat pada Document Audit Log.`,
      });
      return;
    }
    addToast({
      type: 'warning',
      title: 'Berkas Belum Tersedia',
      description: `Salinan lokal ${fileName} belum tersedia pada penyimpanan browser.`,
    });
  };

  const handleDownloadWord = async () => {
    if (!allowDownload) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    recordDocumentAccess(doc.id, 'download');
    const fileName = buildTitleSyncedFileName(
      doc.title,
      (policy.requiresControlCopy ? doc.postCcWordFileName : undefined) ||
        doc.finalWordFileName ||
        doc.wordFileName,
      '.docx'
    );
    const postCcOrFinalWord =
      (policy.requiresControlCopy && doc.ccCompleted
        ? doc.postCcWordBase64 || (await resolveDocBinary(doc.id, 'post_cc_word'))
        : null) ||
      doc.finalWordBase64 ||
      (await resolveDocBinary(doc.id, 'final_word'));
    const syncedSpo = getSyncedSpoData(doc);
    const syncedKebijakan = getSyncedKebijakanData(doc);
    if (postCcOrFinalWord) {
      const dataUrl = postCcOrFinalWord.startsWith('data:')
        ? postCcOrFinalWord
        : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${postCcOrFinalWord}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
    } else if (syncedSpo) {
      const blob = await generateSpoDocxBlob(syncedSpo);
      triggerBlobDownload(blob, fileName);
    } else if (syncedKebijakan) {
      const blob = await generateKebijakanDocxBlob(syncedKebijakan);
      triggerBlobDownload(blob, fileName);
    } else {
      const draftWord = doc.wordFileBase64 || (await resolveDocBinary(doc.id, 'draft_word'));
      if (draftWord) {
        const dataUrl = draftWord.startsWith('data:')
          ? draftWord
          : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${draftWord}`;
        triggerFileDownloadFromDataUrl(dataUrl, fileName);
      } else {
        const { generateOfficialTemplateDocxBlob } = await import(
          '../../utils/officialTemplateDocxGenerator'
        );
        const { blob } = await generateOfficialTemplateDocxBlob({
          category: doc.category,
          subcategory: doc.documentSubcategory,
          unit: doc.unit,
          title: doc.title,
          docNumber: resolveCanonicalDocNumber(doc),
          programPicName: doc.programPicName,
        });
        triggerBlobDownload(blob, fileName);
      }
    }

    addToast({
      type: 'success',
      title: 'Berkas Word Diunduh',
      description: `${fileName} dicatat pada Document Audit Log.`,
    });
  };

  const handleDownloadPdf = async () => {
    if (!allowDownload) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    const fileName = buildTitleSyncedFileName(
      doc.title,
      (policy.requiresControlCopy ? doc.postCcPdfFileName : undefined) ||
        doc.signedPdfFileName ||
        doc.pdfFileName,
      '.pdf'
    );
    const signedOrPostCcPdf =
      (policy.requiresControlCopy && doc.ccCompleted
        ? doc.postCcPdfBase64 || (await resolveDocBinary(doc.id, 'post_cc_pdf'))
        : null) ||
      doc.signedPdfBase64 ||
      (await resolveDocBinary(doc.id, 'signed_pdf'));
    if (signedOrPostCcPdf) {
      recordDocumentAccess(doc.id, 'download');
      const dataUrl = signedOrPostCcPdf.startsWith('data:')
        ? signedOrPostCcPdf
        : `data:application/pdf;base64,${signedOrPostCcPdf}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      addToast({
        type: 'success',
        title: 'Berkas PDF Diunduh',
        description: `${fileName} dicatat pada Document Audit Log.`,
      });
      return;
    }
    const syncedSpo = getSyncedSpoData(doc);
    if (syncedSpo) {
      recordDocumentAccess(doc.id, 'download');
      const dataUri = await generateSpoPdfDataUri(syncedSpo);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
      addToast({
        type: 'success',
        title: 'Berkas PDF SPO Diunduh',
        description: `${fileName} dicatat pada Document Audit Log.`,
      });
      return;
    }
    const syncedKebijakan = getSyncedKebijakanData(doc);
    if (syncedKebijakan) {
      recordDocumentAccess(doc.id, 'download');
      const dataUri = await generateKebijakanPdfDataUri(syncedKebijakan);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
      addToast({
        type: 'success',
        title: 'Berkas PDF Kebijakan Diunduh',
        description: `${fileName} dicatat pada Document Audit Log.`,
      });
      return;
    }
    const draftPdf =
      doc.pdfFileBase64 ||
      doc.uploadedPdfBase64 ||
      (await resolveDocBinary(doc.id, 'draft_pdf'));
    if (draftPdf) {
      recordDocumentAccess(doc.id, 'download');
      const dataUrl = draftPdf.startsWith('data:') ? draftPdf : `data:application/pdf;base64,${draftPdf}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      addToast({
        type: 'success',
        title: 'Berkas PDF Diunduh',
        description: `${fileName} dicatat pada Document Audit Log.`,
      });
      return;
    }
    addToast({
      type: 'warning',
      title: 'File PDF Belum Diunggah',
      description: 'Belum ada file PDF asli yang diunggah untuk dokumen ini.',
    });
  };

  const handleSaveQrMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrDocNumber.trim()) return;
    setSavingQrMeta(true);
    try {
      const res = await updateOfficialSpoMeta(doc.id, {
        docNumber: qrDocNumber.trim(),
        revisionNumber: qrRevisionNumber.trim() || '00',
        revisionHistory: qrRevisionRows,
      });
      if (res.ok) {
        setEditingQrMeta(false);
      }
    } finally {
      setSavingQrMeta(false);
    }
  };

  const handleDownloadUc = async () => {
    if (!allowDownload) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    setDownloadingUc(true);
    try {
      await downloadUncontrolledCopyPdf(doc.id);
    } finally {
      setDownloadingUc(false);
    }
  };

  const handleSelectCopyChoice = (choice: CopyStampType) => {
    setSelectedCopyChoice(choice);
    setCopyFeedback('');
    setCopyPreviewBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const handlePreviewStampedCopy = async () => {
    if (!isAdminQr || !selectedCopyChoice) return;
    setCopyPreviewLoading(true);
    setCopyFeedback('');
    try {
      const asset =
        selectedCopyChoice === 'uncc'
          ? officialUcAsset ?? (await loadOfficialUcAsset())
          : officialCcAsset ?? (await loadOfficialCcAsset());
      if (!asset) {
        setCopyFeedback('Aset gambar stempel resmi belum tersedia.');
        return;
      }
      // Hydrate strictly from pristine unstamped master so preview NEVER double-stamps
      const pristinePrePdf =
        (await resolveDocBinary(doc.id, 'pre_cc_pdf')) ||
        (await resolveDocBinary(doc.id, 'signed_pdf')) ||
        doc.signedPdfBase64 ||
        (await resolveDocBinary(doc.id, 'draft_pdf')) ||
        doc.pdfFileBase64;
      const hydrated: HospitalDocument = {
        ...doc,
        signedPdfBase64: pristinePrePdf ?? doc.signedPdfBase64,
      };
      const result = await processOfficialCcForDocument(hydrated, asset, selectedCopyChoice);
      const commaIdx = result.postCcPdfDataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? result.postCcPdfDataUrl.slice(commaIdx + 1) : result.postCcPdfDataUrl;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      setCopyPreviewBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return blobUrl;
      });
    } catch {
      setCopyFeedback('Gagal menyusun pratinjau hasil stempel PDF.');
    } finally {
      setCopyPreviewLoading(false);
    }
  };

  const handleSaveFinalCopy = async () => {
    if (!isAdminQr || !selectedCopyChoice) return;
    setCopySaving(true);
    setCopyFeedback('');
    try {
      const res = await applyControlCopyStamp(doc.id, {
        copyType: selectedCopyChoice,
        ccUnits: doc.ccUnits,
      });
      if (!res.ok) {
        setCopyFeedback(res.error || 'Gagal menyimpan finalisasi salinan.');
      } else {
        setCopyFeedback(
          `Salinan ${selectedCopyChoice === 'uncc' ? 'UNCC (Uncontrolled Copy)' : 'CC (Controlled Copy)'} berhasil disimpan final tanpa mengubah dokumen master asli.`
        );
      }
    } finally {
      setCopySaving(false);
    }
  };

  const handleDownloadRevisionVault = async (
    vaultKey: string | undefined,
    fileName: string,
    mime: string
  ) => {
    if (!allowDownload) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    if (!vaultKey) return;
    const dataUrl = await resolveVaultBinaryByKey(vaultKey);
    if (!dataUrl) {
      addToast({
        type: 'warning',
        title: 'Arsip Versi Tidak Ditemukan',
        description: `Berkas ${fileName} belum tersimpan pada penyimpanan lokal browser.`,
      });
      return;
    }
    recordDocumentAccess(doc.id, 'download');
    const resolved = dataUrl.startsWith('data:') ? dataUrl : `data:${mime};base64,${dataUrl}`;
    triggerFileDownloadFromDataUrl(resolved, fileName);
  };

  const statusToneClasses = {
    green: 'text-[#008532] bg-[#00A63E]/12 border-[#00A63E]/25',
    amber: 'text-amber-700 bg-amber-500/12 border-amber-500/25',
    red: 'text-rose-700 bg-rose-500/12 border-rose-500/25',
    blue: 'text-[#004E82] bg-[#0065A4]/12 border-[#0065A4]/25',
  }[health.colorTone];

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-detail-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] bg-[#003254]/30 backdrop-blur-md flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        className="ios-sheet rounded-[24px] sm:rounded-[32px] w-full max-w-4xl max-h-[94dvh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/80 flex items-start justify-between gap-3 sm:gap-4 bg-white/55">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              {displayDocNumber && (
                <>
                  <span className="font-mono font-bold text-[#0065A4]">{displayDocNumber}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{getDocumentCategoryLabel(doc.category)}</span>
              <span aria-hidden="true">·</span>
              <span>Unit {doc.unit}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{doc.version}</span>
            </div>
            <h2 id="doc-detail-title" className="mt-1 text-lg font-extrabold text-slate-900 leading-snug">
              {doc.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail dokumen"
            className="rounded-full p-2 text-slate-500 bg-white/75 border border-white/90 hover:bg-white hover:text-[#0065A4] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 6-Stage Regulation Approval Workflow Bar */}
        <div className="px-4 sm:px-6 py-2.5 bg-white/45 border-b border-white/80 shrink-0">
          <HorizontalScrollContainer
            controlsVariant="inline"
            ariaLabel="Tahapan persetujuan dokumen"
            scrollerClassName="no-scrollbar"
            contentClassName="flex items-center justify-between gap-2 min-w-[580px] w-full"
          >
            {LIFECYCLE_STEPS.map((step, idx) => {
              const isCompleted = idx < currentIdx || (doc.stage === 'evaluation' && idx === 6);
              const isCurrent = idx === currentIdx && doc.stage !== 'archived';
              return (
                <div key={step.key} className="flex-1 flex flex-col gap-1">
                  <div
                    className={`h-1.5 rounded-full ${
                      doc.stage === 'archived'
                        ? 'bg-rose-400'
                        : isCurrent
                        ? 'bg-[#0065A4]'
                        : isCompleted
                        ? 'bg-[#00A63E]'
                        : 'bg-slate-200/90'
                    }`}
                  />
                  <span
                    className={`text-[11px] font-medium whitespace-nowrap ${
                      isCurrent ? 'text-[#0065A4] font-bold' : 'text-slate-500'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
              );
            })}
          </HorizontalScrollContainer>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="px-4 sm:px-6 py-2 border-b border-white/80 bg-white/35 shrink-0">
          <HorizontalScrollContainer
            controlsVariant="inline"
            ariaLabel="Tab detail dokumen"
            scrollerClassName="no-scrollbar"
            contentClassName="flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => setActiveTab('detail')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'detail'
                  ? 'bg-white text-[#0065A4] shadow-sm'
                  : 'text-slate-600 hover:bg-white/60 hover:text-[#0065A4]'
              }`}
            >
              Informasi &amp; Pengesahan
            </button>

            <button
              type="button"
              onClick={handleOpenPreviewTab}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeTab === 'preview'
                  ? 'bg-white text-[#0065A4] shadow-sm'
                  : 'text-slate-600 hover:bg-white/60 hover:text-[#0065A4]'
              }`}
            >
              <FileSearch className="w-3.5 h-3.5" />
              <span>Pratinjau PDF</span>
            </button>

            {canSeeControlCopy && (
              <button
                type="button"
                onClick={() => setActiveTab('control-copy')}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  activeTab === 'control-copy'
                    ? 'bg-white text-[#0065A4] shadow-sm'
                    : 'text-slate-600 hover:bg-white/60 hover:text-[#0065A4]'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Control Copy Analytics</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeTab === 'history'
                  ? 'bg-white text-[#0065A4] shadow-sm'
                  : 'text-slate-600 hover:bg-white/60 hover:text-[#0065A4]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Riwayat Siklus &amp; Berkas ({doc.history.length})</span>
            </button>
          </HorizontalScrollContainer>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-5">
          {activeTab === 'detail' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${statusToneClasses}`}
                >
                  {health.statusLabel}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  {canEditThisDoc && !editing && (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4] transition-colors whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Info</span>
                    </button>
                  )}
                  {isAdminQr && hasDocNumber && !editingQrMeta && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingQrMeta(true);
                        setEditing(false);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 transition-colors whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Penomoran &amp; Revisi QR</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleOpenPreviewTab}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4]/20 transition-colors whitespace-nowrap"
                  >
                    <FileSearch className="w-3.5 h-3.5" />
                    <span>Pratinjau PDF</span>
                  </button>
                  {allowDownload ? (
                    <>
                      <button
                        type="button"
                        onClick={handleDownloadWord}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4] transition-all whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh Word</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadPdf}
                        className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#0284C7] px-4 py-1.5 text-xs font-semibold text-white hover:from-[#004E82] hover:to-[#0065A4] shadow-sm transition-all whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh PDF</span>
                      </button>
                      {isAdminQr && policy.requiresControlCopy && (
                        <button
                          type="button"
                          disabled={downloadingUc}
                          onClick={() => void handleDownloadUc()}
                          className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] disabled:opacity-50 transition-all whitespace-nowrap"
                        >
                          {downloadingUc ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Stamp className="w-3.5 h-3.5 text-[#0065A4]" />
                          )}
                          <span>Uncontrolled Copy</span>
                        </button>
                      )}
                      {doc.externalLink && (
                        <a
                          href={doc.externalLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-white whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Drive</span>
                        </a>
                      )}
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Read-Only Tanggal Tanda Tangan Kebijakan (Kolom Date Tabel APPROVAL) */}
              {doc.category === 'Kebijakan' && doc.kebijakanData && (() => {
                const resolvedDates = resolveKebijakanApprovalDates(doc.kebijakanData);
                const formatted = formatIsoDateToSlash(resolvedDates.preparedDate);
                return (
                  <div className="rounded-2xl border border-[#0065A4]/20 bg-[#F0F7FC]/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#004E82]">
                        Tanggal Tanda Tangan Kebijakan (Kolom Date Tabel APPROVAL)
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {formatted
                          ? `Ditetapkan oleh ${doc.kebijakanData.qrApprovalDateUpdatedBy || 'Admin QR'}${
                              doc.kebijakanData.qrApprovalDateUpdatedAt
                                ? ` pada ${formatWibDateTime(doc.kebijakanData.qrApprovalDateUpdatedAt)}`
                                : ''
                            }.`
                          : 'Belum diisi — hanya dapat ditetapkan oleh Admin QR pada Tahap Review QR.'}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-3 py-1 font-mono text-xs font-bold whitespace-nowrap ${
                        formatted
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {formatted || 'Menunggu Input QR'}
                    </span>
                  </div>
                );
              })()}

              {/* Stage 4/5 Wet-Signed Manual TTD Scan Uploader Metadata Banner */}
              {doc.signedPdfFileName && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/75 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
                  <div className="min-w-0">
                    <p className="font-bold flex items-center gap-1.5 text-emerald-900">
                      <CheckCircle2 className="w-4 h-4 text-[#00A63E] shrink-0" />
                      <span>Berkas Scan TTD Manual Tersimpan: {doc.signedPdfFileName}</span>
                    </p>
                    <p className="text-[11px] text-emerald-800 mt-0.5">
                      Diunggah oleh{' '}
                      <strong>
                        {doc.signedUploadedByName || doc.signedPackageUploadedBy || 'Admin QR / Kanit'}
                      </strong>
                      {doc.signedUploadedByRole ? ` (${doc.signedUploadedByRole})` : ''} ·{' '}
                      {formatWibDateTime(doc.signedUploadedAt || doc.signedPackageUploadedAt || '')}
                    </p>
                  </div>
                  {allowDownload && doc.signedDriveFileUrl && (
                    <a
                      href={doc.signedDriveFileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-3 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Arsip Drive</span>
                    </a>
                  )}
                </div>
              )}

              {/* Revisi 2 & 3: Admin QR Official SPO Numbering, Revision Number & Revision History Editor */}
              {isAdminQr && hasDocNumber && editingQrMeta && (
                <form
                  onSubmit={(e) => void handleSaveQrMeta(e)}
                  className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-indigo-700" />
                      <span>Penetapan Nomor Dokumen Resmi, Nomor Revisi &amp; Riwayat Perubahan (Khusus Admin QR)</span>
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Nomor Dokumen Resmi (Contoh: SPO/MHKN/PHA/001-01)
                      </label>
                      <input
                        type="text"
                        required
                        value={qrDocNumber}
                        onChange={(e) => setQrDocNumber(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Nomor Revisi
                      </label>
                      <input
                        type="text"
                        value={qrRevisionNumber}
                        onChange={(e) => setQrRevisionNumber(e.target.value)}
                        placeholder="00 / 01 / 02"
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Revision History Rows Table */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700">
                        Tabel Riwayat Perubahan Dokumen (Diisi Khusus Admin QR)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setQrRevisionRows((prev) => [
                            ...prev,
                            {
                              id: `rev-${Date.now()}-${prev.length}`,
                              docNumber: qrDocNumber || doc.docNumber,
                              revisionNumber: String(prev.length).padStart(2, '0'),
                              changeSummary: '',
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Tambah Baris Riwayat</span>
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {qrRevisionRows.map((row, idx) => (
                        <div
                          key={row.id || idx}
                          className="grid grid-cols-12 gap-1.5 items-center bg-white/90 rounded-xl border border-slate-200 p-2"
                        >
                          <input
                            type="text"
                            value={row.docNumber}
                            onChange={(e) =>
                              setQrRevisionRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, docNumber: e.target.value } : r))
                              )
                            }
                            placeholder="SPO/MHKN/..."
                            aria-label="Nomor Dokumen"
                            className="col-span-4 rounded-lg border border-slate-200 px-2 py-1 font-mono text-[11px]"
                          />
                          <input
                            type="text"
                            value={row.revisionNumber}
                            onChange={(e) =>
                              setQrRevisionRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, revisionNumber: e.target.value } : r))
                              )
                            }
                            placeholder="00"
                            aria-label="Nomor Revisi"
                            className="col-span-2 rounded-lg border border-slate-200 px-2 py-1 font-mono text-[11px]"
                          />
                          <input
                            type="text"
                            value={row.changeSummary}
                            onChange={(e) =>
                              setQrRevisionRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, changeSummary: e.target.value } : r))
                              )
                            }
                            placeholder="Perubahan / Uraian revisi"
                            aria-label="Perubahan"
                            className="col-span-5 rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setQrRevisionRows((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Hapus baris"
                            className="col-span-1 flex justify-center text-rose-600 hover:text-rose-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingQrMeta(false)}
                      className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={savingQrMeta}
                      className="inline-flex items-center gap-1.5 rounded-full bg-indigo-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                    >
                      {savingQrMeta ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{savingQrMeta ? 'Memperbarui pratinjau...' : 'Simpan Penomoran & Riwayat Resmi'}</span>
                    </button>
                  </div>
                </form>
              )}

              {editing ? (
                <form
                  onSubmit={handleSaveEdit}
                  className="rounded-2xl border border-[#0065A4]/25 bg-[#0065A4]/5 p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-[#004E82]">
                    Edit Metadata Dokumen (Unit {doc.unit})
                  </p>
                  <div>
                    <label htmlFor="edit-doc-title" className="block text-xs font-semibold text-slate-700">
                      Judul Dokumen
                    </label>
                    <input
                      id="edit-doc-title"
                      type="text"
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-doc-desc" className="block text-xs font-semibold text-slate-700">
                      Deskripsi / Ruang Lingkup
                    </label>
                    <textarea
                      id="edit-doc-desc"
                      rows={3}
                      required
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                    />
                  </div>
                  <div className="max-w-xs">
                    <label htmlFor="edit-doc-exp" className="block text-xs font-semibold text-slate-700">
                      Tanggal Kadaluarsa / Masa Berlaku{' '}
                      <span className="text-[11px] font-normal text-[#0065A4]">(Khusus Admin QR)</span>
                    </label>
                    {isAdminQr ? (
                      <input
                        id="edit-doc-exp"
                        type="date"
                        value={editExpiry}
                        onChange={(e) => setEditExpiry(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    ) : (
                      <div className="mt-1 rounded-xl border border-slate-200 bg-slate-100/80 px-3 py-2 text-xs text-slate-600">
                        <span className="font-mono font-semibold">
                          {formatWibDateOnly(doc.expiryDate, 'Belum ditetapkan oleh Admin QR')}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5">
                          Hanya Admin QR yang berwenang mengisi atau mengubah tanggal kadaluarsa.
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Simpan Perubahan</span>
                    </button>
                  </div>
                </form>
              ) : (
                <p className="text-sm text-slate-700 leading-relaxed">{doc.description}</p>
              )}

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Pasangan Berkas (Word &amp; PDF)</dt>
                  <dd className="mt-1 space-y-1 font-mono text-xs text-slate-900">
                    <div className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
                      <span className="truncate">
                        Word: {doc.finalWordFileName || doc.wordFileName || '-'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#00A63E] shrink-0" />
                      <span className="truncate">
                        PDF: {doc.signedPdfFileName || doc.pdfFileName || doc.fileName}
                      </span>
                    </div>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">PIC PENGINPUT DOKUMEN / Pemilik Unit</dt>
                  <dd className="mt-0.5 text-slate-900 font-medium">
                    {doc.picInputName || doc.createdBy} · Unit {doc.unit}
                  </dd>
                </div>
                {doc.programPicName && (
                  <div>
                    <dt className="text-xs text-slate-500">Ketua Program / PIC Penanggung Jawab</dt>
                    <dd className="mt-0.5 text-slate-900 font-semibold">
                      {doc.programPicName}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-slate-500">Kategori &amp; Jenis Dokumen</dt>
                  <dd className="mt-0.5 text-xs font-semibold text-slate-900">
                    {getDocumentCategoryLabel(doc.category)}
                    {doc.documentSubcategory ? ` · ${doc.documentSubcategory}` : ''}
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="font-normal text-slate-600">{policy.signatureSummary}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Tanggal Berlaku &amp; Kedaluwarsa</dt>
                  <dd className="mt-0.5 font-mono text-xs text-slate-900 tabular-nums">
                    {formatWibDateOnly(doc.effectiveDate)} s/d{' '}
                    {formatWibDateOnly(doc.expiryDate, 'Belum ditetapkan oleh Admin QR')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Review Tahunan Terakhir</dt>
                  <dd className="mt-0.5 font-mono text-xs text-slate-900 tabular-nums">
                    {formatWibDateOnly(doc.lastReviewedAt)} ({health.daysSinceLastReview} hari lalu)
                  </dd>
                </div>
                {isAdminQr && policy.requiresControlCopy && (
                  <div>
                    <dt className="text-xs text-slate-500">Status Salinan (CC / UNCC) &amp; Distribusi</dt>
                    <dd className="mt-0.5 text-xs text-slate-900">
                      <span className="font-semibold text-[#0065A4]">
                        {doc.copyStampType === 'uncc'
                          ? 'UNCC – Uncontrolled Copy'
                          : doc.ccCompleted
                          ? 'CC – Controlled Copy'
                          : 'Belum Diberikan Copy'}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span>Unit: {doc.ccUnits.join(', ')}</span>
                    </dd>
                  </div>
                )}
                {policy.requiresSocialization && (
                  <div>
                    <dt className="text-xs text-slate-500">Sosialisasi Portal UMAN</dt>
                    <dd className="mt-0.5 text-xs text-slate-900">
                      {linkedUmand
                        ? `${linkedUmand.eventTitle} (${formatWibDateOnly(linkedUmand.eventDate)})`
                        : doc.socialized
                        ? `Tersosialisasi (${formatWibDateTime(doc.socializedAt)})`
                        : 'Belum ditautkan Portal UMAN'}
                    </dd>
                  </div>
                )}
              </dl>

              {doc.obsoleteReason && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                  <strong className="font-semibold">Alasan Obsolete / Arsip Usang:</strong>{' '}
                  {doc.obsoleteReason}
                </div>
              )}

              {doc.reviewFeedback && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50/85 p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/80 border border-amber-300 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                      {doc.reviewFeedback.returnedBy === 'qr'
                        ? 'REVISI QR'
                        : doc.reviewFeedback.returnedBy === 'kadiv'
                        ? 'PERLU REVISI – KADIV'
                        : 'PERLU REVISI – KADEP'}
                    </span>
                    <span className="font-mono text-[11px] text-amber-900">
                      Waktu: {formatWibDateTime(doc.reviewFeedback.date)}
                    </span>
                  </div>
                  <p className="text-xs text-amber-950">
                    <strong>Reviewer:</strong> {doc.reviewFeedback.reviewerName} ({doc.reviewFeedback.reviewerRole})
                  </p>
                  <p className="text-xs text-slate-900 bg-white/80 rounded-xl border border-amber-200 px-3 py-2 whitespace-pre-wrap">
                    {doc.reviewFeedback.note}
                  </p>
                </div>
              )}

              {/* Category-Specific Manual Signature Verification Cards (NO Director QR Signature Barcode) */}
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900">
                    Status Pengesahan Tanda Tangan Manual — {policy.signatureSummary}
                  </p>
                  <span className="text-[11px] text-slate-500">
                    Tanpa tanda tangan elektronik / barcode TTD
                  </span>
                </div>
                {policy.requiredSigners.length === 0 ? (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Dokumen <strong>{getDocumentCategoryLabel(doc.category)}</strong> cukup melalui
                      review KADEPT/KADIV &amp; Departemen QR tanpa tanda tangan manual.
                    </span>
                  </div>
                ) : (
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      policy.requiredSigners.length === 1
                        ? 'sm:grid-cols-1 max-w-sm'
                        : policy.requiredSigners.length === 2
                        ? 'sm:grid-cols-2'
                        : 'sm:grid-cols-3'
                    }`}
                  >
                    {policy.requiredSigners.map((key) => {
                      const sig =
                        doc.manualSignatures[key] ??
                        (key === 'programPic'
                          ? {
                              roleLabel: 'Ketua Program / PIC Penanggung Jawab',
                              signerName: doc.programPicName || doc.picInputName || doc.createdBy,
                              signerTitle: `Ketua Program / PIC Unit ${doc.unit}`,
                              status: 'belum_diproses' as const,
                            }
                          : doc.manualSignatures.direktur);
                      return (
                        <div
                          key={key}
                          className="rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-1.5"
                        >
                          <p className="text-[11px] font-bold text-[#0065A4]">{sig.roleLabel}</p>
                          <p className="text-xs font-semibold text-slate-900">{sig.signerName}</p>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                              SIG_BADGE_CLASS[sig.status]
                            }`}
                          >
                            {sig.status === 'sudah_ditandatangani' && (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            <span>{MANUAL_SIGNATURE_STATUS_LABELS[sig.status]}</span>
                          </span>
                          {sig.verifiedAt && (
                            <p className="text-[10px] text-slate-500 font-mono">
                              Verifikasi QR: {formatWibDateTime(sig.verifiedAt)}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Dynamic Final Tracking Strip */}
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900">
                    Status Pelacakan {milestones.length} Tahapan Akhir (Tanggal · PIC · Status)
                  </p>
                  <span className="font-mono text-[11px] font-semibold text-[#0065A4]">
                    {milestones.filter((m) => m.completed).length}/{milestones.length} Selesai
                  </span>
                </div>
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-2 ${
                    milestones.length === 3
                      ? 'lg:grid-cols-3'
                      : milestones.length === 4
                      ? 'lg:grid-cols-4'
                      : 'lg:grid-cols-5'
                  }`}
                >
                  {milestones.map((m, idx) => (
                    <div
                      key={m.key}
                      className={`rounded-xl border p-2.5 text-[11px] space-y-1 ${
                        m.completed
                          ? 'border-emerald-200 bg-emerald-50/75 text-emerald-900'
                          : 'border-slate-200 bg-slate-50/75 text-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold leading-tight">
                          {idx + 1}. {m.label}
                        </span>
                        {m.completed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 opacity-60 shrink-0" />
                        )}
                      </div>
                      <p className="text-[10px] font-semibold">{m.statusLabel}</p>
                      <p className="text-[10px] opacity-85 truncate">PIC: {m.pic || '-'}</p>
                      <p className="font-mono text-[10px] opacity-80 truncate">
                        Waktu: {formatWibDateTime(m.date)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Revisi 10: Admin QR-Only CC / UNCC Finalization & External Distribution Panel (SPO & Kebijakan ONLY) */}
              {isAdminQr && policy.requiresControlCopy && (
                <div className="rounded-2xl border border-[#0065A4]/25 bg-gradient-to-br from-[#F0F6FC]/90 to-white p-4 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#004E82] flex items-center gap-1.5">
                        <Stamp className="w-4 h-4 text-[#0065A4]" />
                        <span>Finalisasi &amp; Distribusi Salinan (CC / UNCC) — Khusus Admin QR</span>
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Pilih jenis salinan terlebih dahulu (belum ada stempel yang aktif sebelum dipilih).
                        Setelah disimpan final, berkas berstempel akan menggantikan versi sebelum stempel.
                      </p>
                    </div>
                    <span className="rounded-full border border-[#0065A4]/20 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#004E82]">
                      {doc.copyStampType === 'uncc'
                        ? 'Aktif: UNCC'
                        : doc.ccCompleted
                        ? 'Aktif: CC'
                        : 'Belum Berstempel'}
                    </span>
                  </div>

                  {/* Radio Choice: Unselected by Default */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleSelectCopyChoice('cc')}
                      className={`text-left rounded-xl border p-3 transition-all ${
                        selectedCopyChoice === 'cc'
                          ? 'border-[#0065A4] bg-[#0065A4]/10 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-[#0065A4]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          CC – Controlled Copy
                        </span>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            selectedCopyChoice === 'cc'
                              ? 'border-[#0065A4] bg-[#0065A4]'
                              : 'border-slate-300'
                          }`}
                        >
                          {selectedCopyChoice === 'cc' && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Salinan resmi terkendali untuk distribusi internal unit rumah sakit.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectCopyChoice('uncc')}
                      className={`text-left rounded-xl border p-3 transition-all ${
                        selectedCopyChoice === 'uncc'
                          ? 'border-[#00A63E] bg-[#00A63E]/10 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-[#00A63E]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          UNCC – Uncontrolled Copy
                        </span>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            selectedCopyChoice === 'uncc'
                              ? 'border-[#00A63E] bg-[#00A63E]'
                              : 'border-slate-300'
                          }`}
                        >
                          {selectedCopyChoice === 'uncc' && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Salinan tidak terkendali khusus untuk kebutuhan distribusi / pihak eksternal.
                      </p>
                    </button>
                  </div>

                  {/* Stamp Asset Reference Preview — ONLY shown after Admin explicitly chooses CC or UNCC */}
                  {selectedCopyChoice && (
                    <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={
                            selectedCopyChoice === 'uncc'
                              ? '/assets/cc/uc-stamp-reference.png'
                              : '/assets/cc/cc-stamp-reference.png'
                          }
                          alt={
                            selectedCopyChoice === 'uncc'
                              ? 'Referensi Resmi UNCONTROLLED COPY'
                              : 'Referensi Resmi CONTROLLED COPY'
                          }
                          className="h-9 w-auto object-contain rounded border border-slate-100 bg-white p-1"
                        />
                        <div className="text-[11px] text-slate-600">
                          <p className="font-bold text-slate-900">
                            {selectedCopyChoice === 'uncc'
                              ? 'Stempel Resmi UNCONTROLLED COPY'
                              : 'Stempel Resmi CONTROLLED COPY'}
                          </p>
                          <p>Dipasang proporsional di kanan bawah setiap halaman tanpa kode registrasi.</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={copyPreviewLoading}
                          onClick={() => void handlePreviewStampedCopy()}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-3 py-1.5 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white disabled:opacity-50 transition-all"
                        >
                          {copyPreviewLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          <span>Pratinjau Stempel</span>
                        </button>

                        <button
                          type="button"
                          disabled={copySaving}
                          onClick={() => void handleSaveFinalCopy()}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#004E82] disabled:opacity-50 transition-all"
                        >
                          {copySaving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          <span>
                            Simpan Final {selectedCopyChoice === 'uncc' ? 'UNCC' : 'CC'}
                          </span>
                        </button>

                        {selectedCopyChoice === 'uncc' && (
                          <button
                            type="button"
                            disabled={downloadingUc}
                            onClick={() => void handleDownloadUc()}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#00A63E] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#008C34] disabled:opacity-50 transition-all"
                          >
                            {downloadingUc ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>Unduh PDF UNCC (Eksternal)</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {copyFeedback && (
                    <p className="text-[11px] font-semibold text-[#004E82] bg-white/90 border border-[#0065A4]/20 rounded-xl px-3 py-2">
                      {copyFeedback}
                    </p>
                  )}

                  {copyPreviewBlobUrl && (
                    <div className="rounded-xl border border-slate-300 bg-white p-2 space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[11px] font-bold text-slate-800">
                          Pratinjau PDF Hasil Stempel{' '}
                          {selectedCopyChoice === 'uncc' ? 'UNCC' : 'CC'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(copyPreviewBlobUrl);
                            setCopyPreviewBlobUrl(null);
                          }}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                        >
                          Tutup Pratinjau
                        </button>
                      </div>
                      <iframe
                        src={copyPreviewBlobUrl}
                        title="Pratinjau Hasil Stempel CC / UNCC"
                        className="w-full h-[380px] rounded-lg border border-slate-200"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Post-Copy Final Stamped Downloads (Admin QR Only, SPO & Kebijakan ONLY) */}
              {isAdminQr && policy.requiresControlCopy && doc.ccCompleted && (
                <div className="rounded-2xl border border-[#0065A4]/20 bg-[#0065A4]/[0.04] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#004E82] flex items-center gap-1.5">
                      <Stamp className="w-3.5 h-3.5" />
                      <span>
                        Berkas Final Berstempel{' '}
                        {doc.copyStampType === 'uncc' ? 'UNCC' : 'CC'} (Word Editable &amp; PDF)
                      </span>
                    </p>
                    <span className="font-mono text-[11px] text-emerald-700 font-semibold">
                      {doc.copyStampType === 'uncc' ? 'UNCC' : 'CC'} · {formatWibDateTime(doc.ccAppliedAt)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleDownloadSlot(
                          'post_cc_word',
                          doc.postCcWordBase64,
                          doc.postCcWordFileName || 'Sesudah_Copy.docx',
                          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-600 hover:text-white"
                    >
                      <Download className="w-3 h-3" />
                      <span>
                        Word {doc.copyStampType === 'uncc' ? 'UNCC' : 'CC'} (Editable)
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleDownloadSlot(
                          'post_cc_pdf',
                          doc.postCcPdfBase64,
                          doc.postCcPdfFileName || 'Sesudah_Copy.pdf',
                          'application/pdf'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-[#00A63E] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#008C34]"
                    >
                      <Download className="w-3 h-3" />
                      <span>PDF {doc.copyStampType === 'uncc' ? 'UNCC' : 'CC'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Revisi 3: Official SPO Revision History Table (Read-only display for all roles) */}
              {doc.spoData?.revisionHistory && doc.spoData.revisionHistory.length > 0 && (
                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">
                      Riwayat Perubahan Dokumen (Dikelola Resmi oleh Admin QR)
                    </p>
                    <span className="font-mono text-[11px] text-slate-500">
                      Rev. {doc.spoData.revisionNumber || '00'}
                    </span>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <HorizontalScrollContainer
                      ariaLabel="Tabel riwayat perubahan dokumen"
                      hintLabel="Geser riwayat perubahan"
                    >
                      <table className="w-full text-left text-xs min-w-[480px]">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3 font-semibold w-44">Nomor Dokumen</th>
                            <th className="py-2 px-3 font-semibold w-28">Nomor Revisi</th>
                            <th className="py-2 px-3 font-semibold">Perubahan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(getSyncedSpoData(doc)?.revisionHistory ?? doc.spoData.revisionHistory).map((row, i) => (
                            <tr key={row.id || i}>
                              <td className="py-2 px-3 font-mono font-semibold text-slate-800">
                                {isOfficialRevisionDocNumber(row.docNumber)
                                  ? row.docNumber.trim()
                                  : isOfficialRevisionDocNumber(resolveCanonicalDocNumber(doc))
                                  ? resolveCanonicalDocNumber(doc)
                                  : 'Menunggu penomoran QR'}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-600">
                                {row.revisionNumber}
                              </td>
                              <td className="py-2 px-3 text-slate-800">{row.changeSummary}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </HorizontalScrollContainer>
                  </div>
                </div>
              )}

              {/* Revisi 5: Persistent Approver & Admin QR Review Comments Thread */}
              {doc.reviewComments && doc.reviewComments.length > 0 && (
                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[#0065A4]" />
                    <span>Catatan Review Approver &amp; Departemen QR ({doc.reviewComments.length})</span>
                  </p>
                  <div className="space-y-2">
                    {doc.reviewComments.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {c.authorName}{' '}
                            <span className="font-normal text-slate-500">({c.authorRole})</span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {formatWibDateTime(c.timestamp)}
                          </span>
                        </div>
                        <p className="text-slate-700 leading-relaxed">{c.comment}</p>
                        {c.editedFields && c.editedFields.length > 0 && (
                          <p className="text-[10px] text-[#0065A4] font-medium">
                            Bagian diperbarui: {c.editedFields.join(', ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </>
          )}

          {activeTab === 'preview' && (
            <EmbeddedPdfViewer document={doc} heightClassName="h-[58vh]" />
          )}

          {activeTab === 'control-copy' && canSeeControlCopy && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/40">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <Eye className="w-3.5 h-3.5" />
                    <span>Total Visitors</span>
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {doc.visitorsCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/40">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <Users className="w-3.5 h-3.5" />
                    <span>Unique Viewers</span>
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {analytics.uniqueViewers}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/40">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <Download className="w-3.5 h-3.5" />
                    <span>Total Downloads</span>
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {analytics.downloads}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Log Akses &amp; Download History (Khusus Admin QR)
                </h3>
                <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-200">
                  <HorizontalScrollContainer
                    ariaLabel="Tabel log akses dan unduhan dokumen"
                    hintLabel="Geser log akses"
                  >
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">Pengguna (Viewer)</th>
                          <th className="py-2.5 px-3 font-semibold">Unit</th>
                          <th className="py-2.5 px-3 font-semibold">Aktivitas</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Waktu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {doc.accessLogs.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-slate-500">
                              Belum ada log kunjungan terbaru untuk dokumen ini.
                            </td>
                          </tr>
                        ) : (
                          doc.accessLogs.map((log) => (
                            <tr key={log.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-medium text-slate-900">
                                {log.userName}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{log.userUnit}</td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`font-medium ${
                                    log.action === 'download' ? 'text-[#0065A4]' : 'text-slate-700'
                                  }`}
                                >
                                  {log.action === 'download' ? 'Download Salinan' : 'Melihat Dokumen'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-slate-500 text-right tabular-nums whitespace-nowrap">
                                {formatWibDateTime(log.timestamp)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </HorizontalScrollContainer>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-5">
              {doc.fileRevisions.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Riwayat Versi Berkas (Word &amp; PDF Tersimpan Tanpa Menimpa)
                  </h3>
                  <div className="space-y-2">
                    {doc.fileRevisions
                      .filter((rev) => !(doc.ccCompleted && rev.ccStage === 'pre_cc'))
                      .map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-xl border border-slate-200 bg-white/80 p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#0065A4]">
                            {rev.version} · {rev.stageLabel}
                            {rev.isSignedScan && (
                              <span className="ml-2 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] text-emerald-700">
                                Scan TTD Manual
                              </span>
                            )}
                            {rev.ccStage === 'post_cc' && (
                              <span className="ml-2 rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] text-[#004E82]">
                                Berstempel {doc.copyStampType === 'uncc' ? 'UNCC' : 'CC'}
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-slate-500">
                            {formatWibDateTime(rev.uploadedAt)}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-600">
                          Word: {rev.wordFileName || '-'} · PDF: {rev.pdfFileName || '-'}
                        </p>
                        {allowDownload && (rev.wordVaultKey || rev.pdfVaultKey) && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {rev.wordVaultKey && rev.wordFileName && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDownloadRevisionVault(
                                    rev.wordVaultKey,
                                    rev.wordFileName!,
                                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-all"
                              >
                                <Download className="w-3 h-3" />
                                <span>Unduh Word Versi Ini</span>
                              </button>
                            )}
                            {rev.pdfVaultKey && rev.pdfFileName && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDownloadRevisionVault(
                                    rev.pdfVaultKey,
                                    rev.pdfFileName!,
                                    'application/pdf'
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-[#00A63E]/25 bg-[#00A63E]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white transition-all"
                              >
                                <Download className="w-3 h-3" />
                                <span>Unduh PDF Versi Ini</span>
                              </button>
                            )}
                          </div>
                        )}
                        {rev.note && <p className="text-slate-600">{rev.note}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {doc.reviewComments && doc.reviewComments.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Riwayat Catatan &amp; Revisi Approver / Admin QR ({doc.reviewComments.length})
                  </h3>
                  <div className="space-y-2">
                    {doc.reviewComments.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-xl border border-[#0065A4]/20 bg-[#0065A4]/[0.03] p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {c.authorName} · <span className="font-normal text-slate-600">{c.authorRole}</span>
                          </span>
                          <span className="font-mono text-slate-500">
                            {formatWibDateTime(c.timestamp)}
                          </span>
                        </div>
                        <p className="text-slate-700 leading-relaxed">{c.comment}</p>
                        {c.editedFields && c.editedFields.length > 0 && (
                          <p className="text-[10px] font-medium text-[#004E82]">
                            Perubahan: {c.editedFields.join(', ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Riwayat Siklus Hidup &amp; Persetujuan
                </h3>
                <ol className="space-y-3">
                  {doc.history.length === 0 ? (
                    <li className="text-sm text-slate-500 py-6 text-center">
                      Belum ada catatan riwayat siklus hidup.
                    </li>
                  ) : (
                    doc.history.map((entry, idx) => (
                      <li
                        key={`${entry.timestamp}-${idx}`}
                        className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/40"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900">
                            {entry.actorName} ·{' '}
                            <span className="font-normal text-slate-600">{entry.actorRole}</span>
                          </span>
                          <span className="font-mono text-slate-500 tabular-nums">
                            {formatWibDateTime(entry.timestamp)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-700 leading-relaxed">{entry.note}</p>
                      </li>
                    ))
                  )}
                </ol>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>,
    window.document.body
  );
};

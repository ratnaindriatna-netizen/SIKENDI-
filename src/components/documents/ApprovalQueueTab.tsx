import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Compass,
  Download,
  ExternalLink,
  Eye,
  FileBarChart2,
  FileCheck2,
  FileSearch,
  FileText,
  FileUp,
  Folder,
  FolderOpen,
  ImagePlus,
  Loader2,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Scale,
  ScrollText,
  Send,
  ShieldCheck,
  Stamp,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useAppStore, type DocBinarySlot } from '../../context/AppStore';
import {
  type CopyStampType,
  type DocumentCategory,
  type HospitalDocument,
  type HospitalUnit,
  type ManualSignatureStatus,
  type SpoRevisionRow,
} from '../../types/qr';
import {
  REGULATION_FOLDER_ORDER,
  areAllManualSignaturesVerified,
  buildTitleSyncedFileName,
  canApproveKadep,
  canApproveKadiv,
  canDownloadDocument,
  canEditDocumentContent,
  canFinalizeDocumentRelease,
  canReviewQr,
  canUploadSignedPackage,
  categoryRequiresDocNumber,
  formatDisplayDocNumber,
  getDocumentCategoryLabel,
  getDocumentWorkflowPolicy,
  getInitialSubmissionStage,
  getRegulationFolderLabel,
  getReleaseMilestones,
  getSyncedKebijakanData,
  getSyncedSpoData,
  isDuplicateDocumentNumber,
  isOfficialRevisionDocNumber,
  MANUAL_SIGNATURE_STATUS_LABELS,
  recommendNextDocNumberFromMaster,
  resolveCanonicalDocNumber,
  validateDocNumberPattern,
  VIEW_ONLY_OTHER_UNIT_LABEL,
} from '../../utils/documentLogic';
import { processOfficialCcForDocument } from '../../utils/ccStampService';
import { formatWibDateOnly, formatWibDateTime } from '../../utils/wibTime';
import {
  generateSpoDocxBlob,
  generateSpoPdfDataUri,
  triggerBlobDownload,
  triggerFileDownloadFromDataUrl,
} from '../../utils/spoGenerator';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';
import {
  generateKebijakanDocxBlob,
  generateKebijakanPdfDataUri,
} from '../../utils/kebijakanGenerator';
import { UmandFormPanel } from '../UmandFormPanel';
import { SkNumberingRequestsBar } from '../SkNumberingRequestsBar';
import { SocializationPanel } from '../SocializationPanel';
import { PdfPreviewModal } from './PdfPreviewModal';
import { SpoBuilderForm, type SpoBuilderEditPayload } from './SpoBuilderForm';
import { KebijakanBuilderForm, type KebijakanBuilderEditPayload } from './KebijakanBuilderForm';
import { convertWordFileToPdf } from '../../utils/wordToPdfConverter';
import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  formatIsoDateToSlash,
  resolveKebijakanApprovalDates,
  validateDocumentForReview,
  type MissingRequiredField,
} from '../../utils/submissionValidation';

const QR_FOLDER_STYLE: Record<
  DocumentCategory,
  { gradient: string; icon: React.ComponentType<{ className?: string }> }
> = {
  Kebijakan: { gradient: 'from-indigo-500 to-blue-600', icon: Scale },
  Pedoman: { gradient: 'from-amber-400 to-orange-500', icon: BookOpen },
  Panduan: { gradient: 'from-[#00A63E] to-[#16A34A]', icon: Compass },
  SK: { gradient: 'from-rose-500 to-pink-600', icon: ScrollText },
  SPO: { gradient: 'from-[#0065A4] to-[#0EA5E9]', icon: FileText },
  'Program Kerja': { gradient: 'from-cyan-500 to-teal-600', icon: ClipboardCheck },
  'Laporan Evaluasi': { gradient: 'from-violet-500 to-purple-600', icon: FileBarChart2 },
};

const SIGNATURE_STATUS_STYLES: Record<ManualSignatureStatus, string> = {
  belum_diproses: 'bg-slate-100 text-slate-600 border-slate-200',
  menunggu_ttd: 'bg-amber-50 text-amber-800 border-amber-200',
  sudah_ditandatangani: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

type StageFilterKey =
  | 'ALL'
  | 'draft'
  | 'kadep_review'
  | 'kadiv_review'
  | 'qr_review'
  | 'ready_to_print'
  | 'pending_verification';

interface ApproverEditDraft {
  title: string;
  description: string;
  definition: string;
  purpose: string;
  policy: string;
  procedure: string;
  relatedUnits: string;
  references: string;
  relatedDocuments: string;
  wordFileName?: string;
  wordFileBase64?: string;
  pdfFileName?: string;
  pdfFileBase64?: string;
  comment: string;
}

interface QrMetaDraft {
  title: string;
  description: string;
  docNumber: string;
  revisionNumber: string;
  revisionHistory: SpoRevisionRow[];
  definition: string;
  purpose: string;
  policy: string;
  procedure: string;
  relatedUnits: string;
  references: string;
  relatedDocuments: string;
  wordFileName?: string;
  wordFileBase64?: string;
  pdfFileName?: string;
  pdfFileBase64?: string;
  comment: string;
}

export const ApprovalQueueTab: React.FC = () => {
  const {
    currentUser,
    documents,
    visibleDocuments,
    numberingRequests,
    allUnits,
    masterUnits,
    focusedDocId,
    clearFocusedDoc,
    umands,
    officialCcAsset,
    submitDraftToApprover,
    kanitReviseDocument,
    saveReviewerRevisionDraft,
    submitKadepDecision,
    submitKadivDecision,
    approverUpdateDocument,
    updateOfficialSpoMeta,
    qrUpdateDocument,
    submitQrReview,
    uploadSignedPackage,
    updateManualSignatureStatus,
    uploadOfficialCcAsset,
    removeOfficialCcAsset,
    applyControlCopyStamp,
    resolveDocBinary,
    updateUmandRecord,
    cancelDocumentUmand,
    verifyAndReleaseDocument,
    recordDocumentAccess,
    setActiveModule,
    setProjectSubTab,
    setDocSubTab,
    addToast,
  } = useAppStore();

  // Clickable Stage Filter Tabs
  const [selectedStage, setSelectedStage] = useState<StageFilterKey>('ALL');
  // Uniform 1-row click-to-expand accordion state across Stages 1–4
  const [expandedWorkflowDocId, setExpandedWorkflowDocId] = useState<string | null>(null);
  // Top-level 7 Regulation Folder selector so Proses Persetujuan is strictly separated per regulation
  const [selectedRegulation, setSelectedRegulation] = useState<DocumentCategory>(() => {
    const firstActive = REGULATION_FOLDER_ORDER.find((cat) =>
      visibleDocuments.some(
        (d) =>
          d.category === cat &&
          (d.stage === 'draft' ||
            d.stage === 'kadep_review' ||
            d.stage === 'kadiv_review' ||
            d.stage === 'qr_review' ||
            d.stage === 'ready_to_print' ||
            d.stage === 'pending_verification')
      )
    );
    return firstActive ?? 'Kebijakan';
  });

  const toggleWorkflowRow = (docId: string) => {
    setExpandedWorkflowDocId((prev) => (prev === docId ? null : docId));
  };

  const [notesByDoc, setNotesByDoc] = useState<Record<string, string>>({});
  const [selectedCcByDoc, setSelectedCcByDoc] = useState<Record<string, HospitalUnit[]>>({});
  // Controlled Copy (CC) selector — defaults to null until Admin chooses CC
  const [selectedCopyTypeByDoc, setSelectedCopyTypeByDoc] = useState<
    Record<string, CopyStampType | null>
  >({});
  const [stagedCopyPreviewByDoc, setStagedCopyPreviewByDoc] = useState<
    Record<string, { copyType: CopyStampType; previewDoc: HospitalDocument }>
  >({});
  const [stagingCopyDocId, setStagingCopyDocId] = useState<string | null>(null);
  const [ccProcessingDocId, setCcProcessingDocId] = useState<string | null>(null);
  const [cancelUmandDocId, setCancelUmandDocId] = useState<string | null>(null);
  const [cancelReasonByDoc, setCancelReasonByDoc] = useState<Record<string, string>>({});
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [previewOverrideDoc, setPreviewOverrideDoc] = useState<HospitalDocument | null>(null);
  const previewDoc = useMemo(() => {
    if (previewOverrideDoc) return previewOverrideDoc;
    if (!previewDocId) return null;
    return (
      documents.find((d) => d.id === previewDocId) ??
      visibleDocuments.find((d) => d.id === previewDocId) ??
      null
    );
  }, [previewOverrideDoc, previewDocId, documents, visibleDocuments]);
  const openLivePreview = (doc: HospitalDocument) => {
    setPreviewOverrideDoc(null);
    setPreviewDocId(doc.id);
  };
  const [activeStage5DocId, setActiveStage5DocId] = useState<string | null>(null);

  // Revisi 5: Approver inline edit state
  const [approverEditDocId, setApproverEditDocId] = useState<string | null>(null);
  const [approverDraft, setApproverDraft] = useState<ApproverEditDraft | null>(null);
  const [savingApproverEdit, setSavingApproverEdit] = useState(false);

  // Revisi 2 & 3: Admin QR Official SPO Numbering & Revision History editor state in Stage 3 & Stage 4
  const [qrMetaDocId, setQrMetaDocId] = useState<string | null>(null);
  const [qrMetaDraft, setQrMetaDraft] = useState<QrMetaDraft | null>(null);
  const [savingQrMeta, setSavingQrMeta] = useState(false);

  // Inline QR Official Numbering panel state in Stage 3 Review QR (Admin QR only)
  const [qrInlineDocNumByDoc, setQrInlineDocNumByDoc] = useState<Record<string, string>>({});
  const [qrInlineRevNumByDoc, setQrInlineRevNumByDoc] = useState<Record<string, string>>({});
  const [savingQrInlineNumId, setSavingQrInlineNumId] = useState<string | null>(null);

  // Confirmation modal state before approving a document in Review stages (2A, 2B, 3)
  const [pendingApprovalConfirm, setPendingApprovalConfirm] = useState<{
    doc: HospitalDocument;
    stageKind: 'kadep' | 'kadiv' | 'qr';
    note: string;
    currentStageLabel: string;
    nextStageLabel: string;
  } | null>(null);

  // Admin QR Kebijakan APPROVAL signature date input per document (Stage 3 Review QR)
  const [qrKebijakanDateByDoc, setQrKebijakanDateByDoc] = useState<Record<string, string>>({});
  const [savingQrKebijakanDateId, setSavingQrKebijakanDateId] = useState<string | null>(null);
  const [printingDocId, setPrintingDocId] = useState<string | null>(null);

  // Stage 4 -> 5 signed package uploads per doc
  const [signedUploadByDoc, setSignedUploadByDoc] = useState<
    Record<
      string,
      {
        signedPdfFileName: string;
        signedPdfBase64?: string;
        finalWordFileName: string;
        finalWordBase64?: string;
      }
    >
  >({});

  // Stage 1 draft revision re-uploads & completeness validation per doc
  const [draftReuploadByDoc, setDraftReuploadByDoc] = useState<
    Record<
      string,
      {
        wordFileName?: string;
        wordFileBase64?: string;
        pdfFileName?: string;
        pdfFileBase64?: string;
      }
    >
  >({});

  const [draftSubmitErrorByDoc, setDraftSubmitErrorByDoc] = useState<
    Record<string, { message: string; missingFields: MissingRequiredField[] }>
  >({});
  const [submittingDraftId, setSubmittingDraftId] = useState<string | null>(null);
  const [editingDraftDocId, setEditingDraftDocId] = useState<string | null>(null);
  const [savingDraftEdit, setSavingDraftEdit] = useState(false);
  const [draftEditForm, setDraftEditForm] = useState<{
    title: string;
    picInputName: string;
    programPicName: string;
    issueDate: string;
    effectiveDate: string;
    preparedName: string;
    preparedTitle: string;
    reviewedName: string;
    reviewedTitle: string;
    approvedName: string;
    approvedTitle: string;
    policyStatement: string;
    purpose: string;
    scope: string;
    definition: string;
    responsibility: string;
    procedure: string;
    references: string;
    attachments: string;
    relatedUnits: string;
    relatedDocuments: string;
    policy: string;
  } | null>(null);

  const openDraftCompletionEditor = (doc: HospitalDocument) => {
    setEditingDraftDocId(doc.id);
    const kb = doc.kebijakanData;
    const spo = doc.spoData;
    const isPlaceholderTitle =
      doc.title.toLowerCase().startsWith('draft kebijakan (judul belum diisi)') ||
      doc.title.toLowerCase().startsWith('draft spo (judul belum diisi)') ||
      doc.title.toLowerCase().startsWith('draft dokumen (judul belum diisi)');
    setDraftEditForm({
      title: kb ? kb.title : spo ? spo.title : isPlaceholderTitle ? '' : doc.title,
      picInputName: doc.picInputName ?? '',
      programPicName: doc.programPicName ?? '',
      issueDate: kb?.issueDate ?? spo?.issueDate ?? doc.documentDate ?? doc.effectiveDate ?? '',
      effectiveDate: kb?.effectiveDate ?? spo?.effectiveDate ?? doc.effectiveDate ?? '',
      preparedName: kb?.preparedBy?.name ?? spo?.preparedBy?.name ?? currentUser?.name ?? '',
      preparedTitle: kb?.preparedBy?.title ?? spo?.preparedBy?.title ?? `Kepala Unit ${doc.unit}`,
      reviewedName: kb?.reviewedBy?.name ?? spo?.approvedBy?.name ?? doc.assignedApproverUnit ?? '',
      reviewedTitle:
        kb?.reviewedBy?.title ?? spo?.approvedBy?.title ?? 'Kepala Departemen / Kepala Divisi',
      approvedName:
        kb?.approvedBy?.name ?? spo?.establishedBy?.name ?? 'dr. Deasy Sugesty, MARS',
      approvedTitle:
        kb?.approvedBy?.title ?? spo?.establishedBy?.title ?? 'Direktur Mayapada Hospital Kuningan',
      policyStatement: kb?.policyStatement ?? '',
      purpose: kb?.purpose ?? spo?.purpose ?? '',
      scope: kb?.scope ?? '',
      definition: kb?.definition ?? spo?.definition ?? '',
      responsibility: kb?.responsibilities ?? kb?.responsibility ?? '',
      procedure: kb?.procedure ?? spo?.procedure ?? '',
      references: kb?.references ?? spo?.references ?? 'Nil',
      attachments: kb?.attachments ?? 'Nil',
      relatedUnits: spo?.relatedUnits ?? doc.unit,
      relatedDocuments: spo?.relatedDocuments ?? 'Nil',
      policy: spo?.policy ?? '',
    });
  };

  const handleSaveDraftCompletion = async (doc: HospitalDocument, submitAfterSave: boolean) => {
    if (!draftEditForm) return;
    setSavingDraftEdit(true);
    try {
      const reup = draftReuploadByDoc[doc.id];
      const rawTitle = draftEditForm.title.trim();
      const fallbackTitle =
        doc.category === 'Kebijakan'
          ? 'Draft Kebijakan (Judul Belum Diisi)'
          : doc.category === 'SPO'
          ? 'Draft SPO (Judul Belum Diisi)'
          : 'Draft Dokumen (Judul Belum Diisi)';
      const resolvedTitle = rawTitle || fallbackTitle;

      const res = await kanitReviseDocument(doc.id, {
        title: resolvedTitle,
        picInputName: draftEditForm.picInputName.trim(),
        programPicName:
          doc.category === 'Program Kerja' || doc.category === 'Laporan Evaluasi'
            ? draftEditForm.programPicName.trim()
            : undefined,
        kebijakanPatch: doc.kebijakanData
          ? {
              title: rawTitle,
              issueDate: draftEditForm.issueDate,
              effectiveDate: draftEditForm.effectiveDate,
              preparedBy: {
                name: draftEditForm.preparedName.trim(),
                title: draftEditForm.preparedTitle.trim(),
              },
              reviewedBy: {
                name: draftEditForm.reviewedName.trim(),
                title: draftEditForm.reviewedTitle.trim(),
              },
              approvedBy: {
                name: draftEditForm.approvedName.trim(),
                title: draftEditForm.approvedTitle.trim(),
              },
              policyStatement: draftEditForm.policyStatement,
              purpose: draftEditForm.purpose,
              scope: draftEditForm.scope,
              definition: draftEditForm.definition,
              responsibility: draftEditForm.responsibility,
              responsibilities: draftEditForm.responsibility,
              procedure: draftEditForm.procedure,
              references: draftEditForm.references.trim() || 'Nil',
              attachments: draftEditForm.attachments.trim() || 'Nil',
              includeUnitCodeTable: false,
              includeCodeReferenceTable: false,
            }
          : undefined,
        spoPatch: doc.spoData
          ? {
              title: rawTitle,
              issueDate: draftEditForm.issueDate,
              effectiveDate: draftEditForm.effectiveDate,
              preparedBy: {
                name: draftEditForm.preparedName.trim(),
                title: draftEditForm.preparedTitle.trim(),
              },
              approvedBy: {
                name: draftEditForm.reviewedName.trim(),
                title: draftEditForm.reviewedTitle.trim(),
              },
              establishedBy: {
                name: draftEditForm.approvedName.trim(),
                title: draftEditForm.approvedTitle.trim(),
              },
              definition: draftEditForm.definition,
              purpose: draftEditForm.purpose,
              policy: draftEditForm.policy,
              procedure: draftEditForm.procedure,
              relatedUnits: draftEditForm.relatedUnits,
              references: draftEditForm.references.trim() || 'Nil',
              relatedDocuments: draftEditForm.relatedDocuments.trim() || 'Nil',
            }
          : undefined,
        wordFileName: reup?.wordFileName,
        wordFileBase64: reup?.wordFileBase64,
        pdfFileName: reup?.pdfFileName,
        pdfFileBase64: reup?.pdfFileBase64,
        revisionNote: submitAfterSave
          ? 'Kelengkapan field wajib draft dilengkapi dan diajukan untuk review.'
          : 'Kelengkapan field wajib draft disimpan sebagai Draft.',
        resubmitAfterSave: submitAfterSave,
      });

      if (!res.ok) {
        const previewCandidate: HospitalDocument = {
          ...doc,
          title: rawTitle || fallbackTitle,
          picInputName: draftEditForm.picInputName.trim(),
          programPicName: draftEditForm.programPicName.trim(),
          wordFileName: reup?.wordFileName || doc.wordFileName,
          pdfFileName: reup?.pdfFileName || doc.pdfFileName,
          kebijakanData: doc.kebijakanData
            ? {
                ...doc.kebijakanData,
                title: rawTitle,
                issueDate: draftEditForm.issueDate,
                effectiveDate: draftEditForm.effectiveDate,
                preparedBy: {
                  name: draftEditForm.preparedName.trim(),
                  title: draftEditForm.preparedTitle.trim(),
                },
                reviewedBy: {
                  name: draftEditForm.reviewedName.trim(),
                  title: draftEditForm.reviewedTitle.trim(),
                },
                approvedBy: {
                  name: draftEditForm.approvedName.trim(),
                  title: draftEditForm.approvedTitle.trim(),
                },
                policyStatement: draftEditForm.policyStatement,
                purpose: draftEditForm.purpose,
                scope: draftEditForm.scope,
                definition: draftEditForm.definition,
                responsibility: draftEditForm.responsibility,
                responsibilities: draftEditForm.responsibility,
                procedure: draftEditForm.procedure,
              }
            : undefined,
          spoData: doc.spoData
            ? {
                ...doc.spoData,
                title: rawTitle,
                issueDate: draftEditForm.issueDate,
                effectiveDate: draftEditForm.effectiveDate,
                preparedBy: {
                  name: draftEditForm.preparedName.trim(),
                  title: draftEditForm.preparedTitle.trim(),
                },
                approvedBy: {
                  name: draftEditForm.reviewedName.trim(),
                  title: draftEditForm.reviewedTitle.trim(),
                },
                establishedBy: {
                  name: draftEditForm.approvedName.trim(),
                  title: draftEditForm.approvedTitle.trim(),
                },
                definition: draftEditForm.definition,
                purpose: draftEditForm.purpose,
                procedure: draftEditForm.procedure,
              }
            : undefined,
        };
        const check = validateDocumentForReview(previewCandidate);
        setDraftSubmitErrorByDoc((prev) => ({
          ...prev,
          [doc.id]: {
            message: INCOMPLETE_REVIEW_ERROR_MESSAGE,
            missingFields: check.missingFields,
          },
        }));
        return;
      }

      setDraftSubmitErrorByDoc((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      if (submitAfterSave) {
        setEditingDraftDocId(null);
        setDraftEditForm(null);
      }
    } finally {
      setSavingDraftEdit(false);
    }
  };

  const handleSubmitDraftForReview = async (doc: HospitalDocument, defaultNote: string) => {
    const reup = draftReuploadByDoc[doc.id];
    setSubmittingDraftId(doc.id);
    try {
      const res = await submitDraftToApprover(doc.id, {
        ...reup,
        note: defaultNote,
      });
      if (!res.ok) {
        const fallbackCheck = validateDocumentForReview({
          ...doc,
          wordFileName: reup?.wordFileName || doc.wordFileName,
          pdfFileName: reup?.pdfFileName || doc.pdfFileName,
        });
        setDraftSubmitErrorByDoc((prev) => ({
          ...prev,
          [doc.id]: {
            message: res.error || INCOMPLETE_REVIEW_ERROR_MESSAGE,
            missingFields:
              res.missingFields && res.missingFields.length > 0
                ? res.missingFields
                : fallbackCheck.missingFields,
          },
        }));
        openDraftCompletionEditor(doc);
      } else {
        setDraftSubmitErrorByDoc((prev) => {
          const next = { ...prev };
          delete next[doc.id];
          return next;
        });
        if (editingDraftDocId === doc.id) {
          setEditingDraftDocId(null);
          setDraftEditForm(null);
        }
      }
    } finally {
      setSubmittingDraftId(null);
    }
  };

  const isAdminQr = currentUser ? canReviewQr(currentUser) : false;

  // Count active workflow documents (Stages 1–5) per regulation for folder badges
  const workflowCountByRegulation = useMemo(() => {
    const counts: Record<DocumentCategory, number> = {
      Kebijakan: 0,
      Pedoman: 0,
      Panduan: 0,
      SK: 0,
      SPO: 0,
      'Program Kerja': 0,
      'Laporan Evaluasi': 0,
    };
    for (const d of visibleDocuments) {
      if (
        d.stage === 'draft' ||
        d.stage === 'kadep_review' ||
        d.stage === 'kadiv_review' ||
        d.stage === 'qr_review' ||
        d.stage === 'ready_to_print' ||
        d.stage === 'pending_verification'
      ) {
        if (counts[d.category] !== undefined) {
          counts[d.category] += 1;
        }
      }
    }
    return counts;
  }, [visibleDocuments]);

  // Scope ALL approval stages strictly to the selected regulation category (zero mixing)
  const regulationScopedDocuments = useMemo(
    () => visibleDocuments.filter((d) => d.category === selectedRegulation),
    [visibleDocuments, selectedRegulation]
  );

  const queues = useMemo(() => {
    return {
      draft: regulationScopedDocuments.filter((d) => d.stage === 'draft'),
      kadepReview: regulationScopedDocuments.filter((d) => d.stage === 'kadep_review'),
      kadivReview: regulationScopedDocuments.filter((d) => d.stage === 'kadiv_review'),
      qrReview: regulationScopedDocuments.filter((d) => d.stage === 'qr_review'),
      readyToPrint: regulationScopedDocuments.filter((d) => d.stage === 'ready_to_print'),
      pendingVerification: regulationScopedDocuments.filter(
        (d) => d.stage === 'pending_verification'
      ),
      released: regulationScopedDocuments.filter((d) => d.stage === 'evaluation'),
    };
  }, [regulationScopedDocuments]);

  useEffect(() => {
    if (!focusedDocId) return;
    const target = visibleDocuments.find((d) => d.id === focusedDocId);
    if (!target) return;
    setSelectedRegulation(target.category);
    if (
      target.stage === 'draft' ||
      target.stage === 'kadep_review' ||
      target.stage === 'kadiv_review' ||
      target.stage === 'qr_review' ||
      target.stage === 'ready_to_print'
    ) {
      setSelectedStage(target.stage);
      setExpandedWorkflowDocId(target.id);
      clearFocusedDoc();
    } else if (target.stage === 'pending_verification' || target.stage === 'evaluation') {
      setSelectedStage('pending_verification');
      setCancelUmandDocId(null);
      setActiveStage5DocId(target.id);
      clearFocusedDoc();
    }
  }, [focusedDocId, visibleDocuments, clearFocusedDoc]);

  const activeStage5Doc = useMemo(
    () =>
      activeStage5DocId
        ? visibleDocuments.find((d) => d.id === activeStage5DocId) ?? null
        : null,
    [visibleDocuments, activeStage5DocId]
  );

  const toggleCcUnit = (doc: HospitalDocument, unit: HospitalUnit) => {
    const current = selectedCcByDoc[doc.id] ?? doc.ccUnits;
    const next = current.includes(unit)
      ? current.filter((u) => u !== unit)
      : [...current, unit];
    setSelectedCcByDoc((prev) => ({ ...prev, [doc.id]: next }));
  };

  const handleDownloadBinarySlot = async (
    doc: HospitalDocument,
    slot: DocBinarySlot,
    inlineValue: string | undefined,
    fallbackName: string,
    defaultMime: string
  ) => {
    if (!canDownloadDocument(currentUser, doc)) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    recordDocumentAccess(doc.id, 'download');
    const resolved = inlineValue || (await resolveDocBinary(doc.id, slot));
    if (resolved) {
      const dataUrl = resolved.startsWith('data:') ? resolved : `data:${defaultMime};base64,${resolved}`;
      triggerFileDownloadFromDataUrl(dataUrl, fallbackName);
      return;
    }
    addToast({
      type: 'warning',
      title: 'Berkas Tidak Tersedia di Memori Lokal',
      description: `Berkas ${fallbackName} belum diunggah atau telah dibersihkan dari penyimpanan browser.`,
    });
  };

  const openApproverEditor = (doc: HospitalDocument) => {
    setApproverEditDocId(doc.id);
    setApproverDraft({
      title: doc.title,
      description: doc.description,
      definition: doc.spoData?.definition ?? '',
      purpose: doc.spoData?.purpose ?? '',
      policy: doc.spoData?.policy ?? '',
      procedure: doc.spoData?.procedure ?? '',
      relatedUnits: doc.spoData?.relatedUnits ?? '',
      references: doc.spoData?.references ?? '',
      relatedDocuments: doc.spoData?.relatedDocuments ?? '',
      comment: notesByDoc[doc.id] ?? '',
    });
  };

  const handleApproverFilePick = (
    kind: 'word' | 'pdf',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : undefined;
      setApproverDraft((prev) =>
        prev
          ? kind === 'pdf'
            ? { ...prev, pdfFileName: file.name, pdfFileBase64: result ? result.split(',')[1] : undefined }
            : { ...prev, wordFileName: file.name, wordFileBase64: result }
          : null
      );
      if (kind === 'word' && result) {
        const targetDoc = visibleDocuments.find((d) => d.id === approverEditDocId);
        void convertWordFileToPdf(file, { category: targetDoc?.category })
          .then((conv) => {
            setApproverDraft((prev) =>
              prev && prev.wordFileBase64 === result && !prev.pdfFileBase64
                ? {
                    ...prev,
                    pdfFileName: file.name.replace(/\.(docx?|DOCX?)$/, '.pdf'),
                    pdfFileBase64: conv.pdfBase64,
                  }
                : prev
            );
          })
          .catch(() => {
            // Allow manual PDF upload fallback
          });
      }
    };
    if (file.size <= 8_000_000) {
      reader.readAsDataURL(file);
    } else {
      setApproverDraft((prev) =>
        prev
          ? kind === 'pdf'
            ? { ...prev, pdfFileName: file.name }
            : { ...prev, wordFileName: file.name }
          : null
      );
    }
  };

  const handleSaveApproverEdit = async (doc: HospitalDocument, e: React.FormEvent) => {
    e.preventDefault();
    if (!approverDraft) return;
    setSavingApproverEdit(true);
    try {
      const res = await approverUpdateDocument(doc.id, {
        title: approverDraft.title.trim(),
        description: approverDraft.description.trim(),
        spoPatch: doc.spoData
          ? {
              definition: approverDraft.definition,
              purpose: approverDraft.purpose,
              policy: approverDraft.policy,
              procedure: approverDraft.procedure,
              relatedUnits: approverDraft.relatedUnits,
              references: approverDraft.references,
              relatedDocuments: approverDraft.relatedDocuments,
            }
          : undefined,
        wordFileName: approverDraft.wordFileName,
        wordFileBase64: approverDraft.wordFileBase64,
        pdfFileName: approverDraft.pdfFileName,
        pdfFileBase64: approverDraft.pdfFileBase64,
        comment: approverDraft.comment.trim() || 'Pembaruan konten oleh Approver KADEPT/KADIV.',
      });
      if (res.ok) {
        setApproverEditDocId(null);
        setApproverDraft(null);
      }
    } finally {
      setSavingApproverEdit(false);
    }
  };

  const openQrMetaEditor = (doc: HospitalDocument) => {
    const revNum = doc.spoData?.revisionNumber ?? doc.kebijakanData?.revisionNumber ?? '00';
    const existingRows =
      doc.spoData?.revisionHistory?.length
        ? doc.spoData.revisionHistory
        : doc.kebijakanData?.revisionHistory?.length
        ? doc.kebijakanData.revisionHistory
        : null;
    setQrMetaDocId(doc.id);
    setQrMetaDraft({
      title: doc.title,
      description: doc.description,
      docNumber: doc.docNumber,
      revisionNumber: revNum,
      revisionHistory: existingRows
        ? existingRows.map((r) => ({ ...r }))
        : [
            {
              id: `rev-${Date.now()}`,
              docNumber: doc.docNumber,
              revisionNumber: revNum,
              changeSummary: 'Dokumen Baru',
            },
          ],
      definition: doc.spoData?.definition ?? '',
      purpose: doc.spoData?.purpose ?? '',
      policy: doc.spoData?.policy ?? '',
      procedure: doc.spoData?.procedure ?? '',
      relatedUnits: doc.spoData?.relatedUnits ?? '',
      references: doc.spoData?.references ?? '',
      relatedDocuments: doc.spoData?.relatedDocuments ?? '',
      wordFileName: undefined,
      wordFileBase64: undefined,
      pdfFileName: undefined,
      pdfFileBase64: undefined,
      comment: '',
    });
  };

  const handleQrFilePick = (kind: 'word' | 'pdf', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !qrMetaDraft) return;
    const lower = file.name.toLowerCase();
    if (kind === 'word' && !lower.endsWith('.docx') && !lower.endsWith('.doc')) {
      addToast({ type: 'warning', title: 'Format Salah', description: 'Berkas Word revisi wajib berformat .docx atau .doc.' });
      return;
    }
    if (kind === 'pdf' && !lower.endsWith('.pdf')) {
      addToast({ type: 'warning', title: 'Format Salah', description: 'Berkas PDF revisi wajib berformat .pdf.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : undefined;
      if (!result) return;
      if (kind === 'word') {
        setQrMetaDraft((prev) =>
          prev ? { ...prev, wordFileName: file.name, wordFileBase64: result } : prev
        );
        const targetDoc = visibleDocuments.find((d) => d.id === qrMetaDocId);
        void convertWordFileToPdf(file, { category: targetDoc?.category })
          .then((conv) => {
            setQrMetaDraft((prev) =>
              prev && prev.wordFileBase64 === result && !prev.pdfFileBase64
                ? {
                    ...prev,
                    pdfFileName: file.name.replace(/\.(docx?|DOCX?)$/, '.pdf'),
                    pdfFileBase64: conv.pdfBase64,
                  }
                : prev
            );
          })
          .catch(() => {
            // Allow manual PDF upload fallback
          });
      } else {
        const raw = result.includes(',') ? result.split(',')[1] : result;
        setQrMetaDraft((prev) =>
          prev ? { ...prev, pdfFileName: file.name, pdfFileBase64: raw } : prev
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveQrMeta = async (doc: HospitalDocument, e: React.FormEvent) => {
    e.preventDefault();
    if (!qrMetaDraft || !qrMetaDraft.docNumber.trim()) return;
    setSavingQrMeta(true);
    try {
      const res = await qrUpdateDocument(doc.id, {
        title: qrMetaDraft.title.trim() || doc.title,
        description: qrMetaDraft.description.trim() || doc.description,
        docNumber: qrMetaDraft.docNumber.trim(),
        revisionNumber: qrMetaDraft.revisionNumber.trim() || '00',
        revisionHistory: doc.spoData || doc.kebijakanData ? qrMetaDraft.revisionHistory : undefined,
        spoPatch: doc.spoData
          ? {
              title: qrMetaDraft.title.trim() || doc.title,
              definition: qrMetaDraft.definition,
              purpose: qrMetaDraft.purpose,
              policy: qrMetaDraft.policy,
              procedure: qrMetaDraft.procedure,
              relatedUnits: qrMetaDraft.relatedUnits,
              references: qrMetaDraft.references,
              relatedDocuments: qrMetaDraft.relatedDocuments,
            }
          : undefined,
        wordFileName: qrMetaDraft.wordFileName,
        wordFileBase64: qrMetaDraft.wordFileBase64,
        pdfFileName: qrMetaDraft.pdfFileName,
        pdfFileBase64: qrMetaDraft.pdfFileBase64,
        comment:
          qrMetaDraft.comment.trim() ||
          `Pembaruan dokumen & nomor resmi (${qrMetaDraft.docNumber.trim()}) oleh Admin QR.`,
      });
      if (res.ok) {
        setQrMetaDocId(null);
        setQrMetaDraft(null);
      }
    } finally {
      setSavingQrMeta(false);
    }
  };

  const handleCcAssetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadOfficialCcAsset(file);
  };

  const handleSaveQrInlineNumber = async (doc: HospitalDocument) => {
    const fallbackOfficial = isOfficialRevisionDocNumber(doc.docNumber) ? doc.docNumber : '';
    const rawNumber = (qrInlineDocNumByDoc[doc.id] ?? fallbackOfficial).trim();
    const rawRev = (
      qrInlineRevNumByDoc[doc.id] ??
      doc.spoData?.revisionNumber ??
      doc.kebijakanData?.revisionNumber ??
      '00'
    ).trim();
    if (!rawNumber) {
      addToast({
        type: 'warning',
        title: 'Nomor Dokumen Kosong',
        description: 'Masukkan nomor dokumen resmi atau klik Nomor Otomatis terlebih dahulu.',
      });
      return;
    }
    setSavingQrInlineNumId(doc.id);
    try {
      const res = await updateOfficialSpoMeta(doc.id, {
        docNumber: rawNumber,
        revisionNumber: rawRev || '00',
      });
      if (res.ok) {
        setQrInlineDocNumByDoc((prev) => ({ ...prev, [doc.id]: rawNumber }));
        setQrInlineRevNumByDoc((prev) => ({ ...prev, [doc.id]: rawRev || '00' }));
      }
    } finally {
      setSavingQrInlineNumId(null);
    }
  };

  const handleConfirmPendingApproval = () => {
    if (!pendingApprovalConfirm) return;
    const { doc, stageKind, note } = pendingApprovalConfirm;
    setPendingApprovalConfirm(null);
    if (stageKind === 'kadep') {
      submitKadepDecision(doc.id, true, note);
    } else if (stageKind === 'kadiv') {
      submitKadivDecision(doc.id, true, note);
    } else {
      submitQrReview(doc.id, true, note);
    }
  };

  const handleDownloadWord = async (doc: HospitalDocument) => {
    if (!canDownloadDocument(currentUser, doc)) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    recordDocumentAccess(doc.id, 'download');
    const docPolicy = getDocumentWorkflowPolicy(doc.category);
    const fileName = buildTitleSyncedFileName(
      doc.title,
      (docPolicy.requiresControlCopy ? doc.postCcWordFileName : undefined) ||
        doc.finalWordFileName ||
        doc.wordFileName,
      '.docx'
    );
    const postCcOrFinalWord =
      (docPolicy.requiresControlCopy && doc.ccCompleted
        ? doc.postCcWordBase64 || (await resolveDocBinary(doc.id, 'post_cc_word'))
        : null) ||
      doc.finalWordBase64 ||
      (await resolveDocBinary(doc.id, 'final_word'));
    if (postCcOrFinalWord) {
      const dataUrl = postCcOrFinalWord.startsWith('data:')
        ? postCcOrFinalWord
        : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${postCcOrFinalWord}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      return;
    }
    // Single source of truth: always generate form-based SPO & Kebijakan Word fresh with canonical docNumber
    const syncedSpo = getSyncedSpoData(doc);
    if (syncedSpo) {
      const blob = await generateSpoDocxBlob(syncedSpo);
      triggerBlobDownload(blob, fileName);
      return;
    }
    const syncedKebijakan = getSyncedKebijakanData(doc);
    if (syncedKebijakan) {
      const blob = await generateKebijakanDocxBlob(syncedKebijakan);
      triggerBlobDownload(blob, fileName);
      return;
    }
    const draftWord = doc.wordFileBase64 || (await resolveDocBinary(doc.id, 'draft_word'));
    if (draftWord) {
      const dataUrl = draftWord.startsWith('data:')
        ? draftWord
        : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${draftWord}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      return;
    }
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
  };

  const handleDownloadPdf = async (doc: HospitalDocument) => {
    if (!canDownloadDocument(currentUser, doc)) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    const docPolicy = getDocumentWorkflowPolicy(doc.category);
    const fileName = buildTitleSyncedFileName(
      doc.title,
      (docPolicy.requiresControlCopy ? doc.postCcPdfFileName : undefined) ||
        doc.signedPdfFileName ||
        doc.pdfFileName,
      '.pdf'
    );
    const signedOrPostCcPdf =
      (docPolicy.requiresControlCopy && doc.ccCompleted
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
      return;
    }
    // Single source of truth: always generate form-based SPO & Kebijakan PDF fresh with canonical docNumber
    const syncedSpo = getSyncedSpoData(doc);
    if (syncedSpo) {
      recordDocumentAccess(doc.id, 'download');
      const dataUri = await generateSpoPdfDataUri(syncedSpo);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
      return;
    }
    const syncedKebijakan = getSyncedKebijakanData(doc);
    if (syncedKebijakan) {
      recordDocumentAccess(doc.id, 'download');
      const dataUri = await generateKebijakanPdfDataUri(syncedKebijakan);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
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
      return;
    }
    addToast({
      type: 'warning',
      title: 'File PDF Belum Diunggah',
      description: 'Belum ada file PDF asli yang diunggah untuk dokumen ini.',
    });
  };

  const handlePrintDocumentPdf = async (doc: HospitalDocument) => {
    setPrintingDocId(doc.id);
    try {
      recordDocumentAccess(doc.id, 'preview');
      let pdfDataUrl: string | null = null;
      const syncedSpo = getSyncedSpoData(doc);
      const syncedKebijakan = getSyncedKebijakanData(doc);
      if (syncedSpo) {
        pdfDataUrl = await generateSpoPdfDataUri(syncedSpo);
      } else if (syncedKebijakan) {
        pdfDataUrl = await generateKebijakanPdfDataUri(syncedKebijakan);
      } else {
        const existingBase64 =
          doc.pdfFileBase64 ||
          doc.uploadedPdfBase64 ||
          (await resolveDocBinary(doc.id, 'draft_pdf'));
        if (existingBase64) {
          pdfDataUrl = existingBase64.startsWith('data:')
            ? existingBase64
            : `data:application/pdf;base64,${existingBase64}`;
        }
      }
      if (!pdfDataUrl) {
        openLivePreview(doc);
        addToast({
          type: 'info',
          title: 'Pratinjau Dibuka',
          description: 'Silakan gunakan tombol unduh atau cetak dari pratinjau dokumen.',
        });
        return;
      }
      const res = await fetch(pdfDataUrl);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = blobUrl;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          openLivePreview(doc);
        }
        window.setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(blobUrl);
        }, 60_000);
      };
      document.body.appendChild(iframe);
      addToast({
        type: 'success',
        title: 'Menyiapkan Cetak Dokumen',
        description: `Dialog cetak untuk "${doc.title}" sedang dibuka.`,
      });
    } catch {
      openLivePreview(doc);
    } finally {
      setPrintingDocId(null);
    }
  };

  const handleSaveQrKebijakanApprovalDate = async (doc: HospitalDocument) => {
    if (!doc.kebijakanData) return;
    const chosenDate = (
      qrKebijakanDateByDoc[doc.id] ??
      doc.kebijakanData.qrApprovalDate ??
      ''
    ).trim();
    if (!chosenDate) {
      addToast({
        type: 'warning',
        title: 'Tanggal Tanda Tangan Wajib Diisi',
        description: 'Pilih tanggal tanda tangan Kebijakan untuk kolom Date pada tabel APPROVAL.',
      });
      return;
    }
    setSavingQrKebijakanDateId(doc.id);
    try {
      const formatted = formatIsoDateToSlash(chosenDate);
      const res = await qrUpdateDocument(doc.id, {
        kebijakanPatch: {
          qrApprovalDate: chosenDate,
          approvalDates: {
            preparedDate: chosenDate,
            reviewedDate: chosenDate,
            approvedDate: chosenDate,
          },
        },
        comment: `Admin QR menetapkan tanggal tanda tangan Kebijakan (${formatted}) pada kolom Date tabel APPROVAL.`,
      });
      if (res.ok) {
        addToast({
          type: 'success',
          title: 'Tanggal TTD Kebijakan Tersimpan',
          description: `Kolom Date tabel APPROVAL diperbarui ke ${formatted} dan disinkronkan ke Preview, Word & PDF.`,
        });
      }
    } finally {
      setSavingQrKebijakanDateId(null);
    }
  };

  const handleSaveFormBasedDraftSpo = async (
    doc: HospitalDocument,
    payload: SpoBuilderEditPayload,
    resubmitAfterSave: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await kanitReviseDocument(doc.id, {
      title: payload.title,
      description: payload.description,
      picInputName: payload.picInputName,
      spoPatch: {
        title: payload.spoData.title,
        level: payload.spoData.level,
        spoCategory: payload.spoData.spoCategory,
        issueDate: payload.spoData.issueDate,
        effectiveDate: payload.spoData.effectiveDate,
        preparedBy: payload.spoData.preparedBy,
        approvedBy: payload.spoData.approvedBy,
        establishedBy: payload.spoData.establishedBy,
        definition: payload.spoData.definition,
        purpose: payload.spoData.purpose,
        policy: payload.spoData.policy,
        procedure: payload.spoData.procedure,
        relatedUnits: payload.spoData.relatedUnits,
        references: payload.spoData.references,
        relatedDocuments: payload.spoData.relatedDocuments,
        revisionHistory: payload.revisionHistory ?? payload.spoData.revisionHistory,
      },
      revisionNote: payload.editComment || 'Pembaruan lengkap form Draft SPO.',
      resubmitAfterSave,
    });
    if (res.ok) {
      setEditingDraftDocId(null);
      setDraftEditForm(null);
      setDraftSubmitErrorByDoc((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
    }
    return res;
  };

  const handleSaveFormBasedDraftKebijakan = async (
    doc: HospitalDocument,
    payload: KebijakanBuilderEditPayload,
    resubmitAfterSave: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await kanitReviseDocument(doc.id, {
      title: payload.title,
      description: payload.description,
      picInputName: payload.picInputName,
      kebijakanPatch: {
        title: payload.kebijakanData.title,
        level: payload.kebijakanData.level,
        kebijakanCategory: payload.kebijakanData.kebijakanCategory,
        reviewCycle: payload.kebijakanData.reviewCycle,
        issueDate: payload.kebijakanData.issueDate,
        effectiveDate: payload.kebijakanData.effectiveDate,
        lastReviewDate: payload.kebijakanData.lastReviewDate,
        replacesTitle: payload.kebijakanData.replacesTitle,
        replacesDate: payload.kebijakanData.replacesDate,
        replacesEffectiveDate: payload.kebijakanData.replacesEffectiveDate,
        preparedBy: payload.kebijakanData.preparedBy,
        reviewedBy: payload.kebijakanData.reviewedBy,
        approvedBy: payload.kebijakanData.approvedBy,
        policyStatement: payload.kebijakanData.policyStatement,
        purpose: payload.kebijakanData.purpose,
        scope: payload.kebijakanData.scope,
        definition: payload.kebijakanData.definition,
        responsibility: payload.kebijakanData.responsibility,
        responsibilities: payload.kebijakanData.responsibilities ?? payload.kebijakanData.responsibility,
        procedure: payload.kebijakanData.procedure,
        relatedUnits: payload.kebijakanData.relatedUnits,
        references: payload.kebijakanData.references,
        attachments: payload.kebijakanData.attachments,
        revisionHistory: payload.revisionHistory ?? payload.kebijakanData.revisionHistory,
      },
      revisionNote: payload.editComment || 'Pembaruan lengkap form Draft Kebijakan.',
      resubmitAfterSave,
    });
    if (res.ok) {
      setEditingDraftDocId(null);
      setDraftEditForm(null);
      setDraftSubmitErrorByDoc((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
    }
    return res;
  };

  const handleSaveFormBasedApproverSpo = async (
    doc: HospitalDocument,
    payload: SpoBuilderEditPayload,
    roleLabel: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await approverUpdateDocument(doc.id, {
      title: payload.title,
      description: payload.description,
      spoPatch: {
        title: payload.spoData.title,
        level: payload.spoData.level,
        spoCategory: payload.spoData.spoCategory,
        issueDate: payload.spoData.issueDate,
        effectiveDate: payload.spoData.effectiveDate,
        preparedBy: payload.spoData.preparedBy,
        approvedBy: payload.spoData.approvedBy,
        establishedBy: payload.spoData.establishedBy,
        definition: payload.spoData.definition,
        purpose: payload.spoData.purpose,
        policy: payload.spoData.policy,
        procedure: payload.spoData.procedure,
        relatedUnits: payload.spoData.relatedUnits,
        references: payload.spoData.references,
        relatedDocuments: payload.spoData.relatedDocuments,
        revisionHistory: payload.revisionHistory ?? payload.spoData.revisionHistory,
      },
      comment: payload.editComment || `Pembaruan lengkap dokumen SPO oleh ${roleLabel}.`,
    });
    if (res.ok) {
      setApproverEditDocId(null);
      setApproverDraft(null);
    }
    return res;
  };

  const handleSaveFormBasedApproverKebijakan = async (
    doc: HospitalDocument,
    payload: KebijakanBuilderEditPayload,
    roleLabel: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await approverUpdateDocument(doc.id, {
      title: payload.title,
      description: payload.description,
      kebijakanPatch: {
        title: payload.kebijakanData.title,
        level: payload.kebijakanData.level,
        kebijakanCategory: payload.kebijakanData.kebijakanCategory,
        reviewCycle: payload.kebijakanData.reviewCycle,
        issueDate: payload.kebijakanData.issueDate,
        effectiveDate: payload.kebijakanData.effectiveDate,
        lastReviewDate: payload.kebijakanData.lastReviewDate,
        replacesTitle: payload.kebijakanData.replacesTitle,
        replacesDate: payload.kebijakanData.replacesDate,
        replacesEffectiveDate: payload.kebijakanData.replacesEffectiveDate,
        preparedBy: payload.kebijakanData.preparedBy,
        reviewedBy: payload.kebijakanData.reviewedBy,
        approvedBy: payload.kebijakanData.approvedBy,
        policyStatement: payload.kebijakanData.policyStatement,
        purpose: payload.kebijakanData.purpose,
        scope: payload.kebijakanData.scope,
        definition: payload.kebijakanData.definition,
        responsibility: payload.kebijakanData.responsibility,
        responsibilities: payload.kebijakanData.responsibilities ?? payload.kebijakanData.responsibility,
        procedure: payload.kebijakanData.procedure,
        relatedUnits: payload.kebijakanData.relatedUnits,
        references: payload.kebijakanData.references,
        attachments: payload.kebijakanData.attachments,
        revisionHistory: payload.revisionHistory ?? payload.kebijakanData.revisionHistory,
      },
      comment: payload.editComment || `Pembaruan lengkap dokumen Kebijakan oleh ${roleLabel}.`,
    });
    if (res.ok) {
      setApproverEditDocId(null);
      setApproverDraft(null);
    }
    return res;
  };

  const handleSaveFormBasedQrSpo = async (
    doc: HospitalDocument,
    payload: SpoBuilderEditPayload
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await qrUpdateDocument(doc.id, {
      title: payload.title,
      description: payload.description,
      docNumber: payload.docNumber || doc.docNumber,
      revisionNumber: payload.revisionNumber || doc.spoData?.revisionNumber || '00',
      revisionHistory: payload.revisionHistory ?? payload.spoData.revisionHistory,
      spoPatch: {
        title: payload.spoData.title,
        level: payload.spoData.level,
        spoCategory: payload.spoData.spoCategory,
        issueDate: payload.spoData.issueDate,
        effectiveDate: payload.spoData.effectiveDate,
        preparedBy: payload.spoData.preparedBy,
        approvedBy: payload.spoData.approvedBy,
        establishedBy: payload.spoData.establishedBy,
        definition: payload.spoData.definition,
        purpose: payload.spoData.purpose,
        policy: payload.spoData.policy,
        procedure: payload.spoData.procedure,
        relatedUnits: payload.spoData.relatedUnits,
        references: payload.spoData.references,
        relatedDocuments: payload.spoData.relatedDocuments,
      },
      comment:
        payload.editComment ||
        `Pembaruan penuh SPO & nomor resmi (${payload.docNumber || doc.docNumber}) oleh Admin QR.`,
    });
    if (res.ok) {
      setQrMetaDocId(null);
      setQrMetaDraft(null);
    }
    return res;
  };

  const handleSaveFormBasedQrKebijakan = async (
    doc: HospitalDocument,
    payload: KebijakanBuilderEditPayload
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await qrUpdateDocument(doc.id, {
      title: payload.title,
      description: payload.description,
      docNumber: payload.docNumber || doc.docNumber,
      revisionNumber: payload.revisionNumber || doc.kebijakanData?.revisionNumber || '00',
      revisionHistory: payload.revisionHistory ?? payload.kebijakanData.revisionHistory,
      kebijakanPatch: {
        ...payload.kebijakanData,
        docNumber: payload.docNumber || doc.docNumber,
        revisionNumber: payload.revisionNumber || doc.kebijakanData?.revisionNumber || '00',
        revisionHistory: payload.revisionHistory ?? payload.kebijakanData.revisionHistory,
      },
      comment:
        payload.editComment ||
        `Pembaruan penuh Kebijakan & nomor resmi (${payload.docNumber || doc.docNumber}) oleh Admin QR.`,
    });
    if (res.ok) {
      setQrMetaDocId(null);
      setQrMetaDraft(null);
    }
    return res;
  };

  const handleSignedFilePick = (
    docId: string,
    kind: 'pdf' | 'word',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (kind === 'pdf' && !lower.endsWith('.pdf')) {
      addToast({ type: 'warning', title: 'Format Salah', description: 'Scan bertanda tangan wajib berformat .pdf.' });
      return;
    }
    if (kind === 'word' && !lower.endsWith('.docx') && !lower.endsWith('.doc')) {
      addToast({ type: 'warning', title: 'Format Salah', description: 'Berkas Word final wajib berformat .docx atau .doc.' });
      return;
    }
    if (kind === 'pdf' && file.size > 12_000_000) {
      addToast({
        type: 'warning',
        title: 'Ukuran File PDF Terlalu Besar',
        description: 'Maksimal ukuran file scan PDF TTD manual adalah 12 MB agar dapat disimpan dan diverifikasi.',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : undefined;
      const rawPdf = result ? (result.includes(',') ? result.split(',')[1] : result) : undefined;
      setSignedUploadByDoc((prev) => {
        const cur = prev[docId] ?? { signedPdfFileName: '', finalWordFileName: '' };
        if (kind === 'pdf') {
          return {
            ...prev,
            [docId]: {
              ...cur,
              signedPdfFileName: file.name,
              signedPdfBase64: rawPdf,
            },
          };
        }
        return {
          ...prev,
          [docId]: {
            ...cur,
            finalWordFileName: file.name,
            finalWordBase64: result,
          },
        };
      });
    };
    reader.readAsDataURL(file);
  };

  const handleDraftReuploadPick = (
    docId: string,
    kind: 'pdf' | 'word',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : undefined;
      setDraftReuploadByDoc((prev) => ({
        ...prev,
        [docId]: {
          ...prev[docId],
          ...(kind === 'pdf'
            ? { pdfFileName: file.name, pdfFileBase64: result ? result.split(',')[1] : undefined }
            : { wordFileName: file.name, wordFileBase64: result }),
        },
      }));
    };
    if (file.size <= 2_500_000) {
      reader.readAsDataURL(file);
    } else {
      setDraftReuploadByDoc((prev) => ({
        ...prev,
        [docId]: {
          ...prev[docId],
          ...(kind === 'pdf' ? { pdfFileName: file.name } : { wordFileName: file.name }),
        },
      }));
    }
  };

  const renderDualFileBar = (doc: HospitalDocument, options?: { hideDownloads?: boolean }) => {
    const docPolicy = getDocumentWorkflowPolicy(doc.category);
    const hideDownloads = Boolean(options?.hideDownloads);
    const displayWordName =
      doc.finalWordFileName || doc.wordFileName
        ? buildTitleSyncedFileName(doc.title, doc.finalWordFileName || doc.wordFileName, '.docx')
        : '-';
    const displayPdfName =
      doc.signedPdfFileName || doc.pdfFileName
        ? buildTitleSyncedFileName(doc.title, doc.signedPdfFileName || doc.pdfFileName, '.pdf')
        : '-';
    const allowDownload = canDownloadDocument(currentUser, doc);
    return (
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            recordDocumentAccess(doc.id, 'preview');
            openLivePreview(doc);
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-3 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
        >
          <FileSearch className="w-3.5 h-3.5" />
          <span>Pratinjau PDF</span>
        </button>
        {!hideDownloads && allowDownload && (
          <>
            <button
              type="button"
              onClick={() => handleDownloadWord(doc)}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Word</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadPdf(doc)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/10 px-3 py-1.5 text-xs font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
          </>
        )}
        {!hideDownloads && !allowDownload && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
            <Lock className="w-3 h-3 shrink-0" />
            <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
          </span>
        )}
        <span className="text-[11px] font-mono text-slate-500">
          Word: {displayWordName} · PDF: {displayPdfName}
        </span>
      </div>
    );
  };

  const renderReviewComments = (doc: HospitalDocument) => {
    if (!doc.reviewComments || doc.reviewComments.length === 0) return null;
    return (
      <div className="rounded-2xl border border-[#0065A4]/15 bg-[#0065A4]/[0.03] p-3 space-y-2">
        <p className="text-[11px] font-bold text-[#004E82] flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Riwayat Catatan Review &amp; Revisi ({doc.reviewComments.length})</span>
        </p>
        <div className="space-y-1.5 max-h-40 overflow-y-auto">
          {doc.reviewComments.map((c) => (
            <div key={c.id} className="rounded-xl border border-white/90 bg-white/85 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-slate-900">
                  {c.authorName}{' '}
                  <span className="font-normal text-slate-500">({c.authorRole})</span>
                </span>
                <span className="font-mono text-slate-500">{formatWibDateTime(c.timestamp)}</span>
              </div>
              <p className="text-slate-700 mt-0.5 leading-relaxed">{c.comment}</p>
              {c.editedFields && c.editedFields.length > 0 && (
                <p className="text-[10px] text-[#0065A4] font-semibold mt-0.5">
                  Bagian diperbarui: {c.editedFields.join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const totalQueueCount =
    queues.draft.length +
    queues.kadepReview.length +
    queues.kadivReview.length +
    queues.qrReview.length +
    queues.readyToPrint.length +
    queues.pendingVerification.length;

  const stageCards: Array<{
    key: StageFilterKey;
    step: string;
    label: string;
    count: number;
    tone: string;
  }> = [
    {
      key: 'draft',
      step: 'Tahap 1',
      label: 'Draft / Revisi KANIT',
      count: queues.draft.length,
      tone: 'text-amber-700 bg-amber-50/80 border-amber-200/80',
    },
    {
      key: 'kadep_review',
      step: 'Tahap 2A',
      label: 'Persetujuan KADEP',
      count: queues.kadepReview.length,
      tone: 'text-[#004E82] bg-[#0065A4]/8 border-[#0065A4]/20',
    },
    {
      key: 'kadiv_review',
      step: 'Tahap 2B',
      label: 'Persetujuan KADIV',
      count: queues.kadivReview.length,
      tone: 'text-cyan-800 bg-cyan-50/85 border-cyan-200/80',
    },
    {
      key: 'qr_review',
      step: 'Tahap 3',
      label: 'Review Departemen QR',
      count: queues.qrReview.length,
      tone: 'text-indigo-700 bg-indigo-50/80 border-indigo-200/80',
    },
    {
      key: 'ready_to_print',
      step: 'Tahap 4',
      label: 'Disetujui QR – Siap Dicetak',
      count: queues.readyToPrint.length,
      tone: 'text-sky-800 bg-sky-50/80 border-sky-200/80',
    },
    {
      key: 'pending_verification',
      step: 'Tahap 5–6',
      label: 'Verifikasi TTD & Rilis',
      count: queues.pendingVerification.length,
      tone: 'text-[#007E2E] bg-[#00A63E]/10 border-[#00A63E]/25',
    },
  ];

  const showRegulationEmptyState =
    selectedStage === 'ALL' && totalQueueCount === 0 && queues.released.length === 0;
  const showDraftSection =
    !showRegulationEmptyState &&
    (selectedStage === 'draft' || (selectedStage === 'ALL' && queues.draft.length > 0));
  const showKadepSection =
    !showRegulationEmptyState && (selectedStage === 'ALL' || selectedStage === 'kadep_review');
  const showKadivSection =
    !showRegulationEmptyState && (selectedStage === 'ALL' || selectedStage === 'kadiv_review');
  const showQrSection =
    !showRegulationEmptyState && (selectedStage === 'ALL' || selectedStage === 'qr_review');
  const showReadySection =
    !showRegulationEmptyState && (selectedStage === 'ALL' || selectedStage === 'ready_to_print');
  const showVerifySection =
    !showRegulationEmptyState &&
    (selectedStage === 'ALL' || selectedStage === 'pending_verification');

  const selectedRegulationLabel = getRegulationFolderLabel(selectedRegulation);

  return (
    <div className="space-y-6">
      {/* Bar Khusus PERMINTAAN NOMOR SK (Pedoman, Panduan, SK Tim) */}
      {(isAdminQr || numberingRequests.length > 0) && (
        <SkNumberingRequestsBar
          onContinueInput={() => setDocSubTab('input')}
        />
      )}

      {/* Top-level 7 Regulation Folders Selector (Proses Persetujuan Strictly Per Regulation) */}
      <div className="glass-panel p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Proses Persetujuan per Jenis Regulasi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih kategori regulasi untuk memantau tahapan persetujuan berjenjang (KANIT → KADEP → KADIV → QR → Rilis) tanpa bercampur antar regulasi.
            </p>
          </div>
          <span className="rounded-full border border-[#0065A4]/20 bg-[#0065A4]/8 px-3 py-1 text-xs font-semibold text-[#004E82]">
            Aktif: {selectedRegulationLabel} ({totalQueueCount} dalam proses)
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {REGULATION_FOLDER_ORDER.map((cat) => {
            const count = workflowCountByRegulation[cat];
            const isSelected = selectedRegulation === cat;
            const style = QR_FOLDER_STYLE[cat];
            const FolderIcon = isSelected ? FolderOpen : Folder;
            const CatIcon = style.icon;
            const label = getRegulationFolderLabel(cat);

            return (
              <button
                key={cat}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedRegulation(cat);
                  setSelectedStage('ALL');
                  setExpandedWorkflowDocId(null);
                }}
                className={`rounded-2xl border p-3 text-left transition-all duration-200 flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-transparent bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white shadow-md shadow-[#0065A4]/25 -translate-y-0.5'
                    : count > 0
                    ? 'border-[#0065A4]/25 bg-white/90 text-slate-900 hover:border-[#0065A4] hover:shadow-sm'
                    : 'border-slate-200/80 bg-white/60 text-slate-600 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span
                    className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : `bg-gradient-to-br ${style.gradient} text-white shadow-xs`
                    }`}
                  >
                    <CatIcon className="w-4 h-4" />
                  </span>
                  <span
                    className={`font-mono text-xs font-extrabold tabular-nums px-2 py-0.5 rounded-full ${
                      isSelected
                        ? 'bg-white/25 text-white'
                        : count > 0
                        ? 'bg-[#0065A4]/12 text-[#004E82] border border-[#0065A4]/20'
                        : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                </div>
                <div className="flex items-center gap-1 min-w-0">
                  <FolderIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-white/90' : 'text-[#0065A4]'
                    }`}
                  />
                  <span className="text-xs font-bold leading-snug truncate">{label}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Clickable 6-Stage Workflow Filter Tabs (Scoped to Selected Regulation) */}
      <div className="glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-600">
            6 Tahapan Persetujuan · <strong className="text-[#004E82]">{selectedRegulationLabel}</strong> — klik tahap untuk memfokuskan daftar:
          </p>
          <button
            type="button"
            onClick={() => setSelectedStage('ALL')}
            className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-all ${
              selectedStage === 'ALL'
                ? 'bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]'
            }`}
          >
            Semua Tahap ({totalQueueCount})
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
          {stageCards.map((item) => {
            const isActive = selectedStage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => setSelectedStage(isActive ? 'ALL' : item.key)}
                className={`rounded-2xl border p-3 transition-all cursor-pointer text-center hover:-translate-y-0.5 ${
                  isActive
                    ? 'bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white border-transparent shadow-[0_8px_22px_rgba(0,101,164,0.28)] ring-2 ring-[#0065A4]/30'
                    : `${item.tone} hover:shadow-md`
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-wider opacity-85">{item.step}</p>
                <p className="font-mono text-xl font-extrabold tabular-nums mt-0.5">{item.count}</p>
                <p className="text-[11px] font-semibold leading-tight mt-0.5">{item.label}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Clear Empty State when Selected Regulation has no documents in approval workflow */}
      {showRegulationEmptyState && (
        <div className="glass-panel px-6 py-12 text-center space-y-2.5">
          <FolderOpen className="w-9 h-9 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">
            Belum Ada Dokumen {selectedRegulationLabel} di Proses Persetujuan
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Saat ini belum ada dokumen kategori <strong>{selectedRegulationLabel}</strong> pada proses persetujuan.
            Pilih kategori regulasi lain di atas atau ajukan dokumen baru melalui tab Input Dokumen.
          </p>
        </div>
      )}

      {/* TAHAP 1: DRAFT UNIT & PERLU REVISI / REVISI QR */}
      {showDraftSection && (
        <section className="glass-panel overflow-hidden">
          <div className="px-5 py-4 border-b border-amber-200/70 bg-amber-50/50 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Tahap 1 · Draft Unit &amp; Dokumen Dikembalikan untuk Revisi (KANIT)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Perbaiki berkas Word &amp; PDF sesuai catatan Approver atau QR, lalu ajukan kembali
                ke KADEPT / KADIV.
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-amber-800">{queues.draft.length} dokumen</span>
          </div>

          {queues.draft.length === 0 ? (
            <p className="px-5 py-7 text-center text-sm text-slate-500">
              Tidak ada dokumen pada tahap Draft / Revisi KANIT saat ini.
            </p>
          ) : (
            <div>
              <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <div className="col-span-2">Status</div>
                <div className="col-span-4">Judul Dokumen</div>
                <div className="col-span-2">Kode Dokumen</div>
                <div className="col-span-1">Jenis</div>
                <div className="col-span-1">Unit</div>
                <div className="col-span-2 text-right">Aksi</div>
              </div>
              <div className="divide-y divide-slate-100">
                {queues.draft.map((doc) => {
                  const canSubmitThisDraft = canEditDocumentContent(currentUser, doc);
                  const reup = draftReuploadByDoc[doc.id];
                  const isRowOpen = expandedWorkflowDocId === doc.id;
                  const draftCheck = validateDocumentForReview({
                    ...doc,
                    wordFileName: reup?.wordFileName || doc.wordFileName,
                    pdfFileName: reup?.pdfFileName || doc.pdfFileName,
                  });
                  const submitErrorState = draftSubmitErrorByDoc[doc.id];
                  const isEditingThisDraft = editingDraftDocId === doc.id && draftEditForm !== null;
                  const stage1Badge =
                    doc.workflowSubStatus === 'revisi_qr'
                      ? 'Revisi QR'
                      : doc.workflowSubStatus === 'revisi_kadiv'
                      ? 'Revisi KADIV'
                      : doc.workflowSubStatus === 'revisi_kadep' ||
                        doc.workflowSubStatus === 'perlu_revisi'
                      ? 'Revisi KADEP'
                      : 'Draft Unit';
                  return (
                    <div key={doc.id} className="bg-white/60">
                      <div
                        role="button"
                        tabIndex={0}
                        aria-expanded={isRowOpen}
                        onClick={() => toggleWorkflowRow(doc.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleWorkflowRow(doc.id);
                          }
                        }}
                        className={`px-4 py-3 cursor-pointer transition-colors hover:bg-amber-50/45 ${
                          isRowOpen ? 'bg-amber-50/40' : ''
                        }`}
                      >
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-center text-xs">
                          <div className="lg:col-span-2 flex flex-wrap items-center justify-between lg:justify-start gap-1.5">
                            <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 whitespace-nowrap">
                              {stage1Badge}
                            </span>
                            {!draftCheck.ok && (
                              <span
                                title={`${draftCheck.missingFields.length} field wajib belum diisi`}
                                className="rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 whitespace-nowrap"
                              >
                                Belum Lengkap ({draftCheck.missingFields.length})
                              </span>
                            )}
                            <span className="lg:hidden text-slate-400">
                              {isRowOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </span>
                          </div>
                          <div className="lg:col-span-4 min-w-0">
                            <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                            <p className="text-[11px] text-slate-500 lg:hidden font-mono mt-0.5 truncate">
                              {doc.docNumber} · {getRegulationFolderLabel(doc.category)} · Unit {doc.unit}
                            </p>
                          </div>
                          <div className="hidden lg:block lg:col-span-2 font-mono font-semibold text-[#0065A4] truncate">
                            {doc.docNumber}
                          </div>
                          <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium truncate">
                            {getRegulationFolderLabel(doc.category)}
                          </div>
                          <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium whitespace-nowrap">
                            {doc.unit}
                          </div>
                          <div className="lg:col-span-2 flex items-center justify-end">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWorkflowRow(doc.id);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 transition-all whitespace-nowrap"
                            >
                              <span>{isRowOpen ? 'Tutup Detail' : 'Tindak Lanjut'}</span>
                              {isRowOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>
                      </div>

                      {isRowOpen && (
                        <div className="px-5 pb-5 pt-3 border-t border-amber-200/70 bg-white/90 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span className="font-mono font-bold text-slate-800">{doc.docNumber}</span>
                                <span>·</span>
                                <span>
                                  {getDocumentCategoryLabel(doc.category)}
                                  {doc.documentSubcategory ? ` (${doc.documentSubcategory})` : ''}
                                </span>
                                <span>·</span>
                                <span>Unit {doc.unit}</span>
                                <span>·</span>
                                <span className="font-mono">{doc.version}</span>
                              </div>
                              <h3 className="mt-1 text-base font-bold text-slate-900">{doc.title}</h3>
                            </div>
                            <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">
                              {doc.workflowSubStatus === 'revisi_qr'
                                ? 'Revisi QR'
                                : doc.workflowSubStatus === 'revisi_kadiv'
                                ? 'PERLU REVISI – KADIV'
                                : doc.workflowSubStatus === 'revisi_kadep' ||
                                  doc.workflowSubStatus === 'perlu_revisi'
                                ? 'PERLU REVISI – KADEP'
                                : 'Draft Unit'}
                            </span>
                          </div>

                          {/* Mandatory Validation Block Alert for Incomplete Drafts */}
                          {(!draftCheck.ok || submitErrorState) && (
                            <div
                              role="alert"
                              className="rounded-2xl border border-rose-300 bg-rose-50/95 p-3.5 text-xs text-rose-800 space-y-2"
                            >
                              <div className="flex items-start gap-2">
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                <div className="space-y-1 flex-1">
                                  <p className="font-bold text-rose-900">
                                    {submitErrorState?.message || INCOMPLETE_REVIEW_ERROR_MESSAGE}
                                  </p>
                                  <p className="text-[11px] text-rose-700">
                                    Status dokumen tetap <strong>Draft</strong> dan tidak dapat diteruskan ke
                                    reviewer sebelum field wajib berikut dilengkapi:
                                  </p>
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {(submitErrorState?.missingFields.length
                                      ? submitErrorState.missingFields
                                      : draftCheck.missingFields
                                    ).map((field) => (
                                      <span
                                        key={field.key}
                                        className="rounded-lg border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-700"
                                      >
                                        • {field.label}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Revision Feedback Card from Kadep, Kadiv, or QR */}
                          {doc.reviewFeedback && (
                            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-amber-900">
                                <span className="inline-flex items-center gap-1.5">
                                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                                  <span>
                                    Catatan Koreksi (
                                    {doc.reviewFeedback.returnedBy === 'qr'
                                      ? 'Departemen QR'
                                      : doc.reviewFeedback.returnedBy === 'kadiv'
                                      ? 'Kepala Divisi (KADIV)'
                                      : 'Kepala Departemen (KADEP)'}
                                    )
                                  </span>
                                </span>
                                <span className="font-mono text-[11px] font-normal text-amber-800">
                                  {formatWibDateTime(doc.reviewFeedback.date)} · Versi {doc.reviewFeedback.targetVersion}
                                </span>
                              </div>
                              <p className="text-slate-800 leading-relaxed">{doc.reviewFeedback.note}</p>
                              <p className="text-[11px] text-amber-800">
                                Reviewer: <strong>{doc.reviewFeedback.reviewerName}</strong> ({doc.reviewFeedback.reviewerRole})
                              </p>
                            </div>
                          )}

                          {renderDualFileBar(doc)}

                          {/* Inline Draft Completion Editor — Full Builder Form for SPO & Kebijakan (zero re-upload) */}
                          {canSubmitThisDraft && isEditingThisDraft && doc.spoData && (
                            <SpoBuilderForm
                              mode="edit"
                              initialDocument={doc}
                              editContextLabel={`Perbarui Draft SPO · Unit ${doc.unit} (Auto-Sinkron Word & PDF)`}
                              primarySaveLabel="Simpan Draft"
                              secondarySaveLabel="Simpan & Ajukan Review"
                              validateOnSave={false}
                              onSaveEdit={(payload) => handleSaveFormBasedDraftSpo(doc, payload, false)}
                              onSecondarySaveEdit={(payload) =>
                                handleSaveFormBasedDraftSpo(doc, payload, true)
                              }
                              onCancelEdit={() => {
                                setEditingDraftDocId(null);
                                setDraftEditForm(null);
                              }}
                            />
                          )}

                          {canSubmitThisDraft && isEditingThisDraft && !doc.spoData && doc.kebijakanData && (
                            <KebijakanBuilderForm
                              mode="edit"
                              initialDocument={doc}
                              editContextLabel={`Perbarui Draft Kebijakan · Unit ${doc.unit} (Auto-Sinkron Word & PDF)`}
                              primarySaveLabel="Simpan Draft"
                              secondarySaveLabel="Simpan & Ajukan Review"
                              validateOnSave={false}
                              onSaveEdit={(payload) =>
                                handleSaveFormBasedDraftKebijakan(doc, payload, false)
                              }
                              onSecondarySaveEdit={(payload) =>
                                handleSaveFormBasedDraftKebijakan(doc, payload, true)
                              }
                              onCancelEdit={() => {
                                setEditingDraftDocId(null);
                                setDraftEditForm(null);
                              }}
                            />
                          )}

                          {canSubmitThisDraft &&
                            isEditingThisDraft &&
                            !doc.spoData &&
                            !doc.kebijakanData &&
                            draftEditForm && (
                            <div className="rounded-2xl border border-[#0065A4]/25 bg-[#F8FBFE] p-4 space-y-3.5">
                              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                                <div>
                                  <h4 className="text-xs font-bold text-[#004E82]">
                                    Lengkapi Field Wajib Draft ({getDocumentCategoryLabel(doc.category)})
                                  </h4>
                                  <p className="text-[11px] text-slate-500">
                                    Isi seluruh bagian bertanda <span className="text-rose-600 font-bold">*</span> agar dokumen dapat diajukan ke proses review.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDraftDocId(null);
                                    setDraftEditForm(null);
                                  }}
                                  className="rounded-full p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    Judul Dokumen <span className="text-rose-600">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    value={draftEditForm.title}
                                    onChange={(e) =>
                                      setDraftEditForm({ ...draftEditForm, title: e.target.value })
                                    }
                                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    PIC Penginput Dokumen <span className="text-rose-600">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    value={draftEditForm.picInputName}
                                    onChange={(e) =>
                                      setDraftEditForm({
                                        ...draftEditForm,
                                        picInputName: e.target.value,
                                      })
                                    }
                                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                  />
                                </div>
                                {(doc.category === 'Program Kerja' ||
                                  doc.category === 'Laporan Evaluasi') && (
                                  <div className="md:col-span-2">
                                    <label className="block text-[11px] font-semibold text-slate-700">
                                      Ketua Program / PIC Penanggung Jawab{' '}
                                      <span className="text-rose-600">*</span>
                                    </label>
                                    <input
                                      type="text"
                                      value={draftEditForm.programPicName}
                                      onChange={(e) =>
                                        setDraftEditForm({
                                          ...draftEditForm,
                                          programPicName: e.target.value,
                                        })
                                      }
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                    />
                                  </div>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={savingDraftEdit}
                                  onClick={() => void handleSaveDraftCompletion(doc, false)}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                  {savingDraftEdit ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Save className="w-3.5 h-3.5" />
                                  )}
                                  <span>Simpan Draft</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={savingDraftEdit}
                                  onClick={() => void handleSaveDraftCompletion(doc, true)}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                                >
                                  {savingDraftEdit ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Send className="w-3.5 h-3.5" />
                                  )}
                                  <span>Simpan &amp; Ajukan Review</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {canSubmitThisDraft && (
                            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
                              {doc.spoData || doc.kebijakanData ? (
                                <span className="text-[11px] font-medium text-[#004E82] bg-[#F0F6FC] border border-[#0065A4]/20 rounded-full px-3 py-1">
                                  Word &amp; PDF otomatis sinkron dari form {doc.category} (tanpa perlu unggah ulang)
                                </span>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:border-[#0065A4] cursor-pointer">
                                    <FileUp className="w-3.5 h-3.5 text-[#0065A4]" />
                                    <span>{reup?.wordFileName ? `Word: ${reup.wordFileName}` : 'Ganti Word (.docx)'}</span>
                                    <input
                                      type="file"
                                      accept=".docx,.doc"
                                      onChange={(e) => handleDraftReuploadPick(doc.id, 'word', e)}
                                      className="sr-only"
                                    />
                                  </label>
                                  <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:border-[#00A63E] cursor-pointer">
                                    <FileUp className="w-3.5 h-3.5 text-[#00A63E]" />
                                    <span>{reup?.pdfFileName ? `PDF: ${reup.pdfFileName}` : 'Ganti PDF (.pdf)'}</span>
                                    <input
                                      type="file"
                                      accept=".pdf"
                                      onChange={(e) => handleDraftReuploadPick(doc.id, 'pdf', e)}
                                      className="sr-only"
                                    />
                                  </label>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    isEditingThisDraft
                                      ? (setEditingDraftDocId(null), setDraftEditForm(null))
                                      : openDraftCompletionEditor(doc)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#F0F6FC] px-3.5 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>
                                    {isEditingThisDraft
                                      ? 'Tutup Editor Draft'
                                      : !draftCheck.ok
                                      ? 'Lengkapi Field Wajib'
                                      : 'Edit Draft'}
                                  </span>
                                </button>
                                {(doc.workflowSubStatus === 'perlu_revisi' ||
                                  doc.workflowSubStatus === 'revisi_kadep' ||
                                  doc.workflowSubStatus === 'revisi_kadiv' ||
                                  doc.workflowSubStatus === 'revisi_qr') && (
                                  <button
                                    type="button"
                                    onClick={() => setDocSubTab('revisions')}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Buka Tab Perlu Revisi</span>
                                  </button>
                                )}
                                {(() => {
                                  const nextTarget =
                                    doc.workflowSubStatus === 'revisi_qr'
                                      ? 'qr_review'
                                      : getInitialSubmissionStage(currentUser?.role ?? 'kanit');
                                  const btnLabel =
                                    nextTarget === 'qr_review'
                                      ? 'Ajukan Langsung ke Review QR'
                                      : nextTarget === 'kadiv_review'
                                      ? 'Ajukan Langsung ke KADIV'
                                      : 'Ajukan ke KADEP';
                                  const defaultNote =
                                    nextTarget === 'qr_review'
                                      ? 'Berkas telah diperbarui dan diajukan langsung ke Review Departemen QR.'
                                      : nextTarget === 'kadiv_review'
                                      ? 'Berkas telah diperbarui dan diajukan langsung ke Persetujuan KADIV.'
                                      : 'Berkas telah diperbarui dan diajukan ke Persetujuan KADEP.';
                                  return (
                                    <button
                                      type="button"
                                      disabled={submittingDraftId === doc.id}
                                      onClick={() => void handleSubmitDraftForReview(doc, defaultNote)}
                                      className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                                    >
                                      {submittingDraftId === doc.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Send className="w-3.5 h-3.5" />
                                      )}
                                      <span>{btnLabel}</span>
                                    </button>
                                  );
                                })()}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAHAP 2A: PERSETUJUAN KEPALA DEPARTEMEN (KADEP) */}
      {showKadepSection && (
      <section className="glass-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2 bg-white/60">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Tahap 2A · Menunggu Persetujuan Kepala Departemen (KADEP)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              KADEP meninjau dan mengedit dokumen dari KANIT, menyetujui untuk diteruskan ke{' '}
              <strong>KADIV</strong>, atau mengembalikan 1 tingkat ke <strong>KANIT</strong> dengan catatan wajib.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#0065A4] tabular-nums">
            {queues.kadepReview.length} dokumen
          </span>
        </div>

        {queues.kadepReview.length === 0 ? (
          <p className="px-5 py-7 text-center text-sm text-slate-500">
            Tidak ada dokumen {selectedRegulationLabel} yang menunggu persetujuan KADEP saat ini.
          </p>
        ) : (
          <div>
            <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <div className="col-span-2">Status</div>
              <div className="col-span-4">Judul Dokumen</div>
              <div className="col-span-2">Kode Dokumen</div>
              <div className="col-span-1">Jenis</div>
              <div className="col-span-1">Unit</div>
              <div className="col-span-2 text-right">Aksi</div>
            </div>
            <div className="divide-y divide-slate-100">
              {queues.kadepReview.map((doc) => {
                const canApproveThis = currentUser ? canApproveKadep(currentUser, doc.unit) : false;
                const isEditingThis = approverEditDocId === doc.id && approverDraft !== null;
                const isRowOpen = expandedWorkflowDocId === doc.id;
                const isReturnedFromKadiv = doc.workflowSubStatus === 'revisi_kadiv';
                return (
                  <div key={doc.id} className="bg-white/60">
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isRowOpen}
                      onClick={() => toggleWorkflowRow(doc.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleWorkflowRow(doc.id);
                        }
                      }}
                      className={`px-4 py-3 cursor-pointer transition-colors hover:bg-[#0065A4]/[0.04] ${
                        isRowOpen ? 'bg-[#0065A4]/[0.04]' : ''
                      }`}
                    >
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-center text-xs">
                        <div className="lg:col-span-2 flex items-center justify-between lg:justify-start gap-2">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                              isReturnedFromKadiv
                                ? 'border-amber-300 bg-amber-50 text-amber-800'
                                : 'border-[#0065A4]/25 bg-[#0065A4]/10 text-[#004E82]'
                            }`}
                          >
                            {isReturnedFromKadiv ? 'Revisi dari KADIV' : 'Menunggu KADEP'}
                          </span>
                          <span className="lg:hidden text-slate-400">
                            {isRowOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </span>
                        </div>
                        <div className="lg:col-span-4 min-w-0">
                          <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                          <p className="text-[11px] text-slate-500 lg:hidden font-mono mt-0.5 truncate">
                            {doc.docNumber} · {getRegulationFolderLabel(doc.category)} · Unit {doc.unit}
                          </p>
                        </div>
                        <div className="hidden lg:block lg:col-span-2 font-mono font-semibold text-[#0065A4] truncate">
                          {doc.docNumber}
                        </div>
                        <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium truncate">
                          {getRegulationFolderLabel(doc.category)}
                        </div>
                        <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium whitespace-nowrap">
                          {doc.unit}
                        </div>
                        <div className="lg:col-span-2 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleWorkflowRow(doc.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 transition-all whitespace-nowrap"
                          >
                            <span>{isRowOpen ? 'Tutup Detail' : canApproveThis ? 'Review KADEP' : 'Lihat Detail'}</span>
                            {isRowOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {isRowOpen && (
                      <div className="px-5 pb-5 pt-3 border-t border-[#0065A4]/15 bg-white/90 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono font-bold text-slate-800">{doc.docNumber}</span>
                              <span>·</span>
                              <span>{doc.category}</span>
                              <span>·</span>
                              <span>Unit {doc.unit}</span>
                              <span>·</span>
                              <span className="font-mono">{doc.version}</span>
                            </div>
                            <h3 className="mt-1 text-base font-bold text-slate-900">{doc.title}</h3>
                            <p className="mt-1 text-xs text-slate-600">{doc.description}</p>
                            <p className="mt-1 text-xs text-slate-500">
                              Disusun oleh: <strong className="text-slate-700">{doc.createdBy}</strong> ·
                              Approver Unit: <strong className="text-slate-700">{doc.assignedApproverUnit}</strong>
                            </p>
                          </div>
                          {canApproveThis && !isEditingThis && (
                            <button
                              type="button"
                              onClick={() => openApproverEditor(doc)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors shrink-0"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Review &amp; Edit Konten</span>
                            </button>
                          )}
                        </div>

                        {isReturnedFromKadiv && doc.reviewFeedback && (
                          <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3 text-xs space-y-1">
                            <p className="font-bold text-amber-900 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                              <span>Dikembalikan 1 Tingkat oleh KADIV ({doc.reviewFeedback.reviewerName})</span>
                            </p>
                            <p className="text-slate-800">{doc.reviewFeedback.note}</p>
                          </div>
                        )}

                        {renderDualFileBar(doc)}
                        {renderReviewComments(doc)}

                        {canApproveThis && isEditingThis && doc.spoData && (
                          <SpoBuilderForm
                            mode="edit"
                            initialDocument={doc}
                            editContextLabel={`Koreksi Konten SPO oleh KADEP · Unit ${doc.unit} (Auto-Sinkron Preview, Word & PDF)`}
                            primarySaveLabel="Simpan Revisi KADEP (Auto-Sinkron Word & PDF)"
                            validateOnSave={true}
                            onSaveEdit={(payload) =>
                              handleSaveFormBasedApproverSpo(doc, payload, 'KADEP')
                            }
                            onCancelEdit={() => {
                              setApproverEditDocId(null);
                              setApproverDraft(null);
                            }}
                          />
                        )}

                        {canApproveThis && isEditingThis && !doc.spoData && doc.kebijakanData && (
                          <KebijakanBuilderForm
                            mode="edit"
                            initialDocument={doc}
                            editContextLabel={`Koreksi Konten Kebijakan oleh KADEP · Unit ${doc.unit} (Auto-Sinkron Preview, Word & PDF)`}
                            primarySaveLabel="Simpan Revisi KADEP (Auto-Sinkron Word & PDF)"
                            validateOnSave={true}
                            onSaveEdit={(payload) =>
                              handleSaveFormBasedApproverKebijakan(doc, payload, 'KADEP')
                            }
                            onCancelEdit={() => {
                              setApproverEditDocId(null);
                              setApproverDraft(null);
                            }}
                          />
                        )}

                        {canApproveThis &&
                          isEditingThis &&
                          !doc.spoData &&
                          !doc.kebijakanData &&
                          approverDraft && (
                          <form
                            onSubmit={(e) => void handleSaveApproverEdit(doc, e)}
                            className="rounded-2xl border border-[#0065A4]/25 bg-[#0065A4]/[0.04] p-4 space-y-3"
                          >
                            <p className="text-xs font-bold text-[#004E82]">
                              Edit Konten &amp; Catatan Review KADEP (Unit {doc.unit})
                            </p>
                            <div className="grid grid-cols-1 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">Judul Dokumen</label>
                                <input
                                  type="text"
                                  required
                                  value={approverDraft.title}
                                  onChange={(e) => setApproverDraft({ ...approverDraft, title: e.target.value })}
                                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Ringkasan / Ruang Lingkup
                                </label>
                                <textarea
                                  rows={2}
                                  required
                                  value={approverDraft.description}
                                  onChange={(e) => setApproverDraft({ ...approverDraft, description: e.target.value })}
                                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4] cursor-pointer">
                                <FileUp className="w-3.5 h-3.5 text-[#0065A4]" />
                                <span>{approverDraft.wordFileName || 'Unggah Revisi Word (.docx)'}</span>
                                <input
                                  type="file"
                                  accept=".docx,.doc"
                                  onChange={(e) => handleApproverFilePick('word', e)}
                                  className="sr-only"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#00A63E] cursor-pointer">
                                <FileUp className="w-3.5 h-3.5 text-[#00A63E]" />
                                <span>{approverDraft.pdfFileName || 'Unggah Revisi PDF (.pdf)'}</span>
                                <input
                                  type="file"
                                  accept=".pdf"
                                  onChange={(e) => handleApproverFilePick('pdf', e)}
                                  className="sr-only"
                                />
                              </label>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700">
                                Catatan / Alasan Revisi (Tersimpan Permanen di Riwayat) *
                              </label>
                              <input
                                type="text"
                                required
                                value={approverDraft.comment}
                                onChange={(e) => setApproverDraft({ ...approverDraft, comment: e.target.value })}
                                placeholder="Jelaskan koreksi atau penyesuaian yang dilakukan..."
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                              />
                            </div>

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setApproverEditDocId(null);
                                  setApproverDraft(null);
                                }}
                                className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                              >
                                Batal
                              </button>
                              <button
                                type="submit"
                                disabled={savingApproverEdit}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-50"
                              >
                                {savingApproverEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                <span>Simpan Revisi</span>
                              </button>
                            </div>
                          </form>
                        )}

                        {canApproveThis ? (() => {
                          const currentNote = notesByDoc[doc.id] ?? doc.reviewerDraftNote ?? '';
                          return (
                          <div className="pt-2 space-y-2 border-t border-slate-100">
                            {doc.reviewerDraftSavedAt && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-700 bg-emerald-50/80 border border-emerald-200 rounded-xl px-3 py-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                                <span className="font-semibold">
                                  Draft tersimpan · {formatWibDateTime(doc.reviewerDraftSavedAt)}
                                </span>
                                {doc.reviewerDraftSavedBy && (
                                  <span className="text-emerald-700/80">
                                    ({doc.reviewerDraftSavedBy})
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                              <input
                                type="text"
                                value={currentNote}
                                onChange={(e) =>
                                  setNotesByDoc((prev) => ({ ...prev, [doc.id]: e.target.value }))
                                }
                                placeholder="Catatan persetujuan / komentar revisi wajib bila mengembalikan ke Kanit..."
                                className="flex-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    saveReviewerRevisionDraft(doc.id, currentNote);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] whitespace-nowrap"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  <span>Simpan Draft Revisi</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const comment = currentNote.trim();
                                    if (!comment) {
                                      addToast({
                                        type: 'warning',
                                        title: 'Komentar Revisi Wajib Diisi',
                                        description:
                                          'Tuliskan catatan perbaikan sebelum mengembalikan dokumen ke Kanit.',
                                      });
                                      return;
                                    }
                                    submitKadepDecision(doc.id, false, comment);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Kembalikan ke Kanit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingApprovalConfirm({
                                      doc,
                                      stageKind: 'kadep',
                                      note: currentNote,
                                      currentStageLabel: 'Tahap 2A · Review KADEP',
                                      nextStageLabel: 'Tahap 2B · Persetujuan KADIV',
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-2 text-xs font-semibold text-white hover:bg-[#004E82] shadow-sm whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Setujui Dokumen</span>
                                </button>
                              </div>
                            </div>
                          </div>
                          );
                        })() : (
                          <p className="text-xs text-slate-500 italic">
                            Menunggu persetujuan Kepala Departemen (KADEP) wewenang Unit {doc.unit}.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      )}

      {/* TAHAP 2B: PERSETUJUAN KEPALA DIVISI (KADIV) */}
      {showKadivSection && (
      <section className="glass-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-cyan-200/70 flex flex-wrap items-center justify-between gap-2 bg-cyan-50/40">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Tahap 2B · Menunggu Persetujuan Kepala Divisi (KADIV)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              KADIV meninjau dokumen yang disetujui KADEP (atau diinput langsung oleh KADEP), meneruskan ke{' '}
              <strong>Review Departemen QR</strong>, atau mengembalikan 1 tingkat dengan catatan wajib.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-cyan-800 tabular-nums">
            {queues.kadivReview.length} dokumen
          </span>
        </div>

        {queues.kadivReview.length === 0 ? (
          <p className="px-5 py-7 text-center text-sm text-slate-500">
            Tidak ada dokumen {selectedRegulationLabel} yang menunggu persetujuan KADIV saat ini.
          </p>
        ) : (
          <div>
            <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <div className="col-span-2">Status</div>
              <div className="col-span-4">Judul Dokumen</div>
              <div className="col-span-2">Kode Dokumen</div>
              <div className="col-span-1">Jenis</div>
              <div className="col-span-1">Unit</div>
              <div className="col-span-2 text-right">Aksi</div>
            </div>
            <div className="divide-y divide-slate-100">
              {queues.kadivReview.map((doc) => {
                const canApproveThis = currentUser ? canApproveKadiv(currentUser, doc.unit) : false;
                const isEditingThis = approverEditDocId === doc.id && approverDraft !== null;
                const isRowOpen = expandedWorkflowDocId === doc.id;
                const isReturnedFromQr = doc.workflowSubStatus === 'revisi_qr';
                const returnLabel =
                  doc.submittedByRole === 'kadep' ? 'Kembalikan ke Draft KADEP' : 'Kembalikan ke KADEP';
                return (
                  <div key={doc.id} className="bg-white/60">
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isRowOpen}
                      onClick={() => toggleWorkflowRow(doc.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleWorkflowRow(doc.id);
                        }
                      }}
                      className={`px-4 py-3 cursor-pointer transition-colors hover:bg-cyan-50/50 ${
                        isRowOpen ? 'bg-cyan-50/45' : ''
                      }`}
                    >
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-center text-xs">
                        <div className="lg:col-span-2 flex items-center justify-between lg:justify-start gap-2">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                              isReturnedFromQr
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : 'border-cyan-300 bg-cyan-50 text-cyan-800'
                            }`}
                          >
                            {isReturnedFromQr ? 'Revisi dari QR' : 'Menunggu KADIV'}
                          </span>
                          <span className="lg:hidden text-slate-400">
                            {isRowOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </span>
                        </div>
                        <div className="lg:col-span-4 min-w-0">
                          <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                          <p className="text-[11px] text-slate-500 lg:hidden font-mono mt-0.5 truncate">
                            {doc.docNumber} · {getRegulationFolderLabel(doc.category)} · Unit {doc.unit}
                          </p>
                        </div>
                        <div className="hidden lg:block lg:col-span-2 font-mono font-semibold text-[#0065A4] truncate">
                          {doc.docNumber}
                        </div>
                        <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium truncate">
                          {getRegulationFolderLabel(doc.category)}
                        </div>
                        <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium whitespace-nowrap">
                          {doc.unit}
                        </div>
                        <div className="lg:col-span-2 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleWorkflowRow(doc.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 transition-all whitespace-nowrap"
                          >
                            <span>{isRowOpen ? 'Tutup Detail' : canApproveThis ? 'Review KADIV' : 'Lihat Detail'}</span>
                            {isRowOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {isRowOpen && (
                      <div className="px-5 pb-5 pt-3 border-t border-cyan-200/70 bg-white/95 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono font-bold text-slate-800">{doc.docNumber}</span>
                              <span>·</span>
                              <span>{doc.category}</span>
                              <span>·</span>
                              <span>Unit {doc.unit}</span>
                              <span>·</span>
                              <span className="font-mono">{doc.version}</span>
                            </div>
                            <h3 className="mt-1 text-base font-bold text-slate-900">{doc.title}</h3>
                            <p className="mt-1 text-xs text-slate-600">{doc.description}</p>
                            <p className="mt-1 text-xs text-emerald-700 font-medium">
                              {doc.kadepApprovedBy
                                ? `Disetujui KADEP: ${doc.kadepApprovedBy} (${formatWibDateTime(doc.kadepApprovedAt)})`
                                : `Diinput oleh ${doc.createdBy} · Menunggu Persetujuan KADIV`}
                            </p>
                          </div>
                          {canApproveThis && !isEditingThis && (
                            <button
                              type="button"
                              onClick={() => openApproverEditor(doc)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors shrink-0"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Review &amp; Edit Konten</span>
                            </button>
                          )}
                        </div>

                        {isReturnedFromQr && doc.reviewFeedback && (
                          <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-3 text-xs space-y-1">
                            <p className="font-bold text-rose-900 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                              <span>Dikembalikan 1 Tingkat oleh Departemen QR ({doc.reviewFeedback.reviewerName})</span>
                            </p>
                            <p className="text-slate-800">{doc.reviewFeedback.note}</p>
                          </div>
                        )}

                        {renderDualFileBar(doc)}
                        {renderReviewComments(doc)}

                        {canApproveThis && isEditingThis && doc.spoData && (
                          <SpoBuilderForm
                            mode="edit"
                            initialDocument={doc}
                            editContextLabel={`Koreksi Konten SPO oleh KADIV · Unit ${doc.unit} (Auto-Sinkron Preview, Word & PDF)`}
                            primarySaveLabel="Simpan Revisi KADIV (Auto-Sinkron Word & PDF)"
                            validateOnSave={true}
                            onSaveEdit={(payload) =>
                              handleSaveFormBasedApproverSpo(doc, payload, 'KADIV')
                            }
                            onCancelEdit={() => {
                              setApproverEditDocId(null);
                              setApproverDraft(null);
                            }}
                          />
                        )}

                        {canApproveThis && isEditingThis && !doc.spoData && doc.kebijakanData && (
                          <KebijakanBuilderForm
                            mode="edit"
                            initialDocument={doc}
                            editContextLabel={`Koreksi Konten Kebijakan oleh KADIV · Unit ${doc.unit} (Auto-Sinkron Preview, Word & PDF)`}
                            primarySaveLabel="Simpan Revisi KADIV (Auto-Sinkron Word & PDF)"
                            validateOnSave={true}
                            onSaveEdit={(payload) =>
                              handleSaveFormBasedApproverKebijakan(doc, payload, 'KADIV')
                            }
                            onCancelEdit={() => {
                              setApproverEditDocId(null);
                              setApproverDraft(null);
                            }}
                          />
                        )}

                        {canApproveThis &&
                          isEditingThis &&
                          !doc.spoData &&
                          !doc.kebijakanData &&
                          approverDraft && (
                          <form
                            onSubmit={(e) => void handleSaveApproverEdit(doc, e)}
                            className="rounded-2xl border border-[#0065A4]/25 bg-[#0065A4]/[0.04] p-4 space-y-3"
                          >
                            <p className="text-xs font-bold text-[#004E82]">
                              Edit Konten &amp; Catatan Review KADIV (Unit {doc.unit})
                            </p>
                            <div className="grid grid-cols-1 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">Judul Dokumen</label>
                                <input
                                  type="text"
                                  required
                                  value={approverDraft.title}
                                  onChange={(e) => setApproverDraft({ ...approverDraft, title: e.target.value })}
                                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Ringkasan / Ruang Lingkup
                                </label>
                                <textarea
                                  rows={2}
                                  required
                                  value={approverDraft.description}
                                  onChange={(e) => setApproverDraft({ ...approverDraft, description: e.target.value })}
                                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4] cursor-pointer">
                                <FileUp className="w-3.5 h-3.5 text-[#0065A4]" />
                                <span>{approverDraft.wordFileName || 'Unggah Revisi Word (.docx)'}</span>
                                <input
                                  type="file"
                                  accept=".docx,.doc"
                                  onChange={(e) => handleApproverFilePick('word', e)}
                                  className="sr-only"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#00A63E] cursor-pointer">
                                <FileUp className="w-3.5 h-3.5 text-[#00A63E]" />
                                <span>{approverDraft.pdfFileName || 'Unggah Revisi PDF (.pdf)'}</span>
                                <input
                                  type="file"
                                  accept=".pdf"
                                  onChange={(e) => handleApproverFilePick('pdf', e)}
                                  className="sr-only"
                                />
                              </label>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700">
                                Catatan / Alasan Revisi (Tersimpan Permanen di Riwayat) *
                              </label>
                              <input
                                type="text"
                                required
                                value={approverDraft.comment}
                                onChange={(e) => setApproverDraft({ ...approverDraft, comment: e.target.value })}
                                placeholder="Jelaskan koreksi atau penyesuaian yang dilakukan..."
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                              />
                            </div>

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setApproverEditDocId(null);
                                  setApproverDraft(null);
                                }}
                                className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                              >
                                Batal
                              </button>
                              <button
                                type="submit"
                                disabled={savingApproverEdit}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-50"
                              >
                                {savingApproverEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                <span>Simpan Revisi</span>
                              </button>
                            </div>
                          </form>
                        )}

                        {canApproveThis ? (() => {
                          const currentNote = notesByDoc[doc.id] ?? doc.reviewerDraftNote ?? '';
                          return (
                          <div className="pt-2 space-y-2 border-t border-slate-100">
                            {doc.reviewerDraftSavedAt && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-700 bg-emerald-50/80 border border-emerald-200 rounded-xl px-3 py-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                                <span className="font-semibold">
                                  Draft tersimpan · {formatWibDateTime(doc.reviewerDraftSavedAt)}
                                </span>
                                {doc.reviewerDraftSavedBy && (
                                  <span className="text-emerald-700/80">
                                    ({doc.reviewerDraftSavedBy})
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                              <input
                                type="text"
                                value={currentNote}
                                onChange={(e) =>
                                  setNotesByDoc((prev) => ({ ...prev, [doc.id]: e.target.value }))
                                }
                                placeholder="Catatan persetujuan / komentar revisi wajib bila mengembalikan dokumen..."
                                className="flex-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    saveReviewerRevisionDraft(doc.id, currentNote);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] whitespace-nowrap"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  <span>Simpan Draft Revisi</span>
                                </button>
                                <button
                                  type="button"
                                  title={returnLabel}
                                  onClick={() => {
                                    const comment = currentNote.trim();
                                    if (!comment) {
                                      addToast({
                                        type: 'warning',
                                        title: 'Komentar Revisi Wajib Diisi',
                                        description:
                                          'Tuliskan catatan perbaikan sebelum mengembalikan dokumen untuk revisi.',
                                      });
                                      return;
                                    }
                                    submitKadivDecision(doc.id, false, comment);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Kembalikan ke Kanit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingApprovalConfirm({
                                      doc,
                                      stageKind: 'kadiv',
                                      note: currentNote,
                                      currentStageLabel: 'Tahap 2B · Review KADIV',
                                      nextStageLabel: 'Tahap 3 · Review Departemen QR',
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-2 text-xs font-semibold text-white hover:bg-[#004E82] shadow-sm whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Setujui Dokumen</span>
                                </button>
                              </div>
                            </div>
                          </div>
                          );
                        })() : (
                          <p className="text-xs text-slate-500 italic">
                            Menunggu persetujuan Kepala Divisi (KADIV) wewenang Unit {doc.unit}.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      )}

      {/* TAHAP 3: REVIEW OLEH DEPARTEMEN QR */}
      {showQrSection && (
      <section className="glass-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2 bg-white/60">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Tahap 3 · Review oleh Departemen Quality &amp; Risk (Admin QR)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Admin QR menetapkan <strong>Nomor Dokumen Resmi, Nomor Revisi, &amp; Tabel Riwayat Perubahan</strong>,
              memeriksa format standar akreditasi, lalu mengembalikan ke KANIT dengan status{' '}
              <strong>&ldquo;Disetujui QR – Siap Dicetak&rdquo;</strong>.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-indigo-700 tabular-nums">
            {queues.qrReview.length} dokumen
          </span>
        </div>

        {/* Compact 1-Row Accordion for Selected Regulation in Stage 3 */}
        {queues.qrReview.length === 0 ? (
          <p className="px-5 py-7 text-center text-sm text-slate-500">
            Tidak ada dokumen {selectedRegulationLabel} yang menunggu review Departemen QR saat ini.
          </p>
        ) : (
          <div>
            <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <div className="col-span-2">Status</div>
              <div className="col-span-4">Judul Dokumen</div>
              <div className="col-span-2">Kode Dokumen</div>
              <div className="col-span-1">Jenis</div>
              <div className="col-span-1">Unit</div>
              <div className="col-span-2 text-right">Aksi</div>
            </div>
            <div className="divide-y divide-slate-100">
              {queues.qrReview.map((doc) => {
                      const needsDocNo = categoryRequiresDocNumber(doc.category);
                      const displayDocNo = formatDisplayDocNumber(doc);
                      const isDraftNo =
                        needsDocNo &&
                        (!doc.docNumber.trim() ||
                          doc.docNumber.startsWith('DRAFT/') ||
                          doc.docNumber.toLowerCase().includes('menunggu'));
                      const isEditingQrMeta = qrMetaDocId === doc.id && qrMetaDraft !== null;
                      const isRowOpen = expandedWorkflowDocId === doc.id;
                      return (
                        <div key={doc.id} className="bg-white/60">
                          <div
                            role="button"
                            tabIndex={0}
                            aria-expanded={isRowOpen}
                            onClick={() => toggleWorkflowRow(doc.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleWorkflowRow(doc.id);
                              }
                            }}
                            className={`px-4 py-3 cursor-pointer transition-colors hover:bg-indigo-50/45 ${
                              isRowOpen ? 'bg-indigo-50/40' : ''
                            }`}
                          >
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-center text-xs">
                              <div className="lg:col-span-2 flex items-center justify-between lg:justify-start gap-2">
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                                    isDraftNo
                                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                                      : 'border-indigo-200 bg-indigo-50 text-indigo-800'
                                  }`}
                                >
                                  {isDraftNo ? 'Menunggu No. QR' : 'Review QR'}
                                </span>
                                <span className="lg:hidden text-slate-400">
                                  {isRowOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </span>
                              </div>
                              <div className="lg:col-span-4 min-w-0">
                                <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                                <p className="text-[11px] text-slate-500 lg:hidden font-mono mt-0.5 truncate">
                                  {displayDocNo ? `${displayDocNo} · ` : ''}
                                  {getRegulationFolderLabel(doc.category)} · Unit {doc.unit}
                                </p>
                              </div>
                              <div className="hidden lg:block lg:col-span-2 font-mono font-semibold text-[#0065A4] truncate">
                                {displayDocNo || '—'}
                              </div>
                              <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium truncate">
                                {getRegulationFolderLabel(doc.category)}
                              </div>
                              <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium whitespace-nowrap">
                                {doc.unit}
                              </div>
                              <div className="lg:col-span-2 flex items-center justify-end">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleWorkflowRow(doc.id);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 transition-all whitespace-nowrap"
                                >
                                  <span>{isRowOpen ? 'Tutup Detail' : isAdminQr ? 'Review QR' : 'Lihat Detail'}</span>
                                  {isRowOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            </div>
                          </div>

                          {isRowOpen && (
                            <div className="px-5 pb-5 pt-3 border-t border-indigo-200/70 bg-white/95 space-y-3">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                    {displayDocNo && (
                                      <>
                                        <span className="font-mono font-bold text-slate-800">{displayDocNo}</span>
                                        {isDraftNo && (
                                          <span className="rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                            Menunggu Nomor Resmi QR
                                          </span>
                                        )}
                                        <span>·</span>
                                      </>
                                    )}
                                    <span>{getDocumentCategoryLabel(doc.category)}</span>
                                    <span>·</span>
                                    <span>Unit {doc.unit}</span>
                                    <span>·</span>
                                    <span className="font-mono">{doc.version}</span>
                                  </div>
                                  <h3 className="mt-1 text-base font-bold text-slate-900">{doc.title}</h3>
                                  <p className="mt-1 text-xs text-slate-600">{doc.description}</p>
                                  <p className="mt-1 text-xs text-emerald-700 font-medium">
                                    {doc.kadivApprovedBy
                                      ? `Disetujui KADIV: ${doc.kadivApprovedBy} (${formatWibDateTime(doc.kadivApprovedAt)})`
                                      : doc.approverWorkflowBy
                                      ? `Disetujui: ${doc.approverWorkflowBy} (${formatWibDateTime(doc.approverWorkflowAt)})`
                                      : `Diinput oleh: ${doc.createdBy}`}
                                  </p>
                                </div>
                              </div>

                              {renderDualFileBar(doc, { hideDownloads: true })}
                              {renderReviewComments(doc)}

                              {/* Inline Official Document Numbering Panel (Admin QR only — omitted for Program Kerja & Laporan Evaluasi) */}
                              {needsDocNo && (() => {
                                const canonicalNum = resolveCanonicalDocNumber(doc);
                                const hasOfficialNum = isOfficialRevisionDocNumber(canonicalNum);
                                const inlineNumVal =
                                  qrInlineDocNumByDoc[doc.id] ?? (hasOfficialNum ? canonicalNum : '');
                                const inlineRevVal =
                                  qrInlineRevNumByDoc[doc.id] ??
                                  doc.spoData?.revisionNumber ??
                                  doc.kebijakanData?.revisionNumber ??
                                  '00';
                                const isPreNumberedSkCategory =
                                  doc.category === 'Pedoman' ||
                                  doc.category === 'Panduan' ||
                                  doc.category === 'SK';
                                const masterRecommendation = recommendNextDocNumberFromMaster({
                                  documents,
                                  numberingRequests,
                                  category: doc.category,
                                  unit: doc.unit,
                                  masterUnits,
                                });
                                const isInlineDup =
                                  Boolean(inlineNumVal.trim()) &&
                                  isDuplicateDocumentNumber(
                                    documents,
                                    inlineNumVal,
                                    doc.id,
                                    numberingRequests
                                  );
                                const inlinePattern = inlineNumVal.trim()
                                  ? validateDocNumberPattern(inlineNumVal, doc.category)
                                  : { valid: true };
                                return (
                                  <div
                                    className={`rounded-2xl border p-3.5 text-xs space-y-2.5 ${
                                      hasOfficialNum
                                        ? 'border-indigo-200 bg-indigo-50/50'
                                        : 'border-amber-300 bg-amber-50/80'
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="font-bold text-slate-900 flex items-center gap-1.5">
                                        <ShieldCheck className="w-4 h-4 text-indigo-700" />
                                        <span>
                                          {isPreNumberedSkCategory && hasOfficialNum
                                            ? 'Verifikasi Nomor SK Resmi (Diterbitkan Pra-Upload)'
                                            : 'Penomoran Dokumen Resmi (Master Data · Departemen QR)'}
                                        </span>
                                      </p>
                                      {hasOfficialNum ? (
                                        <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 font-mono text-[11px] font-bold text-indigo-800">
                                          Nomor Resmi: {canonicalNum}
                                        </span>
                                      ) : (
                                        <span className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                                          Menunggu penomoran QR
                                        </span>
                                      )}
                                    </div>
                                    {isAdminQr ? (
                                      isPreNumberedSkCategory && hasOfficialNum ? (
                                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                                          <span>
                                            Nomor SK <strong className="font-mono">{canonicalNum}</strong> telah diterbitkan pada tahap Permintaan Nomor SK. QR cukup memverifikasi isi dokumen tanpa mengisi ulang nomor SK.
                                          </span>
                                          <span className="rounded-full bg-white border border-emerald-300 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                            Terverifikasi Pra-Upload
                                          </span>
                                        </div>
                                      ) : (
                                        <div className="space-y-2">
                                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0065A4]/20 bg-white/90 px-3 py-1.5 text-[11px]">
                                            <span className="text-slate-700">
                                              Rekomendasi Master Data:{' '}
                                              <strong className="font-mono text-[#004E82]">
                                                {masterRecommendation.recommendedNumber}
                                              </strong>
                                            </span>
                                            <span className="text-slate-500">
                                              Nomor terakhir:{' '}
                                              <strong className="font-mono">
                                                {masterRecommendation.lastMasterNumber || 'Belum ada'}
                                              </strong>
                                            </span>
                                          </div>
                                          <div className="flex flex-wrap items-center gap-2">
                                            <input
                                              type="text"
                                              value={inlineNumVal}
                                              onChange={(e) =>
                                                setQrInlineDocNumByDoc((prev) => ({
                                                  ...prev,
                                                  [doc.id]: e.target.value,
                                                }))
                                              }
                                              placeholder="Contoh: 001/SPO/LGL/MHKN/2026"
                                              aria-label="Nomor Dokumen Resmi"
                                              className="flex-1 min-w-[200px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                            />
                                            <input
                                              type="text"
                                              value={inlineRevVal}
                                              onChange={(e) =>
                                                setQrInlineRevNumByDoc((prev) => ({
                                                  ...prev,
                                                  [doc.id]: e.target.value,
                                                }))
                                              }
                                              placeholder="Rev (00)"
                                              aria-label="Nomor Revisi"
                                              className="w-20 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-center text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setQrInlineDocNumByDoc((prev) => ({
                                                  ...prev,
                                                  [doc.id]: masterRecommendation.recommendedNumber,
                                                }));
                                              }}
                                              className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/35 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4]/10"
                                            >
                                              <span>Gunakan Rekomendasi</span>
                                            </button>
                                            <button
                                              type="button"
                                              disabled={
                                                savingQrInlineNumId === doc.id ||
                                                !inlineNumVal.trim() ||
                                                isInlineDup
                                              }
                                              onClick={() => void handleSaveQrInlineNumber(doc)}
                                              className="inline-flex items-center gap-1.5 rounded-full bg-indigo-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                                            >
                                              {savingQrInlineNumId === doc.id ? (
                                                <>
                                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                  <span>Memperbarui pratinjau...</span>
                                                </>
                                              ) : (
                                                <>
                                                  <Save className="w-3.5 h-3.5" />
                                                  <span>Simpan Nomor Resmi</span>
                                                </>
                                              )}
                                            </button>
                                          </div>
                                          {isInlineDup && (
                                            <p className="text-[11px] font-semibold text-rose-700 flex items-center gap-1">
                                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                              <span>
                                                Nomor dokumen duplikat dengan Master Data / dokumen lain. Simpan diblokir.
                                              </span>
                                            </p>
                                          )}
                                          {!isInlineDup && !inlinePattern.valid && inlinePattern.warning && (
                                            <p className="text-[11px] font-medium text-amber-800 flex items-center gap-1">
                                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                              <span>{inlinePattern.warning}</span>
                                            </p>
                                          )}
                                        </div>
                                      )
                                    ) : (
                                      <p className="text-[11px] text-slate-600">
                                        Penomoran dokumen resmi hanya dapat diisi dan diubah oleh Admin Departemen QR.
                                      </p>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Stage 3 QR Full Form Editor for SPO & Kebijakan (zero re-upload) */}
                              {isAdminQr && isEditingQrMeta && doc.spoData && (
                                <SpoBuilderForm
                                  mode="edit"
                                  initialDocument={doc}
                                  editContextLabel={`Edit Penuh Admin QR · SPO, Nomor Resmi & Riwayat Perubahan (Unit ${doc.unit})`}
                                  primarySaveLabel="Simpan Perubahan QR (Auto-Sinkron Word & PDF)"
                                  validateOnSave={true}
                                  onSaveEdit={(payload) => handleSaveFormBasedQrSpo(doc, payload)}
                                  onCancelEdit={() => {
                                    setQrMetaDocId(null);
                                    setQrMetaDraft(null);
                                  }}
                                />
                              )}

                              {isAdminQr && isEditingQrMeta && !doc.spoData && doc.kebijakanData && (
                                <KebijakanBuilderForm
                                  mode="edit"
                                  initialDocument={doc}
                                  canEditQrApprovalDate={true}
                                  editContextLabel={`Edit Penuh Admin QR · Kebijakan, Nomor Resmi, Tanggal TTD & Riwayat Perubahan (Unit ${doc.unit})`}
                                  primarySaveLabel="Simpan Perubahan QR (Auto-Sinkron Word & PDF)"
                                  validateOnSave={true}
                                  onSaveEdit={(payload) =>
                                    handleSaveFormBasedQrKebijakan(doc, payload)
                                  }
                                  onCancelEdit={() => {
                                    setQrMetaDocId(null);
                                    setQrMetaDraft(null);
                                  }}
                                />
                              )}

                              {/* Upload-based categories QR Editor */}
                              {isAdminQr &&
                                isEditingQrMeta &&
                                !doc.spoData &&
                                !doc.kebijakanData &&
                                qrMetaDraft && (
                                <form
                                  onSubmit={(e) => void handleSaveQrMeta(doc, e)}
                                  className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-3.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                                      <ShieldCheck className="w-4 h-4 text-indigo-700" />
                                      <span>
                                        Edit Dokumen, Nomor Dokumen Resmi ({getDocumentCategoryLabel(doc.category)}) &amp; Upload Revisi QR
                                      </span>
                                    </p>
                                    <span className="text-[10px] font-semibold text-indigo-700 bg-white/80 border border-indigo-200 rounded-full px-2.5 py-0.5">
                                      Versi file lama tetap tersimpan otomatis
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 gap-2.5">
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-700">
                                        Judul Dokumen *
                                      </label>
                                      <input
                                        type="text"
                                        required
                                        value={qrMetaDraft.title}
                                        onChange={(e) => setQrMetaDraft({ ...qrMetaDraft, title: e.target.value })}
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-700">
                                        Ringkasan / Ruang Lingkup Dokumen
                                      </label>
                                      <textarea
                                        rows={2}
                                        value={qrMetaDraft.description}
                                        onChange={(e) =>
                                          setQrMetaDraft({ ...qrMetaDraft, description: e.target.value })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                                      />
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className="sm:col-span-2">
                                      <label className="block text-[11px] font-semibold text-slate-700">
                                        Nomor Dokumen Resmi — {getDocumentCategoryLabel(doc.category)} (Validasi Anti-Duplikat) *
                                      </label>
                                      <input
                                        type="text"
                                        required
                                        value={qrMetaDraft.docNumber}
                                        onChange={(e) => setQrMetaDraft({ ...qrMetaDraft, docNumber: e.target.value })}
                                        placeholder="Contoh: SK/MHKN/IGD/001 atau PED/MHKN/QR/001"
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-semibold text-slate-700">Nomor Revisi</label>
                                      <input
                                        type="text"
                                        value={qrMetaDraft.revisionNumber}
                                        onChange={(e) =>
                                          setQrMetaDraft({ ...qrMetaDraft, revisionNumber: e.target.value })
                                        }
                                        placeholder="00 / 01"
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                                      />
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-indigo-200/70">
                                    <label className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white cursor-pointer transition-colors">
                                      <FileUp className="w-3.5 h-3.5" />
                                      <span>
                                        {qrMetaDraft.wordFileName
                                          ? `Word Baru: ${qrMetaDraft.wordFileName}`
                                          : 'Upload Word Revisi (.docx)'}
                                      </span>
                                      <input
                                        type="file"
                                        accept=".docx,.doc"
                                        onChange={(e) => handleQrFilePick('word', e)}
                                        className="sr-only"
                                      />
                                    </label>
                                    <label className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/30 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white cursor-pointer transition-colors">
                                      <FileUp className="w-3.5 h-3.5" />
                                      <span>
                                        {qrMetaDraft.pdfFileName
                                          ? `PDF Baru: ${qrMetaDraft.pdfFileName}`
                                          : 'Upload PDF Revisi (.pdf)'}
                                      </span>
                                      <input
                                        type="file"
                                        accept=".pdf"
                                        onChange={(e) => handleQrFilePick('pdf', e)}
                                        className="sr-only"
                                      />
                                    </label>
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700">
                                      Catatan Perubahan Admin QR (Opsional, tercatat di Riwayat &amp; Audit Log)
                                    </label>
                                    <input
                                      type="text"
                                      value={qrMetaDraft.comment}
                                      onChange={(e) => setQrMetaDraft({ ...qrMetaDraft, comment: e.target.value })}
                                      placeholder="Contoh: Penyesuaian format akreditasi & penetapan nomor dokumen resmi..."
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                                    />
                                  </div>

                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQrMetaDocId(null);
                                        setQrMetaDraft(null);
                                      }}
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
                                      <span>Simpan Perubahan</span>
                                    </button>
                                  </div>
                                </form>
                              )}

                              {/* Dedicated QR Signature Date Panel for Kebijakan (Kolom Date Tabel APPROVAL) */}
                              {doc.category === 'Kebijakan' && doc.kebijakanData && (() => {
                                const resolvedDates = resolveKebijakanApprovalDates(doc.kebijakanData);
                                const draftDateVal =
                                  qrKebijakanDateByDoc[doc.id] ??
                                  doc.kebijakanData.qrApprovalDate ??
                                  resolvedDates.preparedDate ??
                                  '';
                                return (
                                  <div
                                    className={`rounded-2xl border p-3.5 text-xs space-y-2 ${
                                      resolvedDates.isComplete
                                        ? 'border-emerald-200 bg-emerald-50/70'
                                        : 'border-amber-300 bg-amber-50/80'
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="font-bold text-slate-900 flex items-center gap-1.5">
                                        <Calendar className="w-4 h-4 text-[#0065A4]" />
                                        <span>
                                          Tanggal Tanda Tangan Kebijakan (Kolom Date Tabel APPROVAL)
                                        </span>
                                      </p>
                                      {resolvedDates.isComplete ? (
                                        <span className="rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                                          Tersimpan: {formatIsoDateToSlash(resolvedDates.approvedDate)}
                                        </span>
                                      ) : (
                                        <span className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                                          Wajib diisi Admin QR sebelum Siap Cetak
                                        </span>
                                      )}
                                    </div>
                                    {isAdminQr ? (
                                      <div className="flex flex-wrap items-center gap-2.5">
                                        <input
                                          type="date"
                                          value={draftDateVal}
                                          onChange={(e) =>
                                            setQrKebijakanDateByDoc((prev) => ({
                                              ...prev,
                                              [doc.id]: e.target.value,
                                            }))
                                          }
                                          aria-label="Tanggal Tanda Tangan Kebijakan"
                                          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                        />
                                        <button
                                          type="button"
                                          disabled={savingQrKebijakanDateId === doc.id || !draftDateVal}
                                          onClick={() => void handleSaveQrKebijakanApprovalDate(doc)}
                                          className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-50"
                                        >
                                          {savingQrKebijakanDateId === doc.id ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                            <Save className="w-3.5 h-3.5" />
                                          )}
                                          <span>Simpan Tanggal TTD</span>
                                        </button>
                                        <span className="text-[11px] text-slate-600">
                                          Otomatis mengisi kolom <strong>Date</strong> (Prepared / Reviewed / Approved) pada Preview, Word &amp; PDF.
                                        </span>
                                      </div>
                                    ) : (
                                      <p className="text-[11px] text-slate-700">
                                        {resolvedDates.isComplete
                                          ? `Tanggal pengesahan ditetapkan oleh Admin QR: ${formatIsoDateToSlash(resolvedDates.approvedDate)} (Hanya baca).`
                                          : 'Menunggu Admin QR menetapkan tanggal tanda tangan pada kolom Date tabel APPROVAL (Hanya baca).'}
                                      </p>
                                    )}
                                  </div>
                                );
                              })()}

                              {isAdminQr ? (() => {
                                const kebijakanDateMissing =
                                  doc.category === 'Kebijakan' &&
                                  Boolean(doc.kebijakanData) &&
                                  !resolveKebijakanApprovalDates(doc.kebijakanData).isComplete;
                                const currentNote = notesByDoc[doc.id] ?? doc.reviewerDraftNote ?? '';
                                const nextStageLabel = getDocumentWorkflowPolicy(doc.category)
                                  .requiresSignedScan
                                  ? 'Tahap 4 · Disetujui QR – Siap Dicetak'
                                  : 'Tahap 5 · Verifikasi & Rilis Dokumen';
                                return (
                                <div className="pt-2 space-y-2 border-t border-slate-100">
                                  {doc.reviewerDraftSavedAt && (
                                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-700 bg-emerald-50/80 border border-emerald-200 rounded-xl px-3 py-1.5">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                                      <span className="font-semibold">
                                        Draft tersimpan · {formatWibDateTime(doc.reviewerDraftSavedAt)}
                                      </span>
                                      {doc.reviewerDraftSavedBy && (
                                        <span className="text-emerald-700/80">
                                          ({doc.reviewerDraftSavedBy})
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                                    <input
                                      type="text"
                                      value={currentNote}
                                      onChange={(e) =>
                                        setNotesByDoc((prev) => ({ ...prev, [doc.id]: e.target.value }))
                                      }
                                      placeholder="Catatan koreksi / hasil review QR (wajib diisi jika dikembalikan)..."
                                      className="flex-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                    />
                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          saveReviewerRevisionDraft(doc.id, currentNote);
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] whitespace-nowrap"
                                      >
                                        <Save className="w-3.5 h-3.5" />
                                        <span>Simpan Draft Revisi</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const note = currentNote.trim();
                                          if (!note) {
                                            addToast({
                                              type: 'warning',
                                              title: 'Catatan Revisi Wajib Diisi',
                                              description:
                                                'Mohon isi catatan koreksi sebelum mengembalikan dokumen untuk revisi.',
                                            });
                                            return;
                                          }
                                          submitQrReview(doc.id, false, note);
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        <span>Kembalikan ke Kanit</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={kebijakanDateMissing}
                                        title={
                                          kebijakanDateMissing
                                            ? 'Simpan Tanggal Tanda Tangan Kebijakan terlebih dahulu sebelum menyetujui dokumen'
                                            : undefined
                                        }
                                        onClick={() => {
                                          if (kebijakanDateMissing) {
                                            addToast({
                                              type: 'warning',
                                              title: 'Tanggal TTD Kebijakan Wajib Diisi',
                                              description:
                                                'Admin QR wajib mengisi dan menyimpan tanggal tanda tangan Kebijakan pada kolom Date tabel APPROVAL sebelum menyetujui dokumen.',
                                            });
                                            return;
                                          }
                                          setPendingApprovalConfirm({
                                            doc,
                                            stageKind: 'qr',
                                            note: currentNote,
                                            currentStageLabel: 'Tahap 3 · Review Departemen QR',
                                            nextStageLabel,
                                          });
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#0284C7] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>Setujui Dokumen</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                                );
                              })() : (
                                <p className="text-xs text-slate-500 italic">
                                  Sedang dalam antrean review oleh Admin Departemen QR.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
            </div>
          </div>
        )}
      </section>
      )}

      {/* TAHAP 4: DISETUJUI QR – SIAP DICETAK (AUTO-RETURN TO OWNER KANIT ONLY + ADMIN QR) */}
      {showReadySection && (
      <section className="glass-panel overflow-hidden">
        <div className="px-5 py-4 border-b border-sky-200/70 flex flex-wrap items-center justify-between gap-2 bg-sky-50/50">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#0065A4]" />
              <span>Tahap 4 · Hasil Review QR — &ldquo;Disetujui QR – Siap Dicetak&rdquo;</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Akses aktif untuk <strong>Admin QR</strong> (akses penuh: preview, edit, cetak, unggah TTD manual)
              dan <strong>KANIT unit pemilik</strong> (preview, cetak, unggah TTD manual). Alur: KANIT mencetak
              dokumen &rarr; diserahkan ke QR untuk koordinasi TTD manual Kadep &amp; Direktur &rarr; berkas
              kembali ke QR &rarr; <strong>salah satu (Admin QR atau KANIT)</strong> mengunggah 1 berkas scan PDF
              TTD manual untuk melanjutkan ke Tahap 5 Verifikasi.
            </p>
          </div>
          <span className="font-mono text-xs font-bold text-[#0065A4] tabular-nums">
            {queues.readyToPrint.length} dokumen
          </span>
        </div>

        {queues.readyToPrint.length === 0 ? (
          <p className="px-5 py-7 text-center text-sm text-slate-500">
            Tidak ada dokumen pada tahap &ldquo;Disetujui QR – Siap Dicetak&rdquo; saat ini.
          </p>
        ) : (
          <div>
            <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <div className="col-span-2">Status</div>
              <div className="col-span-4">Judul Dokumen</div>
              <div className="col-span-2">Kode Dokumen</div>
              <div className="col-span-1">Jenis</div>
              <div className="col-span-1">Unit</div>
              <div className="col-span-2 text-right">Aksi</div>
            </div>
            <div className="divide-y divide-slate-100">
              {queues.readyToPrint.map((doc) => {
                const policy = getDocumentWorkflowPolicy(doc.category);
                const canUploadSigned = canUploadSignedPackage(currentUser, doc);
                const isEditingStage4Qr = isAdminQr && qrMetaDocId === doc.id && qrMetaDraft !== null;
                const isRowOpen = expandedWorkflowDocId === doc.id;
                const uploadDraft = signedUploadByDoc[doc.id] ?? {
                  signedPdfFileName: '',
                  finalWordFileName: doc.wordFileName || '',
                };
                const signerRolesText =
                  policy.requiredSigners.length === 1
                    ? 'DIREKTUR RS'
                    : policy.requiredSigners.length === 2
                    ? 'KETUA PROGRAM / PIC & DIREKTUR RS'
                    : 'KANIT, KADEPT/KADIV, DIREKTUR';
                const canSubmitSigned = Boolean(
                  uploadDraft.signedPdfFileName.trim().toLowerCase().endsWith('.pdf') &&
                    uploadDraft.signedPdfBase64
                );
                const isFormBasedDoc = Boolean(doc.spoData || doc.kebijakanData);

                return (
                  <div key={doc.id} className="bg-white/60">
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isRowOpen}
                      onClick={() => toggleWorkflowRow(doc.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleWorkflowRow(doc.id);
                        }
                      }}
                      className={`px-4 py-3 cursor-pointer transition-colors hover:bg-sky-50/50 ${
                        isRowOpen ? 'bg-sky-50/45' : ''
                      }`}
                    >
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-center text-xs">
                        <div className="lg:col-span-2 flex items-center justify-between lg:justify-start gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-100/90 px-2.5 py-0.5 text-[10px] font-bold text-[#004E82] whitespace-nowrap">
                            <Printer className="w-3 h-3 shrink-0" />
                            <span>Siap Dicetak</span>
                          </span>
                          <span className="lg:hidden text-slate-400">
                            {isRowOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </span>
                        </div>
                        <div className="lg:col-span-4 min-w-0">
                          <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                          <p className="text-[11px] text-slate-500 lg:hidden font-mono mt-0.5 truncate">
                            {doc.docNumber} · {getRegulationFolderLabel(doc.category)} · Unit {doc.unit}
                          </p>
                        </div>
                        <div className="hidden lg:block lg:col-span-2 font-mono font-semibold text-[#0065A4] truncate">
                          {doc.docNumber}
                        </div>
                        <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium truncate">
                          {getRegulationFolderLabel(doc.category)}
                        </div>
                        <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium whitespace-nowrap">
                          {doc.unit}
                        </div>
                        <div className="lg:col-span-2 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleWorkflowRow(doc.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 transition-all whitespace-nowrap"
                          >
                            <span>{isRowOpen ? 'Tutup Detail' : canUploadSigned ? 'Cetak & Unggah TTD' : 'Lihat Detail'}</span>
                            {isRowOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {isRowOpen && (
                      <div className="px-5 pb-5 pt-3 border-t border-sky-200/70 bg-white/95 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono font-bold text-slate-800">{doc.docNumber}</span>
                              <span>·</span>
                              <span>
                                {getDocumentCategoryLabel(doc.category)}
                                {doc.documentSubcategory ? ` (${doc.documentSubcategory})` : ''}
                              </span>
                              <span>·</span>
                              <span>Unit {doc.unit}</span>
                              <span>·</span>
                              <span className="font-mono">{doc.version}</span>
                            </div>
                            <h3 className="mt-1 text-base font-bold text-slate-900">{doc.title}</h3>
                            {doc.qrReviewNote && (
                              <p className="mt-1.5 text-xs text-[#004E82] bg-[#0065A4]/[0.06] border border-[#0065A4]/15 rounded-xl px-3 py-2">
                                <strong>Catatan Review QR ({doc.qrReviewedBy}):</strong> {doc.qrReviewNote}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {canUploadSigned && (
                              <button
                                type="button"
                                disabled={printingDocId === doc.id}
                                onClick={() => void handlePrintDocumentPdf(doc)}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-50 shadow-sm"
                              >
                                {printingDocId === doc.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Printer className="w-3.5 h-3.5" />
                                )}
                                <span>Cetak Dokumen (PDF)</span>
                              </button>
                            )}
                            {isAdminQr && !isEditingStage4Qr && (
                              <button
                                type="button"
                                onClick={() => openQrMetaEditor(doc)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Edit Dokumen (Akses Penuh QR)</span>
                              </button>
                            )}
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-sky-100/90 px-3 py-1 text-xs font-bold text-[#004E82]">
                              <Printer className="w-3.5 h-3.5" />
                              <span>Disetujui QR – Siap Dicetak</span>
                            </span>
                          </div>
                        </div>

                        {renderDualFileBar(doc)}

                        {/* Stage 4 Admin QR Full Edit Mode */}
                        {isEditingStage4Qr && doc.spoData && (
                          <SpoBuilderForm
                            mode="edit"
                            initialDocument={doc}
                            editContextLabel={`Edit Penuh Admin QR (Tahap 4 Siap Cetak) · SPO Unit ${doc.unit}`}
                            primarySaveLabel="Simpan Perubahan QR (Auto-Sinkron Word & PDF)"
                            validateOnSave={true}
                            onSaveEdit={(payload) => handleSaveFormBasedQrSpo(doc, payload)}
                            onCancelEdit={() => {
                              setQrMetaDocId(null);
                              setQrMetaDraft(null);
                            }}
                          />
                        )}

                        {isEditingStage4Qr && !doc.spoData && doc.kebijakanData && (
                          <KebijakanBuilderForm
                            mode="edit"
                            initialDocument={doc}
                            canEditQrApprovalDate={true}
                            editContextLabel={`Edit Penuh Admin QR (Tahap 4 Siap Cetak) · Kebijakan Unit ${doc.unit}`}
                            primarySaveLabel="Simpan Perubahan QR (Auto-Sinkron Word & PDF)"
                            validateOnSave={true}
                            onSaveEdit={(payload) => handleSaveFormBasedQrKebijakan(doc, payload)}
                            onCancelEdit={() => {
                              setQrMetaDocId(null);
                              setQrMetaDraft(null);
                            }}
                          />
                        )}

                        {isEditingStage4Qr && !doc.spoData && !doc.kebijakanData && qrMetaDraft && (
                          <form
                            onSubmit={(e) => void handleSaveQrMeta(doc, e)}
                            className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-3"
                          >
                            <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 text-indigo-700" />
                              <span>Edit Penuh Admin QR (Tahap 4 · {getDocumentCategoryLabel(doc.category)})</span>
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">Judul Dokumen *</label>
                                <input
                                  type="text"
                                  required
                                  value={qrMetaDraft.title}
                                  onChange={(e) => setQrMetaDraft({ ...qrMetaDraft, title: e.target.value })}
                                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">Nomor Dokumen Resmi *</label>
                                <input
                                  type="text"
                                  required
                                  value={qrMetaDraft.docNumber}
                                  onChange={(e) => setQrMetaDraft({ ...qrMetaDraft, docNumber: e.target.value })}
                                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#004E82] cursor-pointer">
                                <FileUp className="w-3.5 h-3.5" />
                                <span>{qrMetaDraft.wordFileName || 'Upload Word Revisi (.docx)'}</span>
                                <input type="file" accept=".docx,.doc" onChange={(e) => handleQrFilePick('word', e)} className="sr-only" />
                              </label>
                              <label className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#007E2E] cursor-pointer">
                                <FileUp className="w-3.5 h-3.5" />
                                <span>{qrMetaDraft.pdfFileName || 'Upload PDF Revisi (.pdf)'}</span>
                                <input type="file" accept=".pdf" onChange={(e) => handleQrFilePick('pdf', e)} className="sr-only" />
                              </label>
                            </div>
                            <input
                              type="text"
                              value={qrMetaDraft.comment}
                              onChange={(e) => setQrMetaDraft({ ...qrMetaDraft, comment: e.target.value })}
                              placeholder="Catatan perubahan Admin QR pada tahap Siap Cetak..."
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setQrMetaDocId(null);
                                  setQrMetaDraft(null);
                                }}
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
                                <span>Simpan Perubahan</span>
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Category-Specific Manual Signature Checklist Status */}
                        <div
                          className={`grid grid-cols-1 gap-2.5 ${
                            policy.requiredSigners.length === 1
                              ? 'md:grid-cols-1 max-w-sm'
                              : policy.requiredSigners.length === 2
                              ? 'md:grid-cols-2'
                              : 'md:grid-cols-3'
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
                                    status: 'menunggu_ttd' as const,
                                  }
                                : doc.manualSignatures.direktur);
                            return (
                              <div
                                key={key}
                                className="rounded-xl border border-slate-200/80 bg-white/80 p-3 text-xs flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-800 truncate">{sig.roleLabel}</p>
                                  <p className="text-[11px] text-slate-500 truncate">{sig.signerName}</p>
                                </div>
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                                    SIGNATURE_STATUS_STYLES[sig.status]
                                  }`}
                                >
                                  {MANUAL_SIGNATURE_STATUS_LABELS[sig.status]}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        {/* Streamlined Tahap 4 -> 5 Flexible Single Wet-Signed PDF Scan Upload (Admin QR OR Owner Kanit) */}
                        {canUploadSigned ? (
                          <div className="rounded-2xl border border-[#00A63E]/25 bg-[#00A63E]/[0.05] p-4 space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-xs font-bold text-[#007E2E]">
                                  Unggah Hasil Scan PDF Bertanda Tangan Manual ({signerRolesText})
                                </p>
                                <p className="text-[11px] text-slate-600 mt-0.5">
                                  <strong>Upload Fleksibel (1x):</strong> Cukup salah satu —{' '}
                                  <strong>Admin QR</strong> atau <strong>KANIT Unit {doc.unit}</strong> — yang
                                  mengunggah berkas scan PDF bertanda tangan basah (tidak perlu unggah dua kali).
                                  Identitas pengunggah dan waktu WIB tercatat otomatis pada riwayat dokumen.
                                </p>
                              </div>
                              <span className="rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800 shrink-0">
                                Pengunggah aktif: {currentUser?.name} ({isAdminQr ? 'Admin QR' : 'KANIT'})
                              </span>
                            </div>

                            <div className={`grid grid-cols-1 ${isFormBasedDoc ? '' : 'md:grid-cols-2'} gap-3`}>
                              <div className="rounded-xl border border-dashed border-[#00A63E]/50 bg-white/95 p-3.5 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-slate-900">
                                    1. PDF Scan Bertanda Tangan Manual (Wajib .pdf) *
                                  </span>
                                  <label className="inline-flex items-center gap-1 rounded-full bg-[#00A63E] px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer hover:bg-[#008C34] shadow-sm">
                                    <FileUp className="w-3.5 h-3.5" />
                                    <span>Pilih Scan PDF</span>
                                    <input
                                      type="file"
                                      accept=".pdf"
                                      onChange={(e) => handleSignedFilePick(doc.id, 'pdf', e)}
                                      className="sr-only"
                                    />
                                  </label>
                                </div>
                                <p className="text-[11px] font-mono text-slate-600 truncate">
                                  {uploadDraft.signedPdfFileName || 'Belum dipilih (.pdf hasil scan TTD manual)'}
                                </p>
                              </div>

                              {!isFormBasedDoc && (
                                <div className="rounded-xl border border-slate-200 bg-white/85 p-3.5 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-700">
                                      2. Word Final (Otomatis dari QR · Opsional)
                                    </span>
                                    <label className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/30 bg-white px-3 py-1 text-[11px] font-semibold text-[#004E82] cursor-pointer hover:bg-[#0065A4]/10">
                                      <FileUp className="w-3 h-3" />
                                      <span>Ganti Word</span>
                                      <input
                                        type="file"
                                        accept=".docx,.doc"
                                        onChange={(e) => handleSignedFilePick(doc.id, 'word', e)}
                                        className="sr-only"
                                      />
                                    </label>
                                  </div>
                                  <p className="text-[11px] font-mono text-emerald-700 truncate">
                                    {uploadDraft.finalWordFileName || doc.wordFileName || 'Dipertahankan otomatis dari Review QR'}
                                  </p>
                                </div>
                              )}
                            </div>

                            <div className="flex justify-end">
                              <button
                                type="button"
                                disabled={!canSubmitSigned}
                                onClick={() => {
                                  if (!canSubmitSigned) {
                                    addToast({
                                      type: 'warning',
                                      title: 'Berkas Scan PDF Wajib Diunggah',
                                      description:
                                        'Pilih berkas PDF hasil scan tanda tangan manual terlebih dahulu sebelum melanjutkan ke Tahap 5.',
                                    });
                                    return;
                                  }
                                  uploadSignedPackage(doc.id, {
                                    signedPdfFileName: uploadDraft.signedPdfFileName,
                                    signedPdfBase64: uploadDraft.signedPdfBase64,
                                    finalWordFileName: isFormBasedDoc
                                      ? doc.wordFileName
                                      : uploadDraft.finalWordFileName || doc.wordFileName,
                                    finalWordBase64: isFormBasedDoc
                                      ? undefined
                                      : uploadDraft.finalWordBase64,
                                  });
                                }}
                                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                <FileCheck2 className="w-4 h-4" />
                                <span>
                                  {isAdminQr
                                    ? 'Unggah Scan TTD & Lanjutkan ke Tahap 5 Verifikasi'
                                    : 'Kirim Scan PDF ke Admin QR untuk Verifikasi TTD'}
                                </span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 italic">
                            Menunggu KANIT Unit {doc.unit} atau Admin QR menyelesaikan pencetakan, koordinasi
                            tanda tangan manual ({signerRolesText}), dan pengunggahan PDF hasil scan bertanda tangan.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      )}

      {/* TAHAP 5 & 6: COMPACT SINGLE-ROW LIST TABLES + MODAL DETAIL / TINDAK LANJUT (REVISI KELIMA 6) */}
      {showVerifySection && (
        <div className="space-y-5">
          {/* Tahap 5: Verifikasi Dokumen Bertanda Tangan & Persiapan Rilis */}
          <section className="glass-panel overflow-hidden">
            <div className="px-5 py-4 border-b border-emerald-200/70 flex flex-wrap items-center justify-between gap-2 bg-emerald-50/45">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Tahap 5 · Menunggu Verifikasi Dokumen Bertanda Tangan &amp; Rilis Resmi
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Daftar ringkas satu baris per dokumen. Klik{' '}
                  <strong>Lihat Detail / Tindak Lanjut</strong> untuk memverifikasi TTD manual,
                  menerapkan Controlled Copy (CC), mencatat UMAN, dan merilis dokumen.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#007E2E] tabular-nums">
                {queues.pendingVerification.length} dokumen
              </span>
            </div>

            {queues.pendingVerification.length === 0 ? (
              <p className="px-5 py-7 text-center text-sm text-slate-500">
                Tidak ada dokumen yang menunggu verifikasi tanda tangan manual saat ini.
              </p>
            ) : (
              <HorizontalScrollContainer
                ariaLabel="Tabel antrean verifikasi tanda tangan tahap 5"
                hintLabel="Geser tabel tahap 5"
              >
                <table className="w-full min-w-[820px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="py-3 px-3.5 w-10 text-center">No.</th>
                      <th className="py-3 px-3.5 min-w-[210px]">Nama Dokumen</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Nomor Dokumen</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Unit</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Jenis Dokumen</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Status</th>
                      <th className="py-3 px-3.5 whitespace-nowrap">Tanggal</th>
                      <th className="py-3 px-3.5 text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {queues.pendingVerification.map((doc, idx) => {
                      const linkedUmand = umands.find(
                        (u) => (u.id === doc.linkedUmandId || u.relatedDocId === doc.id) && !u.cancelledAt
                      );
                      const milestones = getReleaseMilestones(doc, linkedUmand);
                      const doneCount = milestones.filter((m) => m.completed).length;
                      const releaseGate = canFinalizeDocumentRelease(doc, linkedUmand);
                      return (
                        <tr
                          key={doc.id}
                          onClick={() => {
                            setCancelUmandDocId(null);
                            setActiveStage5DocId(doc.id);
                          }}
                          className="hover:bg-[#0065A4]/[0.04] transition-colors align-middle cursor-pointer"
                        >
                          <td className="py-3 px-3.5 text-center font-mono text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-3.5">
                            <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                            <p className="text-[10px] text-slate-500 truncate">
                              PIC: {doc.picInputName || doc.createdBy} · {doneCount}/{milestones.length} tahapan
                            </p>
                          </td>
                          <td className="py-3 px-3.5 font-mono font-semibold text-[#0065A4] whitespace-nowrap">
                            {doc.docNumber}
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap text-slate-700 font-medium">
                            {doc.unit}
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap text-slate-700">
                            {getDocumentCategoryLabel(doc.category)}
                            {doc.documentSubcategory ? ` (${doc.documentSubcategory})` : ''}
                          </td>
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                                releaseGate.ok
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : 'border-amber-300 bg-amber-50 text-amber-800'
                              }`}
                            >
                              {releaseGate.ok
                                ? 'Siap Rilis'
                                : `Verifikasi (${doneCount}/${milestones.length})`}
                            </span>
                          </td>
                          <td className="py-3 px-3.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {formatWibDateTime(doc.signedPackageUploadedAt || doc.createdAt)}
                          </td>
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setCancelUmandDocId(null);
                                setActiveStage5DocId(doc.id);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 transition-all whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Lihat Detail / Tindak Lanjut</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </HorizontalScrollContainer>
            )}
          </section>

          {/* Tahap 6: Dokumen Resmi Dirilis (Compact Single-Row Table) */}
          <section className="glass-panel overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2 bg-white/65">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Tahap 6 · Dokumen Resmi Dirilis (Berlaku Aktif)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ringkasan dokumen yang telah lolos verifikasi pengesahan sesuai persyaratan kategori dokumen.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#0065A4] tabular-nums">
                {queues.released.length} dokumen
              </span>
            </div>

            {queues.released.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-slate-500">
                Belum ada dokumen yang dirilis resmi pada ruang lingkup ini.
              </p>
            ) : (
              <HorizontalScrollContainer
                ariaLabel="Tabel dokumen resmi dirilis tahap 6"
                hintLabel="Geser tabel tahap 6"
              >
                <table className="w-full min-w-[820px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="py-2.5 px-3.5 w-10 text-center">No.</th>
                      <th className="py-2.5 px-3.5 min-w-[210px]">Nama Dokumen</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Nomor Dokumen</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Unit</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Jenis Dokumen</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Tanggal Rilis</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {queues.released.slice(0, 15).map((doc, idx) => (
                      <tr
                        key={doc.id}
                        onClick={() => {
                          setCancelUmandDocId(null);
                          setActiveStage5DocId(doc.id);
                        }}
                        className="hover:bg-emerald-50/50 transition-colors align-middle cursor-pointer"
                      >
                        <td className="py-2.5 px-3.5 text-center font-mono text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                        </td>
                        <td className="py-2.5 px-3.5 font-mono font-semibold text-[#0065A4] whitespace-nowrap">
                          {doc.docNumber}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap text-slate-700 font-medium">
                          {doc.unit}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap text-slate-700">
                          {getDocumentCategoryLabel(doc.category)}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Berlaku (Rilis)</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {formatWibDateTime(doc.releasedAt || doc.distributedAt || doc.effectiveDate)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setCancelUmandDocId(null);
                              setActiveStage5DocId(doc.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-3 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Lihat Detail / Tindak Lanjut</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </HorizontalScrollContainer>
            )}
          </section>
        </div>
      )}

      {/* Tahap Akhir: SOSIALISASI DOKUMEN (QR) / DOKUMEN MEMERLUKAN SOSIALISASI (Kanit) */}
      <SocializationPanel onOpenDocument={(d) => openLivePreview(d)} />

      {/* SINGLE ACTIVE STAGE 5–6 DETAIL / ACTION MODAL (createPortal) */}
      {activeStage5Doc &&
        createPortal(
          (() => {
            const doc = activeStage5Doc;
            const policy = getDocumentWorkflowPolicy(doc.category);
            const canManageUmand = isAdminQr || canEditDocumentContent(currentUser, doc);
            const allRequiredSigsVerified = areAllManualSignaturesVerified(
              doc.manualSignatures,
              doc.category
            );
            const hasRequiredFiles = policy.requiresSignedScan
              ? Boolean(doc.signedPdfFileName) && Boolean(doc.finalWordFileName || doc.wordFileName)
              : Boolean(doc.finalWordFileName || doc.wordFileName || doc.pdfFileName);
            const linkedUmand = umands.find(
              (u) => (u.id === doc.linkedUmandId || u.relatedDocId === doc.id) && !u.cancelledAt
            );
            const milestones = getReleaseMilestones(doc, linkedUmand);
            const releaseGate = canFinalizeDocumentRelease(doc, linkedUmand);
            const ccList = selectedCcByDoc[doc.id] ?? doc.ccUnits;
            const selectedCopyType: CopyStampType | null =
              selectedCopyTypeByDoc[doc.id] === 'cc' ? 'cc' : null;
            const activeStampAsset = selectedCopyType === 'cc' ? officialCcAsset : null;
            const stagedPreview = stagedCopyPreviewByDoc[doc.id];
            const isCancellingUmand = cancelUmandDocId === doc.id;
            const isAlreadyReleased = doc.stage === 'evaluation';

            const handleStageCopyPreview = async () => {
              if (!selectedCopyType || !activeStampAsset) return;
              setStagingCopyDocId(doc.id);
              try {
                const hydratedDoc: HospitalDocument = {
                  ...doc,
                  signedPdfBase64:
                    (await resolveDocBinary(doc.id, 'pre_cc_pdf')) ||
                    doc.signedPdfBase64 ||
                    (await resolveDocBinary(doc.id, 'signed_pdf')) ||
                    doc.pdfFileBase64 ||
                    (await resolveDocBinary(doc.id, 'draft_pdf')) ||
                    undefined,
                  finalWordBase64:
                    (await resolveDocBinary(doc.id, 'pre_cc_word')) ||
                    doc.finalWordBase64 ||
                    (await resolveDocBinary(doc.id, 'final_word')) ||
                    doc.wordFileBase64 ||
                    (await resolveDocBinary(doc.id, 'draft_word')) ||
                    undefined,
                };
                const processed = await processOfficialCcForDocument(
                  hydratedDoc,
                  activeStampAsset,
                  'cc'
                );
                const previewDocCopy: HospitalDocument = {
                  ...doc,
                  ccCompleted: true,
                  copyStampType: 'cc',
                  postCcPdfBase64: processed.postCcPdfDataUrl,
                  postCcPdfFileName: processed.postCcPdfFileName,
                };
                setStagedCopyPreviewByDoc((prev) => ({
                  ...prev,
                  [doc.id]: { copyType: 'cc', previewDoc: previewDocCopy },
                }));
                addToast({
                  type: 'info',
                  title: 'CC Diterapkan pada Pratinjau',
                  description:
                    'Klik tombol Preview untuk melihat posisi stempel kanan bawah, atau klik Simpan Final untuk menyimpan.',
                });
              } catch (err) {
                addToast({
                  type: 'error',
                  title: 'Gagal Menerapkan Pratinjau Stempel',
                  description:
                    err instanceof Error ? err.message : 'Terjadi kendala saat menyiapkan stempel.',
                });
              } finally {
                setStagingCopyDocId(null);
              }
            };

            const handleSaveFinalCopy = async () => {
              if (!selectedCopyType) return;
              setCcProcessingDocId(doc.id);
              try {
                const res = await applyControlCopyStamp(doc.id, {
                  copyType: selectedCopyType,
                  ccUnits: ccList,
                });
                if (res.ok) {
                  setStagedCopyPreviewByDoc((prev) => {
                    const next = { ...prev };
                    delete next[doc.id];
                    return next;
                  });
                }
              } finally {
                setCcProcessingDocId(null);
              }
            };

            return (
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`Tindak Lanjut ${doc.title}`}
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) setActiveStage5DocId(null);
                }}
                className="fixed inset-0 z-[58] bg-[#003254]/35 backdrop-blur-md flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
              >
                <div className="ios-sheet rounded-[28px] w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden bg-white shadow-2xl border border-white/90">
                  {/* Modal Header */}
                  <div className="px-5 py-4 border-b border-slate-200/80 bg-white/85 flex items-start justify-between gap-3 shrink-0">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-bold text-[#0065A4]">{doc.docNumber}</span>
                        <span>·</span>
                        <span>
                          {getDocumentCategoryLabel(doc.category)}
                          {doc.documentSubcategory ? ` (${doc.documentSubcategory})` : ''}
                        </span>
                        <span>·</span>
                        <span>Unit {doc.unit}</span>
                        <span>·</span>
                        <span className="font-mono">{doc.version}</span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-slate-900 leading-snug">
                        {doc.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-600">
                        PIC Penginput: <strong>{doc.picInputName || doc.createdBy}</strong> · Diunggah:{' '}
                        {formatWibDateTime(doc.signedPackageUploadedAt || doc.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800 whitespace-nowrap">
                        {isAlreadyReleased
                          ? 'Tahap 6 · Berlaku (Rilis Resmi)'
                          : 'Tahap 5–6 · Verifikasi & Rilis'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveStage5DocId(null)}
                        aria-label="Tutup jendela tindak lanjut"
                        className="rounded-full p-2 text-slate-500 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Modal Scrollable Body */}
                  <div className="p-5 overflow-y-auto flex-1 space-y-5">
                    {/* DYNAMIC FINAL TRACKING STRIP */}
                    <div className="rounded-2xl border border-[#0065A4]/15 bg-slate-50/70 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900">
                          Pelacakan {milestones.length} Tahapan Akhir Dokumen (Tanggal · PIC · Status)
                        </p>
                        <span className="text-[11px] font-mono text-[#0065A4] font-semibold">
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
                        {milestones.map((m, idx) => {
                          const tone = m.completed
                            ? 'border-emerald-200 bg-emerald-50/75 text-emerald-900'
                            : 'border-slate-200 bg-white text-slate-600';
                          return (
                            <div
                              key={m.key}
                              className={`rounded-xl border p-2.5 text-[11px] space-y-1 ${tone}`}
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
                              <p className="font-semibold text-[10px]">Status: {m.statusLabel}</p>
                              <p className="text-[10px] opacity-85 truncate">PIC: {m.pic || '-'}</p>
                              <p className="font-mono text-[10px] opacity-80 truncate">
                                Waktu: {formatWibDateTime(m.date)}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {renderDualFileBar(doc)}

                    {/* 1. CATEGORY-SPECIFIC MANUAL SIGNATURES VERIFICATION */}
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-slate-800">
                        1. Verifikasi Pengesahan Tanda Tangan Manual — {policy.signatureSummary}:
                      </p>
                      <div
                        className={`grid grid-cols-1 gap-3 ${
                          policy.requiredSigners.length === 1
                            ? 'md:grid-cols-1 max-w-sm'
                            : policy.requiredSigners.length === 2
                            ? 'md:grid-cols-2'
                            : 'md:grid-cols-3'
                        }`}
                      >
                        {policy.requiredSigners.map((signerKey) => {
                          const sig =
                            doc.manualSignatures[signerKey] ??
                            (signerKey === 'programPic'
                              ? {
                                  roleLabel: 'Ketua Program / PIC Penanggung Jawab',
                                  signerName: doc.programPicName || doc.picInputName || doc.createdBy,
                                  signerTitle: `Ketua Program / PIC Unit ${doc.unit}`,
                                  status: 'menunggu_ttd' as const,
                                }
                              : doc.manualSignatures.direktur);
                          return (
                            <div
                              key={signerKey}
                              className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2"
                            >
                              <div>
                                <p className="text-xs font-bold text-slate-900">{sig.roleLabel}</p>
                                <p className="text-[11px] text-slate-600 truncate">
                                  {sig.signerName}
                                </p>
                              </div>
                              {isAdminQr && !isAlreadyReleased ? (
                                <select
                                  aria-label={`Status tanda tangan ${sig.roleLabel}`}
                                  value={sig.status}
                                  onChange={(e) =>
                                    updateManualSignatureStatus(
                                      doc.id,
                                      signerKey,
                                      e.target.value as ManualSignatureStatus
                                    )
                                  }
                                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0065A4] focus:outline-none"
                                >
                                  <option value="belum_diproses">Belum Diproses</option>
                                  <option value="menunggu_ttd">Menunggu Tanda Tangan</option>
                                  <option value="sudah_ditandatangani">Sudah Ditandatangani</option>
                                </select>
                              ) : (
                                <span
                                  className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                    SIGNATURE_STATUS_STYLES[sig.status]
                                  }`}
                                >
                                  {MANUAL_SIGNATURE_STATUS_LABELS[sig.status]}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. PEMBERIAN COPY (CC) — HANYA SPO & KEBIJAKAN (KHUSUS ADMIN QR) */}
                    {isAdminQr && policy.requiresControlCopy && (
                      <div className="rounded-2xl border border-[#0065A4]/20 bg-[#0065A4]/[0.03] p-4 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-[#004E82] flex items-center gap-1.5">
                              <Stamp className="w-4 h-4" />
                              <span>2. Pemberian Copy (CC) — Khusus Admin QR</span>
                            </p>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              Pilih stempel resmi Controlled Copy (CC) untuk diterapkan pada bagian kanan
                              bawah halaman (Word Editable &amp; PDF).
                            </p>
                          </div>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                              doc.ccCompleted
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-amber-300 bg-amber-50 text-amber-800'
                            }`}
                          >
                            {doc.ccCompleted ? 'CC Tersimpan' : 'Belum Diberikan Copy'}
                          </span>
                        </div>

                        <div>
                          <label
                            className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer transition-all ${
                              selectedCopyType === 'cc'
                                ? 'border-[#0065A4] bg-[#0065A4]/8 ring-2 ring-[#0065A4]/20'
                                : 'border-slate-200 bg-white hover:border-[#0065A4]/40'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`copy-type-${doc.id}`}
                              checked={selectedCopyType === 'cc'}
                              onChange={() => {
                                setSelectedCopyTypeByDoc((prev) => ({ ...prev, [doc.id]: 'cc' }));
                                setStagedCopyPreviewByDoc((prev) => {
                                  if (!prev[doc.id] || prev[doc.id].copyType === 'cc') return prev;
                                  const next = { ...prev };
                                  delete next[doc.id];
                                  return next;
                                });
                              }}
                              className="h-4 w-4 accent-[#0065A4]"
                            />
                            <div>
                              <p className="text-xs font-bold text-slate-900">CC – Controlled Copy</p>
                              <p className="text-[11px] text-slate-500">
                                Salinan terkendali resmi untuk distribusi unit kerja.
                              </p>
                            </div>
                          </label>
                        </div>

                        {selectedCopyType && (
                          <div className="space-y-3 rounded-xl border border-[#0065A4]/20 bg-white/95 p-3.5">
                            {activeStampAsset ? (
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="h-14 w-36 rounded-lg border border-slate-200 bg-white flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                                    <img
                                      src={activeStampAsset.dataUrl}
                                      alt="Stempel CONTROLLED COPY Resmi MHKN"
                                      className="max-h-full max-w-full object-contain"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-[#004E82]">
                                      Stempel CONTROLLED COPY Resmi
                                    </p>
                                    <p className="text-[11px] text-slate-600">
                                      Posisi otomatis: kanan bawah halaman (tidak menutupi teks atau TTD).
                                    </p>
                                  </div>
                                </div>

                                {selectedCopyType === 'cc' && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <label className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/30 bg-white px-2.5 py-1 text-[10px] font-semibold text-[#004E82] hover:bg-[#0065A4]/10 cursor-pointer">
                                      <ImagePlus className="w-3 h-3" />
                                      <span>Ganti Aset</span>
                                      <input
                                        type="file"
                                        accept="image/png,image/jpeg"
                                        onChange={handleCcAssetUpload}
                                        className="sr-only"
                                      />
                                    </label>
                                    {officialCcAsset?.source === 'uploaded_slot' && (
                                      <button
                                        type="button"
                                        onClick={() => void removeOfficialCcAsset()}
                                        className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-50"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        <span>Bawaan</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50/80 p-3 flex items-center justify-between gap-2">
                                <p className="text-xs font-semibold text-amber-900">
                                  Aset stempel belum termuat. Unggah PNG resmi di sini.
                                </p>
                                <label className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3 py-1 text-xs font-semibold text-white cursor-pointer">
                                  <ImagePlus className="w-3.5 h-3.5" />
                                  <span>Unggah Stempel</span>
                                  <input
                                    type="file"
                                    accept="image/png,image/jpeg"
                                    onChange={handleCcAssetUpload}
                                    className="sr-only"
                                  />
                                </label>
                              </div>
                            )}

                            <div className="pt-2 border-t border-slate-100">
                              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                                Unit Penerima Distribusi Salinan
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {allUnits.map((u) => {
                                  const active = ccList.includes(u);
                                  return (
                                    <button
                                      key={u}
                                      type="button"
                                      onClick={() => toggleCcUnit(doc, u)}
                                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                                        active
                                          ? 'border-[#0065A4] bg-[#0065A4]/12 text-[#004E82] font-semibold'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      {u}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                              <p className="text-[11px] text-slate-600">
                                {!allRequiredSigsVerified
                                  ? 'Lengkapi verifikasi tanda tangan manual terlebih dahulu.'
                                  : stagedPreview && stagedPreview.copyType === selectedCopyType
                                  ? `Pratinjau ${selectedCopyType.toUpperCase()} siap ditinjau dan disimpan final.`
                                  : `Klik Terapkan untuk pratinjau ${selectedCopyType.toUpperCase()}, lalu Preview atau Simpan Final.`}
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={
                                    !allRequiredSigsVerified ||
                                    !hasRequiredFiles ||
                                    !activeStampAsset ||
                                    stagingCopyDocId === doc.id
                                  }
                                  onClick={() => void handleStageCopyPreview()}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/40 bg-[#0065A4]/10 px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white disabled:opacity-45 transition-colors"
                                >
                                  {stagingCopyDocId === doc.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Stamp className="w-3.5 h-3.5" />
                                  )}
                                  <span>Terapkan</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    !(stagedPreview && stagedPreview.copyType === selectedCopyType) &&
                                    !doc.ccCompleted
                                  }
                                  onClick={() => {
                                    recordDocumentAccess(doc.id, 'preview');
                                    if (stagedPreview && stagedPreview.copyType === selectedCopyType) {
                                      setPreviewDocId(null);
                                      setPreviewOverrideDoc(stagedPreview.previewDoc);
                                    } else {
                                      openLivePreview(doc);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] disabled:opacity-45 transition-colors"
                                >
                                  <FileSearch className="w-3.5 h-3.5" />
                                  <span>Preview</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    !allRequiredSigsVerified ||
                                    !hasRequiredFiles ||
                                    !activeStampAsset ||
                                    ccProcessingDocId === doc.id
                                  }
                                  onClick={() => void handleSaveFinalCopy()}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-45 shadow-sm transition-colors"
                                >
                                  {ccProcessingDocId === doc.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Save className="w-3.5 h-3.5" />
                                  )}
                                  <span>Simpan Final</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {doc.ccCompleted && (
                          <div className="pt-2 border-t border-[#0065A4]/15">
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 p-3 space-y-2">
                              <p className="text-[11px] font-bold text-emerald-900">
                                Versi Final Berstempel CC ({formatWibDateTime(doc.ccAppliedAt)})
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDownloadBinarySlot(
                                      doc,
                                      'post_cc_word',
                                      doc.postCcWordBase64,
                                      doc.postCcWordFileName || 'Sesudah_Copy.docx',
                                      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-600 hover:text-white"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Word CC (.docx)</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDownloadBinarySlot(
                                      doc,
                                      'post_cc_pdf',
                                      doc.postCcPdfBase64,
                                      doc.postCcPdfFileName || 'Sesudah_Copy.pdf',
                                      'application/pdf'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-[#00A63E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#008C34]"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>PDF Berstempel CC</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3. INPUT UMAN / UPLOAD UMAN (PDF ONLY) — HANYA KATEGORI SPO */}
                    {policy.requiresSocialization && (
                    <div className="rounded-2xl border border-[#00A63E]/25 bg-[#00A63E]/[0.03] p-4 space-y-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-[#007E2E] flex items-center gap-1.5">
                            <ClipboardCheck className="w-4 h-4" />
                            <span>
                              {isAdminQr && policy.requiresControlCopy ? '3.' : '2.'} Bukti Sosialisasi UMAN (Upload PDF · Terhubung
                              ke Portal UMAN)
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Seluruh bukti kegiatan UMAN wajib diunggah dalam format PDF (.pdf) dan
                            langsung tampil di <strong>Project → Portal UMAN</strong>.
                          </p>
                        </div>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                            linkedUmand
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : 'border-amber-300 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {linkedUmand ? 'UMAN Tercatat' : 'Belum UMAN'}
                        </span>
                      </div>

                      {linkedUmand ? (
                        <div className="rounded-xl border border-emerald-200 bg-white/95 p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Tercatat di Portal UMAN</span>
                                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px]">
                                  {linkedUmand.inputMode === 'upload'
                                    ? 'Paket UMAN (PDF)'
                                    : 'Upload PDF Individual'}
                                </span>
                              </div>
                              <p className="text-xs font-bold text-slate-900 mt-1">
                                {linkedUmand.eventTitle}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {formatWibDateOnly(linkedUmand.eventDate)} · {linkedUmand.location} ·{' '}
                                {linkedUmand.participantCount} peserta · PIC: {linkedUmand.submittedBy}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveStage5DocId(null);
                                  setActiveModule('project');
                                  setProjectSubTab('umand');
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Lihat &amp; Preview di Portal UMAN</span>
                              </button>
                              {canManageUmand && !isAlreadyReleased && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCancelUmandDocId((cur) => (cur === doc.id ? null : doc.id))
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Batalkan &amp; Upload Ulang</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {linkedUmand.inputMode === 'upload' ? (
                            <p className="text-[11px] font-mono text-[#0065A4]">
                              Paket UMAN (PDF): {linkedUmand.uploadedBundleFile || '-'}
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[10px] font-mono text-slate-600 pt-1 border-t border-slate-100">
                              <span className="truncate">Undangan: {linkedUmand.undanganFile || '-'}</span>
                              <span className="truncate">Materi: {linkedUmand.materiFile || '-'}</span>
                              <span className="truncate">Absensi: {linkedUmand.absensiFile || '-'}</span>
                              <span className="truncate">
                                Notulen: {linkedUmand.notulenPdfFileName || '-'}
                              </span>
                              <span className="truncate">
                                Dokumentasi: {linkedUmand.dokumentasiFile || 'Opsional'}
                              </span>
                            </div>
                          )}

                          {isCancellingUmand && (
                            <div className="pt-2 border-t border-rose-100 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                              <input
                                type="text"
                                value={cancelReasonByDoc[doc.id] ?? ''}
                                onChange={(e) =>
                                  setCancelReasonByDoc((prev) => ({
                                    ...prev,
                                    [doc.id]: e.target.value,
                                  }))
                                }
                                placeholder="Alasan pembatalan tautan UMAN (tercatat pada Audit Log)..."
                                className="flex-1 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  cancelDocumentUmand(
                                    doc.id,
                                    linkedUmand.id,
                                    cancelReasonByDoc[doc.id] ?? ''
                                  );
                                  setCancelUmandDocId(null);
                                }}
                                className="rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                              >
                                Konfirmasi Batalkan UMAN
                              </button>
                            </div>
                          )}
                        </div>
                      ) : canManageUmand && !isAlreadyReleased ? (
                        <UmandFormPanel lockedDoc={doc} compact />
                      ) : (
                        <p className="text-xs text-slate-500 italic">
                          Menunggu upload bukti sosialisasi UMAN (PDF) oleh Admin QR, Approver, atau
                          KANIT Unit {doc.unit}.
                        </p>
                      )}
                    </div>
                    )}

                    {/* 4. HARD-GATED FINAL RELEASE BUTTON */}
                    {!isAlreadyReleased &&
                      (isAdminQr ? (
                        <div className="pt-3 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-xs space-y-1">
                            {releaseGate.ok ? (
                              <p className="text-emerald-700 font-semibold flex items-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>
                                  Seluruh syarat pengesahan terpenuhi (
                                  {[
                                    policy.signatureSummary,
                                    'Verifikasi QR',
                                    ...(policy.requiresControlCopy ? ['Pemberian Copy (CC)'] : []),
                                    ...(policy.requiresSocialization ? ['Sosialisasi Portal UMAN'] : []),
                                  ].join(', ')}
                                  ). Siap dirilis!
                                </span>
                              </p>
                            ) : (
                              <div className="text-amber-800 space-y-0.5">
                                <p className="font-bold">
                                  Dokumen belum dapat dirilis (lengkapi persyaratan berikut):
                                </p>
                                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                                  {releaseGate.missing.map((reason, idx) => (
                                    <li key={idx}>{reason}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={!releaseGate.ok}
                            onClick={() => {
                              const res = verifyAndReleaseDocument(doc.id, {
                                ccUnits: ccList,
                                linkedUmandId: linkedUmand?.id,
                              });
                              if (res.ok) setActiveStage5DocId(null);
                            }}
                            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-full bg-[#00A63E] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#008C34] disabled:opacity-45 disabled:cursor-not-allowed shadow-sm transition-all whitespace-nowrap"
                          >
                            <ShieldCheck className="w-4 h-4" />
                            <span>Rilis Dokumen Resmi</span>
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic">
                          Menunggu Admin QR menyelesaikan verifikasi pengesahan dan merilis dokumen.
                        </p>
                      ))}
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}

      {pendingApprovalConfirm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="approval-confirm-title"
          >
            <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-[#0065A4]/10 text-[#0065A4] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 id="approval-confirm-title" className="text-sm font-bold text-slate-900">
                      Konfirmasi Persetujuan Dokumen
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pastikan isi dan kelengkapan dokumen sudah sesuai sebelum disetujui.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingApprovalConfirm(null)}
                  aria-label="Tutup konfirmasi persetujuan"
                  className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs space-y-1.5">
                <p className="font-bold text-slate-900">{pendingApprovalConfirm.doc.title}</p>
                <p className="font-mono text-[11px] text-[#0065A4]">
                  {resolveCanonicalDocNumber(pendingApprovalConfirm.doc)} · Unit{' '}
                  {pendingApprovalConfirm.doc.unit}
                </p>
                <div className="pt-1.5 border-t border-slate-200/80 text-[11px] text-slate-600 space-y-0.5">
                  <p>
                    Tahap saat ini: <strong className="text-slate-800">{pendingApprovalConfirm.currentStageLabel}</strong>
                  </p>
                  <p>
                    Diteruskan ke: <strong className="text-emerald-700">{pendingApprovalConfirm.nextStageLabel}</strong>
                  </p>
                  {pendingApprovalConfirm.note.trim() && (
                    <p className="pt-1">
                      Catatan: <span className="text-slate-800">{pendingApprovalConfirm.note.trim()}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingApprovalConfirm(null)}
                  className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPendingApproval}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-2 text-xs font-semibold text-white hover:bg-[#004E82] shadow-sm"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Ya, Setujui Dokumen</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <PdfPreviewModal
        document={previewDoc}
        onClose={() => {
          setPreviewDocId(null);
          setPreviewOverrideDoc(null);
        }}
      />
    </div>
  );
};

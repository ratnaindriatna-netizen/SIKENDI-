import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileDown,
  Loader2,
  Lock,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAppStore } from '../../context/AppStore';
import type {
  HospitalDocument,
  HospitalUnit,
  KebijakanDocumentData,
  SpoCategoryType,
  SpoLevel,
  SpoRevisionRow,
} from '../../types/qr';
import {
  PENDING_DOC_NUMBER_LABEL,
  REVISION_DOC_NUMBER_LOCKED_TOOLTIP,
  REVISION_DOC_NUMBER_PLACEHOLDER,
  REVISION_ROW_DELETE_LOCKED_TOOLTIP,
  buildTitleSyncedFileName,
  canApproveForUnit,
  canDeleteRevisionRow,
  canEditRevisionContent,
  canEditRevisionDocNumber,
  canManageDocNumber,
  getInitialSubmissionStage,
  getNextDocumentNumber,
  isOfficialRevisionDocNumber,
} from '../../utils/documentLogic';
import {
  blobToBase64DataUrl,
  triggerBlobDownload,
  triggerFileDownloadFromDataUrl,
} from '../../utils/spoGenerator';
import {
  generateKebijakanDocxBlob,
  generateKebijakanPdfDataUri,
} from '../../utils/kebijakanGenerator';
import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  formatIsoDateToSlash,
  hasValidKeywords,
  isNilValue,
  parseKeywordsInput,
  resolveKebijakanApprovalDates,
  validateDocumentSubmissionOnServer,
  validateKebijakanFormForReview,
  type MissingRequiredField,
} from '../../utils/submissionValidation';
import { KebijakanOfficialPreview } from './KebijakanOfficialPreview';
import { FormalListEditor } from './FormalListEditor';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';
import { MissingFieldsJumpMenu, focusDocumentFormField } from './MissingFieldsJumpMenu';
import { getServerSyncedNow } from '../../hooks/useServerWibClock';
import { getWibDateKey } from '../../utils/wibTime';

function normalizeToDateInputValue(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'nil') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const slash = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slash) return `${slash[3]}-${slash[2]}-${slash[1]}`;
  return '';
}

type KebijakanStep = 'identitas' | 'persetujuan' | 'isi' | 'riwayat' | 'pratinjau';

const KEBIJAKAN_STEPS: Array<{ id: KebijakanStep; code: string; label: string }> = [
  { id: 'identitas', code: 'A', label: 'Identitas Kebijakan' },
  { id: 'persetujuan', code: 'B', label: 'Pengesahan Manual' },
  { id: 'isi', code: 'C', label: 'Isi Kebijakan' },
  { id: 'riwayat', code: 'D', label: 'Riwayat Perubahan' },
  { id: 'pratinjau', code: 'E', label: 'Pratinjau & Unduh' },
];

// Exact order & labels matching official MHKN Kebijakan template (POL_NUR_016_00)
const KEBIJAKAN_LEVELS: Array<{ value: SpoLevel; label: string }> = [
  { value: 'System', label: 'System' },
  { value: 'Organization', label: 'Organization' },
  { value: 'Division', label: 'Division' },
  { value: 'Department', label: 'Departement' },
];

// Exact order & labels matching official MHKN Kebijakan template (POL_NUR_016_00)
const KEBIJAKAN_CATEGORIES: SpoCategoryType[] = ['Clinical', 'Manajemen', 'Regulatory'];

export interface KebijakanBuilderEditPayload {
  title: string;
  picInputName: string;
  description: string;
  tags?: string[];
  docNumber?: string;
  revisionNumber?: string;
  revisionHistory?: SpoRevisionRow[];
  kebijakanData: KebijakanDocumentData;
  editComment: string;
}

interface KebijakanBuilderFormProps {
  selectedUnit?: HospitalUnit;
  mode?: 'create' | 'edit';
  initialDocument?: HospitalDocument;
  canEditQrApprovalDate?: boolean;
  editContextLabel?: string;
  primarySaveLabel?: string;
  secondarySaveLabel?: string;
  validateOnSave?: boolean;
  onSaveEdit?: (payload: KebijakanBuilderEditPayload) => Promise<{ ok: boolean; error?: string }>;
  onSecondarySaveEdit?: (
    payload: KebijakanBuilderEditPayload
  ) => Promise<{ ok: boolean; error?: string }>;
  onCancelEdit?: () => void;
}

export const KebijakanBuilderForm: React.FC<KebijakanBuilderFormProps> = ({
  selectedUnit,
  mode = 'create',
  initialDocument,
  canEditQrApprovalDate = false,
  editContextLabel,
  primarySaveLabel = 'Simpan Perubahan (Auto-Sinkron Word & PDF)',
  secondarySaveLabel,
  validateOnSave = false,
  onSaveEdit,
  onSecondarySaveEdit,
  onCancelEdit,
}) => {
  const { currentUser, users, documents, createDocument, jumpToDocuments, addToast } = useAppStore();

  const isEditMode = mode === 'edit' && Boolean(initialDocument);
  const initKb = initialDocument?.kebijakanData;
  const isAdminQr = canManageDocNumber(currentUser);
  const unit: HospitalUnit = initialDocument?.unit ?? selectedUnit ?? currentUser?.unit ?? 'QR';
  const canEditRevDocNumber = canEditRevisionDocNumber(currentUser);
  const canEditRevContent = canEditRevisionContent(currentUser, unit);
  const today = getWibDateKey(getServerSyncedNow());
  const [revisionLockTip, setRevisionLockTip] = useState<string | null>(null);

  const initialStage = currentUser ? getInitialSubmissionStage(currentUser) : 'kadep_review';
  const submitTargetLabel =
    initialStage === 'qr_review'
      ? 'Ajukan Langsung ke Review QR'
      : initialStage === 'kadiv_review'
      ? 'Ajukan Persetujuan Kadiv'
      : 'Ajukan Persetujuan Kadep';

  const unitApprover = useMemo(
    () =>
      users.find(
        (u) =>
          (u.role === 'kadep' || u.role === 'kadiv') && u.active && canApproveForUnit(u, unit)
      ),
    [users, unit]
  );

  const [activeStep, setActiveStep] = useState<KebijakanStep>(isEditMode ? 'isi' : 'identitas');
  const [numberingMode, setNumberingMode] = useState<'auto' | 'manual'>(
    isEditMode && isAdminQr && initialDocument?.docNumber && initialDocument.docNumber !== PENDING_DOC_NUMBER_LABEL
      ? 'manual'
      : 'auto'
  );
  const [manualDocNumber, setManualDocNumber] = useState(
    isEditMode && initialDocument?.docNumber && initialDocument.docNumber !== PENDING_DOC_NUMBER_LABEL
      ? initialDocument.docNumber
      : ''
  );
  const [expiryDate, setExpiryDate] = useState(initialDocument?.expiryDate ?? '');
  const [tagsText, setTagsText] = useState(initialDocument?.tags?.join(', ') ?? '');
  const [editComment, setEditComment] = useState('');
  const [busyAction, setBusyAction] = useState<
    'docx' | 'pdf' | 'draft' | 'submit' | 'save_edit' | 'secondary_edit' | null
  >(null);
  const [formError, setFormError] = useState('');
  const [missingFields, setMissingFields] = useState<MissingRequiredField[]>([]);
  const [previewMode, setPreviewMode] = useState<'template' | 'pdf'>('template');
  const [previewZoom, setPreviewZoom] = useState<number>(100);
  const [livePdfBlobUrl, setLivePdfBlobUrl] = useState<string | null>(null);
  const [livePdfLoading, setLivePdfLoading] = useState(false);

  // A. Identitas Kebijakan
  const [title, setTitle] = useState(initKb?.title || initialDocument?.title || '');
  const [picInputName, setPicInputName] = useState(
    initialDocument?.picInputName || initialDocument?.createdBy || currentUser?.name || ''
  );
  const [issueDate, setIssueDate] = useState(
    initKb?.issueDate || initialDocument?.documentDate || today
  );
  const [effectiveDate, setEffectiveDate] = useState(
    initKb?.effectiveDate || initialDocument?.effectiveDate || today
  );
  const [lastReviewDate, setLastReviewDate] = useState(
    normalizeToDateInputValue(initKb?.lastReviewDate)
  );
  const [reviewCycle, setReviewCycle] = useState(initKb?.reviewCycle || '3 Tahun');
  const [replacesTitle, setReplacesTitle] = useState(initKb?.replacesTitle ?? '');
  const [replacesDate, setReplacesDate] = useState(() => {
    const rawReplaces = initKb?.replacesDate || initKb?.replacesEffectiveDate;
    if (isNilValue(initKb?.replacesTitle) || isNilValue(rawReplaces)) return 'Nil';
    return normalizeToDateInputValue(rawReplaces);
  });
  const [revisionNumber, setRevisionNumber] = useState(initKb?.revisionNumber || '00');
  const [level, setLevel] = useState<SpoLevel>(initKb?.level ?? 'Organization');
  const [kebijakanCategory, setKebijakanCategory] = useState<SpoCategoryType>(
    initKb?.kebijakanCategory ?? 'Clinical'
  );

  // B. Pengesahan Manual
  const [preparedName, setPreparedName] = useState(
    initKb?.preparedBy?.name || initialDocument?.createdBy || currentUser?.name || ''
  );
  const [preparedTitle, setPreparedTitle] = useState(
    initKb?.preparedBy?.title || currentUser?.title || `Kepala Unit ${unit}`
  );
  const [reviewedName, setReviewedName] = useState(
    initKb?.reviewedBy?.name || initialDocument?.assignedApproverUnit || unitApprover?.name || ''
  );
  const [reviewedTitle, setReviewedTitle] = useState(
    initKb?.reviewedBy?.title || unitApprover?.title || 'Kepala Departemen / Kepala Divisi'
  );
  const [approvedName, setApprovedName] = useState(
    initKb?.approvedBy?.name || 'dr. Deasy Sugesty, MARS'
  );
  const [approvedTitle, setApprovedTitle] = useState(
    initKb?.approvedBy?.title || 'Direktur Mayapada Hospital Kuningan'
  );
  const [qrApprovalDate, setQrApprovalDate] = useState(initKb?.qrApprovalDate ?? '');

  // C. Isi Kebijakan (Tabel Kode Divisi dihapus sepenuhnya sesuai template resmi MHKN)
  const [policyStatement, setPolicyStatement] = useState(initKb?.policyStatement ?? '');
  const [purpose, setPurpose] = useState(initKb?.purpose ?? '');
  const [scope, setScope] = useState(initKb?.scope ?? '');
  const [definition, setDefinition] = useState(initKb?.definition ?? '');
  const [responsibility, setResponsibility] = useState(
    initKb?.responsibilities ?? initKb?.responsibility ?? ''
  );
  const [procedure, setProcedure] = useState(initKb?.procedure ?? '');
  const [relatedUnits, setRelatedUnits] = useState(initKb?.relatedUnits ?? unit);
  const [references, setReferences] = useState(initKb?.references ?? '');
  const [attachments, setAttachments] = useState(initKb?.attachments ?? '');

  useEffect(() => {
    if (isEditMode) return;
    if (unitApprover) {
      setReviewedName(unitApprover.name);
      setReviewedTitle(unitApprover.title);
    }
    setRelatedUnits(unit);
  }, [unit, unitApprover, isEditMode]);

  const liveValidation = useMemo(
    () =>
      validateKebijakanFormForReview({
        title,
        picInputName,
        issueDate,
        effectiveDate,
        lastReviewDate,
        replacesTitle,
        replacesDate: isNilValue(replacesTitle) ? 'Nil' : replacesDate,
        preparedName,
        preparedTitle,
        reviewedName,
        reviewedTitle,
        approvedName,
        approvedTitle,
        policyStatement,
        purpose,
        scope,
        definition,
        responsibility,
        procedure,
        relatedUnits,
        tagsText,
        isAdminQr,
        numberingMode,
        manualDocNumber,
      }),
    [
      title,
      picInputName,
      issueDate,
      effectiveDate,
      lastReviewDate,
      replacesTitle,
      replacesDate,
      preparedName,
      preparedTitle,
      reviewedName,
      reviewedTitle,
      approvedName,
      approvedTitle,
      policyStatement,
      purpose,
      scope,
      definition,
      responsibility,
      procedure,
      relatedUnits,
      tagsText,
      isAdminQr,
      numberingMode,
      manualDocNumber,
    ]
  );

  const missingKeySet = useMemo(
    () => new Set(missingFields.map((item) => item.key)),
    [missingFields]
  );

  const stepErrorCount = useMemo(() => {
    const counts: Record<KebijakanStep, number> = {
      identitas: 0,
      persetujuan: 0,
      isi: 0,
      riwayat: 0,
      pratinjau: 0,
    };
    const source = missingFields.length > 0 ? missingFields : liveValidation.missingFields;
    for (const item of source) {
      if (item.step === 'identitas' || item.step === 'persetujuan' || item.step === 'isi') {
        counts[item.step] += 1;
      }
    }
    return counts;
  }, [missingFields, liveValidation.missingFields]);

  const kebijakanStepLabels = useMemo(
    () => ({
      identitas: 'Tab A · Identitas Kebijakan',
      persetujuan: 'Tab B · Pengesahan Manual',
      isi: 'Tab C · Isi Kebijakan',
    }),
    []
  );

  const jumpToField = (field: MissingRequiredField) => {
    if (field.step === 'identitas' || field.step === 'persetujuan' || field.step === 'isi') {
      setActiveStep(field.step);
    }
    focusDocumentFormField(field.key);
  };

  const jumpToIncompleteStep = (
    step: 'identitas' | 'persetujuan' | 'isi' | 'berkas',
    firstField?: MissingRequiredField
  ) => {
    if (step === 'identitas' || step === 'persetujuan' || step === 'isi') {
      setActiveStep(step);
    }
    if (firstField) {
      focusDocumentFormField(firstField.key);
    }
  };

  const clearFieldError = (key: string) => {
    setMissingFields((prev) => {
      if (!prev.some((f) => f.key === key)) return prev;
      const next = prev.filter((f) => f.key !== key);
      if (next.length === 0) {
        setFormError('');
      }
      return next;
    });
  };

  const fieldInputClass = (key: string, base: string) =>
    missingKeySet.has(key)
      ? `${base} border-rose-400 bg-rose-50/40 focus:border-rose-500`
      : `${base} border-slate-200 bg-white focus:border-[#0065A4]`;

  const autoPreview = useMemo(() => {
    const year = effectiveDate ? new Date(effectiveDate).getFullYear() : new Date().getFullYear();
    return getNextDocumentNumber(documents, 'Kebijakan', unit, year);
  }, [documents, unit, effectiveDate]);

  const displayDocNumber = isAdminQr
    ? numberingMode === 'manual' && manualDocNumber.trim()
      ? manualDocNumber.trim()
      : isEditMode && isOfficialRevisionDocNumber(initialDocument?.docNumber)
      ? initialDocument!.docNumber.trim()
      : autoPreview.docNumber
    : isEditMode && isOfficialRevisionDocNumber(initialDocument?.docNumber)
    ? initialDocument!.docNumber.trim()
    : PENDING_DOC_NUMBER_LABEL;

  const effectiveRevisionNumber = isAdminQr
    ? revisionNumber.trim() || '00'
    : initKb?.revisionNumber || '00';

  // D. Riwayat Perubahan: Nomor Dokumen khusus Admin QR; Nomor Revisi & Isi Perubahan bisa diisi Kanit/Kadep/Kadiv/Admin QR
  const [revisionHistory, setRevisionHistory] = useState<SpoRevisionRow[]>(
    initKb?.revisionHistory && initKb.revisionHistory.length > 0
      ? initKb.revisionHistory.map((row) => ({
          ...row,
          docNumber: isOfficialRevisionDocNumber(row.docNumber) ? row.docNumber.trim() : '',
        }))
      : [
          {
            id: 'keb-rev-1',
            docNumber: '',
            revisionNumber: '00',
            changeSummary: '',
          },
        ]
  );

  const kebijakanData: KebijakanDocumentData = useMemo(
    () => ({
      title: title.trim(),
      docNumber: displayDocNumber,
      unit,
      issueDate,
      effectiveDate,
      lastReviewDate: lastReviewDate.trim(),
      reviewCycle: reviewCycle.trim() || '3 Tahun',
      replacesTitle: replacesTitle.trim(),
      replacesDate: isNilValue(replacesTitle) ? 'Nil' : replacesDate.trim(),
      replacesEffectiveDate: isNilValue(replacesTitle) ? 'Nil' : replacesDate.trim(),
      revisionNumber: effectiveRevisionNumber,
      level,
      kebijakanCategory,
      preparedBy: { name: preparedName.trim(), title: preparedTitle.trim() },
      reviewedBy: { name: reviewedName.trim(), title: reviewedTitle.trim() },
      approvedBy: { name: approvedName.trim(), title: approvedTitle.trim() },
      policyStatement,
      purpose,
      scope,
      definition,
      responsibility,
      responsibilities: responsibility,
      procedure,
      relatedUnits,
      includeUnitCodeTable: false,
      includeCodeReferenceTable: false,
      references: references.trim(),
      attachments: attachments.trim(),
      qrApprovalDate: qrApprovalDate.trim() || initKb?.qrApprovalDate,
      approvalDates: initKb?.approvalDates,
      qrApprovalDateUpdatedBy: initKb?.qrApprovalDateUpdatedBy,
      qrApprovalDateUpdatedAt: initKb?.qrApprovalDateUpdatedAt,
      revisionHistory: revisionHistory.map((row) => ({
        ...row,
        docNumber: isOfficialRevisionDocNumber(row.docNumber)
          ? row.docNumber.trim()
          : canEditRevDocNumber && isOfficialRevisionDocNumber(displayDocNumber)
          ? displayDocNumber
          : '',
        revisionNumber: row.revisionNumber || '00',
      })),
    }),
    [
      title,
      displayDocNumber,
      unit,
      issueDate,
      effectiveDate,
      lastReviewDate,
      reviewCycle,
      replacesTitle,
      replacesDate,
      effectiveRevisionNumber,
      level,
      kebijakanCategory,
      preparedName,
      preparedTitle,
      reviewedName,
      reviewedTitle,
      approvedName,
      approvedTitle,
      policyStatement,
      purpose,
      scope,
      definition,
      responsibility,
      procedure,
      relatedUnits,
      references,
      attachments,
      qrApprovalDate,
      initKb?.qrApprovalDate,
      initKb?.approvalDates,
      initKb?.qrApprovalDateUpdatedBy,
      initKb?.qrApprovalDateUpdatedAt,
      revisionHistory,
      canEditRevDocNumber,
    ]
  );

  // Live PDF preview blob in Step E
  useEffect(() => {
    if (activeStep !== 'pratinjau' || previewMode !== 'pdf') return;
    let cancelled = false;
    let createdUrl: string | null = null;
    setLivePdfLoading(true);
    generateKebijakanPdfDataUri(kebijakanData)
      .then((dataUri) => {
        if (cancelled) return;
        const commaIdx = dataUri.indexOf(',');
        const b64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
        const binStr = atob(b64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'application/pdf' });
        createdUrl = URL.createObjectURL(blob);
        setLivePdfBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setLivePdfBlobUrl(null);
      })
      .finally(() => {
        if (!cancelled) setLivePdfLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [activeStep, previewMode, kebijakanData]);

  const addRevisionRow = () => {
    if (!canEditRevContent) return;
    setRevisionHistory((prev) => [
      ...prev,
      {
        id: `keb-rev-${Date.now()}`,
        docNumber: canEditRevDocNumber && isOfficialRevisionDocNumber(displayDocNumber)
          ? displayDocNumber
          : '',
        revisionNumber: String(prev.length).padStart(2, '0'),
        changeSummary: '',
      },
    ]);
  };

  const updateRevisionRow = (id: string, field: keyof Omit<SpoRevisionRow, 'id'>, value: string) => {
    if (field === 'docNumber' && !canEditRevDocNumber) return;
    if (!canEditRevContent) return;
    setRevisionHistory((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const removeRevisionRow = (id: string) => {
    if (!canEditRevContent) return;
    setRevisionHistory((prev) => {
      const targetRow = prev.find((row) => row.id === id);
      if (!targetRow) return prev;
      if (!canDeleteRevisionRow(currentUser, targetRow, prev.length, unit)) {
        return prev;
      }
      return prev.filter((row) => row.id !== id);
    });
  };

  const handleDownloadWord = async () => {
    setFormError('');
    setBusyAction('docx');
    try {
      const blob = await generateKebijakanDocxBlob(kebijakanData);
      const downloadName = buildTitleSyncedFileName(
        kebijakanData.title || 'Draft Kebijakan MHKN',
        undefined,
        '.docx'
      );
      triggerBlobDownload(blob, downloadName);
      addToast({
        type: 'success',
        title: 'File Word (.docx) Kebijakan Berhasil Diunduh',
        description: `${downloadName} sesuai format template resmi Kebijakan Mayapada Hospital Kuningan.`,
      });
    } catch {
      setFormError('Terjadi kendala saat membuat berkas Word (.docx) Kebijakan. Silakan coba lagi.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async () => {
    setFormError('');
    setBusyAction('pdf');
    try {
      const dataUri = await generateKebijakanPdfDataUri(kebijakanData);
      const downloadName = buildTitleSyncedFileName(
        kebijakanData.title || 'Draft Kebijakan MHKN',
        undefined,
        '.pdf'
      );
      triggerFileDownloadFromDataUrl(dataUri, downloadName);
      addToast({
        type: 'success',
        title: 'File PDF (.pdf) Kebijakan Berhasil Diunduh',
        description: `${downloadName} sinkron 1:1 dengan template resmi Word Kebijakan MHKN.`,
      });
    } catch {
      setFormError('Terjadi kendala saat membuat berkas PDF (.pdf) Kebijakan. Silakan coba lagi.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveOrSubmit = async (saveAsDraft: boolean) => {
    setFormError('');

    const parsedTags = parseKeywordsInput(tagsText).map((t) => t.toLowerCase());
    if (saveAsDraft && parsedTags.length === 0) {
      const tagMissing: MissingRequiredField[] = [
        { key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' },
      ];
      setMissingFields(tagMissing);
      setFormError('Kata Kunci Pencarian wajib diisi sebelum menyimpan dokumen.');
      setActiveStep('identitas');
      addToast({
        type: 'warning',
        title: 'Kata Kunci Pencarian Wajib Diisi',
        description: 'Silakan isi minimal satu kata kunci pencarian (pisahkan dengan koma) sebelum menyimpan draft.',
      });
      return;
    }

    if (!saveAsDraft) {
      const validation = validateKebijakanFormForReview({
        title,
        picInputName,
        issueDate,
        effectiveDate,
        lastReviewDate,
        replacesTitle,
        replacesDate: isNilValue(replacesTitle) ? 'Nil' : replacesDate,
        preparedName,
        preparedTitle,
        reviewedName,
        reviewedTitle,
        approvedName,
        approvedTitle,
        policyStatement,
        purpose,
        scope,
        definition,
        responsibility,
        procedure,
        relatedUnits,
        tagsText,
        isAdminQr,
        numberingMode,
        manualDocNumber,
      });

      if (!validation.ok) {
        setMissingFields(validation.missingFields);
        setFormError(validation.message || INCOMPLETE_REVIEW_ERROR_MESSAGE);
        const firstStep = validation.missingFields[0]?.step;
        if (firstStep === 'identitas' || firstStep === 'persetujuan' || firstStep === 'isi') {
          setActiveStep(firstStep);
        }
        addToast({
          type: 'warning',
          title: 'Dokumen Belum Lengkap untuk Diajukan Review',
          description: validation.message || INCOMPLETE_REVIEW_ERROR_MESSAGE,
        });
        return;
      }
      setMissingFields([]);
    } else {
      setMissingFields([]);
    }

    setBusyAction(saveAsDraft ? 'draft' : 'submit');
    try {
      const rawTitle = title.trim();
      const docDisplayTitle = rawTitle || 'Draft Kebijakan (Judul Belum Diisi)';
      const adminManualDocNumber = isAdminQr
        ? numberingMode === 'manual' && manualDocNumber.trim()
          ? manualDocNumber.trim()
          : undefined
        : undefined;

      const finalKebijakanData: KebijakanDocumentData = {
        ...kebijakanData,
        title: rawTitle,
        docNumber: isAdminQr ? displayDocNumber : PENDING_DOC_NUMBER_LABEL,
        revisionNumber: isAdminQr ? effectiveRevisionNumber : '00',
        includeUnitCodeTable: false,
        includeCodeReferenceTable: false,
        revisionHistory: canEditRevContent
          ? kebijakanData.revisionHistory.map((row) => ({
              ...row,
              docNumber: canEditRevDocNumber
                ? isOfficialRevisionDocNumber(row.docNumber)
                  ? row.docNumber.trim()
                  : ''
                : '',
            }))
          : [],
      };

      const syncedWordName = buildTitleSyncedFileName(docDisplayTitle, undefined, '.docx');
      const syncedPdfName = buildTitleSyncedFileName(docDisplayTitle, undefined, '.pdf');

      // Backend validation check before review submission
      if (!saveAsDraft && currentUser) {
        const serverCheck = await validateDocumentSubmissionOnServer(
          {
            category: 'Kebijakan',
            title: rawTitle,
            unit,
            docNumber: isAdminQr ? displayDocNumber : PENDING_DOC_NUMBER_LABEL,
            stage: 'draft',
            picInputName: picInputName.trim(),
            createdBy: currentUser.name,
            documentDate: issueDate,
            effectiveDate,
            wordFileName: syncedWordName,
            pdfFileName: syncedPdfName,
            tags: parsedTags,
            kebijakanData: finalKebijakanData,
          },
          {
            id: currentUser.id,
            role: currentUser.role,
            unit: currentUser.unit,
            managedUnits: currentUser.managedUnits,
            active: currentUser.active,
          },
          { isNewSubmission: true }
        );

        if (!serverCheck.ok) {
          setMissingFields(serverCheck.missingFields);
          setFormError(serverCheck.message || INCOMPLETE_REVIEW_ERROR_MESSAGE);
          const firstStep = serverCheck.missingFields[0]?.step;
          if (firstStep === 'identitas' || firstStep === 'persetujuan' || firstStep === 'isi') {
            setActiveStep(firstStep);
          }
          addToast({
            type: 'warning',
            title: 'Pengajuan Review Ditolak oleh Validasi Server',
            description: serverCheck.message || INCOMPLETE_REVIEW_ERROR_MESSAGE,
          });
          return;
        }
      }

      const [docxBlob, pdfDataUri] = await Promise.all([
        generateKebijakanDocxBlob(finalKebijakanData),
        generateKebijakanPdfDataUri(finalKebijakanData),
      ]);
      const docxDataUrl = await blobToBase64DataUrl(docxBlob);
      const pdfBase64Raw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;

      const tags = tagsText
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      const res = createDocument({
        inputType: 'baru',
        category: 'Kebijakan',
        unit,
        title: docDisplayTitle,
        description:
          policyStatement.trim() ||
          purpose.trim() ||
          `Kebijakan Resmi Unit ${unit} (${kebijakanCategory} / ${level}) — Mayapada Hospital Kuningan.`,
        tags:
          tags.length > 0
            ? tags
            : ['kebijakan', unit.toLowerCase(), kebijakanCategory.toLowerCase(), level.toLowerCase()],
        manualDocNumber: adminManualDocNumber,
        revisionNumber: isAdminQr ? effectiveRevisionNumber : '00',
        documentDate: issueDate,
        effectiveDate,
        expiryDate: isAdminQr ? expiryDate : '',
        wordFileName: syncedWordName,
        wordFileBase64: docxDataUrl,
        pdfFileName: syncedPdfName,
        pdfFileBase64: pdfBase64Raw,
        assignedApproverUnit: reviewedName.trim() || `Kadep / Kadiv Pembina ${unit}`,
        picInputName: picInputName.trim(),
        saveAsDraft,
        kebijakanData: finalKebijakanData,
      });

      if (!res.ok) {
        setFormError(res.error ?? 'Gagal menyimpan dokumen Kebijakan.');
        return;
      }

      jumpToDocuments('approvals');
    } catch {
      setFormError('Gagal menghasilkan pasangan berkas Word & PDF Kebijakan.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEditAction = async (isSecondary: boolean) => {
    const handler = isSecondary ? onSecondarySaveEdit : onSaveEdit;
    if (!handler) return;
    setFormError('');

    const parsedTags = parseKeywordsInput(tagsText).map((t) => t.toLowerCase());
    const shouldValidate = validateOnSave || isSecondary;
    if (shouldValidate) {
      const validation = validateKebijakanFormForReview({
        title,
        picInputName,
        issueDate,
        effectiveDate,
        lastReviewDate,
        replacesTitle,
        replacesDate: isNilValue(replacesTitle) ? 'Nil' : replacesDate,
        preparedName,
        preparedTitle,
        reviewedName,
        reviewedTitle,
        approvedName,
        approvedTitle,
        policyStatement,
        purpose,
        scope,
        definition,
        responsibility,
        procedure,
        relatedUnits,
        tagsText,
        isAdminQr,
        numberingMode,
        manualDocNumber,
      });
      if (!validation.ok) {
        setMissingFields(validation.missingFields);
        setFormError(validation.message || INCOMPLETE_REVIEW_ERROR_MESSAGE);
        const firstStep = validation.missingFields[0]?.step;
        if (firstStep === 'identitas' || firstStep === 'persetujuan' || firstStep === 'isi') {
          setActiveStep(firstStep);
        }
        return;
      }
      setMissingFields([]);
    } else if (!hasValidKeywords(tagsText)) {
      setMissingFields([{ key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' }]);
      setFormError('Kata Kunci Pencarian wajib diisi sebelum menyimpan perubahan dokumen.');
      setActiveStep('identitas');
      return;
    }

    if (!title.trim()) {
      setFormError('Judul Kebijakan tidak boleh kosong.');
      setActiveStep('identitas');
      return;
    }

    setBusyAction(isSecondary ? 'secondary_edit' : 'save_edit');
    try {
      const cleanTitle = title.trim();
      const nextData: KebijakanDocumentData = {
        ...kebijakanData,
        title: cleanTitle,
        includeUnitCodeTable: false,
        includeCodeReferenceTable: false,
        ...(canEditQrApprovalDate && isAdminQr
          ? { qrApprovalDate: qrApprovalDate.trim() || undefined }
          : {}),
      };
      const res = await handler({
        title: cleanTitle,
        picInputName: picInputName.trim(),
        description:
          policyStatement.trim() || purpose.trim() || initialDocument?.description || '',
        tags: parsedTags,
        docNumber: isAdminQr ? displayDocNumber : undefined,
        revisionNumber: isAdminQr ? effectiveRevisionNumber : undefined,
        revisionHistory: canEditRevContent ? nextData.revisionHistory : undefined,
        kebijakanData: nextData,
        editComment: editComment.trim(),
      });
      if (!res.ok) {
        setFormError(res.error || 'Gagal menyimpan perubahan dokumen Kebijakan.');
      } else {
        setEditComment('');
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Validation Summary Banner with 1-Click Jump Menu when submission blocked */}
      {formError && (
        missingFields.length > 0 ? (
          <MissingFieldsJumpMenu
            missingFields={missingFields}
            stepLabels={kebijakanStepLabels}
            activeStep={activeStep}
            variant="error"
            headline={formError}
            onJumpToStep={jumpToIncompleteStep}
            onJumpToField={jumpToField}
          />
        ) : (
          <div
            role="alert"
            className="rounded-2xl border border-rose-300 bg-rose-50/95 p-4 text-xs text-rose-800 shadow-xs"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="font-bold text-rose-900">{formError}</p>
            </div>
          </div>
        )
      )}

      {/* 5-Section Step Navigation */}
      <HorizontalScrollContainer
        controlsVariant="inline"
        ariaLabel="Navigasi langkah formulir Kebijakan"
      >
        <div className="ios-segmented p-1.5 flex items-center gap-1">
          {KEBIJAKAN_STEPS.map((step) => {
            const isActive = activeStep === step.id;
            const errCnt = stepErrorCount[step.id];
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveStep(step.id)}
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-gradient-to-r from-[#0065A4] to-[#0284C7] text-white shadow-sm'
                    : errCnt > 0
                    ? 'text-rose-700 bg-rose-50/80 hover:bg-rose-100/80'
                    : 'text-slate-600 hover:bg-white/60 hover:text-[#0065A4]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center font-mono text-[11px] font-bold ${
                    isActive
                      ? 'bg-white/25 text-white'
                      : errCnt > 0
                      ? 'bg-rose-600 text-white'
                      : 'bg-[#0065A4]/10 text-[#0065A4]'
                  }`}
                >
                  {errCnt > 0 && !isActive ? errCnt : step.code}
                </span>
                <span>{step.label}</span>
              </button>
            );
          })}
        </div>
      </HorizontalScrollContainer>

      {/* SECTION A: IDENTITAS KEBIJAKAN */}
      {activeStep === 'identitas' && (
        <section className="glass-panel p-5 sm:p-6 space-y-5">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">
              A. Identitas Dokumen Kebijakan (Format Resmi Mayapada Hospital Kuningan)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Kolom bertanda <span className="text-rose-600 font-bold">*</span> wajib diisi sebelum
              mengajukan dokumen untuk review. Anda tetap dapat menyimpan sebagai Draft sementara.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div data-field-key="title" className="lg:col-span-2">
              <label htmlFor="keb-title" className="block text-xs font-semibold text-slate-700">
                Judul Kebijakan <span className="text-rose-600">*</span>
              </label>
              <input
                id="keb-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  clearFieldError('title');
                }}
                placeholder="Contoh: Kebijakan Pengendalian Dokumen Terintegrasi Mayapada Hospital Kuningan"
                className={fieldInputClass(
                  'title',
                  'mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none'
                )}
              />
              {missingKeySet.has('title') && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Judul Kebijakan wajib diisi sebelum mengajukan review.
                </p>
              )}
            </div>

            <div data-field-key="picInputName">
              <label htmlFor="keb-pic" className="block text-xs font-bold text-slate-800">
                PIC PENGINPUT DOKUMEN <span className="text-rose-600">*</span>
              </label>
              <input
                id="keb-pic"
                type="text"
                value={picInputName}
                onChange={(e) => {
                  setPicInputName(e.target.value);
                  clearFieldError('picInputName');
                }}
                placeholder="Nama Lengkap beserta gelar"
                className={fieldInputClass(
                  'picInputName',
                  'mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none'
                )}
              />
              {missingKeySet.has('picInputName') && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  PIC Penginput Dokumen wajib diisi.
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor Dokumen Kebijakan{' '}
                {isAdminQr ? (
                  numberingMode === 'manual' ? (
                    <>
                      (Mode Manual) <span className="text-rose-600">*</span>
                    </>
                  ) : (
                    '(Wewenang Admin QR)'
                  )
                ) : (
                  '(Khusus Admin QR)'
                )}
              </span>
              {isAdminQr ? (
                <>
                  <div className="flex items-center gap-4 text-xs mb-2">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={numberingMode === 'auto'}
                        onChange={() => {
                          setNumberingMode('auto');
                          clearFieldError('manualDocNumber');
                        }}
                        className="accent-[#0065A4]"
                      />
                      <span>Otomatis</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={numberingMode === 'manual'}
                        onChange={() => setNumberingMode('manual')}
                        className="accent-[#0065A4]"
                      />
                      <span>Manual</span>
                    </label>
                  </div>
                  {numberingMode === 'auto' ? (
                    <div className="rounded-xl border border-[#0065A4]/20 bg-[#F0F6FC] px-3.5 py-2 font-mono text-sm font-bold text-[#0065A4]">
                      {autoPreview.docNumber}
                    </div>
                  ) : (
                    <div data-field-key="manualDocNumber">
                      <input
                        type="text"
                        value={manualDocNumber}
                        onChange={(e) => {
                          setManualDocNumber(e.target.value);
                          clearFieldError('manualDocNumber');
                        }}
                        placeholder="KEB/MHKN/QRM/001-00"
                        className={fieldInputClass(
                          'manualDocNumber',
                          'w-full rounded-xl border px-3.5 py-2 font-mono text-sm text-slate-900 focus:outline-none'
                        )}
                      />
                      {missingKeySet.has('manualDocNumber') && (
                        <p className="mt-1 text-[11px] font-medium text-rose-600">
                          Nomor Dokumen wajib diisi pada mode manual.
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/75 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-900">
                  <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    <strong className="font-mono">{PENDING_DOC_NUMBER_LABEL}</strong> — Nomor
                    dokumen resmi hanya dapat diinput dan diubah oleh <strong>Admin QR</strong>.
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Unit / Departemen Pemilik
              </label>
              <input
                type="text"
                readOnly
                value={unit}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div data-field-key="issueDate">
              <label htmlFor="keb-issue" className="block text-xs font-semibold text-slate-700">
                Tanggal Terbit <span className="text-rose-600">*</span>
              </label>
              <input
                id="keb-issue"
                type="date"
                value={issueDate}
                onChange={(e) => {
                  setIssueDate(e.target.value);
                  clearFieldError('issueDate');
                }}
                className={fieldInputClass(
                  'issueDate',
                  'mt-1.5 w-full rounded-xl border px-3 py-2 font-mono text-sm focus:outline-none'
                )}
              />
              {missingKeySet.has('issueDate') && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Tanggal Terbit wajib diisi.
                </p>
              )}
            </div>
            <div data-field-key="effectiveDate">
              <label htmlFor="keb-effective" className="block text-xs font-semibold text-slate-700">
                Tanggal Efektif (Baru) <span className="text-rose-600">*</span>
              </label>
              <input
                id="keb-effective"
                type="date"
                value={effectiveDate}
                onChange={(e) => {
                  setEffectiveDate(e.target.value);
                  clearFieldError('effectiveDate');
                }}
                className={fieldInputClass(
                  'effectiveDate',
                  'mt-1.5 w-full rounded-xl border px-3 py-2 font-mono text-sm focus:outline-none'
                )}
              />
              {missingKeySet.has('effectiveDate') && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Tanggal Efektif (Baru) wajib diisi.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="keb-expiry" className="block text-xs font-semibold text-slate-700">
                Tanggal Kadaluarsa{' '}
                {!isAdminQr && <span className="text-slate-400 font-normal">(Khusus Admin QR)</span>}
              </label>
              {isAdminQr ? (
                <input
                  id="keb-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm focus:border-[#0065A4] focus:outline-none"
                />
              ) : (
                <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Ditetapkan oleh Admin QR</span>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label htmlFor="keb-rev" className="block text-xs font-semibold text-slate-700">
                Nomor Revisi {!isAdminQr && '(Admin QR)'}
              </label>
              {isAdminQr ? (
                <input
                  id="keb-rev"
                  type="text"
                  value={revisionNumber}
                  onChange={(e) => setRevisionNumber(e.target.value)}
                  placeholder="00"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm focus:border-[#0065A4] focus:outline-none"
                />
              ) : (
                <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-600 flex items-center justify-between gap-2">
                  <span>00 (Admin QR)</span>
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </div>
              )}
            </div>

            {/* TINGKAT : checklist synced 1:1 with official MHKN template */}
            <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <legend className="px-1 text-xs font-bold text-slate-800">
                TINGKAT : <span className="text-rose-600">*</span>
              </legend>
              <div className="mt-1 space-y-1.5">
                {KEBIJAKAN_LEVELS.map((lvl) => {
                  const selected = level === lvl.value;
                  return (
                    <label
                      key={lvl.value}
                      className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#0065A4]/10 font-bold text-[#004E82]'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      <input
                        type="radio"
                        name="keb-level-checklist"
                        value={lvl.value}
                        checked={selected}
                        onChange={() => setLevel(lvl.value)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`inline-flex items-center justify-center w-3.5 h-3.5 border text-[10px] leading-none shrink-0 ${
                          selected
                            ? 'border-[#004E82] bg-[#0065A4] text-white'
                            : 'border-slate-500 bg-white text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                      <span>{lvl.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* KATEGORI: checklist synced 1:1 with official MHKN template */}
            <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <legend className="px-1 text-xs font-bold text-slate-800">
                KATEGORI: <span className="text-rose-600">*</span>
              </legend>
              <div className="mt-1 space-y-1.5">
                {KEBIJAKAN_CATEGORIES.map((cat) => {
                  const selected = kebijakanCategory === cat;
                  return (
                    <label
                      key={cat}
                      className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#0065A4]/10 font-bold text-[#004E82]'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      <input
                        type="radio"
                        name="keb-cat-checklist"
                        value={cat}
                        checked={selected}
                        onChange={() => setKebijakanCategory(cat)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`inline-flex items-center justify-center w-3.5 h-3.5 border text-[10px] leading-none shrink-0 ${
                          selected
                            ? 'border-[#004E82] bg-[#0065A4] text-white'
                            : 'border-slate-500 bg-white text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                      <span>{cat}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* SIKLUS REVIEW checklist synced 1:1 with official MHKN template */}
            <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <legend className="px-1 text-xs font-bold text-slate-800">
                SIKLUS REVIEW <span className="text-rose-600">*</span>
              </legend>
              <div className="mt-1 space-y-1.5">
                {(['1 Tahun', '3 Tahun'] as const).map((cycleOpt) => {
                  const selected = reviewCycle === cycleOpt;
                  return (
                    <label
                      key={cycleOpt}
                      className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#0065A4]/10 font-bold text-[#004E82]'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      <input
                        type="radio"
                        name="keb-cycle-checklist"
                        value={cycleOpt}
                        checked={selected}
                        onChange={() => setReviewCycle(cycleOpt)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`inline-flex items-center justify-center w-3.5 h-3.5 border text-[10px] leading-none shrink-0 ${
                          selected
                            ? 'border-[#004E82] bg-[#0065A4] text-white'
                            : 'border-slate-500 bg-white text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                      <span>{cycleOpt}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="keb-replaces-title" className="block text-xs font-semibold text-slate-700">
                  Mengganti Dokumen <span className="text-rose-600">*</span>
                </label>
                {isNilValue(replacesTitle) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setReplacesTitle('');
                      setReplacesDate('');
                      clearFieldError('replacesTitle');
                      clearFieldError('replacesDate');
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:border-[#0065A4]/40 hover:text-[#0065A4] transition-colors"
                  >
                    Ada Dokumen Lama
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setReplacesTitle('Nil');
                      setReplacesDate('Nil');
                      clearFieldError('replacesTitle');
                      clearFieldError('replacesDate');
                    }}
                    className="rounded-lg border border-[#0065A4]/25 bg-[#F0F6FC] px-2 py-0.5 text-[10.5px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                  >
                    Isi Nil
                  </button>
                )}
              </div>
              <input
                id="keb-replaces-title"
                data-field-key="replacesTitle"
                type="text"
                value={replacesTitle}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setReplacesTitle(nextVal);
                  clearFieldError('replacesTitle');
                  if (isNilValue(nextVal)) {
                    setReplacesDate('Nil');
                    clearFieldError('replacesDate');
                  } else if (isNilValue(replacesDate)) {
                    setReplacesDate('');
                  }
                }}
                placeholder="Judul/nomor dokumen lama (atau klik Isi Nil)"
                className={fieldInputClass(
                  'replacesTitle',
                  'mt-1.5 w-full rounded-xl border px-3 py-2 text-sm focus:outline-none'
                )}
              />
              {isNilValue(replacesTitle) ? (
                <p className="mt-1 text-[10.5px] text-slate-500">
                  Diisi <strong className="font-mono text-slate-700">Nil</strong> — tidak menggantikan dokumen lama.
                </p>
              ) : (
                missingKeySet.has('replacesTitle') && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">
                    Mengganti Dokumen wajib diisi (atau klik Isi Nil jika dokumen baru).
                  </p>
                )
              )}
            </div>
            <div data-field-key="replacesDate">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="keb-replaces-date" className="block text-xs font-semibold text-slate-700">
                  Tanggal Efektif Dokumen (Lama) <span className="text-rose-600">*</span>
                </label>
                {!isNilValue(replacesTitle) && (
                  <button
                    type="button"
                    onClick={() => {
                      setReplacesTitle('Nil');
                      setReplacesDate('Nil');
                      clearFieldError('replacesTitle');
                      clearFieldError('replacesDate');
                    }}
                    className="rounded-lg border border-[#0065A4]/25 bg-[#F0F6FC] px-2 py-0.5 text-[10.5px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                  >
                    Isi Nil
                  </button>
                )}
              </div>
              {isNilValue(replacesTitle) || isNilValue(replacesDate) ? (
                <>
                  <div
                    id="keb-replaces-date"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-sm font-semibold text-slate-700 flex items-center justify-between gap-2"
                  >
                    <span>Nil</span>
                    <span className="text-[10px] font-sans font-semibold text-slate-500">
                      Otomatis Nil
                    </span>
                  </div>
                  <p className="mt-1 text-[10.5px] text-slate-500">
                    Otomatis bernilai <strong className="font-mono text-slate-700">Nil</strong> karena tidak menggantikan dokumen lama.
                  </p>
                </>
              ) : (
                <>
                  <input
                    id="keb-replaces-date"
                    type="date"
                    value={replacesDate}
                    onChange={(e) => {
                      setReplacesDate(e.target.value);
                      clearFieldError('replacesDate');
                    }}
                    className={fieldInputClass(
                      'replacesDate',
                      'mt-1.5 w-full rounded-xl border px-3 py-2 font-mono text-sm focus:outline-none'
                    )}
                  />
                  {missingKeySet.has('replacesDate') && (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      Tanggal Efektif Dokumen (Lama) wajib diisi dengan format tanggal yang valid.
                    </p>
                  )}
                </>
              )}
            </div>
            <div data-field-key="lastReviewDate">
              <label htmlFor="keb-last-review" className="block text-xs font-semibold text-slate-700">
                Tanggal Terakhir Review <span className="text-rose-600">*</span>
              </label>
              <input
                id="keb-last-review"
                type="date"
                value={lastReviewDate}
                onChange={(e) => {
                  setLastReviewDate(e.target.value);
                  clearFieldError('lastReviewDate');
                }}
                className={fieldInputClass(
                  'lastReviewDate',
                  'mt-1.5 w-full rounded-xl border px-3 py-2 font-mono text-sm focus:outline-none'
                )}
              />
              {missingKeySet.has('lastReviewDate') && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Tanggal Terakhir Review wajib diisi sebelum mengajukan review.
                </p>
              )}
            </div>
          </div>

          <div data-field-key="tags">
            <label htmlFor="keb-tags" className="block text-xs font-semibold text-slate-700">
              Kata Kunci Pencarian (pisahkan dengan koma) <span className="text-rose-600">*</span>
            </label>
            <input
              id="keb-tags"
              type="text"
              required
              value={tagsText}
              onChange={(e) => {
                setTagsText(e.target.value);
                clearFieldError('tags');
              }}
              placeholder="kebijakan, kendali dokumen, nomor dokumen, regulasi"
              className={fieldInputClass(
                'tags',
                'mt-1.5 w-full rounded-xl border px-3.5 py-2 text-sm focus:outline-none'
              )}
            />
            {missingKeySet.has('tags') && (
              <p className="mt-1 text-[11px] font-medium text-rose-600">
                Kata Kunci Pencarian wajib diisi (minimal 1 kata kunci, pisahkan dengan koma).
              </p>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setActiveStep('persetujuan')}
              className="rounded-full bg-[#0065A4] px-5 py-2 text-xs font-semibold text-white hover:bg-[#004E82]"
            >
              Lanjut ke B. Pengesahan Manual →
            </button>
          </div>
        </section>
      )}

      {/* SECTION B: PENGESAHAN MANUAL */}
      {activeStep === 'persetujuan' && (
        <section className="glass-panel p-5 sm:p-6 space-y-5">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">
              B. Pengesahan Dokumen Kebijakan (Tabel APPROVAL Resmi MHKN)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Seluruh nama dan jabatan penandatangan wajib dilengkapi sebelum mengajukan dokumen untuk review.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white/80 p-4 space-y-3">
              <span className="text-xs font-bold text-[#0065A4]">1. Disiapkan oleh (Unit)</span>
              <div data-field-key="preparedName">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Nama Lengkap <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={preparedName}
                  onChange={(e) => {
                    setPreparedName(e.target.value);
                    clearFieldError('preparedName');
                  }}
                  className={fieldInputClass(
                    'preparedName',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
                {missingKeySet.has('preparedName') && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">Nama penyusun wajib diisi.</p>
                )}
              </div>
              <div data-field-key="preparedTitle">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Jabatan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={preparedTitle}
                  onChange={(e) => {
                    setPreparedTitle(e.target.value);
                    clearFieldError('preparedTitle');
                  }}
                  className={fieldInputClass(
                    'preparedTitle',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
                {missingKeySet.has('preparedTitle') && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">Jabatan penyusun wajib diisi.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white/80 p-4 space-y-3">
              <span className="text-xs font-bold text-[#0065A4]">2. Ditinjau oleh (Kadep / Kadiv)</span>
              <div data-field-key="reviewedName">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Nama Lengkap <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={reviewedName}
                  onChange={(e) => {
                    setReviewedName(e.target.value);
                    clearFieldError('reviewedName');
                  }}
                  placeholder="Nama Kadep / Kadiv Pembina"
                  className={fieldInputClass(
                    'reviewedName',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
                {missingKeySet.has('reviewedName') && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">Nama peninjau wajib diisi.</p>
                )}
              </div>
              <div data-field-key="reviewedTitle">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Jabatan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={reviewedTitle}
                  onChange={(e) => {
                    setReviewedTitle(e.target.value);
                    clearFieldError('reviewedTitle');
                  }}
                  className={fieldInputClass(
                    'reviewedTitle',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
                {missingKeySet.has('reviewedTitle') && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">Jabatan peninjau wajib diisi.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-[#0065A4]/25 bg-[#F0F6FC]/50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#004E82]">
                  3. Ditetapkan oleh (Direktur) <span className="text-rose-600">*</span>
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#0065A4] border border-[#0065A4]/20">
                  TTD Wajib
                </span>
              </div>
              <div data-field-key="approvedName">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Nama Lengkap <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={approvedName}
                  onChange={(e) => {
                    setApprovedName(e.target.value);
                    clearFieldError('approvedName');
                  }}
                  className={fieldInputClass(
                    'approvedName',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
                {missingKeySet.has('approvedName') && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">Nama Direktur wajib diisi.</p>
                )}
              </div>
              <div data-field-key="approvedTitle">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Jabatan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={approvedTitle}
                  onChange={(e) => {
                    setApprovedTitle(e.target.value);
                    clearFieldError('approvedTitle');
                  }}
                  className={fieldInputClass(
                    'approvedTitle',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
                {missingKeySet.has('approvedTitle') && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600">Jabatan Direktur wajib diisi.</p>
                )}
              </div>
            </div>
          </div>

          {/* QR-Controlled APPROVAL Table Date Column (Editable ONLY by Admin QR during QR Review; read-only for others) */}
          {(() => {
            const resolved = resolveKebijakanApprovalDates(kebijakanData);
            const displayDate = formatIsoDateToSlash(resolved.preparedDate);
            if (canEditQrApprovalDate && isAdminQr) {
              return (
                <div className="rounded-2xl border border-[#0065A4]/30 bg-[#0065A4]/[0.05] p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#004E82]">
                      Tanggal Tanda Tangan Kebijakan (Kolom Date Tabel APPROVAL) — Khusus Admin QR *
                    </label>
                    {displayDate && (
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-700">
                        Format Cetak: {displayDate}
                      </span>
                    )}
                  </div>
                  <input
                    type="date"
                    value={qrApprovalDate}
                    onChange={(e) => setQrApprovalDate(e.target.value)}
                    className="w-full sm:w-64 rounded-xl border border-[#0065A4]/30 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-600">
                    Tanggal ini otomatis tampil di kolom <strong>Date</strong> pada tabel APPROVAL
                    (Prepared by, Reviewed by, Approved by) di Preview, Word (.docx), dan PDF (.pdf).
                  </p>
                </div>
              );
            }
            if (displayDate) {
              return (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
                  <span>
                    Tanggal Tanda Tangan Kebijakan (Ditetapkan Admin QR pada Kolom Date):
                  </span>
                  <span className="font-mono font-bold text-[#004E82]">{displayDate}</span>
                </div>
              );
            }
            return null;
          })()}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setActiveStep('identitas')}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              ← Kembali
            </button>
            <button
              type="button"
              onClick={() => setActiveStep('isi')}
              className="rounded-full bg-[#0065A4] px-5 py-2 text-xs font-semibold text-white hover:bg-[#004E82]"
            >
              Lanjut ke C. Isi Kebijakan →
            </button>
          </div>
        </section>
      )}

      {/* SECTION C: ISI KEBIJAKAN (TANPA TABEL KODE DIVISI) */}
      {activeStep === 'isi' && (
        <section className="glass-panel p-5 sm:p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">C. Isi Dokumen Kebijakan</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lengkapi setiap bagian sesuai struktur template resmi Kebijakan Mayapada Hospital
              Kuningan (Times New Roman 12 pt, spasi 1,15, A4). Bagian bertanda{' '}
              <span className="text-rose-600 font-bold">*</span> wajib diisi sebelum mengajukan review.
            </p>
          </div>

          {(
            [
              {
                key: 'policyStatement',
                label: '1. PERNYATAAN KEBIJAKAN',
                required: true,
                value: policyStatement,
                setter: setPolicyStatement,
                rows: 4,
                ph: 'Uraikan pernyataan kebijakan resmi rumah sakit secara jelas dan tegas...',
              },
              {
                key: 'purpose',
                label: '2. TUJUAN',
                required: true,
                value: purpose,
                setter: setPurpose,
                rows: 3,
                ph: '1. Sebagai acuan...\n2. Menjamin keseragaman...',
              },
              {
                key: 'scope',
                label: '3. RUANG LINGKUP / CAKUPAN',
                required: true,
                value: scope,
                setter: setScope,
                rows: 3,
                ph: 'Kebijakan ini berlaku untuk seluruh divisi, departemen, unit kerja, dan komite di Mayapada Hospital Kuningan...',
              },
              {
                key: 'definition',
                label: '4. DEFINISI',
                required: true,
                value: definition,
                setter: setDefinition,
                rows: 3,
                ph: '1. Dokumen Terkendali adalah...\n2. ...',
              },
              {
                key: 'responsibility',
                label: '5. TANGGUNG JAWAB',
                required: true,
                value: responsibility,
                setter: setResponsibility,
                rows: 3,
                ph: '1. Direktur bertanggung jawab...\n2. Kepala Divisi / Kepala Departemen...',
              },
              {
                key: 'procedure',
                label: '6. KETENTUAN / PROSEDUR PELAKSANAAN',
                required: true,
                value: procedure,
                setter: setProcedure,
                rows: 6,
                ph: '1. Ketentuan umum...\n\ta. Sub-ketentuan (tekan Tab)...\n2. Tata laksana pelaksanaan kebijakan...',
              },
              {
                key: 'relatedUnits',
                label: 'UNIT TERKAIT',
                required: true,
                value: relatedUnits,
                setter: setRelatedUnits,
                rows: 3,
                ph: '1. Seluruh Unit Pelayanan Klinis\n2. Departemen QR\n3. Komite Mutu',
              },
              {
                key: 'references',
                label: '7. REFERENSI',
                required: false,
                value: references,
                setter: setReferences,
                rows: 2,
                ph: '1. KepMenKes RI...\n2. Peraturan internal MHKN...',
              },
              {
                key: 'attachments',
                label: '8. LAMPIRAN',
                required: false,
                value: attachments,
                setter: setAttachments,
                rows: 2,
                ph: 'Tuliskan daftar lampiran pendukung jika tersedia...',
              },
            ] as Array<{
              key: string;
              label: string;
              required: boolean;
              value: string;
              setter: (v: string) => void;
              rows: number;
              ph: string;
            }>
          ).map((field) => (
            <div key={field.key} data-field-key={field.key}>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {field.label}{' '}
                {field.required ? (
                  <span className="text-rose-600">*</span>
                ) : (
                  <span className="text-slate-400 font-normal">(Opsional)</span>
                )}
              </label>
              <FormalListEditor
                rows={field.rows}
                value={field.value}
                hasError={missingKeySet.has(field.key)}
                onChange={(val) => {
                  field.setter(val);
                  clearFieldError(field.key);
                }}
                placeholder={field.ph}
              />
              {missingKeySet.has(field.key) && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Bagian {field.label} wajib diisi sebelum mengajukan dokumen untuk review.
                </p>
              )}
            </div>
          ))}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setActiveStep('persetujuan')}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              ← Kembali
            </button>
            <button
              type="button"
              onClick={() => setActiveStep('riwayat')}
              className="rounded-full bg-[#0065A4] px-5 py-2 text-xs font-semibold text-white hover:bg-[#004E82]"
            >
              Lanjut ke D. Riwayat Perubahan →
            </button>
          </div>
        </section>
      )}

      {/* SECTION D: RIWAYAT PERUBAHAN */}
      {activeStep === 'riwayat' && (
        <section className="glass-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">D. Tabel Riwayat Perubahan</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {canEditRevDocNumber
                  ? 'Kelola baris riwayat perubahan resmi Kebijakan sesuai pengendalian dokumen Departemen QR.'
                  : canEditRevContent
                  ? 'Isi Nomor Revisi dan Isi Perubahan sesuai revisi dokumen. Kolom Nomor Dokumen diisi oleh Departemen QR.'
                  : 'Tabel Riwayat Perubahan bersifat baca saja untuk peran Anda.'}
              </p>
            </div>
            {canEditRevContent ? (
              <button
                type="button"
                onClick={addRevisionRow}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4]/15"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Baris</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">
                <Lock className="w-3.5 h-3.5" />
                <span>Mode Lihat Saja</span>
              </span>
            )}
          </div>

          {!canEditRevContent && (
            <div className="rounded-2xl border border-[#0065A4]/20 bg-[#F0F6FC]/85 px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700">
              <ShieldCheck className="w-4 h-4 text-[#0065A4] shrink-0 mt-0.5" />
              <span>
                Akun Anda memiliki akses baca saja pada <strong>Tabel Riwayat Perubahan</strong>.
              </span>
            </div>
          )}

          <HorizontalScrollContainer
            className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
            ariaLabel="Tabel Riwayat Perubahan Kebijakan"
          >
            <table className="w-full min-w-[640px] text-left text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 w-12 text-center">No</th>
                  <th className="py-2.5 px-3 w-48">Nomor Dokumen</th>
                  <th className="py-2.5 px-3 w-28 text-center">Nomor Revisi</th>
                  <th className="py-2.5 px-3">Isi Perubahan</th>
                  {canEditRevContent && <th className="py-2.5 px-3 w-14 text-center">Hapus</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {revisionHistory.map((row, idx) => {
                  const hasOfficialDocNumber = isOfficialRevisionDocNumber(row.docNumber);
                  const rowDeleteLockedByQr = !canEditRevDocNumber && hasOfficialDocNumber;
                  const canDeleteThisRow = canDeleteRevisionRow(
                    currentUser,
                    row,
                    revisionHistory.length,
                    unit
                  );
                  return (
                    <tr key={row.id}>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-600">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2">
                        {canEditRevDocNumber ? (
                          <input
                            type="text"
                            value={row.docNumber}
                            onChange={(e) => updateRevisionRow(row.id, 'docNumber', e.target.value)}
                            placeholder={displayDocNumber}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                          />
                        ) : (
                          <div
                            className="relative"
                            title={REVISION_DOC_NUMBER_LOCKED_TOOLTIP}
                            onMouseEnter={() => setRevisionLockTip(REVISION_DOC_NUMBER_LOCKED_TOOLTIP)}
                            onMouseLeave={() => setRevisionLockTip(null)}
                            onClick={() => setRevisionLockTip(REVISION_DOC_NUMBER_LOCKED_TOOLTIP)}
                          >
                            <input
                              type="text"
                              readOnly
                              aria-readonly="true"
                              aria-label={`Nomor Dokumen baris ${idx + 1} terkunci. ${REVISION_DOC_NUMBER_LOCKED_TOOLTIP}`}
                              value={hasOfficialDocNumber ? row.docNumber : ''}
                              placeholder={REVISION_DOC_NUMBER_PLACEHOLDER}
                              title={REVISION_DOC_NUMBER_LOCKED_TOOLTIP}
                              onFocus={() => setRevisionLockTip(REVISION_DOC_NUMBER_LOCKED_TOOLTIP)}
                              onBlur={() => setRevisionLockTip(null)}
                              onKeyDown={(e) => {
                                if (e.key !== 'Tab' && !e.ctrlKey && !e.metaKey) {
                                  e.preventDefault();
                                }
                              }}
                              className="w-full rounded-lg border border-slate-200 bg-slate-100 pl-2.5 pr-7 py-1.5 font-mono text-xs text-slate-700 placeholder:text-slate-400 cursor-not-allowed focus:outline-none focus:ring-1 focus:ring-slate-300"
                            />
                            <Lock
                              className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400"
                              aria-hidden="true"
                            />
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center">
                        {canEditRevContent ? (
                          <input
                            type="text"
                            value={row.revisionNumber}
                            onChange={(e) =>
                              updateRevisionRow(row.id, 'revisionNumber', e.target.value)
                            }
                            placeholder="00"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-center"
                          />
                        ) : (
                          <span className="font-mono text-slate-600">
                            {row.revisionNumber || '00'}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        {canEditRevContent ? (
                          <input
                            type="text"
                            value={row.changeSummary}
                            onChange={(e) =>
                              updateRevisionRow(row.id, 'changeSummary', e.target.value)
                            }
                            placeholder="Ringkasan perubahan pada revisi ini..."
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        ) : (
                          <span className="text-slate-600">
                            {row.changeSummary || '—'}
                          </span>
                        )}
                      </td>
                      {canEditRevContent && (
                        <td className="py-2 px-2 text-center">
                          <span
                            className="inline-flex"
                            title={
                              rowDeleteLockedByQr
                                ? REVISION_ROW_DELETE_LOCKED_TOOLTIP
                                : revisionHistory.length <= 1
                                ? 'Minimal 1 baris riwayat perubahan'
                                : 'Hapus baris riwayat'
                            }
                            onMouseEnter={() => {
                              if (rowDeleteLockedByQr) {
                                setRevisionLockTip(REVISION_ROW_DELETE_LOCKED_TOOLTIP);
                              }
                            }}
                            onMouseLeave={() => setRevisionLockTip(null)}
                            onClick={() => {
                              if (rowDeleteLockedByQr) {
                                setRevisionLockTip(REVISION_ROW_DELETE_LOCKED_TOOLTIP);
                              }
                            }}
                          >
                            <button
                              type="button"
                              disabled={!canDeleteThisRow}
                              onClick={() => removeRevisionRow(row.id)}
                              aria-label={
                                rowDeleteLockedByQr
                                  ? REVISION_ROW_DELETE_LOCKED_TOOLTIP
                                  : 'Hapus baris riwayat'
                              }
                              title={
                                rowDeleteLockedByQr
                                  ? REVISION_ROW_DELETE_LOCKED_TOOLTIP
                                  : 'Hapus baris riwayat'
                              }
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </HorizontalScrollContainer>

          {revisionLockTip && (
            <div
              role="status"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-medium text-white shadow-xs"
            >
              <Lock className="w-3 h-3 text-slate-300 shrink-0" />
              <span>{revisionLockTip}</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setActiveStep('isi')}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              ← Kembali
            </button>
            <button
              type="button"
              onClick={() => setActiveStep('pratinjau')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-5 py-2 text-xs font-semibold text-white hover:bg-[#004E82]"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Lanjut ke E. Pratinjau &amp; Unduh →</span>
            </button>
          </div>
        </section>
      )}

      {/* SECTION E: PRATINJAU TEMPLATE RESMI 1:1 & UNDUH WORD/PDF */}
      {activeStep === 'pratinjau' && (
        <section className="glass-panel p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                E. Pratinjau Template Resmi Kebijakan MHKN &amp; Hasilkan Word + PDF
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pratinjau ini disinkronkan 1:1 dengan template resmi Word (.docx) dan PDF (.pdf)
                Kebijakan Mayapada Hospital Kuningan (A4, margin 2,5 cm, Times New Roman).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleDownloadWord}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-all disabled:opacity-50"
              >
                {busyAction === 'docx' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Download Word (.docx)</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/10 px-4 py-2 text-xs font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white transition-all disabled:opacity-50"
              >
                {busyAction === 'pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" />
                )}
                <span>Download PDF (.pdf)</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-2.5">
            <div className="inline-flex items-center gap-1 rounded-full bg-white p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setPreviewMode('template')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  previewMode === 'template'
                    ? 'bg-[#0065A4] text-white shadow-sm'
                    : 'text-slate-600 hover:text-[#0065A4]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Pratinjau Template Resmi (A4)</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('pdf')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  previewMode === 'pdf'
                    ? 'bg-[#0065A4] text-white shadow-sm'
                    : 'text-slate-600 hover:text-[#0065A4]'
                }`}
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Pratinjau PDF Resmi</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
                {displayDocNumber} · Rev. {effectiveRevisionNumber}
              </span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewZoom((z) => Math.max(50, z - 15))}
                  disabled={previewZoom <= 50}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  title="Perkecil"
                  aria-label="Perkecil pratinjau"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="min-w-[42px] text-center text-xs font-bold text-slate-700">
                  {previewZoom}%
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewZoom((z) => Math.min(125, z + 15))}
                  disabled={previewZoom >= 125}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  title="Perbesar"
                  aria-label="Perbesar pratinjau"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="inline-flex items-center gap-1">
                {[50, 75, 100].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPreviewZoom(preset)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                      previewZoom === preset
                        ? 'border-[#0065A4] bg-[#0065A4]/10 text-[#004E82]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {previewMode === 'template' ? (
            <KebijakanOfficialPreview data={kebijakanData} zoomPct={previewZoom} />
          ) : (
            <div className="rounded-2xl border border-slate-300 bg-slate-100/80 p-3 sm:p-4 overflow-hidden min-h-[560px] flex items-center justify-center">
              {livePdfLoading ? (
                <div className="flex flex-col items-center gap-2 text-slate-500 text-xs py-12">
                  <Loader2 className="w-6 h-6 text-[#0065A4] animate-spin" />
                  <span>Memperbarui pratinjau...</span>
                </div>
              ) : livePdfBlobUrl ? (
                <iframe
                  key={`${livePdfBlobUrl}-${previewZoom}`}
                  title="Pratinjau PDF Kebijakan Resmi"
                  src={`${livePdfBlobUrl}#zoom=${previewZoom}&toolbar=1`}
                  className="w-full h-[760px] rounded-xl border border-slate-200 bg-white shadow-sm"
                />
              ) : (
                <p className="text-xs text-slate-500">Pratinjau PDF belum tersedia.</p>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-[#00A63E] shrink-0 mt-0.5" />
            <span>
              Dokumen Kebijakan akan menghasilkan pasangan file Word (.docx) dan PDF (.pdf) otomatis
              yang identik dengan pratinjau di atas. Draft belum lengkap tetap dapat disimpan sebagai
              Draft, namun seluruh field bertanda <strong className="text-rose-700">*</strong> wajib
              diisi sebelum diajukan untuk review.
            </span>
          </div>

          {/* 1-Click Missing Tab & Field Jump Menu directly visible on Pratinjau before submitting */}
          <MissingFieldsJumpMenu
            missingFields={missingFields.length > 0 ? missingFields : liveValidation.missingFields}
            stepLabels={kebijakanStepLabels}
            activeStep={activeStep}
            variant={formError ? 'error' : 'checklist'}
            headline={formError || undefined}
            showReadyBanner
            readyMessage="Semua kolom wajib di Tab A (Identitas), Tab B (Pengesahan Manual), dan Tab C (Isi Kebijakan) sudah lengkap — siap diajukan."
            onJumpToStep={jumpToIncompleteStep}
            onJumpToField={jumpToField}
          />

          {!isEditMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setActiveStep('riwayat')}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
              >
                ← Kembali
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSaveOrSubmit(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {busyAction === 'draft' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Simpan Draft</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSaveOrSubmit(false)}
                  className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-6 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-[0_10px_24px_rgba(0,101,164,0.28)] hover:opacity-95 disabled:opacity-50 transition-all"
                >
                  {busyAction === 'submit' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>{submitTargetLabel}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Persistent Edit Mode Save Bar (No Word/PDF re-upload — auto-regenerates synced Word & PDF) */}
      {isEditMode && (
        <div className="rounded-2xl border border-[#0065A4]/25 bg-gradient-to-br from-[#F0F7FC] to-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#004E82]">
              {editContextLabel || 'Mode Edit Penuh Formulir Kebijakan (Auto-Sinkron Preview, Word & PDF)'}
            </p>
            <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
              Tanpa Upload Ulang Word/PDF
            </span>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Catatan Perubahan / Koreksi (Tercatat di Audit Trail)
            </label>
            <input
              type="text"
              value={editComment}
              onChange={(e) => setEditComment(e.target.value)}
              placeholder="Ringkas bagian Kebijakan yang diperbaiki atau disesuaikan..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {onCancelEdit && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onCancelEdit}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
            )}
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleEditAction(false)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-2 text-xs font-semibold text-white hover:bg-[#004E82] disabled:opacity-50"
            >
              {busyAction === 'save_edit' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{primarySaveLabel}</span>
            </button>
            {secondarySaveLabel && onSecondarySaveEdit && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleEditAction(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
              >
                {busyAction === 'secondary_edit' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{secondarySaveLabel}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

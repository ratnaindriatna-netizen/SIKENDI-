import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileDown,
  FileText,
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
  SpoCategoryType,
  SpoDocumentData,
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
  formatSlashDate,
  generateSpoDocxBlob,
  generateSpoPdfDataUri,
  triggerBlobDownload,
  triggerFileDownloadFromDataUrl,
} from '../../utils/spoGenerator';
import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  hasValidKeywords,
  parseKeywordsInput,
  validateDocumentSubmissionOnServer,
  validateSpoFormForReview,
  type MissingRequiredField,
} from '../../utils/submissionValidation';
import { getServerSyncedNow } from '../../hooks/useServerWibClock';
import { getWibDateKey } from '../../utils/wibTime';
import { parseIndentedLine } from '../../utils/formalListHelper';
import { FormalListEditor } from './FormalListEditor';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';
import { MissingFieldsJumpMenu, focusDocumentFormField } from './MissingFieldsJumpMenu';

type SpoStep = 'identitas' | 'persetujuan' | 'isi' | 'riwayat' | 'pratinjau';

const SPO_STEPS: Array<{ id: SpoStep; code: string; label: string }> = [
  { id: 'identitas', code: 'A', label: 'Identitas Dokumen' },
  { id: 'persetujuan', code: 'B', label: 'Persetujuan Manual' },
  { id: 'isi', code: 'C', label: 'Isi SPO' },
  { id: 'riwayat', code: 'D', label: 'Riwayat Perubahan' },
  { id: 'pratinjau', code: 'E', label: 'Pratinjau & Unduh' },
];

const SPO_LEVELS: Array<{ value: SpoLevel; label: string }> = [
  { value: 'System', label: 'System' },
  { value: 'Organization', label: 'Organization' },
  { value: 'Division', label: 'Division' },
  { value: 'Department', label: 'Departement' },
];

const SPO_CATEGORIES: SpoCategoryType[] = ['Clinical', 'Manajemen', 'Regulatory'];

export interface SpoBuilderEditPayload {
  title: string;
  picInputName: string;
  description: string;
  tags?: string[];
  docNumber?: string;
  revisionNumber?: string;
  revisionHistory?: SpoRevisionRow[];
  spoData: SpoDocumentData;
  editComment: string;
}

interface SpoBuilderFormProps {
  selectedUnit?: HospitalUnit;
  mode?: 'create' | 'edit';
  initialDocument?: HospitalDocument;
  editContextLabel?: string;
  primarySaveLabel?: string;
  secondarySaveLabel?: string;
  validateOnSave?: boolean;
  onSaveEdit?: (payload: SpoBuilderEditPayload) => Promise<{ ok: boolean; error?: string }>;
  onSecondarySaveEdit?: (
    payload: SpoBuilderEditPayload
  ) => Promise<{ ok: boolean; error?: string }>;
  onCancelEdit?: () => void;
}

export const SpoBuilderForm: React.FC<SpoBuilderFormProps> = ({
  selectedUnit,
  mode = 'create',
  initialDocument,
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
  const initSpo = initialDocument?.spoData;
  const isAdminQr = canManageDocNumber(currentUser);
  const unit: HospitalUnit = initialDocument?.unit ?? selectedUnit ?? currentUser?.unit ?? 'IGD';
  const canEditRevDocNumber = canEditRevisionDocNumber(currentUser);
  const canEditRevContent = canEditRevisionContent(currentUser, unit);
  const initialStage = currentUser ? getInitialSubmissionStage(currentUser) : 'kadep_review';
  const submitTargetLabel =
    initialStage === 'qr_review'
      ? 'Ajukan Langsung ke Review QR'
      : initialStage === 'kadiv_review'
      ? 'Ajukan Persetujuan Kadiv'
      : 'Ajukan Persetujuan Kadep';
  const today = getWibDateKey(getServerSyncedNow());
  const [revisionLockTip, setRevisionLockTip] = useState<string | null>(null);

  const unitApprover = useMemo(
    () =>
      users.find(
        (u) =>
          (u.role === 'kadep' || u.role === 'kadiv') && u.active && canApproveForUnit(u, unit)
      ),
    [users, unit]
  );

  const [activeStep, setActiveStep] = useState<SpoStep>(isEditMode ? 'isi' : 'identitas');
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

  // A. Identitas
  const [title, setTitle] = useState(initSpo?.title || initialDocument?.title || '');
  const [picInputName, setPicInputName] = useState(
    initialDocument?.picInputName || initialDocument?.createdBy || currentUser?.name || ''
  );
  const [issueDate, setIssueDate] = useState(
    initSpo?.issueDate || initialDocument?.documentDate || today
  );
  const [effectiveDate, setEffectiveDate] = useState(
    initSpo?.effectiveDate || initialDocument?.effectiveDate || today
  );
  const [revisionNumber, setRevisionNumber] = useState(initSpo?.revisionNumber || '00');
  const [level, setLevel] = useState<SpoLevel>(initSpo?.level ?? 'Organization');
  const [spoCategory, setSpoCategory] = useState<SpoCategoryType>(
    initSpo?.spoCategory ?? 'Clinical'
  );

  // B. Persetujuan (3 Manual Signatures)
  const [kanitName, setKanitName] = useState(
    initSpo?.preparedBy?.name || initialDocument?.createdBy || currentUser?.name || ''
  );
  const [kanitTitle, setKanitTitle] = useState(
    initSpo?.preparedBy?.title || currentUser?.title || `Kepala Unit ${unit}`
  );
  const [approverName, setApproverName] = useState(
    initSpo?.approvedBy?.name || initialDocument?.assignedApproverUnit || unitApprover?.name || ''
  );
  const [approverTitle, setApproverTitle] = useState(
    initSpo?.approvedBy?.title || unitApprover?.title || 'Kepala Departemen / Kepala Divisi'
  );
  const [directorName, setDirectorName] = useState(
    initSpo?.establishedBy?.name || 'dr. Deasy Sugesty, MARS'
  );
  const [directorTitle, setDirectorTitle] = useState(
    initSpo?.establishedBy?.title || 'Direktur Mayapada Hospital Kuningan'
  );

  // C. Isi SPO
  const [definition, setDefinition] = useState(initSpo?.definition ?? '');
  const [purpose, setPurpose] = useState(initSpo?.purpose ?? '');
  const [policy, setPolicy] = useState(initSpo?.policy ?? '');
  const [procedure, setProcedure] = useState(initSpo?.procedure ?? '');
  const [relatedUnits, setRelatedUnits] = useState<string>(initSpo?.relatedUnits ?? unit);
  const [references, setReferences] = useState(initSpo?.references ?? '');
  const [relatedDocuments, setRelatedDocuments] = useState(initSpo?.relatedDocuments ?? '');

  useEffect(() => {
    if (isEditMode) return;
    if (unitApprover) {
      setApproverName(unitApprover.name);
      setApproverTitle(unitApprover.title);
    }
    setRelatedUnits(unit);
  }, [unit, unitApprover, isEditMode]);

  const liveValidation = useMemo(
    () =>
      validateSpoFormForReview({
        title,
        picInputName,
        issueDate,
        effectiveDate,
        preparedName: kanitName,
        preparedTitle: kanitTitle,
        approvedName: approverName,
        approvedTitle: approverTitle,
        establishedName: directorName,
        establishedTitle: directorTitle,
        definition,
        purpose,
        policy,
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
      kanitName,
      kanitTitle,
      approverName,
      approverTitle,
      directorName,
      directorTitle,
      definition,
      purpose,
      policy,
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
    const counts: Record<SpoStep, number> = {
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

  const spoStepLabels = useMemo(
    () => ({
      identitas: 'Tab A · Identitas Dokumen',
      persetujuan: 'Tab B · Persetujuan Manual',
      isi: 'Tab C · Isi SPO',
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
      if (next.length === 0) setFormError('');
      return next;
    });
  };

  const fieldInputClass = (key: string, base: string) =>
    missingKeySet.has(key)
      ? `${base} border-rose-400 bg-rose-50/40 focus:border-rose-500`
      : `${base} border-slate-200 bg-white focus:border-[#0065A4]`;

  const autoPreview = useMemo(() => {
    const year = effectiveDate ? new Date(effectiveDate).getFullYear() : new Date().getFullYear();
    return getNextDocumentNumber(documents, 'SPO', unit, year);
  }, [documents, unit, effectiveDate]);

  // Revisi: Non-Admin QR cannot manually assign or auto-generate official SPO Number or Revision Number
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
    : initSpo?.revisionNumber || '00';

  // D. Riwayat Perubahan: Nomor Dokumen khusus Admin QR; Nomor Revisi & Isi Perubahan bisa diisi Kanit/Kadep/Kadiv/Admin QR
  const [revisionHistory, setRevisionHistory] = useState<SpoRevisionRow[]>(
    initSpo?.revisionHistory && initSpo.revisionHistory.length > 0
      ? initSpo.revisionHistory.map((row) => ({
          ...row,
          docNumber: isOfficialRevisionDocNumber(row.docNumber) ? row.docNumber.trim() : '',
        }))
      : [
          {
            id: 'rev-row-1',
            docNumber: '',
            revisionNumber: '00',
            changeSummary: 'Nil',
          },
        ]
  );

  const spoData: SpoDocumentData = useMemo(
    () => ({
      title: title.trim() || 'Judul Standar Prosedur Operasional',
      docNumber: displayDocNumber,
      unit,
      issueDate,
      effectiveDate,
      revisionNumber: effectiveRevisionNumber,
      level,
      spoCategory,
      preparedBy: { name: kanitName.trim(), title: kanitTitle.trim() },
      approvedBy: { name: approverName.trim(), title: approverTitle.trim() },
      establishedBy: { name: directorName.trim(), title: directorTitle.trim() },
      definition,
      purpose,
      policy,
      procedure,
      relatedUnits,
      references: references.trim() || 'Nil',
      relatedDocuments: relatedDocuments.trim() || 'Nil',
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
      effectiveRevisionNumber,
      level,
      spoCategory,
      kanitName,
      kanitTitle,
      approverName,
      approverTitle,
      directorName,
      directorTitle,
      definition,
      purpose,
      policy,
      procedure,
      relatedUnits,
      references,
      relatedDocuments,
      revisionHistory,
      canEditRevDocNumber,
    ]
  );

  // Build real multi-page PDF preview blob URL when user switches to PDF preview mode in Step E
  useEffect(() => {
    if (activeStep !== 'pratinjau' || previewMode !== 'pdf') return;
    let cancelled = false;
    let createdUrl: string | null = null;
    setLivePdfLoading(true);
    generateSpoPdfDataUri(spoData)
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
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [activeStep, previewMode, spoData]);

  const addRevisionRow = () => {
    if (!canEditRevContent) return;
    setRevisionHistory((prev) => [
      ...prev,
      {
        id: `rev-row-${Date.now()}`,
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

  // Validation is enforced via shared validateSpoFormForReview + backend endpoint on submission.

  const handleDownloadWord = async () => {
    setFormError('');
    setBusyAction('docx');
    try {
      const blob = await generateSpoDocxBlob(spoData);
      const downloadName = buildTitleSyncedFileName(spoData.title, undefined, '.docx');
      triggerBlobDownload(blob, downloadName);
      addToast({
        type: 'success',
        title: 'File Word (.docx) SPO Berhasil Diunduh',
        description: `${downloadName} sesuai format resmi Mayapada Hospital Kuningan (Times New Roman 12pt, spasi 1,15, A4).`,
      });
    } catch {
      setFormError('Terjadi kendala saat membuat berkas Word (.docx). Silakan coba lagi.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async () => {
    setFormError('');
    setBusyAction('pdf');
    try {
      const dataUri = await generateSpoPdfDataUri(spoData);
      const downloadName = buildTitleSyncedFileName(spoData.title, undefined, '.pdf');
      triggerFileDownloadFromDataUrl(dataUri, downloadName);
      addToast({
        type: 'success',
        title: 'File PDF (.pdf) SPO Berhasil Diunduh',
        description: `${downloadName} sesuai format resmi Mayapada Hospital Kuningan.`,
      });
    } catch {
      setFormError('Terjadi kendala saat membuat berkas PDF (.pdf). Silakan coba lagi.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveOrSubmit = async (saveAsDraft: boolean) => {
    setFormError('');

    const parsedTags = parseKeywordsInput(tagsText).map((t) => t.toLowerCase());
    if (saveAsDraft && parsedTags.length === 0) {
      setMissingFields([{ key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' }]);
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
      const validation = validateSpoFormForReview({
        title,
        picInputName,
        issueDate,
        effectiveDate,
        preparedName: kanitName,
        preparedTitle: kanitTitle,
        approvedName: approverName,
        approvedTitle: approverTitle,
        establishedName: directorName,
        establishedTitle: directorTitle,
        definition,
        purpose,
        policy,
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
          title: 'Dokumen SPO Belum Lengkap untuk Diajukan Review',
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
      const normalizedTitle = rawTitle
        ? rawTitle.toUpperCase().startsWith('SPO')
          ? rawTitle
          : `SPO ${rawTitle}`
        : 'Draft SPO (Judul Belum Diisi)';

      // Non-Admin QR never assigns/generates an official or draft document number
      const adminManualDocNumber = isAdminQr
        ? numberingMode === 'manual' && manualDocNumber.trim()
          ? manualDocNumber.trim()
          : undefined
        : undefined;

      const finalSpoData: SpoDocumentData = {
        ...spoData,
        title: rawTitle ? normalizedTitle : '',
        docNumber: isAdminQr ? displayDocNumber : PENDING_DOC_NUMBER_LABEL,
        revisionNumber: isAdminQr ? effectiveRevisionNumber : '00',
        revisionHistory: canEditRevContent
          ? spoData.revisionHistory.map((row) => ({
              ...row,
              docNumber: canEditRevDocNumber
                ? isOfficialRevisionDocNumber(row.docNumber)
                  ? row.docNumber.trim()
                  : ''
                : '',
            }))
          : [],
      };

      const syncedWordName = buildTitleSyncedFileName(normalizedTitle, undefined, '.docx');
      const syncedPdfName = buildTitleSyncedFileName(normalizedTitle, undefined, '.pdf');

      if (!saveAsDraft && currentUser) {
        const serverCheck = await validateDocumentSubmissionOnServer(
          {
            category: 'SPO',
            title: normalizedTitle,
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
            spoData: finalSpoData,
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
        generateSpoDocxBlob(finalSpoData),
        generateSpoPdfDataUri(finalSpoData),
      ]);
      const docxDataUrl = await blobToBase64DataUrl(docxBlob);
      const pdfBase64Raw = pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;

      const tags = tagsText
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      const res = createDocument({
        inputType: 'baru',
        category: 'SPO',
        unit,
        title: normalizedTitle,
        description:
          purpose.trim() ||
          definition.trim() ||
          `Standar Prosedur Operasional Unit ${unit} (${spoCategory} / ${level}).`,
        tags:
          tags.length > 0
            ? tags
            : ['spo', unit.toLowerCase(), spoCategory.toLowerCase(), level.toLowerCase()],
        manualDocNumber: adminManualDocNumber,
        documentDate: issueDate,
        effectiveDate,
        expiryDate: isAdminQr ? expiryDate : '',
        wordFileName: syncedWordName,
        wordFileBase64: docxDataUrl,
        pdfFileName: syncedPdfName,
        pdfFileBase64: pdfBase64Raw,
        assignedApproverUnit: approverName.trim() || `Kadept / Kadiv Pembina ${unit}`,
        picInputName: picInputName.trim(),
        saveAsDraft,
        spoData: finalSpoData,
      });

      if (!res.ok) {
        setFormError(res.error ?? 'Gagal menyimpan dokumen SPO.');
        return;
      }

      jumpToDocuments('approvals');
    } catch {
      setFormError('Gagal menghasilkan pasangan berkas Word & PDF SPO.');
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
      const validation = validateSpoFormForReview({
        title,
        picInputName,
        issueDate,
        effectiveDate,
        preparedName: kanitName,
        preparedTitle: kanitTitle,
        approvedName: approverName,
        approvedTitle: approverTitle,
        establishedName: directorName,
        establishedTitle: directorTitle,
        definition,
        purpose,
        policy,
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
      setFormError('Judul SPO tidak boleh kosong.');
      setActiveStep('identitas');
      return;
    }

    setBusyAction(isSecondary ? 'secondary_edit' : 'save_edit');
    try {
      const cleanTitle = title.trim();
      const nextData: SpoDocumentData = {
        ...spoData,
        title: cleanTitle,
      };
      const res = await handler({
        title: cleanTitle,
        picInputName: picInputName.trim(),
        description: definition.trim() || purpose.trim() || initialDocument?.description || '',
        tags: parsedTags,
        docNumber: isAdminQr ? displayDocNumber : undefined,
        revisionNumber: isAdminQr ? effectiveRevisionNumber : undefined,
        revisionHistory: canEditRevContent ? nextData.revisionHistory : undefined,
        spoData: nextData,
        editComment: editComment.trim(),
      });
      if (!res.ok) {
        setFormError(res.error || 'Gagal menyimpan perubahan dokumen SPO.');
      } else {
        setEditComment('');
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Validation Summary Banner with 1-Click Jump Menu */}
      {formError && (
        missingFields.length > 0 ? (
          <MissingFieldsJumpMenu
            missingFields={missingFields}
            stepLabels={spoStepLabels}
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

      {/* 5-Section Navigation Bar */}
      <div className="ios-segmented p-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {SPO_STEPS.map((step) => {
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

      {/* SECTION A: IDENTITAS DOKUMEN */}
      {activeStep === 'identitas' && (
        <section className="glass-panel p-5 sm:p-6 space-y-5">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">
              A. Identitas Dokumen SPO (Format Resmi Mayapada Hospital Kuningan)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Mengikuti format SPO resmi MHKN (Times New Roman 12 pt, spasi 1,15, justify, header
              berulang di setiap halaman). Nomor Dokumen &amp; Nomor Revisi resmi ditetapkan oleh
              Admin QR saat Review QR.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div data-field-key="title" className="lg:col-span-2">
              <label htmlFor="spo-title" className="block text-xs font-semibold text-slate-700">
                Judul SPO <span className="text-rose-600">*</span>
              </label>
              <input
                id="spo-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  clearFieldError('title');
                }}
                placeholder="Contoh: Pengadaan Alkes dan BMHP Cito di Unit Cathlab dan OT"
                className={fieldInputClass(
                  'title',
                  'mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none'
                )}
              />
              {missingKeySet.has('title') && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Judul SPO wajib diisi sebelum mengajukan review.
                </p>
              )}
            </div>

            <div data-field-key="picInputName">
              <label htmlFor="spo-pic-input" className="block text-xs font-bold text-slate-800">
                PIC PENGINPUT DOKUMEN <span className="text-rose-600">*</span>
              </label>
              <input
                id="spo-pic-input"
                type="text"
                value={picInputName}
                onChange={(e) => {
                  setPicInputName(e.target.value);
                  clearFieldError('picInputName');
                }}
                placeholder="Contoh: Nama Lengkap, S.Kep., Ners."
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
              <p className="mt-1 text-[10px] text-slate-500 leading-snug">
                Masukkan nama lengkap penginput sesuai jabatan atau posisi yang bersangkutan, termasuk gelar jika ada.
                Contoh: Nama Lengkap, S.Kep., Ners. / S.Farm., Apt. / dr. / M.Kes. / S.E.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor SPO {isAdminQr ? '(Wewenang Admin QR)' : '(Ditetapkan Admin QR)'}
              </span>
              {isAdminQr ? (
                <>
                  <div className="flex items-center gap-4 text-xs mb-2">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={numberingMode === 'auto'}
                        onChange={() => setNumberingMode('auto')}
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
                        placeholder="SPO/MHKN/PHA/001-01"
                        className={fieldInputClass(
                          'manualDocNumber',
                          'w-full rounded-xl border px-3.5 py-2 font-mono text-sm text-slate-900 focus:outline-none'
                        )}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/75 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-900">
                  <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    <strong className="font-mono">Menunggu Penomoran QR</strong> — Nomor resmi SPO
                    diisi &amp; dikendalikan khusus oleh <strong>Admin QR</strong> saat tahap Review
                    QR.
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
              <label htmlFor="spo-issue" className="block text-xs font-semibold text-slate-700">
                Tanggal Terbit <span className="text-rose-600">*</span>
              </label>
              <input
                id="spo-issue"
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
                <p className="mt-1 text-[11px] font-medium text-rose-600">Tanggal Terbit wajib diisi.</p>
              )}
            </div>
            <div data-field-key="effectiveDate">
              <label htmlFor="spo-effective" className="block text-xs font-semibold text-slate-700">
                Tanggal Efektif <span className="text-rose-600">*</span>
              </label>
              <input
                id="spo-effective"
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
                <p className="mt-1 text-[11px] font-medium text-rose-600">Tanggal Efektif wajib diisi.</p>
              )}
            </div>
            <div>
              <label htmlFor="spo-expiry" className="block text-xs font-semibold text-slate-700">
                Tanggal Kadaluarsa{' '}
                {!isAdminQr && <span className="text-slate-400 font-normal">(Khusus Admin QR)</span>}
              </label>
              {isAdminQr ? (
                <input
                  id="spo-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm focus:border-[#0065A4] focus:outline-none"
                />
              ) : (
                <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Belum ditetapkan oleh Admin QR</span>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="spo-rev" className="block text-xs font-semibold text-slate-700">
                Nomor Revisi {!isAdminQr && '(Khusus Admin QR)'}
              </label>
              {isAdminQr ? (
                <input
                  id="spo-rev"
                  type="text"
                  value={revisionNumber}
                  onChange={(e) => setRevisionNumber(e.target.value)}
                  placeholder="00"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm focus:border-[#0065A4] focus:outline-none"
                />
              ) : (
                <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-600 flex items-center justify-between gap-2">
                  <span>00 (Diatur Admin QR)</span>
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </div>
              )}
            </div>
            <div>
              <label htmlFor="spo-level" className="block text-xs font-semibold text-slate-700">
                Tingkat Dokumen
              </label>
              <select
                id="spo-level"
                value={level}
                onChange={(e) => setLevel(e.target.value as SpoLevel)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
              >
                {SPO_LEVELS.map((lvl) => (
                  <option key={lvl.value} value={lvl.value}>
                    {lvl.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="spo-cat" className="block text-xs font-semibold text-slate-700">
                Kategori SPO
              </label>
              <select
                id="spo-cat"
                value={spoCategory}
                onChange={(e) => setSpoCategory(e.target.value as SpoCategoryType)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
              >
                {SPO_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div data-field-key="tags">
            <label htmlFor="spo-tags" className="block text-xs font-semibold text-slate-700">
              Kata Kunci Pencarian (pisahkan dengan koma) <span className="text-rose-600">*</span>
            </label>
            <input
              id="spo-tags"
              type="text"
              required
              value={tagsText}
              onChange={(e) => {
                setTagsText(e.target.value);
                clearFieldError('tags');
              }}
              placeholder="alkes, bmhp, cito, cathlab, ot, keselamatan pasien"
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
              Lanjut ke B. Persetujuan Manual →
            </button>
          </div>
        </section>
      )}

      {/* SECTION B: PERSETUJUAN (3 MANUAL SIGNATURES) */}
      {activeStep === 'persetujuan' && (
        <section className="glass-panel p-5 sm:p-6 space-y-5">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">
              B. Persetujuan &amp; Pengesahan (Tanda Tangan Manual di Dokumen Cetak)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sistem tidak menggunakan tanda tangan elektronik atau barcode tanda tangan. Kolom ini
              akan dicetak sebagai kotak tanda tangan basah manual pada dokumen Word &amp; PDF.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white/80 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0065A4]">1. Disiapkan oleh (KANIT)</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  Belum Diproses
                </span>
              </div>
              <div data-field-key="preparedName">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Nama Lengkap <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={kanitName}
                  onChange={(e) => {
                    setKanitName(e.target.value);
                    clearFieldError('preparedName');
                  }}
                  className={fieldInputClass(
                    'preparedName',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
              </div>
              <div data-field-key="preparedTitle">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Jabatan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={kanitTitle}
                  onChange={(e) => {
                    setKanitTitle(e.target.value);
                    clearFieldError('preparedTitle');
                  }}
                  className={fieldInputClass(
                    'preparedTitle',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white/80 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0065A4]">
                  2. Disetujui oleh (KADEPT / KADIV)
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  Belum Diproses
                </span>
              </div>
              <div data-field-key="approvedName">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Nama Lengkap <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={approverName}
                  onChange={(e) => {
                    setApproverName(e.target.value);
                    clearFieldError('approvedName');
                  }}
                  placeholder="Nama Kadept / Kadiv Pembina"
                  className={fieldInputClass(
                    'approvedName',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
              </div>
              <div data-field-key="approvedTitle">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Jabatan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={approverTitle}
                  onChange={(e) => {
                    setApproverTitle(e.target.value);
                    clearFieldError('approvedTitle');
                  }}
                  className={fieldInputClass(
                    'approvedTitle',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white/80 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0065A4]">
                  3. Ditetapkan oleh (DIREKTUR)
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  Belum Diproses
                </span>
              </div>
              <div data-field-key="establishedName">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Nama Lengkap <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={directorName}
                  onChange={(e) => {
                    setDirectorName(e.target.value);
                    clearFieldError('establishedName');
                  }}
                  className={fieldInputClass(
                    'establishedName',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
              </div>
              <div data-field-key="establishedTitle">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Jabatan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={directorTitle}
                  onChange={(e) => {
                    setDirectorTitle(e.target.value);
                    clearFieldError('establishedTitle');
                  }}
                  className={fieldInputClass(
                    'establishedTitle',
                    'mt-1 w-full rounded-xl border px-3 py-2 text-xs focus:outline-none'
                  )}
                />
              </div>
            </div>
          </div>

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
              Lanjut ke C. Isi SPO →
            </button>
          </div>
        </section>
      )}

      {/* SECTION C: ISI SPO */}
      {activeStep === 'isi' && (
        <section className="glass-panel p-5 sm:p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">C. Isi Standar Prosedur Operasional</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Isi setiap bagian secara jelas dan sistematis. Baris baru akan diformat sebagai
              paragraf rata kanan-kiri (justify) pada dokumen Word &amp; PDF resmi MHKN.
            </p>
          </div>

          {(
            [
              { id: 'def', errKey: 'definition', label: 'DEFINISI', required: true, value: definition, setter: (v: string) => setDefinition(v), rows: 3, ph: 'Jelaskan pengertian istilah atau tindakan dalam SPO ini...' },
              { id: 'pur', errKey: 'purpose', label: 'TUJUAN', required: true, value: purpose, setter: (v: string) => setPurpose(v), rows: 3, ph: '1. Menjamin...\n2. Untuk menjaga...' },
              { id: 'pol', errKey: 'policy', label: 'KEBIJAKAN', required: false, value: policy, setter: (v: string) => setPolicy(v), rows: 3, ph: 'Sesuai dengan Pedoman Pelayanan Mayapada Hospital Kuningan...' },
              { id: 'pro', errKey: 'procedure', label: 'PROSEDUR / ISI SPO', required: true, value: procedure, setter: (v: string) => setProcedure(v), rows: 7, ph: '1. Langkah pertama...\n\ta. Sub-langkah pertama (tekan Tab)...\n2. Langkah kedua...' },
              { id: 'uni', errKey: 'relatedUnits', label: 'UNIT TERKAIT', required: true, value: relatedUnits, setter: (v: string) => setRelatedUnits(v), rows: 3, ph: '1. IGD\n2. ICU\n3. Farmasi' },
              {
                id: 'ref',
                errKey: 'references',
                label: 'REFERENSI',
                required: false,
                value: references,
                setter: (v: string) => setReferences(v),
                rows: 3,
                ph: '1. KepMenKes No. HK.01.07/MENKES/1128/2022 tentang Standar Akreditasi Rumah Sakit\n2. ...',
                helper: 'Jika tidak terdapat referensi yang digunakan, isi dengan Nil.',
              },
              {
                id: 'rel',
                errKey: 'relatedDocuments',
                label: 'DOKUMEN TERKAIT',
                required: false,
                value: relatedDocuments,
                setter: (v: string) => setRelatedDocuments(v),
                rows: 2,
                ph: '1. Formulir Asesmen\n2. Lembar Observasi',
                helper: 'Jika tidak terdapat dokumen terkait, isi dengan Nil.',
              },
            ] as Array<{
              id: string;
              errKey: string;
              label: string;
              required: boolean;
              value: string;
              setter: (v: string) => void;
              rows: number;
              ph: string;
              helper?: string;
            }>
          ).map((field) => (
            <div key={field.id} data-field-key={field.errKey}>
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
                hasError={missingKeySet.has(field.errKey)}
                onChange={(val) => {
                  field.setter(val);
                  clearFieldError(field.errKey);
                }}
                placeholder={field.ph}
              />
              {missingKeySet.has(field.errKey) && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  Bagian {field.label} wajib diisi sebelum mengajukan review.
                </p>
              )}
              {field.helper && (
                <p className="mt-1 text-[11px] text-slate-500 italic">{field.helper}</p>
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
                  ? 'Kelola baris riwayat perubahan resmi SPO sesuai pengendalian dokumen Departemen QR.'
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
            ariaLabel="Tabel Riwayat Perubahan SPO"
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
                            placeholder="Uraikan ringkasan perubahan pada revisi ini..."
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        ) : (
                          <span className="text-slate-600">
                            {row.changeSummary || 'Nil'}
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

      {/* SECTION E: PRATINJAU LANGSUNG SESUAI FORMAT RESMI MHKN & UNDUH WORD/PDF */}
      {activeStep === 'pratinjau' && (
        <section className="glass-panel p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                E. Pratinjau Resmi Format SPO MHKN &amp; Hasilkan Berkas Word + PDF
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tampilan pratinjau identik dengan contoh SPO resmi Mayapada Hospital Kuningan. Saat
                disimpan/diajukan, pasangan file Word (.docx) dan PDF (.pdf) otomatis tersimpan.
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

          {/* Preview Mode & Zoom Toolbar (Revisi 4: Exact Template + Multi-page PDF Scroll/Zoom) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-2.5">
            <div className="inline-flex items-center gap-1 rounded-full bg-white p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setPreviewMode('template')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  previewMode === 'template'
                    ? 'bg-[#0065A4] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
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
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Pratinjau PDF Asli (Multi-Halaman)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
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
              <span className="min-w-[44px] text-center text-xs font-bold text-slate-700">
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
              <div className="inline-flex items-center gap-1 ml-1">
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

          {previewMode === 'pdf' ? (
            <div className="rounded-2xl border border-slate-300 bg-slate-100/80 p-3 sm:p-4 overflow-hidden">
              {livePdfLoading ? (
                <div className="h-[520px] sm:h-[680px] flex flex-col items-center justify-center gap-2 text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0065A4]" />
                  <p className="text-xs font-medium text-center px-3">
                    Memperbarui pratinjau...
                  </p>
                </div>
              ) : livePdfBlobUrl ? (
                <iframe
                  key={`${livePdfBlobUrl}-${previewZoom}`}
                  src={`${livePdfBlobUrl}#zoom=${previewZoom}&toolbar=1`}
                  title="Pratinjau PDF Resmi SPO MHKN"
                  className="w-full h-[65vh] sm:h-[760px] rounded-xl border border-slate-200 bg-white shadow-sm"
                />
              ) : (
                <div className="h-[320px] flex items-center justify-center text-xs text-slate-500">
                  Gagal menyusun pratinjau PDF. Gunakan tombol Download PDF (.pdf) atau pratinjau Template Resmi.
                </div>
              )}
            </div>
          ) : (
            /* Live A4 Paper Preview strictly mirroring Official MHKN SPO PDF (`SPO/MHKN/PHA/001-01`) */
            <HorizontalScrollContainer
              className="rounded-2xl border border-slate-300 bg-slate-100/70 overflow-hidden"
              scrollerClassName="p-3 sm:p-6 max-h-[75vh] sm:max-h-[820px] overflow-y-auto"
              ariaLabel="Pratinjau Dokumen Resmi SPO A4"
              hintLabel="Geser kanan/kiri atau atur zoom untuk melihat halaman A4 secara utuh"
            >
              <div
                className="mx-auto"
                style={{ width: `${Math.round((794 * previewZoom) / 100)}px` }}
              >
                <div
                  className="w-[794px] max-w-none bg-white border border-slate-300 shadow-md p-8 text-black origin-top-left transition-transform"
                  style={{
                    fontFamily: "'Times New Roman', Times, serif",
                    fontSize: '12pt',
                    lineHeight: 1.15,
                    transform: previewZoom === 100 ? undefined : `scale(${previewZoom / 100})`,
                  }}
                >
                {/* Repeating Header + Page 1 Signature Block */}
                <table className="w-full table-fixed border-collapse border border-black text-black">
                  <tbody>
                    {/* Row 1: Logo | Judul (colSpan 2) | No */}
                    <tr>
                      <td className="w-[23%] border border-black p-2 align-middle text-center">
                        <img
                          src="/assets/aistudio/LOGO_684a4f40_684a4f40.png"
                          alt="Mayapada Hospital"
                          className="w-full max-w-[156px] h-auto object-contain mx-auto"
                        />
                      </td>
                      <td colSpan={2} className="w-[51%] border border-black p-2 align-top break-words">
                        <div className="font-bold text-[10pt] text-left">Judul:</div>
                        <div className="text-center uppercase text-[10.5pt] leading-snug mt-1 px-2 break-words">
                          {spoData.title}
                        </div>
                      </td>
                      <td className="w-[26%] border border-black p-2 align-top">
                        <div className="font-bold text-[10pt]">No:</div>
                        <div className="text-[10pt] mt-0.5 break-words">{spoData.docNumber}</div>
                      </td>
                    </tr>

                    {/* Row 2: STANDAR PROSEDUR OPERASIONAL | TINGKAT | KATEGORI | HALAMAN */}
                    <tr>
                      <td className="border border-black p-2.5 text-center align-middle font-bold text-[10.5pt] leading-snug">
                        <div>STANDAR</div>
                        <div>PROSEDUR</div>
                        <div>OPERASIONAL</div>
                      </td>
                      <td className="w-[25%] border border-black p-2 align-top text-[9.5pt]">
                        <div className="font-bold mb-1">TINGKAT:</div>
                        {SPO_LEVELS.map((lvl) => (
                          <div key={lvl.value} className="leading-snug">
                            {spoData.level === lvl.value ? '☑' : '☐'} {lvl.label}
                          </div>
                        ))}
                      </td>
                      <td className="w-[26%] border border-black p-2 align-top text-[9.5pt]">
                        <div className="font-bold mb-1">KATEGORI:</div>
                        {SPO_CATEGORIES.map((cat) => (
                          <div key={cat} className="leading-snug">
                            {spoData.spoCategory === cat ? '☑' : '☐'} {cat}
                          </div>
                        ))}
                      </td>
                      <td className="border border-black p-2 text-center align-middle font-bold text-[10.5pt]">
                        HALAMAN : 1/1
                      </td>
                    </tr>

                    {/* Row 3: JABATAN | DISIAPKAN OLEH | DISETUJUI OLEH | DITETAPKAN OLEH */}
                    <tr className="text-center text-[9.5pt]">
                      <td className="border border-black p-2 font-bold align-middle">JABATAN</td>
                      <td className="border border-black p-2 align-middle">
                        <div className="font-bold">DISIAPKAN OLEH:</div>
                        <div className="uppercase text-[8.5pt]">
                          {spoData.preparedBy.title || `KANIT ${spoData.unit}`}
                        </div>
                      </td>
                      <td className="border border-black p-2 align-middle">
                        <div className="font-bold">DISETUJUI OLEH:</div>
                        <div className="uppercase text-[8.5pt]">
                          {spoData.approvedBy.title || 'KADEPT / KADIV'}
                        </div>
                      </td>
                      <td className="border border-black p-2 align-middle">
                        <div className="font-bold">DITETAPKAN OLEH:</div>
                        <div className="uppercase text-[8.5pt]">DIREKTUR</div>
                      </td>
                    </tr>

                    {/* Row 4: NAMA DAN TANDA TANGAN + 3 Manual Wet-Ink Signature Boxes */}
                    <tr className="text-center text-[9.5pt]">
                      <td className="border border-black p-2 font-bold align-middle leading-snug">
                        <div>NAMA DAN</div>
                        <div>TANDA TANGAN</div>
                      </td>
                      <td className="border border-black p-2 h-24 align-bottom">
                        <div className="text-[10pt]">{spoData.preparedBy.name || '..................'}</div>
                      </td>
                      <td className="border border-black p-2 h-24 align-bottom">
                        <div className="text-[10pt]">{spoData.approvedBy.name || '..................'}</div>
                      </td>
                      <td className="border border-black p-2 h-24 align-bottom">
                        <div className="text-[10pt]">
                          {spoData.establishedBy.name || 'dr. Sari Kusumawardani, Sp.PD, MARS'}
                        </div>
                      </td>
                    </tr>

                    {/* Row 5: TANGGAL TERBIT | TANGGAL EFEKTIF */}
                    <tr className="text-[10pt]">
                      <td colSpan={2} className="border border-black p-2 text-left">
                        <div className="font-bold">TANGGAL TERBIT:</div>
                        <div>{formatSlashDate(spoData.issueDate)}</div>
                      </td>
                      <td colSpan={2} className="border border-black p-2 text-left">
                        <div className="font-bold">TANGGAL EFEKTIF:</div>
                        <div>{formatSlashDate(spoData.effectiveDate)}</div>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* Body Frame matching exact MHKN SPO Word & PDF (Times New Roman 12pt, 1.15 spacing, justified) */}
                <div
                  className="mt-3 border border-black p-5 space-y-4 text-left"
                  style={{ fontSize: '12pt', lineHeight: 1.15 }}
                >
                  {[
                    ['DEFINISI :', spoData.definition, '-'],
                    ['TUJUAN :', spoData.purpose, '-'],
                    ['KEBIJAKAN :', spoData.policy, '-'],
                    ['PROSEDUR :', spoData.procedure, '-'],
                    ['UNIT TERKAIT :', spoData.relatedUnits, '-'],
                    ['REFERENSI :', spoData.references, 'Nil'],
                    ['DOKUMEN TERKAIT :', spoData.relatedDocuments, 'Nil'],
                  ].map(([lbl, val, fallback]) => {
                    const cleanVal = val.trim();
                    const lines = cleanVal ? cleanVal.split('\n') : [];
                    return (
                      <div key={lbl}>
                        <div className="font-bold mb-1">{lbl}</div>
                        {cleanVal ? (
                          <div className="text-justify space-y-0.5">
                            {lines.map((rawLine, lineIdx) => {
                              if (!rawLine.trim()) {
                                return <div key={`${lbl}-ln-${lineIdx}`} className="h-1.5" />;
                              }
                              const parsed = parseIndentedLine(rawLine);
                              const padLeft = parsed.indentLevel * 20;
                              return (
                                <div
                                  key={`${lbl}-ln-${lineIdx}`}
                                  style={padLeft > 0 ? { paddingLeft: `${padLeft}px` } : undefined}
                                  className="flex items-start gap-1.5"
                                >
                                  {parsed.marker && <span className="shrink-0">{parsed.marker}</span>}
                                  <span className="flex-1 break-words">{parsed.content}</span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="text-justify">{fallback}</div>
                        )}
                      </div>
                    );
                  })}

                  {/* Revision History Table inside body frame */}
                  <div className="pt-2">
                    <div className="mb-1.5">Riwayat Perubahan :</div>
                    <table className="w-full border-collapse border border-black text-[11pt]">
                      <thead>
                        <tr className="text-center font-bold">
                          <th className="w-12 border border-black p-1.5">No</th>
                          <th className="w-44 border border-black p-1.5">Nomor Dokumen</th>
                          <th className="w-24 border border-black p-1.5">Nomor Revisi</th>
                          <th className="border border-black p-1.5">Isi Perubahan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {spoData.revisionHistory.map((row, idx) => (
                          <tr key={row.id}>
                            <td className="border border-black p-1.5 text-center">{idx + 1}</td>
                            <td className="border border-black p-1.5 break-words">
                              {row.docNumber || REVISION_DOC_NUMBER_PLACEHOLDER}
                            </td>
                            <td className="border border-black p-1.5 text-center">
                              {row.revisionNumber}
                            </td>
                            <td className="border border-black p-1.5 text-justify break-words">
                              {row.changeSummary || 'Nil'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                </div>
              </div>
            </HorizontalScrollContainer>
          )}

          <div className="rounded-2xl border border-[#00A63E]/25 bg-[#00A63E]/[0.06] px-4 py-3 flex items-center gap-2.5 text-xs text-[#007E2E]">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#00A63E]" />
            <span>
              Kelengkapan Berkas Otomatis: <strong>Word (.docx) &amp; PDF (.pdf)</strong> akan
              dibuat dan tersimpan sesuai template resmi Mayapada Hospital Kuningan.{' '}
              {!isAdminQr && (
                <span>
                  Nomor Dokumen resmi &amp; Riwayat Perubahan akan ditetapkan oleh{' '}
                  <strong>Admin QR</strong> saat tahap Review QR.
                </span>
              )}
            </span>
          </div>

          <MissingFieldsJumpMenu
            missingFields={missingFields.length > 0 ? missingFields : liveValidation.missingFields}
            stepLabels={spoStepLabels}
            activeStep={activeStep}
            variant={formError ? 'error' : 'checklist'}
            headline={formError || undefined}
            showReadyBanner
            readyMessage="Semua kolom wajib di Tab A (Identitas), Tab B (Persetujuan Manual), dan Tab C (Isi SPO) sudah lengkap — siap diajukan."
            onJumpToStep={jumpToIncompleteStep}
            onJumpToField={jumpToField}
          />

          {formError && missingFields.length === 0 && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
            >
              {formError}
            </div>
          )}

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
                  onClick={() => handleSaveOrSubmit(true)}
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
                  onClick={() => handleSaveOrSubmit(false)}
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
              {editContextLabel || 'Mode Edit Penuh Formulir SPO (Auto-Sinkron Preview, Word & PDF)'}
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
              placeholder="Ringkas bagian SPO yang diperbaiki atau disesuaikan..."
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

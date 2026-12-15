import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FileUp,
  Hash,
  Info,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '../../context/AppStore';
import {
  DOCUMENT_CATEGORIES,
  type DocumentCategory,
  type HospitalUnit,
  type NumberingRequest,
  type NumberingRequestCategory,
  type PedomanSubcategory,
} from '../../types/qr';
import {
  PEDOMAN_SUBCATEGORIES,
  PENDING_DOC_NUMBER_LABEL,
  buildTitleSyncedFileName,
  canApproveForUnit,
  canCreateRegulation,
  canManageDocNumber,
  canManageExpiryDate,
  canViewNumberingRequest,
  categoryRequiresDocNumber,
  categoryRequiresPreNumbering,
  getAllowedInputUnits,
  getDocumentCategoryLabel,
  getDocumentWorkflowPolicy,
  getInitialSubmissionStage,
  getNextDocumentNumber,
  getRoleDisplayLabel,
} from '../../utils/documentLogic';
import { downloadOfficialTemplateDocx } from '../../utils/officialTemplateDocxGenerator';
import {
  MAX_UPLOAD_FILE_LABEL,
  convertWordFileToPdf,
  validateUploadFile,
  type WordToPdfVerification,
} from '../../utils/wordToPdfConverter';
import { SpoBuilderForm } from './SpoBuilderForm';
import { KebijakanBuilderForm } from './KebijakanBuilderForm';
import { SyncedPdfPreviewPane } from './SyncedPdfPreviewPane';
import { MissingFieldsJumpMenu, focusDocumentFormField } from './MissingFieldsJumpMenu';
import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  parseKeywordsInput,
  validateDocumentForReview,
  validateDocumentSubmissionOnServer,
  type MissingRequiredField,
} from '../../utils/submissionValidation';
import { getServerSyncedNow } from '../../hooks/useServerWibClock';
import { formatWibDateTime, getWibDateKey } from '../../utils/wibTime';

export const DocumentInputTab: React.FC = () => {
  const {
    currentUser,
    users,
    documents,
    numberingRequests,
    allUnits,
    masterUnits,
    createDocument,
    submitNumberingRequest,
    issueNumberingRequest,
    rejectNumberingRequest,
    jumpToDocuments,
    addToast,
  } = useAppStore();

  const canCreate = canCreateRegulation(currentUser);
  const canEditExpiry = canManageExpiryDate(currentUser);
  const canEditDocNumber = canManageDocNumber(currentUser);
  const initialStage = currentUser ? getInitialSubmissionStage(currentUser) : 'kadep_review';
  const isDirectToQr = initialStage === 'qr_review';
  const isDirectToKadiv = initialStage === 'kadiv_review';
  const allowedUnits = useMemo(
    () => getAllowedInputUnits(currentUser, allUnits),
    [currentUser, allUnits]
  );

  const [selectedUnit, setSelectedUnit] = useState<HospitalUnit>(
    allowedUnits[0] ?? currentUser?.unit ?? 'IGD'
  );

  useEffect(() => {
    if (allowedUnits.length > 0 && !allowedUnits.includes(selectedUnit)) {
      setSelectedUnit(allowedUnits[0]);
    }
  }, [allowedUnits, selectedUnit]);

  const effectiveUnit: HospitalUnit = allowedUnits.includes(selectedUnit)
    ? selectedUnit
    : allowedUnits[0] ?? currentUser?.unit ?? 'IGD';

  const unitApprover = useMemo(
    () =>
      users.find(
        (u) =>
          (u.role === 'kadep' || u.role === 'kadiv') &&
          u.active &&
          canApproveForUnit(u, effectiveUnit)
      ),
    [users, effectiveUnit]
  );

  const [category, setCategory] = useState<DocumentCategory>('SPO');
  const [spoInputMode, setSpoInputMode] = useState<'builder' | 'migrasi'>('builder');
  const [kebijakanInputMode, setKebijakanInputMode] = useState<'builder' | 'upload'>('builder');
  const [nonSpoInputType, setNonSpoInputType] = useState<'baru' | 'migrasi'>('baru');
  const [pedomanSubcategory, setPedomanSubcategory] =
    useState<PedomanSubcategory>('Pedoman Pelayanan');

  // Shared metadata fields
  const today = getWibDateKey(getServerSyncedNow());
  const [title, setTitle] = useState('');
  const [manualDocNumber, setManualDocNumber] = useState('');
  const [revisionNumber, setRevisionNumber] = useState('00');
  const [documentDate, setDocumentDate] = useState(today);
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [expiryDate, setExpiryDate] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [picInputName, setPicInputName] = useState(currentUser?.name ?? '');
  const [programPicName, setProgramPicName] = useState(currentUser?.name ?? '');
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  // Point 7: Pre-numbering request workflow state for Pedoman, Panduan, SK
  const [showNumberingForm, setShowNumberingForm] = useState(false);
  const [reqCategory, setReqCategory] = useState<NumberingRequestCategory>('Pedoman');
  const [reqTitle, setReqTitle] = useState('');
  const [reqUnit, setReqUnit] = useState<HospitalUnit>(effectiveUnit);
  const [reqNotes, setReqNotes] = useState('');
  const [reqFormError, setReqFormError] = useState('');
  const [selectedNumberingRequestId, setSelectedNumberingRequestId] = useState<string | null>(null);
  const [issueNumberByReqId, setIssueNumberByReqId] = useState<Record<string, string>>({});
  const [rejectReasonByReqId, setRejectReasonByReqId] = useState<Record<string, string>>({});
  const [rejectingReqId, setRejectingReqId] = useState<string | null>(null);
  const [numberingActionError, setNumberingActionError] = useState('');

  useEffect(() => {
    setReqUnit(effectiveUnit);
  }, [effectiveUnit]);

  useEffect(() => {
    if (category === 'Pedoman' || category === 'Panduan' || category === 'SK') {
      setReqCategory(category);
    }
  }, [category]);

  useEffect(() => {
    if (currentUser?.name) {
      setPicInputName((prev) => prev || currentUser.name);
      setProgramPicName((prev) => prev || currentUser.name);
    }
  }, [currentUser?.name]);

  // Uploaded files
  const [wordFileObj, setWordFileObj] = useState<File | null>(null);
  const [wordFileName, setWordFileName] = useState('');
  const [wordFileSize, setWordFileSize] = useState<number>(0);
  const [wordFileBase64, setWordFileBase64] = useState<string | undefined>(undefined);
  const [wordUploadError, setWordUploadError] = useState('');

  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfFileSize, setPdfFileSize] = useState<number>(0);
  const [pdfFileBase64, setPdfFileBase64] = useState<string | undefined>(undefined);
  const [pdfUploadError, setPdfUploadError] = useState('');
  const [pdfUploadKey, setPdfUploadKey] = useState('');

  // Automatic Word -> PDF synced preview state (1:1 direct Word conversion, zero stale cache)
  const [convertedPdfBase64, setConvertedPdfBase64] = useState<string | undefined>(undefined);
  const [convertedPageCount, setConvertedPageCount] = useState<number>(0);
  const [convertedKey, setConvertedKey] = useState<string>('');
  const [convertedVerification, setConvertedVerification] =
    useState<WordToPdfVerification | null>(null);
  const [convertingWordToPdf, setConvertingWordToPdf] = useState(false);
  const [conversionError, setConversionError] = useState('');
  const [showPreviewPanel, setShowPreviewPanel] = useState(true);
  const conversionJobRef = useRef(0);

  const [formError, setFormError] = useState('');
  const [missingFields, setMissingFields] = useState<MissingRequiredField[]>([]);
  const [submittingUpload, setSubmittingUpload] = useState(false);

  const missingKeySet = useMemo(
    () => new Set(missingFields.map((f) => f.key)),
    [missingFields]
  );

  const clearFieldError = (key: string) => {
    setMissingFields((prev) => {
      if (!prev.some((f) => f.key === key)) return prev;
      const next = prev.filter((f) => f.key !== key);
      if (next.length === 0) setFormError('');
      return next;
    });
  };

  const runWordToPdfConversion = useCallback(
    async (file: File, targetCategory: DocumentCategory) => {
      const jobId = ++conversionJobRef.current;
      // Immediately clear previous preview state so zero stale cache can ever remain
      setConvertingWordToPdf(true);
      setConversionError('');
      setConvertedPdfBase64(undefined);
      setConvertedPageCount(0);
      setConvertedKey('');
      setConvertedVerification(null);
      setShowPreviewPanel(true);

      try {
        const result = await convertWordFileToPdf(file, { category: targetCategory });
        if (conversionJobRef.current !== jobId) return;

        setConvertedPdfBase64(result.pdfBase64);
        setConvertedPageCount(result.pageCount);
        setConvertedKey(result.conversionId);
        setConvertedVerification(result.verification);
        setConversionError('');
      } catch (err) {
        if (conversionJobRef.current !== jobId) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal mengonversi file Word ke pratinjau PDF. Silakan coba lagi.';
        setConvertedPdfBase64(undefined);
        setConvertedPageCount(0);
        setConvertedKey('');
        setConvertedVerification(null);
        setConversionError(msg);
      } finally {
        if (conversionJobRef.current === jobId) {
          setConvertingWordToPdf(false);
        }
      }
    },
    []
  );

  // Sync Word -> PDF automatically whenever Word file is uploaded/replaced and no manual PDF overrides it
  useEffect(() => {
    if (!wordFileObj) {
      conversionJobRef.current++;
      setConvertingWordToPdf(false);
      setConversionError('');
      setConvertedPdfBase64(undefined);
      setConvertedPageCount(0);
      setConvertedKey('');
      setConvertedVerification(null);
      return;
    }
    if (!pdfFileBase64) {
      void runWordToPdfConversion(wordFileObj, category);
    }
  }, [wordFileObj, pdfFileBase64, category, runWordToPdfConversion]);

  const policy = useMemo(() => getDocumentWorkflowPolicy(category), [category]);
  const categoryLabel = getDocumentCategoryLabel(category);
  const isAdminQr = currentUser?.role === 'admin_qr';
  const requiresDocNumber = categoryRequiresDocNumber(category);
  const requiresPreNumbering = categoryRequiresPreNumbering(category);

  const visibleNumberingRequests = useMemo(
    () => numberingRequests.filter((r) => canViewNumberingRequest(currentUser, r)),
    [numberingRequests, currentUser]
  );

  const categoryNumberingRequests = useMemo(
    () =>
      requiresPreNumbering
        ? visibleNumberingRequests.filter((r) => r.category === category)
        : [],
    [visibleNumberingRequests, category, requiresPreNumbering]
  );

  const activeSelectedRequest = useMemo(() => {
    if (!selectedNumberingRequestId || !requiresPreNumbering) return null;
    return (
      numberingRequests.find(
        (r) =>
          r.id === selectedNumberingRequestId &&
          r.category === category &&
          r.status === 'diterbitkan' &&
          !r.usedDocumentId
      ) ?? null
    );
  }, [numberingRequests, selectedNumberingRequestId, requiresPreNumbering, category]);

  const isLockedWaitingQrNumber =
    requiresPreNumbering && !isAdminQr && !activeSelectedRequest;

  const autoPreview = useMemo(() => {
    const baseDate = effectiveDate || documentDate || today;
    const year = new Date(baseDate).getFullYear() || new Date().getFullYear();
    return getNextDocumentNumber(documents, category, effectiveUnit, year, undefined, masterUnits);
  }, [documents, category, effectiveUnit, effectiveDate, documentDate, today, masterUnits]);

  // Non-creator accounts (including Direktur in view-only mode) cannot create regulations
  if (!canCreate) {
    const isDirektur = currentUser?.role === 'direktur';
    return (
      <div className="glass-panel p-6 sm:p-8 max-w-3xl space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-amber-700" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-slate-900">
              {isDirektur ? 'Mode Lihat Saja' : 'Akses Input Dokumen Terbatas'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {isDirektur ? (
                'Akun Direktur hanya memiliki akses lihat dan unduh'
              ) : (
                <>
                  Sesuai tata kelola pengendalian dokumen Mayapada Hospital Kuningan (MHKN),
                  penginputan dokumen regulasi dilakukan oleh{' '}
                  <strong className="text-slate-900">
                    Admin QR, Kadiv, Kadep, atau Kepala Unit (Kanit)
                  </strong>
                  . Akun staf non-Kanit hanya dapat melihat dan mencari dokumen regulasi yang telah
                  dirilis.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => jumpToDocuments('files')}
            className="rounded-full bg-[#0065A4] px-5 py-2 text-xs font-semibold text-white hover:bg-[#004E82]"
          >
            Lihat Direktori Dokumen
          </button>
        </div>
      </div>
    );
  }

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      const fileName = await downloadOfficialTemplateDocx({
        category,
        subcategory: category === 'Pedoman' ? pedomanSubcategory : undefined,
        unit: effectiveUnit,
        title: title.trim() || undefined,
        docNumber: requiresDocNumber
          ? activeSelectedRequest?.issuedDocNumber ||
            (canEditDocNumber ? manualDocNumber.trim() || undefined : undefined)
          : undefined,
        programPicName: programPicName.trim() || picInputName.trim() || undefined,
      });

      addToast({
        type: 'success',
        title: `Template Resmi ${category === 'Pedoman' ? pedomanSubcategory : categoryLabel} (.docx) Diunduh`,
        description: `${fileName} siap dibuka dan diedit langsung di Microsoft Word.`,
      });
    } catch {
      addToast({
        type: 'error',
        title: 'Gagal Mengunduh Template Word',
        description: 'Terjadi kendala saat menyiapkan berkas .docx resmi MHKN. Silakan coba lagi.',
      });
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleWordFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value so re-uploading the same filename triggers onChange
    e.target.value = '';
    if (!file) return;

    const validation = validateUploadFile(file, 'word');
    if (!validation.ok) {
      setWordUploadError(validation.error ?? 'Format file Word tidak valid.');
      setFormError(validation.error ?? 'Format file Word tidak valid.');
      return;
    }

    setWordUploadError('');
    setFormError('');
    setWordFileObj(file);
    setWordFileName(file.name);
    setWordFileSize(file.size);
    setShowPreviewPanel(true);

    if (file.size <= 8_000_000) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setWordFileBase64(reader.result);
        }
      };
      reader.readAsDataURL(file);
    } else {
      setWordFileBase64(undefined);
    }
  };

  const handlePdfFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validation = validateUploadFile(file, 'pdf');
    if (!validation.ok) {
      setPdfUploadError(validation.error ?? 'Format file PDF tidak valid.');
      setFormError(validation.error ?? 'Format file PDF tidak valid.');
      return;
    }

    setPdfUploadError('');
    setFormError('');
    setPdfFileName(file.name);
    setPdfFileSize(file.size);
    setShowPreviewPanel(true);

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const base64 = reader.result.split(',')[1];
        setPdfFileBase64(base64);
        setPdfUploadKey(`pdf-${file.name}-${file.size}-${file.lastModified}-${Date.now()}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveWordFile = () => {
    conversionJobRef.current++;
    setWordFileObj(null);
    setWordFileName('');
    setWordFileSize(0);
    setWordFileBase64(undefined);
    setWordUploadError('');
    setConvertingWordToPdf(false);
    setConversionError('');
    setConvertedPdfBase64(undefined);
    setConvertedPageCount(0);
    setConvertedKey('');
    setConvertedVerification(null);
  };

  const handleRemovePdfFile = () => {
    setPdfFileName('');
    setPdfFileSize(0);
    setPdfFileBase64(undefined);
    setPdfUploadKey('');
    setPdfUploadError('');
  };

  const resetFormFields = () => {
    conversionJobRef.current++;
    setTitle('');
    setManualDocNumber('');
    setRevisionNumber('00');
    setAdditionalNotes('');
    setTagsText('');
    setExpiryDate('');
    setWordFileObj(null);
    setWordFileName('');
    setWordFileSize(0);
    setWordFileBase64(undefined);
    setWordUploadError('');
    setPdfFileName('');
    setPdfFileSize(0);
    setPdfFileBase64(undefined);
    setPdfUploadKey('');
    setPdfUploadError('');
    setConvertingWordToPdf(false);
    setConversionError('');
    setConvertedPdfBase64(undefined);
    setConvertedPageCount(0);
    setConvertedKey('');
    setConvertedVerification(null);
    setFormError('');
    setMissingFields([]);
    setSelectedNumberingRequestId(null);
  };

  const handleSubmitNumberingRequestForm = (e: React.FormEvent) => {
    e.preventDefault();
    setReqFormError('');
    const res = submitNumberingRequest({
      category: reqCategory,
      title: reqTitle,
      unit: reqUnit,
      notes: reqNotes,
    });
    if (!res.ok) {
      setReqFormError(res.error ?? 'Gagal mengirim pengajuan penomoran.');
      return;
    }
    setReqTitle('');
    setReqNotes('');
    setShowNumberingForm(false);
  };

  const handleSelectIssuedRequest = (req: NumberingRequest) => {
    setCategory(req.category);
    if (allowedUnits.includes(req.unit)) {
      setSelectedUnit(req.unit);
    }
    setSelectedNumberingRequestId(req.id);
    setTitle(req.title);
    setManualDocNumber(req.issuedDocNumber ?? '');
    setFormError('');
    setMissingFields([]);
    addToast({
      type: 'info',
      title: 'Siap Input Dokumen',
      description: `Nomor resmi ${req.issuedDocNumber} terpasang otomatis untuk ${req.title}.`,
    });
  };

  const handleIssueRequestNumber = (req: NumberingRequest) => {
    setNumberingActionError('');
    const suggested = getNextDocumentNumber(
      documents,
      req.category,
      req.unit,
      new Date().getFullYear(),
      undefined,
      masterUnits
    ).docNumber;
    const targetNumber = (issueNumberByReqId[req.id] ?? suggested).trim();
    const res = issueNumberingRequest(req.id, targetNumber);
    if (!res.ok) {
      setNumberingActionError(res.error ?? 'Gagal menerbitkan nomor dokumen.');
      return;
    }
    setIssueNumberByReqId((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });
  };

  const handleRejectRequestNumber = (req: NumberingRequest) => {
    setNumberingActionError('');
    const reason = (rejectReasonByReqId[req.id] ?? '').trim();
    const res = rejectNumberingRequest(req.id, reason);
    if (!res.ok) {
      setNumberingActionError(res.error ?? 'Alasan penolakan wajib diisi.');
      return;
    }
    setRejectingReqId(null);
    setRejectReasonByReqId((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });
  };

  const handleSubmitSpoMigrasi = async (saveAsDraft: boolean) => {
    setFormError('');
    setMissingFields([]);

    const parsedTags = parseKeywordsInput(tagsText).map((t) => t.toLowerCase());
    if (saveAsDraft && parsedTags.length === 0) {
      setMissingFields([{ key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' }]);
      setFormError('Kata Kunci Pencarian wajib diisi sebelum menyimpan dokumen.');
      addToast({
        type: 'warning',
        title: 'Kata Kunci Pencarian Wajib Diisi',
        description: 'Silakan isi minimal satu kata kunci pencarian (pisahkan dengan koma) sebelum menyimpan draft.',
      });
      return;
    }

    const rawTitle = title.trim();
    const docDisplayTitle = rawTitle || 'Draft SPO (Judul Belum Diisi)';
    const syncedWordName = wordFileName
      ? buildTitleSyncedFileName(docDisplayTitle, wordFileName, '.docx')
      : undefined;
    const syncedPdfName = pdfFileName
      ? buildTitleSyncedFileName(docDisplayTitle, pdfFileName, '.pdf')
      : undefined;

    if (!saveAsDraft) {
      const localCheck = validateDocumentForReview({
        category: 'SPO',
        title: rawTitle,
        unit: effectiveUnit,
        docNumber: canEditDocNumber ? manualDocNumber.trim() : PENDING_DOC_NUMBER_LABEL,
        stage: 'draft',
        picInputName: picInputName.trim(),
        createdBy: '',
        documentDate: documentDate || today,
        effectiveDate: effectiveDate || documentDate || today,
        wordFileName: syncedWordName,
        pdfFileName: syncedPdfName,
        tags: parsedTags,
      });

      const extraMissing: MissingRequiredField[] = [...localCheck.missingFields];
      if (canEditDocNumber && !manualDocNumber.trim()) {
        extraMissing.unshift({
          key: 'manualDocNumber',
          label: 'Nomor Dokumen SPO Lama (Admin QR)',
          step: 'identitas',
        });
      }

      if (extraMissing.length > 0) {
        setMissingFields(extraMissing);
        setFormError(INCOMPLETE_REVIEW_ERROR_MESSAGE);
        addToast({
          type: 'warning',
          title: 'Dokumen Belum Lengkap untuk Diajukan Review',
          description: INCOMPLETE_REVIEW_ERROR_MESSAGE,
        });
        return;
      }

      if (currentUser) {
        setSubmittingUpload(true);
        try {
          const serverCheck = await validateDocumentSubmissionOnServer(
            {
              category: 'SPO',
              title: rawTitle,
              unit: effectiveUnit,
              docNumber: canEditDocNumber ? manualDocNumber.trim() : PENDING_DOC_NUMBER_LABEL,
              stage: 'draft',
              picInputName: picInputName.trim(),
              createdBy: currentUser.name,
              documentDate: documentDate || today,
              effectiveDate: effectiveDate || documentDate || today,
              wordFileName: syncedWordName,
              pdfFileName: syncedPdfName,
              tags: parsedTags,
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
            return;
          }
        } finally {
          setSubmittingUpload(false);
        }
      }
    }

    const res = createDocument({
      inputType: 'migrasi',
      category: 'SPO',
      unit: effectiveUnit,
      title: docDisplayTitle,
      description:
        additionalNotes.trim() ||
        `Migrasi SPO Lama (${canEditDocNumber ? manualDocNumber.trim() : PENDING_DOC_NUMBER_LABEL}, Rev. ${revisionNumber.trim() || '00'}) — Unit ${effectiveUnit}`,
      additionalNotes: additionalNotes.trim() || undefined,
      tags: parsedTags,
      manualDocNumber: canEditDocNumber ? manualDocNumber.trim() : undefined,
      revisionNumber: revisionNumber.trim() || '00',
      documentDate: documentDate || today,
      effectiveDate: effectiveDate || documentDate || today,
      expiryDate: canEditExpiry ? expiryDate : '',
      wordFileName: syncedWordName,
      wordFileBase64,
      pdfFileName: syncedPdfName,
      pdfFileBase64,
      assignedApproverUnit: unitApprover?.name ?? `Kadept / Kadiv Pembina ${effectiveUnit}`,
      picInputName: picInputName.trim(),
      saveAsDraft,
    });

    if (!res.ok) {
      setFormError(res.error ?? 'Gagal menyimpan SPO Migrasi.');
      return;
    }

    resetFormFields();
    jumpToDocuments('approvals');
  };

  const handleSubmitNonSpo = async (saveAsDraft: boolean) => {
    setFormError('');
    setMissingFields([]);

    if (isLockedWaitingQrNumber) {
      const msg = `Dokumen ${categoryLabel} wajib memiliki nomor resmi dari Departemen QR terlebih dahulu. Ajukan penomoran ke QR di atas sebelum menginput dokumen.`;
      setFormError(msg);
      addToast({
        type: 'warning',
        title: 'Menunggu penomoran dari QR',
        description: msg,
      });
      return;
    }

    const parsedTags = parseKeywordsInput(tagsText).map((t) => t.toLowerCase());
    if (saveAsDraft && parsedTags.length === 0) {
      setMissingFields([{ key: 'tags', label: 'Kata Kunci Pencarian', step: 'identitas' }]);
      setFormError('Kata Kunci Pencarian wajib diisi sebelum menyimpan dokumen.');
      addToast({
        type: 'warning',
        title: 'Kata Kunci Pencarian Wajib Diisi',
        description: 'Silakan isi minimal satu kata kunci pencarian (pisahkan dengan koma) sebelum menyimpan draft.',
      });
      return;
    }

    if (!pdfFileBase64 && wordFileObj && convertingWordToPdf) {
      setFormError(
        'Mohon tunggu proses konversi pratinjau PDF dari file Word selesai terlebih dahulu.'
      );
      return;
    }
    if (!saveAsDraft && !pdfFileBase64 && wordFileObj && !convertedPdfBase64 && conversionError) {
      setFormError(
        'Konversi pratinjau PDF dari file Word belum berhasil. Klik "Coba Lagi" pada panel pratinjau atau unggah file PDF hasil ekspor Microsoft Word.'
      );
      return;
    }

    const rawTitle = title.trim();
    const docDisplayTitle = rawTitle || 'Draft Dokumen (Judul Belum Diisi)';
    const needsProgramPic = category === 'Program Kerja' || category === 'Laporan Evaluasi';
    const subcat = category === 'Pedoman' ? pedomanSubcategory : undefined;
    const syncedWordName = wordFileName
      ? buildTitleSyncedFileName(docDisplayTitle, wordFileName, '.docx')
      : undefined;

    // Prioritize manually uploaded PDF; otherwise persist synced auto-converted PDF from Word
    const effectivePdfBase64 = pdfFileBase64 || convertedPdfBase64;
    const rawPdfName = pdfFileName || (effectivePdfBase64 && wordFileName ? wordFileName.replace(/\.(docx?|DOCX?)$/, '.pdf') : '');
    const syncedPdfName = rawPdfName
      ? buildTitleSyncedFileName(docDisplayTitle, rawPdfName, '.pdf')
      : undefined;

    const effectiveSubmittedDocNumber = !requiresDocNumber
      ? ''
      : activeSelectedRequest?.issuedDocNumber
      ? activeSelectedRequest.issuedDocNumber
      : canEditDocNumber
      ? manualDocNumber.trim() || autoPreview.docNumber
      : PENDING_DOC_NUMBER_LABEL;

    if (!saveAsDraft) {
      const localCheck = validateDocumentForReview({
        category,
        title: rawTitle,
        unit: effectiveUnit,
        docNumber: effectiveSubmittedDocNumber,
        stage: 'draft',
        picInputName: picInputName.trim(),
        createdBy: '',
        programPicName: needsProgramPic ? programPicName.trim() : undefined,
        documentDate: documentDate || today,
        effectiveDate: effectiveDate || documentDate || today,
        wordFileName: syncedWordName,
        pdfFileName: syncedPdfName,
        tags: parsedTags,
      });

      if (!localCheck.ok) {
        setMissingFields(localCheck.missingFields);
        setFormError(localCheck.message || INCOMPLETE_REVIEW_ERROR_MESSAGE);
        addToast({
          type: 'warning',
          title: 'Dokumen Belum Lengkap untuk Diajukan Review',
          description: localCheck.message || INCOMPLETE_REVIEW_ERROR_MESSAGE,
        });
        return;
      }

      if (currentUser) {
        setSubmittingUpload(true);
        try {
          const serverCheck = await validateDocumentSubmissionOnServer(
            {
              category,
              title: rawTitle,
              unit: effectiveUnit,
              docNumber: effectiveSubmittedDocNumber,
              stage: 'draft',
              picInputName: picInputName.trim(),
              createdBy: currentUser.name,
              programPicName: needsProgramPic ? programPicName.trim() : undefined,
              documentDate: documentDate || today,
              effectiveDate: effectiveDate || documentDate || today,
              wordFileName: syncedWordName,
              pdfFileName: syncedPdfName,
              tags: parsedTags,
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
            return;
          }
        } finally {
          setSubmittingUpload(false);
        }
      }
    }

    const res = createDocument({
      inputType: nonSpoInputType,
      category,
      documentSubcategory: subcat,
      unit: effectiveUnit,
      title: docDisplayTitle,
      description:
        additionalNotes.trim() ||
        `${subcat ?? categoryLabel} Unit ${effectiveUnit} — Mayapada Hospital Kuningan`,
      additionalNotes: additionalNotes.trim() || undefined,
      tags: parsedTags,
      manualDocNumber: requiresDocNumber
        ? canEditDocNumber
          ? manualDocNumber.trim() || activeSelectedRequest?.issuedDocNumber || undefined
          : undefined
        : undefined,
      numberingRequestId: requiresPreNumbering ? activeSelectedRequest?.id : undefined,
      documentDate: documentDate || today,
      effectiveDate: effectiveDate || documentDate || today,
      expiryDate: canEditExpiry ? expiryDate : '',
      wordFileName: syncedWordName,
      wordFileBase64,
      pdfFileName: syncedPdfName,
      pdfFileBase64: effectivePdfBase64,
      assignedApproverUnit: unitApprover?.name ?? `Kadept / Kadiv Pembina ${effectiveUnit}`,
      picInputName: picInputName.trim(),
      programPicName: needsProgramPic ? programPicName.trim() : undefined,
      saveAsDraft,
    });

    if (!res.ok) {
      setFormError(res.error ?? 'Gagal menyimpan dokumen.');
      return;
    }

    resetFormFields();
    jumpToDocuments('approvals');
  };

  // Shared Synced PDF Preview Panel (Direct 1:1 Word -> PDF conversion, zero stale cache)
  const renderSyncedPdfPreviewPanel = () => {
    const hasUploadedPdf = Boolean(pdfFileBase64 && pdfFileName);
    const hasWord = Boolean(wordFileObj || wordFileName);
    if (!hasUploadedPdf && !hasWord) return null;

    const activePdfBase64 = hasUploadedPdf ? pdfFileBase64 : convertedPdfBase64;
    const activeKey = hasUploadedPdf ? pdfUploadKey || pdfFileName : convertedKey || wordFileName;
    const sourceBadge = hasUploadedPdf
      ? 'Sumber: File PDF yang Diunggah'
      : convertedPdfBase64
      ? `Sumber: Sinkron 1:1 dari Word (${convertedPageCount} hal.)`
      : 'Sumber: Konversi Otomatis dari Word';

    const displayFileName = hasUploadedPdf
      ? title.trim()
        ? buildTitleSyncedFileName(title.trim(), pdfFileName, '.pdf')
        : pdfFileName
      : title.trim()
      ? buildTitleSyncedFileName(title.trim(), wordFileName, '.pdf')
      : wordFileName.replace(/\.(docx?|DOCX?)$/, '.pdf');

    return (
      <div className="rounded-2xl border border-[#0065A4]/25 bg-white overflow-hidden shadow-xs">
        <div className="px-4 py-2.5 border-b border-slate-200/80 bg-[#F0F6FC]/75 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 text-[#0065A4] shrink-0" />
            <span className="font-bold text-slate-900">Pratinjau PDF</span>
            <span className="rounded-full border border-[#0065A4]/20 bg-white px-2.5 py-0.5 text-[10.5px] font-semibold text-[#004E82]">
              {sourceBadge}
            </span>
            <span className="font-mono text-[11px] text-slate-600 truncate max-w-[260px]">
              {displayFileName}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!hasUploadedPdf && wordFileObj && !convertingWordToPdf && (
              <button
                type="button"
                onClick={() => void runWordToPdfConversion(wordFileObj, category)}
                className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Sinkron Ulang</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPreviewPanel((prev) => !prev)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 transition-colors"
            >
              {showPreviewPanel ? 'Sembunyikan' : 'Tampilkan'}
            </button>
          </div>
        </div>

        {showPreviewPanel && (
          <div>
            {!hasUploadedPdf && convertingWordToPdf ? (
              <div className="py-14 px-6 flex flex-col items-center justify-center gap-3 text-center bg-slate-50/70">
                <div className="w-11 h-11 rounded-2xl bg-[#0065A4]/10 border border-[#0065A4]/20 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-[#0065A4] animate-spin" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Memproses pratinjau...</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Mengonversi file Word (<span className="font-mono">{wordFileName}</span>) ke PDF
                    sesuai tata letak, cover, tabel, dan format aslinya.
                  </p>
                </div>
              </div>
            ) : !hasUploadedPdf && conversionError ? (
              <div className="p-5 bg-rose-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-rose-900">
                      Gagal Memproses Pratinjau PDF dari File Word
                    </p>
                    <p className="text-xs text-rose-700 leading-relaxed">{conversionError}</p>
                  </div>
                </div>
                {wordFileObj && (
                  <button
                    type="button"
                    onClick={() => void runWordToPdfConversion(wordFileObj, category)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Coba Lagi</span>
                  </button>
                )}
              </div>
            ) : activePdfBase64 ? (
              <SyncedPdfPreviewPane
                key={activeKey}
                pdfBase64={activePdfBase64}
                conversionKey={activeKey}
                fileName={displayFileName}
                verification={hasUploadedPdf ? null : convertedVerification}
              />
            ) : (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                Menyiapkan pratinjau PDF dokumen...
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const roleBadgeLabel = currentUser ? getRoleDisplayLabel(currentUser.role) : 'Kepala Unit (Kanit)';

  return (
    <div className="w-full max-w-5xl min-w-0 space-y-6">
      {/* Category Selector & Unit Ownership Bar */}
      <section className="glass-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Input Dokumen Regulasi · Unit {effectiveUnit}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Akun Aktif: <strong className="text-slate-700">{currentUser?.name}</strong> ({roleBadgeLabel}).
              {(currentUser?.role === 'kadep' || currentUser?.role === 'kadiv') && (
                <>
                  {' '}
                  Wewenang input unit binaan:{' '}
                  <strong className="text-[#0065A4]">{allowedUnits.join(', ')}</strong>.
                </>
              )}
              {' '}Seluruh kategori dokumen mengikuti proses persetujuan berjenjang resmi MHKN.
            </p>
          </div>

          {allowedUnits.length > 1 ? (
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="input-unit-select"
                className="text-xs font-semibold text-slate-600 whitespace-nowrap"
              >
                Unit Pemilik:
              </label>
              <select
                id="input-unit-select"
                value={effectiveUnit}
                onChange={(e) => setSelectedUnit(e.target.value as HospitalUnit)}
                className="rounded-full border border-[#0065A4]/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#004E82] focus:border-[#0065A4] focus:outline-none"
              >
                {allowedUnits.map((u) => (
                  <option key={u} value={u}>
                    Unit {u}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4]/10 border border-[#0065A4]/20 px-3 py-1 text-xs font-semibold text-[#004E82] whitespace-nowrap shrink-0">
              <Lock className="w-3.5 h-3.5" />
              <span>Unit {effectiveUnit}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {DOCUMENT_CATEGORIES.map((cat) => {
            const isSelected = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategory(cat);
                  setFormError('');
                  setWordUploadError('');
                  setPdfUploadError('');
                }}
                className={`rounded-full px-4 py-2 text-xs font-semibold border transition-all ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#0065A4] to-[#0284C7] text-white border-transparent shadow-sm'
                    : 'bg-white/80 text-slate-700 border-slate-200 hover:border-[#0065A4]/40 hover:text-[#0065A4]'
                }`}
              >
                {getDocumentCategoryLabel(cat)}
              </button>
            );
          })}
        </div>

        {/* SPO & Kebijakan 2-mode switch: Form Builder vs Upload Migrasi */}
        {category === 'SPO' ? (
          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSpoInputMode('builder');
                setFormError('');
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold border transition-all ${
                spoInputMode === 'builder'
                  ? 'bg-[#00A63E]/12 text-[#007E2E] border-[#00A63E]/30'
                  : 'bg-white/75 text-slate-600 border-slate-200 hover:border-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>SPO Baru (Formulir SPO Resmi · Otomatis Word &amp; PDF)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSpoInputMode('migrasi');
                setFormError('');
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold border transition-all ${
                spoInputMode === 'migrasi'
                  ? 'bg-[#0065A4]/12 text-[#004E82] border-[#0065A4]/30'
                  : 'bg-white/75 text-slate-600 border-slate-200 hover:border-slate-300'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>SPO Migrasi (Upload Dokumen SPO Lama)</span>
            </button>
          </div>
        ) : category === 'Kebijakan' ? (
          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setKebijakanInputMode('builder');
                setFormError('');
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold border transition-all ${
                kebijakanInputMode === 'builder'
                  ? 'bg-[#00A63E]/12 text-[#007E2E] border-[#00A63E]/30'
                  : 'bg-white/75 text-slate-600 border-slate-200 hover:border-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Formulir Kebijakan Resmi (Otomatis Word &amp; PDF)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setKebijakanInputMode('upload');
                setFormError('');
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold border transition-all ${
                kebijakanInputMode === 'upload'
                  ? 'bg-[#0065A4]/12 text-[#004E82] border-[#0065A4]/30'
                  : 'bg-white/75 text-slate-600 border-slate-200 hover:border-slate-300'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Upload / Migrasi Kebijakan Lama</span>
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#0065A4]/15 bg-[#F0F6FC]/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-[#0065A4] shrink-0" />
              <span>
                <strong>{categoryLabel}:</strong> {policy.workflowSummary}
              </span>
            </div>
            <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#004E82]">
              {policy.signatureSummary}
            </span>
          </div>
        )}
      </section>

      {/* MODE A: DIRECT SPO BUILDER (SPO BARU) */}
      {category === 'SPO' && spoInputMode === 'builder' && (
        <SpoBuilderForm selectedUnit={effectiveUnit} />
      )}

      {/* MODE A2: DIRECT KEBIJAKAN BUILDER (KEBIJAKAN BARU) */}
      {category === 'Kebijakan' && kebijakanInputMode === 'builder' && (
        <KebijakanBuilderForm selectedUnit={effectiveUnit} />
      )}

      {/* MODE B: SPO MIGRASI (Unchanged flow + Synced Word->PDF Preview) */}
      {category === 'SPO' && spoInputMode === 'migrasi' && (
        <section className="glass-panel p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Migrasi Dokumen SPO Lama · Unit {effectiveUnit}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Khusus untuk digitalisasi &amp; migrasi SPO lama yang telah memiliki nomor dokumen
                eksisting. Untuk pembuatan SPO baru, gunakan tab <strong>SPO Baru</strong> di atas.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-semibold text-amber-800 whitespace-nowrap shrink-0">
              Mode Migrasi SPO Lama
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="spo-mig-number" className="block text-xs font-semibold text-slate-700">
                Nomor Dokumen SPO{' '}
                {canEditDocNumber ? (
                  <span className="text-rose-600">*</span>
                ) : (
                  <span className="text-slate-400 font-normal">(Khusus Admin QR)</span>
                )}
              </label>
              {canEditDocNumber ? (
                <input
                  id="spo-mig-number"
                  data-field-key="manualDocNumber"
                  type="text"
                  value={manualDocNumber}
                  onChange={(e) => {
                    setManualDocNumber(e.target.value);
                    clearFieldError('manualDocNumber');
                  }}
                  placeholder="Contoh: SPO/MHKN/IGD/012-01"
                  className={`mt-1.5 w-full rounded-xl border px-3.5 py-2 font-mono text-sm text-slate-900 focus:outline-none ${
                    missingKeySet.has('manualDocNumber')
                      ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                      : 'border-slate-200 bg-white focus:border-[#0065A4]'
                  }`}
                />
              ) : (
                <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/75 px-3.5 py-2 text-xs text-amber-900">
                  <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    <strong className="font-mono">{PENDING_DOC_NUMBER_LABEL}</strong> — Nomor
                    dokumen resmi diisi khusus oleh Admin QR pada tahap Review QR.
                  </span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="spo-mig-rev" className="block text-xs font-semibold text-slate-700">
                Nomor Revisi
              </label>
              <input
                id="spo-mig-rev"
                type="text"
                value={revisionNumber}
                onChange={(e) => setRevisionNumber(e.target.value)}
                placeholder="00 / 01 / 02"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="spo-mig-title" className="block text-xs font-semibold text-slate-700">
              Nama / Judul SPO <span className="text-rose-600">*</span>
            </label>
            <input
              id="spo-mig-title"
              data-field-key="title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                clearFieldError('title');
              }}
              placeholder={`Contoh: SPO Pelayanan Unit ${effectiveUnit}`}
              className={`mt-1.5 w-full rounded-xl border px-3.5 py-2 text-sm text-slate-900 focus:outline-none ${
                missingKeySet.has('title')
                  ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                  : 'border-slate-200 bg-white focus:border-[#0065A4]'
              }`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="spo-mig-effective" className="block text-xs font-semibold text-slate-700">
                Tanggal Terbit / Efektif
              </label>
              <input
                id="spo-mig-effective"
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="spo-mig-expiry" className="block text-xs font-semibold text-slate-700">
                Tanggal Kadaluarsa{' '}
                {!canEditExpiry && <span className="text-slate-400 font-normal">(Khusus Admin QR)</span>}
              </label>
              {canEditExpiry ? (
                <input
                  id="spo-mig-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
                />
              ) : (
                <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Belum ditetapkan oleh Admin QR</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="spo-mig-pic" className="block text-xs font-bold text-slate-800">
                PIC PENGINPUT DOKUMEN <span className="text-rose-600">*</span>
              </label>
              <input
                id="spo-mig-pic"
                data-field-key="picInputName"
                type="text"
                value={picInputName}
                onChange={(e) => {
                  setPicInputName(e.target.value);
                  clearFieldError('picInputName');
                }}
                placeholder="Contoh: Nama Lengkap, S.Kep., Ners."
                className={`mt-1.5 w-full rounded-xl border px-3.5 py-2 text-xs text-slate-900 focus:outline-none ${
                  missingKeySet.has('picInputName')
                    ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-200 bg-white focus:border-[#0065A4]'
                }`}
              />
              <p className="mt-1 text-[10px] text-slate-500 leading-snug">
                Masukkan nama lengkap penginput sesuai jabatan atau posisi yang bersangkutan, termasuk gelar jika ada.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="spo-mig-tags" className="block text-xs font-semibold text-slate-700">
              Kata Kunci Pencarian (pisahkan dengan koma) <span className="text-rose-600">*</span>
            </label>
            <input
              id="spo-mig-tags"
              data-field-key="tags"
              type="text"
              required
              value={tagsText}
              onChange={(e) => {
                setTagsText(e.target.value);
                clearFieldError('tags');
              }}
              placeholder={`spo, migrasi, ${effectiveUnit.toLowerCase()}, pelayanan, keselamatan pasien`}
              className={`mt-1.5 w-full rounded-xl border px-3.5 py-2 text-sm text-slate-900 focus:outline-none ${
                missingKeySet.has('tags')
                  ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                  : 'border-slate-200 bg-white focus:border-[#0065A4]'
              }`}
            />
            {missingKeySet.has('tags') && (
              <p className="mt-1 text-[11px] font-medium text-rose-600">
                Kata Kunci Pencarian wajib diisi (minimal 1 kata kunci, pisahkan dengan koma).
              </p>
            )}
          </div>

          <div>
            <label htmlFor="spo-mig-notes" className="block text-xs font-semibold text-slate-700">
              Catatan Migrasi (Opsional)
            </label>
            <textarea
              id="spo-mig-notes"
              rows={2}
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="Catatan singkat riwayat perubahan atau konteks migrasi SPO lama..."
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
            />
          </div>

          {/* Dual Word + PDF upload for SPO Migration */}
          <div className="space-y-3 pt-1">
            <p className="text-xs font-bold text-slate-800">
              Upload Berkas SPO Migrasi (Word .docx + PDF .pdf) <span className="text-rose-600">*</span>
            </p>
            <div data-field-key="files" className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div
                data-field-key="wordFileName"
                className={`rounded-2xl border border-dashed p-4 space-y-2.5 ${
                  missingKeySet.has('wordFileName')
                    ? 'border-rose-400 bg-rose-50/50'
                    : 'border-[#0065A4]/35 bg-[#F0F6FC]/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <FileSpreadsheet className="w-5 h-5 text-[#0065A4] shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-slate-900">1. Berkas Word (.doc / .docx) *</p>
                      <p className="text-[11px] text-slate-500">Format: .docx / .doc · Maks. {MAX_UPLOAD_FILE_LABEL}</p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white cursor-pointer transition-colors whitespace-nowrap">
                    <FileUp className="w-3.5 h-3.5" />
                    <span>{wordFileName ? 'Ganti Word' : 'Pilih Word'}</span>
                    <input
                      type="file"
                      accept=".docx,.doc"
                      onChange={handleWordFileChange}
                      className="sr-only"
                    />
                  </label>
                </div>
                {wordUploadError && (
                  <p className="text-[11px] font-medium text-rose-700">{wordUploadError}</p>
                )}
                {wordFileName && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#007E2E] font-mono flex items-center gap-1.5 truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00A63E] shrink-0" />
                      <span className="truncate">{wordFileName}</span>
                    </p>
                    <button
                      type="button"
                      onClick={handleRemoveWordFile}
                      className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 shrink-0"
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </div>

              <div
                data-field-key="pdfFileName"
                className={`rounded-2xl border border-dashed p-4 space-y-2.5 ${
                  missingKeySet.has('pdfFileName')
                    ? 'border-rose-400 bg-rose-50/50'
                    : 'border-[#00A63E]/35 bg-emerald-50/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <FileText className="w-5 h-5 text-[#00A63E] shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-slate-900">2. Berkas PDF (.pdf) *</p>
                      <p className="text-[11px] text-slate-500">Format: .pdf · Maks. {MAX_UPLOAD_FILE_LABEL}</p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/25 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white cursor-pointer transition-colors whitespace-nowrap">
                    <FileUp className="w-3.5 h-3.5" />
                    <span>{pdfFileName ? 'Ganti PDF' : 'Pilih PDF'}</span>
                    <input
                      type="file"
                      accept=".pdf"
                      onChange={handlePdfFileChange}
                      className="sr-only"
                    />
                  </label>
                </div>
                {pdfUploadError && (
                  <p className="text-[11px] font-medium text-rose-700">{pdfUploadError}</p>
                )}
                {pdfFileName && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#007E2E] font-mono flex items-center gap-1.5 truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00A63E] shrink-0" />
                      <span className="truncate">
                        {title.trim()
                          ? buildTitleSyncedFileName(title.trim(), pdfFileName, '.pdf')
                          : pdfFileName}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={handleRemovePdfFile}
                      className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 shrink-0"
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </div>
            </div>

            {renderSyncedPdfPreviewPanel()}
          </div>

          {(isDirectToQr || isDirectToKadiv) && (
            <div className="rounded-2xl border border-[#0065A4]/20 bg-[#F0F6FC]/80 px-4 py-2.5 flex items-center gap-2 text-xs text-[#004E82]">
              <Info className="w-4 h-4 shrink-0 text-[#0065A4]" />
              <span>
                Anda menginput menggunakan akun <strong>{roleBadgeLabel}</strong>. Dokumen
                akan langsung masuk ke tahap{' '}
                <strong>{isDirectToQr ? 'Review QR / Admin' : 'Persetujuan Kadiv'}</strong> sesuai
                hierarki proses persetujuan.
              </span>
            </div>
          )}

          {missingFields.length > 0 ? (
            <MissingFieldsJumpMenu
              headline={formError || INCOMPLETE_REVIEW_ERROR_MESSAGE}
              missingFields={missingFields}
              stepLabels={{
                identitas: 'Identitas & Metadata SPO',
                berkas: 'Upload Berkas Word & PDF',
              }}
              onJumpToStep={(_stepId, firstField) => {
                if (firstField?.key) focusDocumentFormField(firstField.key);
              }}
              onJumpToField={(field) => {
                focusDocumentFormField(field.key);
              }}
            />
          ) : (
            formError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-300 bg-rose-50/95 px-4 py-3 text-xs font-bold text-rose-900"
              >
                {formError}
              </div>
            )
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={submittingUpload}
              onClick={() => void handleSubmitSpoMigrasi(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Draft</span>
            </button>
            <button
              type="button"
              disabled={submittingUpload}
              onClick={() => void handleSubmitSpoMigrasi(false)}
              className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-6 py-2.5 text-sm font-semibold text-white hover:opacity-95 shadow-[0_10px_24px_rgba(0,101,164,0.28)] transition-all whitespace-nowrap disabled:opacity-50"
            >
              {submittingUpload ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>
                {isDirectToQr
                  ? 'Kirim SPO Langsung ke Review QR'
                  : isDirectToKadiv
                  ? 'Ajukan SPO ke Kadiv'
                  : 'Ajukan SPO ke Kadep'}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* MODE C: NON-SPO FORM (Metadata Umum + Upload Word & Upload PDF side-by-side + Synced PDF Preview) */}
      {category !== 'SPO' && !(category === 'Kebijakan' && kebijakanInputMode === 'builder') && (
        <div className="space-y-5">
          {/* Point 7: Pengajuan Penomoran ke Departemen QR (Pedoman, Panduan, SK) */}
          {requiresPreNumbering && (
            <section className="glass-panel p-5 sm:p-6 space-y-4 border border-[#0065A4]/20">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4]/10 border border-[#0065A4]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#004E82]">
                      <Hash className="w-3.5 h-3.5" />
                      <span>Pengajuan Penomoran</span>
                    </span>
                    {isLockedWaitingQrNumber && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                        <Clock className="w-3 h-3" />
                        <span>Menunggu penomoran dari QR</span>
                      </span>
                    )}
                    {activeSelectedRequest && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Nomor Diterbitkan: {activeSelectedRequest.issuedDocNumber}</span>
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-bold text-slate-900">
                    Permintaan Nomor SK ke Departemen QR — {categoryLabel}
                  </h2>
                  <p className="text-xs text-slate-600">
                    Untuk <strong>Pedoman, Panduan, dan SK Tim</strong>, ajukan permintaan nomor SK ke Departemen QR
                    terlebih dahulu. Setelah QR menerbitkan Nomor SK resmi, klik{' '}
                    <strong>Lanjut Input Dokumen</strong> agar nomor terpasang otomatis.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowNumberingForm((prev) => !prev);
                    setReqFormError('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:from-[#004E82] hover:to-[#0065A4] shadow-sm transition-all whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{showNumberingForm ? 'Tutup Form Pengajuan' : 'AJUKAN PERMINTAAN NOMOR SK'}</span>
                </button>
              </div>

              {showNumberingForm && (
                <form
                  onSubmit={handleSubmitNumberingRequestForm}
                  className="rounded-2xl border border-[#0065A4]/20 bg-[#F0F6FC]/70 p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-[#004E82]">
                    Formulir Pengajuan Penomoran Resmi ke Departemen QR
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="num-req-cat" className="block text-[11px] font-semibold text-slate-700">
                        Jenis Dokumen <span className="text-rose-600">*</span>
                      </label>
                      <select
                        id="num-req-cat"
                        value={reqCategory}
                        onChange={(e) => setReqCategory(e.target.value as NumberingRequestCategory)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      >
                        <option value="Pedoman">Pedoman</option>
                        <option value="Panduan">Panduan</option>
                        <option value="SK">SK Tim</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="num-req-unit" className="block text-[11px] font-semibold text-slate-700">
                        Unit <span className="text-rose-600">*</span>
                      </label>
                      <select
                        id="num-req-unit"
                        value={reqUnit}
                        onChange={(e) => setReqUnit(e.target.value as HospitalUnit)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      >
                        {allowedUnits.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="num-req-title" className="block text-[11px] font-semibold text-slate-700">
                        Judul Dokumen <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="num-req-title"
                        type="text"
                        required
                        value={reqTitle}
                        onChange={(e) => setReqTitle(e.target.value)}
                        placeholder={`Contoh: ${getDocumentCategoryLabel(reqCategory)} Pelayanan ${reqUnit}`}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="num-req-notes" className="block text-[11px] font-semibold text-slate-700">
                      Keterangan Singkat <span className="text-slate-400 font-normal">(Opsional)</span>
                    </label>
                    <input
                      id="num-req-notes"
                      type="text"
                      value={reqNotes}
                      onChange={(e) => setReqNotes(e.target.value)}
                      placeholder="Contoh: Dokumen baru tahun 2026 / Pembaruan pedoman pelayanan unit..."
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                    />
                  </div>
                  {reqFormError && (
                    <p className="text-xs font-semibold text-rose-700">{reqFormError}</p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNumberingForm(false)}
                      className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82]"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Kirim Pengajuan Penomoran ke QR</span>
                    </button>
                  </div>
                </form>
              )}

              {numberingActionError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
                  {numberingActionError}
                </div>
              )}

              {/* Daftar Pengajuan Penomoran */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800">
                    Daftar Pengajuan Penomoran {isAdminQr ? '(Seluruh Unit · Pedoman, Panduan & SK)' : `(${categoryLabel})`}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {(isAdminQr ? visibleNumberingRequests : categoryNumberingRequests).length} pengajuan
                  </span>
                </div>

                {(isAdminQr ? visibleNumberingRequests : categoryNumberingRequests).length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-xs text-slate-500 text-center">
                    Belum ada pengajuan penomoran untuk kategori ini. Klik{' '}
                    <strong className="text-[#004E82]">Ajukan Penomoran</strong> di atas untuk
                    meminta nomor resmi dari Departemen QR.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(isAdminQr ? visibleNumberingRequests : categoryNumberingRequests).map((req) => {
                      const isSelected = activeSelectedRequest?.id === req.id;
                      const suggestedNum = getNextDocumentNumber(
                        documents,
                        req.category,
                        req.unit,
                        new Date().getFullYear(),
                        undefined,
                        masterUnits
                      ).docNumber;
                      const statusBadge =
                        req.status === 'diterbitkan'
                          ? req.usedDocumentId
                            ? {
                                label: 'NOMOR SK DIBERIKAN · SUDAH DIINPUT',
                                cls: 'bg-sky-50 text-[#004E82] border-sky-200',
                              }
                            : {
                                label: 'NOMOR SK DIBERIKAN · MENUNGGU INPUT DOKUMEN',
                                cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                              }
                          : req.status === 'ditolak'
                          ? { label: 'DITOLAK', cls: 'bg-rose-50 text-rose-800 border-rose-200' }
                          : { label: 'MENUNGGU NOMOR SK', cls: 'bg-amber-50 text-amber-800 border-amber-200' };

                      return (
                        <div
                          key={req.id}
                          className={`rounded-2xl border p-3.5 text-xs space-y-2 transition-colors ${
                            isSelected
                              ? 'border-emerald-400 bg-emerald-50/50'
                              : 'border-slate-200 bg-white/90'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusBadge.cls}`}
                                >
                                  {statusBadge.label}
                                </span>
                                <span className="font-semibold text-[#0065A4]">
                                  {getDocumentCategoryLabel(req.category)}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="font-medium text-slate-700">{req.unit}</span>
                                <span className="text-slate-400">·</span>
                                <span className="font-mono text-[11px] text-slate-500">
                                  {formatWibDateTime(req.requestedAt)}
                                </span>
                              </div>
                              <p className="font-bold text-slate-900">{req.title}</p>
                              <p className="text-[11px] text-slate-500">
                                Pengaju: <strong className="text-slate-700">{req.requestedByName}</strong>
                                {req.notes ? ` · ${req.notes}` : ''}
                              </p>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {req.status === 'diterbitkan' && !req.usedDocumentId && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectIssuedRequest(req)}
                                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-semibold transition-all ${
                                    isSelected
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-[#0065A4] text-white hover:bg-[#004E82]'
                                  }`}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>
                                    {isSelected ? 'Sedang Digunakan' : 'Lanjut Input Dokumen'}
                                  </span>
                                </button>
                              )}
                              {req.status === 'diterbitkan' && req.usedDocumentId && (
                                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
                                  Sudah Diinput
                                </span>
                              )}
                            </div>
                          </div>

                          {req.status === 'diterbitkan' && req.issuedDocNumber && (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-900">
                              <span>
                                Nomor Resmi QR:{' '}
                                <strong className="font-mono text-xs">{req.issuedDocNumber}</strong>
                              </span>
                              <span className="text-emerald-700">
                                Diterbitkan oleh {req.processedByName || 'Admin QR'} ·{' '}
                                {formatWibDateTime(req.processedAt)}
                              </span>
                            </div>
                          )}

                          {req.status === 'ditolak' && (
                            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-[11px] text-rose-900">
                              <strong>Alasan Penolakan QR:</strong> {req.rejectionReason || '-'} (
                              {req.processedByName || 'Admin QR'} · {formatWibDateTime(req.processedAt)})
                            </div>
                          )}

                          {/* Admin QR Inline Issue / Reject Controls */}
                          {isAdminQr && req.status === 'menunggu' && (
                            <div className="pt-2 border-t border-slate-100 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={issueNumberByReqId[req.id] ?? suggestedNum}
                                  onChange={(e) =>
                                    setIssueNumberByReqId((prev) => ({
                                      ...prev,
                                      [req.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={suggestedNum}
                                  aria-label={`Nomor dokumen resmi untuk ${req.title}`}
                                  className="flex-1 min-w-[200px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleIssueRequestNumber(req)}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#00A63E] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#008C34]"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Terbitkan Nomor</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRejectingReqId((prev) => (prev === req.id ? null : req.id))
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Tolak</span>
                                </button>
                              </div>

                              {rejectingReqId === req.id && (
                                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/60 p-2.5">
                                  <input
                                    type="text"
                                    value={rejectReasonByReqId[req.id] ?? ''}
                                    onChange={(e) =>
                                      setRejectReasonByReqId((prev) => ({
                                        ...prev,
                                        [req.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Tuliskan alasan penolakan penomoran (wajib)..."
                                    aria-label="Alasan penolakan penomoran"
                                    className="flex-1 min-w-[200px] rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-rose-400 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRejectRequestNumber(req)}
                                    className="rounded-full bg-rose-600 px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                                  >
                                    Konfirmasi Tolak
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="glass-panel p-5 sm:p-6 space-y-5">
            {isLockedWaitingQrNumber && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-bold">Menunggu penomoran dari QR</p>
                  <p className="text-amber-900">
                    Form Input Dokumen untuk <strong>{categoryLabel}</strong> terkunci hingga Departemen QR
                    menerbitkan Nomor Dokumen resmi. Ajukan penomoran di panel atas, lalu klik{' '}
                    <strong>Lanjut Input Dokumen</strong> pada pengajuan yang berstatus{' '}
                    <strong>Diterbitkan</strong>.
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Form Input {categoryLabel} · Unit {effectiveUnit}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Lengkapi metadata singkat di bawah lalu unggah berkas Word, PDF, atau keduanya.
                  Pratinjau PDF otomatis menampilkan file PDF yang diunggah atau hasil konversi langsung dari Word.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={downloadingTemplate}
                  onClick={() => void handleDownloadTemplate()}
                  className="inline-flex items-center gap-2 rounded-full border border-[#0065A4]/30 bg-[#0065A4]/10 px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4]/15 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {downloadingTemplate ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>
                    Unduh Template {category === 'Pedoman' ? pedomanSubcategory : categoryLabel} (.docx)
                  </span>
                </button>
              </div>
            </div>

          {/* Subkategori Pedoman & Jenis Pengajuan */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {category === 'Pedoman' ? (
              <div>
                <label htmlFor="pedoman-subcat" className="block text-xs font-semibold text-slate-700">
                  Subkategori Pedoman <span className="text-rose-600">*</span>
                </label>
                <select
                  id="pedoman-subcat"
                  value={pedomanSubcategory}
                  onChange={(e) => setPedomanSubcategory(e.target.value as PedomanSubcategory)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
                >
                  {PEDOMAN_SUBCATEGORIES.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700">Jenis Dokumen</label>
                <input
                  type="text"
                  readOnly
                  value={categoryLabel}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-800"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">Klasifikasi Dokumen</label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNonSpoInputType('baru')}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                    nonSpoInputType === 'baru'
                      ? 'border-[#0065A4] bg-[#0065A4]/10 text-[#004E82]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Dokumen Baru
                </button>
                <button
                  type="button"
                  onClick={() => setNonSpoInputType('migrasi')}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                    nonSpoInputType === 'migrasi'
                      ? 'border-[#0065A4] bg-[#0065A4]/10 text-[#004E82]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Dokumen Lama / Migrasi
                </button>
              </div>
            </div>
          </div>

          {/* Nama/Judul & Nomor Dokumen (Disembunyikan total untuk Program Kerja & Laporan Evaluasi) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className={requiresDocNumber ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <label htmlFor="nonspo-title" className="block text-xs font-semibold text-slate-700">
                Nama / Judul Dokumen <span className="text-rose-600">*</span>
              </label>
              <input
                id="nonspo-title"
                data-field-key="title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  clearFieldError('title');
                }}
                placeholder={`Contoh: ${category === 'Pedoman' ? pedomanSubcategory : categoryLabel} Unit ${effectiveUnit}`}
                className={`mt-1.5 w-full rounded-xl border px-3.5 py-2 text-sm text-slate-900 focus:outline-none ${
                  missingKeySet.has('title')
                    ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-200 bg-white focus:border-[#0065A4]'
                }`}
              />
            </div>

            {requiresDocNumber && (
              <div>
                <label htmlFor="nonspo-number" className="block text-xs font-semibold text-slate-700">
                  Nomor Dokumen{' '}
                  {canEditDocNumber ? (
                    <span className="text-slate-400 font-normal">(Opsional · Admin QR)</span>
                  ) : activeSelectedRequest?.issuedDocNumber ? (
                    <span className="text-emerald-700 font-normal">(Diterbitkan QR · Terkunci)</span>
                  ) : (
                    <span className="text-slate-400 font-normal">(Khusus Admin QR)</span>
                  )}
                </label>
                {canEditDocNumber ? (
                  <>
                    <input
                      id="nonspo-number"
                      type="text"
                      value={manualDocNumber}
                      onChange={(e) => setManualDocNumber(e.target.value)}
                      placeholder={autoPreview.docNumber}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">
                      Kosongkan untuk nomor otomatis:{' '}
                      <span className="font-mono font-semibold">{autoPreview.docNumber}</span>
                    </p>
                  </>
                ) : activeSelectedRequest?.issuedDocNumber ? (
                  <div className="mt-1.5 flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50/75 px-3 py-2 text-xs text-emerald-900">
                    <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <input
                      id="nonspo-number"
                      type="text"
                      readOnly
                      value={activeSelectedRequest.issuedDocNumber}
                      className="w-full bg-transparent font-mono font-bold text-emerald-900 focus:outline-none cursor-not-allowed"
                    />
                  </div>
                ) : (
                  <div className="mt-1.5 flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/75 px-3 py-2 text-[11px] text-amber-900">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span className="truncate font-mono font-semibold">
                      {requiresPreNumbering ? 'Menunggu penomoran dari QR' : PENDING_DOC_NUMBER_LABEL}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tanggal Dokumen, Tanggal Efektif, Tanggal Kadaluarsa (Admin QR only), PIC */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="nonspo-doc-date" className="block text-xs font-semibold text-slate-700">
                Tanggal Dokumen
              </label>
              <input
                id="nonspo-doc-date"
                type="date"
                value={documentDate}
                onChange={(e) => setDocumentDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="nonspo-effective" className="block text-xs font-semibold text-slate-700">
                Tanggal Efektif <span className="text-slate-400 font-normal">(Opsional)</span>
              </label>
              <input
                id="nonspo-effective"
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="nonspo-expiry" className="block text-xs font-semibold text-slate-700">
                Tanggal Kadaluarsa{' '}
                {!canEditExpiry && <span className="text-slate-400 font-normal">(Admin QR)</span>}
              </label>
              {canEditExpiry ? (
                <input
                  id="nonspo-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                />
              ) : (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">Belum ditetapkan Admin QR</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="nonspo-pic" className="block text-xs font-bold text-slate-800">
                PIC PENGINPUT DOKUMEN <span className="text-rose-600">*</span>
              </label>
              <input
                id="nonspo-pic"
                data-field-key="picInputName"
                type="text"
                value={picInputName}
                onChange={(e) => {
                  setPicInputName(e.target.value);
                  clearFieldError('picInputName');
                }}
                placeholder="Contoh: Nama Lengkap, S.Kep., Ners."
                className={`mt-1.5 w-full rounded-xl border px-3 py-2 text-xs text-slate-900 focus:outline-none ${
                  missingKeySet.has('picInputName')
                    ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-200 bg-white focus:border-[#0065A4]'
                }`}
              />
              <p className="mt-1 text-[10px] text-slate-500 leading-snug">
                Masukkan nama lengkap penginput sesuai jabatan atau posisi yang bersangkutan, termasuk gelar jika ada.
                Contoh: <span className="font-medium">Nama Lengkap, S.Kep., Ners.</span> /{' '}
                <span className="font-medium">S.Farm., Apt.</span> /{' '}
                <span className="font-medium">dr.</span> /{' '}
                <span className="font-medium">M.Kes.</span> /{' '}
                <span className="font-medium">S.E.</span>
              </p>
            </div>
          </div>

          {/* Ketua Program / PIC Penanggung Jawab for Program Kerja & Laporan Evaluasi */}
          {(category === 'Program Kerja' || category === 'Laporan Evaluasi') && (
            <div className="rounded-2xl border border-[#0065A4]/20 bg-[#F0F6FC]/60 p-4 space-y-2">
              <label htmlFor="program-pic-name" className="block text-xs font-bold text-[#004E82]">
                Ketua Program / PIC Penanggung Jawab (Penandatangan TTD Manual 1) <span className="text-rose-600">*</span>
              </label>
              <input
                id="program-pic-name"
                data-field-key="programPicName"
                type="text"
                value={programPicName}
                onChange={(e) => {
                  setProgramPicName(e.target.value);
                  clearFieldError('programPicName');
                }}
                placeholder={`Contoh: Ns. Nama Ketua Program Unit ${effectiveUnit}, S.Kep.`}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm text-slate-900 focus:outline-none ${
                  missingKeySet.has('programPicName')
                    ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-200 bg-white focus:border-[#0065A4]'
                }`}
              />
              <p className="text-[11px] text-slate-600">
                Dokumen <strong>{categoryLabel}</strong> merupakan <strong>dokumen siklus tahunan</strong>{' '}
                (dibedakan berdasarkan tahun dokumen, tanpa nomor SK &amp; tanpa masa kedaluwarsa 3 tahun regulasi), serta memerlukan{' '}
                <strong>2 tanda tangan manual</strong>: (1) <strong>Ketua Program / PIC</strong> yang terhubung dengan Unit {effectiveUnit} dan (2){' '}
                <strong>Direktur Rumah Sakit</strong>.
              </p>
            </div>
          )}

          {/* Kata Kunci Pencarian (Wajib Isi) */}
          <div>
            <label htmlFor="nonspo-tags" className="block text-xs font-semibold text-slate-700">
              Kata Kunci Pencarian (pisahkan dengan koma) <span className="text-rose-600">*</span>
            </label>
            <input
              id="nonspo-tags"
              data-field-key="tags"
              type="text"
              required
              value={tagsText}
              onChange={(e) => {
                setTagsText(e.target.value);
                clearFieldError('tags');
              }}
              placeholder={`${category.toLowerCase()}, ${effectiveUnit.toLowerCase()}, regulasi, mutu, keselamatan pasien`}
              className={`mt-1.5 w-full rounded-xl border px-3.5 py-2 text-sm text-slate-900 focus:outline-none ${
                missingKeySet.has('tags')
                  ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                  : 'border-slate-200 bg-white focus:border-[#0065A4]'
              }`}
            />
            {missingKeySet.has('tags') && (
              <p className="mt-1 text-[11px] font-medium text-rose-600">
                Kata Kunci Pencarian wajib diisi (minimal 1 kata kunci, pisahkan dengan koma).
              </p>
            )}
          </div>

          {/* Catatan Tambahan */}
          <div>
            <label htmlFor="nonspo-notes" className="block text-xs font-semibold text-slate-700">
              Catatan Tambahan <span className="text-slate-400 font-normal">(Opsional)</span>
            </label>
            <textarea
              id="nonspo-notes"
              rows={2}
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder={`Keterangan singkat atau ruang lingkup ${categoryLabel} (opsional)...`}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
            />
          </div>

          {/* Dual Side-by-Side Upload Zone: Upload Word + Upload PDF (Requirement #6 & #1) */}
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                Upload Dokumen {categoryLabel} (Word, PDF, atau Keduanya){' '}
                <span className="text-rose-600">*</span>
              </p>
              <span className="text-[11px] text-slate-500">
                Batas ukuran maks. <strong className="text-slate-700">{MAX_UPLOAD_FILE_LABEL}</strong> per file
              </span>
            </div>

            <div data-field-key="files" className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Column 1: Upload Word */}
              <div
                data-field-key="wordFileName"
                className={`rounded-2xl border border-dashed p-4 space-y-3 flex flex-col justify-between ${
                  missingKeySet.has('files') || missingKeySet.has('wordFileName')
                    ? 'border-rose-400 bg-rose-50/50'
                    : 'border-[#0065A4]/35 bg-[#F0F6FC]/70'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white border border-[#0065A4]/20 flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-4 h-4 text-[#0065A4]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">Upload Word</p>
                        <p className="text-[11px] text-slate-500">
                          Format: <span className="font-mono font-semibold text-slate-700">.docx / .doc</span> · Maks. {MAX_UPLOAD_FILE_LABEL}
                        </p>
                      </div>
                    </div>
                    <label className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white cursor-pointer transition-colors whitespace-nowrap shrink-0">
                      <FileUp className="w-3.5 h-3.5" />
                      <span>{wordFileName ? 'Ganti Word' : 'Pilih Word'}</span>
                      <input
                        type="file"
                        accept=".docx,.doc"
                        onChange={handleWordFileChange}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {wordUploadError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700 flex items-start gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{wordUploadError}</span>
                    </div>
                  )}

                  {wordFileName ? (
                    <div className="rounded-xl border border-emerald-200 bg-white px-3 py-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-[#00A63E] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-mono font-semibold text-slate-800 truncate">
                            {title.trim()
                              ? buildTitleSyncedFileName(title.trim(), wordFileName, '.docx')
                              : wordFileName}
                          </p>
                          {wordFileSize > 0 && (
                            <p className="text-[10px] text-slate-500">
                              {(wordFileSize / 1024).toFixed(1)} KB · Microsoft Word
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveWordFile}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Jika hanya Word yang diunggah, pratinjau PDF dibuat otomatis sesuai format Word aslinya.
                    </p>
                  )}
                </div>
              </div>

              {/* Column 2: Upload PDF */}
              <div
                data-field-key="pdfFileName"
                className={`rounded-2xl border border-dashed p-4 space-y-3 flex flex-col justify-between ${
                  missingKeySet.has('files') || missingKeySet.has('pdfFileName')
                    ? 'border-rose-400 bg-rose-50/50'
                    : 'border-[#00A63E]/35 bg-emerald-50/45'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white border border-[#00A63E]/25 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4 text-[#00A63E]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">Upload PDF</p>
                        <p className="text-[11px] text-slate-500">
                          Format: <span className="font-mono font-semibold text-slate-700">.pdf</span> · Maks. {MAX_UPLOAD_FILE_LABEL}
                        </p>
                      </div>
                    </div>
                    <label className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#00A63E]/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white cursor-pointer transition-colors whitespace-nowrap shrink-0">
                      <FileUp className="w-3.5 h-3.5" />
                      <span>{pdfFileName ? 'Ganti PDF' : 'Pilih PDF'}</span>
                      <input
                        type="file"
                        accept=".pdf"
                        onChange={handlePdfFileChange}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {pdfUploadError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700 flex items-start gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{pdfUploadError}</span>
                    </div>
                  )}

                  {pdfFileName ? (
                    <div className="rounded-xl border border-emerald-200 bg-white px-3 py-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-[#00A63E] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-mono font-semibold text-slate-800 truncate">
                            {title.trim()
                              ? buildTitleSyncedFileName(title.trim(), pdfFileName, '.pdf')
                              : pdfFileName}
                          </p>
                          {pdfFileSize > 0 && (
                            <p className="text-[10px] text-slate-500">
                              {(pdfFileSize / 1024).toFixed(1)} KB · Dokumen PDF
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemovePdfFile}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Opsional jika sudah unggah Word. Bila PDF diunggah, pratinjau langsung menampilkan PDF ini.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Live Synced PDF Preview Panel */}
            {renderSyncedPdfPreviewPanel()}
          </div>

          {(isDirectToQr || isDirectToKadiv) && (
            <div className="rounded-2xl border border-[#0065A4]/20 bg-[#F0F6FC]/80 px-4 py-2.5 flex items-center gap-2 text-xs text-[#004E82]">
              <Info className="w-4 h-4 shrink-0 text-[#0065A4]" />
              <span>
                Anda menginput menggunakan akun <strong>{roleBadgeLabel}</strong>. Dokumen
                akan langsung masuk ke tahap{' '}
                <strong>{isDirectToQr ? 'Review QR / Admin' : 'Persetujuan Kadiv'}</strong> sesuai
                hierarki proses persetujuan.
              </span>
            </div>
          )}

          {missingFields.length > 0 ? (
            <MissingFieldsJumpMenu
              headline={formError || INCOMPLETE_REVIEW_ERROR_MESSAGE}
              missingFields={missingFields}
              stepLabels={{
                identitas: `Identitas & Metadata ${categoryLabel}`,
                persetujuan: 'Penandatangan Program',
                berkas: 'Upload Berkas Word / PDF',
              }}
              onJumpToStep={(_stepId, firstField) => {
                if (firstField?.key) focusDocumentFormField(firstField.key);
              }}
              onJumpToField={(field) => {
                focusDocumentFormField(field.key);
              }}
            />
          ) : (
            formError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-300 bg-rose-50/95 px-4 py-3 text-xs font-bold text-rose-900"
              >
                {formError}
              </div>
            )
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={submittingUpload || isLockedWaitingQrNumber}
              onClick={() => void handleSubmitNonSpo(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Draft</span>
            </button>
            <button
              type="button"
              disabled={submittingUpload || isLockedWaitingQrNumber}
              onClick={() => void handleSubmitNonSpo(false)}
              className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-6 py-2.5 text-sm font-semibold text-white hover:opacity-95 shadow-[0_10px_24px_rgba(0,101,164,0.28)] transition-all whitespace-nowrap disabled:opacity-50"
            >
              {submittingUpload ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>
                {isDirectToQr
                  ? `Kirim ${categoryLabel} ke Review QR`
                  : isDirectToKadiv
                  ? `Ajukan ${categoryLabel} ke Kadiv`
                  : `Ajukan ${categoryLabel} ke Kadep`}
              </span>
            </button>
          </div>
          </section>
        </div>
      )}
    </div>
  );
};

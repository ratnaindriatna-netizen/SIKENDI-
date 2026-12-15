import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSearch,
  FileSpreadsheet,
  FileText,
  FileUp,
  History,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
  Save,
  Send,
  X,
} from 'lucide-react';
import { useAppStore } from '../../context/AppStore';
import type { HospitalDocument, SpoCategoryType, SpoLevel } from '../../types/qr';
import {
  buildTitleSyncedFileName,
  canApproveKadep,
  canApproveKadiv,
  canEditDocumentContent,
  formatDisplayDocNumber,
  getDocumentCategoryLabel,
  getDocumentWorkflowPolicy,
  getInitialSubmissionStage,
  getRegulationFolderLabel,
  getSyncedKebijakanData,
  getSyncedSpoData,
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
import { DocumentDetailModal } from './DocumentDetailModal';
import { PdfPreviewModal } from './PdfPreviewModal';
import { SpoBuilderForm } from './SpoBuilderForm';
import { KebijakanBuilderForm } from './KebijakanBuilderForm';
import { formatWibDateTime } from '../../utils/wibTime';
import { convertWordFileToPdf } from '../../utils/wordToPdfConverter';

const SPO_LEVELS: SpoLevel[] = ['System', 'Organization', 'Division', 'Department'];
const SPO_CATEGORIES: SpoCategoryType[] = ['Clinical', 'Manajemen', 'Regulatory'];

interface RevisionFormState {
  title: string;
  picInputName: string;
  description: string;
  additionalNotes: string;
  revisionNote: string;
  wordFileName: string;
  wordFileBase64?: string;
  pdfFileName: string;
  pdfFileBase64?: string;
  // SPO & Kebijakan shared editable fields
  spoLevel: SpoLevel;
  spoCategory: SpoCategoryType;
  issueDate: string;
  effectiveDate: string;
  preparedByName: string;
  preparedByTitle: string;
  approvedByName: string;
  approvedByTitle: string;
  establishedByName: string;
  establishedByTitle: string;
  definition: string;
  purpose: string;
  policy: string;
  procedure: string;
  relatedUnits: string;
  references: string;
  relatedDocuments: string;
  // Kebijakan-specific editable fields (tanpa Tabel Kode Divisi)
  policyStatement: string;
  scope: string;
  responsibility: string;
  attachments: string;
}

export const RevisionDocumentsTab: React.FC = () => {
  const {
    visibleDocuments,
    currentUser,
    focusedDocId,
    clearFocusedDoc,
    kanitReviseDocument,
    resolveDocBinary,
    resolveVaultBinaryByKey,
    addToast,
  } = useAppStore();

  const [openRowDocId, setOpenRowDocId] = useState<string | null>(null);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [formState, setFormState] = useState<RevisionFormState | null>(null);
  const [formError, setFormError] = useState('');
  const [savingAction, setSavingAction] = useState<'save' | 'resubmit' | null>(null);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [detailDocId, setDetailDocId] = useState<string | null>(null);

  const revisionDocs = useMemo(() => {
    return visibleDocuments.filter(
      (doc) =>
        (doc.stage === 'draft' &&
          (doc.workflowSubStatus === 'perlu_revisi' ||
            doc.workflowSubStatus === 'revisi_kadep' ||
            doc.workflowSubStatus === 'revisi_kadiv' ||
            doc.workflowSubStatus === 'revisi_qr')) ||
        (doc.stage === 'kadep_review' && doc.workflowSubStatus === 'revisi_kadiv') ||
        (doc.stage === 'kadiv_review' && doc.workflowSubStatus === 'revisi_qr')
    );
  }, [visibleDocuments]);

  useEffect(() => {
    if (!focusedDocId) return;
    const match = revisionDocs.find((d) => d.id === focusedDocId);
    if (match) {
      setOpenRowDocId(match.id);
      clearFocusedDoc();
    }
  }, [focusedDocId, revisionDocs, clearFocusedDoc]);

  const previewDoc = useMemo(
    () => visibleDocuments.find((d) => d.id === previewDocId) ?? null,
    [visibleDocuments, previewDocId]
  );
  const detailDoc = useMemo(
    () => visibleDocuments.find((d) => d.id === detailDocId) ?? null,
    [visibleDocuments, detailDocId]
  );

  const toggleRowAccordion = (docId: string) => {
    setOpenRowDocId((prev) => {
      if (prev === docId) {
        if (expandedDocId === docId) {
          setExpandedDocId(null);
          setFormState(null);
        }
        return null;
      }
      return docId;
    });
  };

  const openEditorForDoc = (doc: HospitalDocument) => {
    setExpandedDocId(doc.id);
    setFormError('');
    const kb = doc.kebijakanData;
    const spo = doc.spoData;
    setFormState({
      title: kb ? kb.title || doc.title : spo ? spo.title || doc.title : doc.title,
      picInputName: doc.picInputName ?? doc.createdBy ?? '',
      description: doc.description,
      additionalNotes: doc.additionalNotes ?? '',
      revisionNote: '',
      wordFileName: doc.wordFileName ?? '',
      wordFileBase64: undefined,
      pdfFileName: doc.pdfFileName ?? '',
      pdfFileBase64: undefined,
      spoLevel: kb?.level ?? spo?.level ?? 'Department',
      spoCategory: kb?.kebijakanCategory ?? spo?.spoCategory ?? 'Clinical',
      issueDate: kb?.issueDate ?? spo?.issueDate ?? doc.effectiveDate,
      effectiveDate: kb?.effectiveDate ?? spo?.effectiveDate ?? doc.effectiveDate,
      preparedByName: kb?.preparedBy.name ?? spo?.preparedBy.name ?? doc.createdBy,
      preparedByTitle: kb?.preparedBy.title ?? spo?.preparedBy.title ?? `KANIT ${doc.unit}`,
      approvedByName: kb?.reviewedBy.name ?? spo?.approvedBy.name ?? doc.assignedApproverUnit,
      approvedByTitle: kb?.reviewedBy.title ?? spo?.approvedBy.title ?? 'KADEPT / KADIV',
      establishedByName:
        kb?.approvedBy.name ?? spo?.establishedBy.name ?? 'dr. Deasy Sugesty, MARS',
      establishedByTitle:
        kb?.approvedBy.title ?? spo?.establishedBy.title ?? 'Direktur Mayapada Hospital Kuningan',
      definition: kb?.definition ?? spo?.definition ?? '',
      purpose: kb?.purpose ?? spo?.purpose ?? '',
      policy: spo?.policy ?? '',
      procedure: kb?.procedure ?? spo?.procedure ?? '',
      relatedUnits: spo?.relatedUnits ?? '',
      references: kb?.references ?? spo?.references ?? '',
      relatedDocuments: spo?.relatedDocuments ?? '',
      policyStatement: kb?.policyStatement ?? '',
      scope: kb?.scope ?? '',
      responsibility: kb?.responsibilities ?? kb?.responsibility ?? '',
      attachments: kb?.attachments ?? 'Nil',
    });
  };

  const handleWordUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !formState) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.doc')) {
      setFormError('Berkas Word revisi wajib berformat .docx atau .doc.');
      return;
    }
    setFormError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const wordDataUrl = reader.result as string;
        setFormState((prev) =>
          prev
            ? {
                ...prev,
                wordFileName: file.name,
                wordFileBase64: wordDataUrl,
              }
            : prev
        );
        // Auto-sync PDF directly from uploaded Word file so Word & PDF preview always match the same version
        const activeRevisionDoc = visibleDocuments.find((d) => d.id === expandedDocId);
        void convertWordFileToPdf(file, { category: activeRevisionDoc?.category })
          .then((res) => {
            setFormState((prev) =>
              prev && prev.wordFileBase64 === wordDataUrl && !prev.pdfFileBase64
                ? {
                    ...prev,
                    pdfFileName: file.name.replace(/\.(docx?|DOCX?)$/, '.pdf'),
                    pdfFileBase64: res.pdfBase64,
                  }
                : prev
            );
          })
          .catch(() => {
            // Keep existing manual PDF upload option if conversion cannot complete
          });
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePdfUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !formState) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setFormError('Berkas PDF revisi wajib berformat .pdf.');
      return;
    }
    setFormError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const raw = reader.result.includes(',') ? reader.result.split(',')[1] : reader.result;
        setFormState((prev) =>
          prev
            ? {
                ...prev,
                pdfFileName: file.name,
                pdfFileBase64: raw,
              }
            : prev
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadCurrentWord = async (doc: HospitalDocument) => {
    const fileName = buildTitleSyncedFileName(doc.title, doc.wordFileName, '.docx');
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
    const bin = doc.wordFileBase64 || (await resolveDocBinary(doc.id, 'draft_word'));
    if (bin) {
      const dataUrl = bin.startsWith('data:')
        ? bin
        : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${bin}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      return;
    }
    addToast({
      type: 'warning',
      title: 'Berkas Word Belum Tersedia',
      description: 'Silakan unggah berkas Word revisi pada form perbaikan.',
    });
  };

  const handleDownloadCurrentPdf = async (doc: HospitalDocument) => {
    const fileName = buildTitleSyncedFileName(doc.title, doc.pdfFileName, '.pdf');
    const syncedSpo = getSyncedSpoData(doc);
    if (syncedSpo) {
      const dataUri = await generateSpoPdfDataUri(syncedSpo);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
      return;
    }
    const syncedKebijakan = getSyncedKebijakanData(doc);
    if (syncedKebijakan) {
      const dataUri = await generateKebijakanPdfDataUri(syncedKebijakan);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
      return;
    }
    const bin =
      doc.pdfFileBase64 ||
      doc.uploadedPdfBase64 ||
      (await resolveDocBinary(doc.id, 'draft_pdf'));
    if (bin) {
      const dataUrl = bin.startsWith('data:') ? bin : `data:application/pdf;base64,${bin}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      return;
    }
    addToast({
      type: 'warning',
      title: 'File PDF Belum Diunggah',
      description: 'Belum ada file PDF asli yang diunggah untuk dokumen ini.',
    });
  };

  const handleDownloadRevisionVault = async (
    vaultKey: string | undefined,
    fileName: string | undefined,
    mime: string
  ) => {
    if (!vaultKey || !fileName) return;
    const dataUrl = await resolveVaultBinaryByKey(vaultKey);
    if (!dataUrl) {
      addToast({
        type: 'warning',
        title: 'Arsip Versi Tidak Tersedia',
        description: `Salinan lokal ${fileName} belum tersimpan di File Vault browser.`,
      });
      return;
    }
    const normalized = dataUrl.startsWith('data:') ? dataUrl : `data:${mime};base64,${dataUrl}`;
    triggerFileDownloadFromDataUrl(normalized, fileName);
  };

  const handleSubmitRevision = async (doc: HospitalDocument, resubmitAfterSave: boolean) => {
    if (!formState) return;
    setFormError('');
    if (!formState.title.trim()) {
      setFormError('Judul dokumen tidak boleh kosong.');
      return;
    }

    setSavingAction(resubmitAfterSave ? 'resubmit' : 'save');
    try {
      const res = await kanitReviseDocument(doc.id, {
        title: formState.title.trim(),
        picInputName: formState.picInputName.trim(),
        description: formState.description.trim(),
        additionalNotes: formState.additionalNotes,
        spoPatch: doc.spoData
          ? {
              title: formState.title.trim(),
              level: formState.spoLevel,
              spoCategory: formState.spoCategory,
              issueDate: formState.issueDate,
              effectiveDate: formState.effectiveDate,
              preparedBy: {
                name: formState.preparedByName.trim(),
                title: formState.preparedByTitle.trim(),
              },
              approvedBy: {
                name: formState.approvedByName.trim(),
                title: formState.approvedByTitle.trim(),
              },
              establishedBy: {
                name: formState.establishedByName.trim(),
                title: formState.establishedByTitle.trim(),
              },
              definition: formState.definition,
              purpose: formState.purpose,
              policy: formState.policy,
              procedure: formState.procedure,
              relatedUnits: formState.relatedUnits,
              references: formState.references,
              relatedDocuments: formState.relatedDocuments,
            }
          : undefined,
        kebijakanPatch: doc.kebijakanData
          ? {
              title: formState.title.trim(),
              level: formState.spoLevel,
              kebijakanCategory: formState.spoCategory,
              issueDate: formState.issueDate,
              effectiveDate: formState.effectiveDate,
              preparedBy: {
                name: formState.preparedByName.trim(),
                title: formState.preparedByTitle.trim(),
              },
              reviewedBy: {
                name: formState.approvedByName.trim(),
                title: formState.approvedByTitle.trim(),
              },
              approvedBy: {
                name: formState.establishedByName.trim(),
                title: formState.establishedByTitle.trim(),
              },
              policyStatement: formState.policyStatement,
              purpose: formState.purpose,
              scope: formState.scope,
              definition: formState.definition,
              responsibility: formState.responsibility,
              responsibilities: formState.responsibility,
              procedure: formState.procedure,
              references: formState.references.trim() || 'Nil',
              attachments: formState.attachments.trim() || 'Nil',
              includeUnitCodeTable: false,
              includeCodeReferenceTable: false,
            }
          : undefined,
        wordFileName: formState.wordFileName || undefined,
        wordFileBase64: formState.wordFileBase64,
        pdfFileName: formState.pdfFileName || undefined,
        pdfFileBase64: formState.pdfFileBase64,
        revisionNote: formState.revisionNote.trim(),
        resubmitAfterSave,
      });

      if (!res.ok) {
        setFormError(res.error ?? 'Gagal menyimpan revisi dokumen.');
        return;
      }

      if (resubmitAfterSave) {
        setExpandedDocId(null);
        setFormState(null);
      } else {
        setFormState((prev) =>
          prev
            ? {
                ...prev,
                revisionNote: '',
                wordFileBase64: undefined,
                pdfFileBase64: undefined,
              }
            : prev
        );
      }
    } finally {
      setSavingAction(null);
    }
  };

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      <div className="ios-glass p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-amber-600 shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Dokumen Perlu Revisi (Dikembalikan Approver / Departemen QR)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Dokumen yang dikembalikan oleh KADEPT/KADIV atau Departemen QR otomatis tampil di sini
            lengkap dengan catatan perbaikan. Anda dapat mengedit isi, mengunggah ulang file Word
            &amp; PDF revisi tanpa menimpa versi sebelumnya, lalu mengajukan kembali ke review.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-800 whitespace-nowrap shrink-0">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{revisionDocs.length} Dokumen Perlu Revisi</span>
        </span>
      </div>

      {revisionDocs.length === 0 ? (
        <div className="ios-glass p-10 text-center space-y-2">
          <CheckCircle2 className="w-9 h-9 text-[#00A63E] mx-auto" />
          <p className="text-sm font-bold text-slate-900">Tidak Ada Dokumen Perlu Revisi</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Seluruh dokumen pada ruang lingkup Anda sedang berjalan lancar tanpa catatan pengembalian
            revisi dari Approver maupun Departemen QR.
          </p>
        </div>
      ) : (
        <div className="glass-panel overflow-hidden">
          <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <div className="col-span-2">Status</div>
            <div className="col-span-4">Judul Dokumen</div>
            <div className="col-span-2">Kode Dokumen</div>
            <div className="col-span-1">Jenis</div>
            <div className="col-span-1">Unit</div>
            <div className="col-span-2 text-right">Aksi</div>
          </div>

          <div className="divide-y divide-slate-100">
            {revisionDocs.map((doc) => {
              const canRevise =
                doc.stage === 'kadep_review'
                  ? canApproveKadep(currentUser, doc.unit)
                  : doc.stage === 'kadiv_review'
                  ? canApproveKadiv(currentUser, doc.unit)
                  : canEditDocumentContent(currentUser, doc);
              const isRowOpen = openRowDocId === doc.id;
              const isExpanded = expandedDocId === doc.id && formState !== null;
              const returnedByQr =
                doc.workflowSubStatus === 'revisi_qr' || doc.reviewFeedback?.returnedBy === 'qr';
              const returnedByKadiv =
                doc.workflowSubStatus === 'revisi_kadiv' || doc.reviewFeedback?.returnedBy === 'kadiv';
              const shortStatusLabel = returnedByQr
                ? 'Revisi QR'
                : returnedByKadiv
                ? 'Revisi KADIV'
                : 'Revisi KADEP';
              const fullStatusLabel = returnedByQr
                ? 'Revisi dari Departemen QR'
                : returnedByKadiv
                ? 'PERLU REVISI – KADIV'
                : 'PERLU REVISI – KADEP';
              const resubmitDestLabel =
                doc.stage === 'kadiv_review' || returnedByQr
                  ? 'Review Departemen QR'
                  : doc.stage === 'kadep_review' || returnedByKadiv
                  ? 'Persetujuan KADIV'
                  : getInitialSubmissionStage(currentUser?.role ?? 'kanit') === 'qr_review'
                  ? 'Review Departemen QR'
                  : getInitialSubmissionStage(currentUser?.role ?? 'kanit') === 'kadiv_review'
                  ? 'Persetujuan KADIV'
                  : 'Persetujuan KADEP';
              const policy = getDocumentWorkflowPolicy(doc.category);

              return (
                <div key={doc.id} className="bg-white/60 transition-colors">
                  {/* Compact Single-Row Summary (Click to Expand/Collapse) */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isRowOpen}
                    onClick={() => toggleRowAccordion(doc.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleRowAccordion(doc.id);
                      }
                    }}
                    className={`px-4 py-3 cursor-pointer transition-colors hover:bg-amber-50/50 ${
                      isRowOpen ? 'bg-amber-50/45' : ''
                    }`}
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-center text-xs">
                      <div className="lg:col-span-2 flex items-center justify-between lg:justify-start gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                            returnedByQr
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-800 border-amber-300'
                          }`}
                        >
                          <RotateCcw className="w-3 h-3 shrink-0" />
                          <span>{shortStatusLabel}</span>
                        </span>
                        <span className="lg:hidden text-slate-400">
                          {isRowOpen ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </div>

                      <div className="lg:col-span-4 min-w-0">
                        <p className="font-bold text-slate-900 line-clamp-1">{doc.title}</p>
                        <p className="text-[11px] text-slate-500 lg:hidden font-mono mt-0.5 truncate">
                          {formatDisplayDocNumber(doc) ? `${formatDisplayDocNumber(doc)} · ` : ''}
                          {getRegulationFolderLabel(doc.category)} · Unit {doc.unit}
                        </p>
                      </div>

                      <div className="hidden lg:block lg:col-span-2 font-mono font-semibold text-[#0065A4] truncate">
                        {formatDisplayDocNumber(doc) || '—'}
                      </div>

                      <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium truncate">
                        {getRegulationFolderLabel(doc.category)}
                      </div>

                      <div className="hidden lg:block lg:col-span-1 text-slate-700 font-medium whitespace-nowrap">
                        {doc.unit}
                      </div>

                      <div className="lg:col-span-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isRowOpen) {
                              setOpenRowDocId(doc.id);
                              if (canRevise) openEditorForDoc(doc);
                            } else {
                              toggleRowAccordion(doc.id);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 transition-all whitespace-nowrap"
                        >
                          <span>{isRowOpen ? 'Tutup Detail' : canRevise ? 'Perbaiki' : 'Lihat Detail'}</span>
                          {isRowOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Accordion Full Detail (Identical Existing Content) */}
                  {isRowOpen && (
                    <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-amber-200/70 bg-white/85 space-y-4">
                      {/* Header & Action Buttons */}
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                returnedByQr
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-300'
                              }`}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{fullStatusLabel}</span>
                            </span>
                            {formatDisplayDocNumber(doc) && (
                              <span className="font-mono text-xs font-bold text-[#0065A4]">
                                {formatDisplayDocNumber(doc)}
                              </span>
                            )}
                            <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                              {getDocumentCategoryLabel(doc.category)}
                            </span>
                            <span className="rounded-full bg-[#0065A4]/10 border border-[#0065A4]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#004E82]">
                              Unit {doc.unit}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">{doc.version}</span>
                          </div>
                          <h3 className="text-sm sm:text-base font-bold text-slate-900 break-words">
                            {doc.title}
                          </h3>
                          <p className="text-xs text-slate-600">
                            PIC Penginput: <strong className="text-slate-800">{doc.picInputName || doc.createdBy}</strong> · Berkas
                            aktif: <span className="font-mono">{doc.wordFileName || '-'}</span>
                            {doc.pdfFileName ? (
                              <>
                                {' '}
                                · <span className="font-mono">{doc.pdfFileName}</span>
                              </>
                            ) : null}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewDocId(doc.id)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-3 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                          >
                            <FileSearch className="w-3.5 h-3.5" />
                            <span>Pratinjau</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadCurrentWord(doc)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4]"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Word</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadCurrentPdf(doc)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4]"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailDocId(doc.id)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4]"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>
                          {canRevise && (
                            <button
                              type="button"
                              onClick={() =>
                                isExpanded ? (setExpandedDocId(null), setFormState(null)) : openEditorForDoc(doc)
                              }
                              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition-all"
                            >
                              {isExpanded ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                              <span>{isExpanded ? 'Tutup Form Revisi' : 'Edit & Perbaiki Dokumen'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                {/* Reviewer Comment Banner — Prominent Metadata + Full Revision Note BEFORE Editing */}
                {doc.reviewFeedback && (
                  <div
                    className={`rounded-2xl border p-4 text-xs space-y-2.5 ${
                      returnedByQr
                        ? 'border-rose-300 bg-rose-50/85 text-rose-950'
                        : 'border-amber-300 bg-amber-50/85 text-amber-950'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/10">
                      <span className="font-bold flex items-center gap-1.5 text-xs">
                        <MessageSquare className="w-4 h-4 shrink-0" />
                        <span>
                          Catatan Pengembalian — {fullStatusLabel}
                        </span>
                      </span>
                      <span className="rounded-full bg-white/90 border border-black/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold">
                        Waktu: {formatWibDateTime(doc.reviewFeedback.date)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="opacity-75">Nama Reviewer: </span>
                        <strong>{doc.reviewFeedback.reviewerName}</strong>
                      </div>
                      <div>
                        <span className="opacity-75">Jabatan Reviewer: </span>
                        <strong>{doc.reviewFeedback.reviewerRole}</strong>
                      </div>
                      <div>
                        <span className="opacity-75">Status Revisi: </span>
                        <strong>{fullStatusLabel}</strong>
                      </div>
                    </div>
                    <div className="rounded-xl border border-black/10 bg-white/90 px-3.5 py-2.5 text-xs text-slate-900 leading-relaxed whitespace-pre-wrap">
                      <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                        Komentar / Instruksi Perbaikan:
                      </span>
                      {doc.reviewFeedback.note}
                    </div>
                  </div>
                )}

                {/* Inline Edit & Revision Panel */}
                {isExpanded && formState && (
                  <div className="rounded-2xl border border-[#0065A4]/25 bg-white/95 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h4 className="text-sm font-bold text-[#004E82]">
                          Panel Perbaikan Revisi — {getDocumentCategoryLabel(doc.category)}
                          {formatDisplayDocNumber(doc) ? ` (${formatDisplayDocNumber(doc)})` : ''}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {doc.spoData || doc.kebijakanData
                            ? 'Perbaiki konten langsung melalui formulir penuh yang konsisten dengan input awal. Preview, Word (.docx), dan PDF (.pdf) otomatis diperbarui tanpa upload ulang file.'
                            : 'Edit konten dokumen dan/atau unggah ulang berkas Word/PDF revisi. File lama otomatis diarsipkan pada Riwayat Versi tanpa tertimpa.'}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#0065A4]/10 px-3 py-1 text-[11px] font-semibold text-[#004E82]">
                        Tujuan Pengajuan Ulang: {resubmitDestLabel}
                      </span>
                    </div>

                    {doc.spoData ? (
                      <SpoBuilderForm
                        mode="edit"
                        initialDocument={doc}
                        editContextLabel="Perbaikan Revisi Formulir SPO Resmi MHKN"
                        primarySaveLabel="Simpan Revisi"
                        secondarySaveLabel={`Simpan & Ajukan Kembali ke ${resubmitDestLabel}`}
                        onCancelEdit={() => {
                          setExpandedDocId(null);
                          setFormState(null);
                        }}
                        onSaveEdit={async (payload) => {
                          const res = await kanitReviseDocument(doc.id, {
                            title: payload.title,
                            picInputName: payload.picInputName,
                            description: payload.description,
                            spoPatch: payload.spoData,
                            revisionNote: payload.editComment,
                            resubmitAfterSave: false,
                          });
                          return res;
                        }}
                        onSecondarySaveEdit={async (payload) => {
                          const res = await kanitReviseDocument(doc.id, {
                            title: payload.title,
                            picInputName: payload.picInputName,
                            description: payload.description,
                            spoPatch: payload.spoData,
                            revisionNote: payload.editComment,
                            resubmitAfterSave: true,
                          });
                          if (res.ok) {
                            setExpandedDocId(null);
                            setFormState(null);
                          }
                          return res;
                        }}
                      />
                    ) : doc.kebijakanData ? (
                      <KebijakanBuilderForm
                        mode="edit"
                        initialDocument={doc}
                        editContextLabel="Perbaikan Revisi Formulir Kebijakan Resmi MHKN"
                        primarySaveLabel="Simpan Revisi"
                        secondarySaveLabel={`Simpan & Ajukan Kembali ke ${resubmitDestLabel}`}
                        onCancelEdit={() => {
                          setExpandedDocId(null);
                          setFormState(null);
                        }}
                        onSaveEdit={async (payload) => {
                          const res = await kanitReviseDocument(doc.id, {
                            title: payload.title,
                            picInputName: payload.picInputName,
                            description: payload.description,
                            kebijakanPatch: payload.kebijakanData,
                            revisionNote: payload.editComment,
                            resubmitAfterSave: false,
                          });
                          return res;
                        }}
                        onSecondarySaveEdit={async (payload) => {
                          const res = await kanitReviseDocument(doc.id, {
                            title: payload.title,
                            picInputName: payload.picInputName,
                            description: payload.description,
                            kebijakanPatch: payload.kebijakanData,
                            revisionNote: payload.editComment,
                            resubmitAfterSave: true,
                          });
                          if (res.ok) {
                            setExpandedDocId(null);
                            setFormState(null);
                          }
                          return res;
                        }}
                      />
                    ) : (
                    <>

                    {/* Metadata */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Judul Dokumen <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={formState.title}
                          onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#0065A4] focus:outline-none"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Deskripsi / Ringkasan Dokumen
                        </label>
                        <textarea
                          rows={2}
                          value={formState.description}
                          onChange={(e) =>
                            setFormState({ ...formState, description: e.target.value })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Full SPO Content Editor if SPO with spoData */}
                    {doc.spoData && (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
                        <p className="text-xs font-bold text-slate-800">
                          Perbaikan Isi Formulir SPO Resmi MHKN (Word &amp; PDF otomatis disinkronkan
                          saat disimpan)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Tingkat SPO
                            </label>
                            <select
                              value={formState.spoLevel}
                              onChange={(e) =>
                                setFormState({ ...formState, spoLevel: e.target.value as SpoLevel })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            >
                              {SPO_LEVELS.map((l) => (
                                <option key={l} value={l}>
                                  {l}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Kategori SPO
                            </label>
                            <select
                              value={formState.spoCategory}
                              onChange={(e) =>
                                setFormState({
                                  ...formState,
                                  spoCategory: e.target.value as SpoCategoryType,
                                })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            >
                              {SPO_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Tanggal Terbit
                            </label>
                            <input
                              type="date"
                              value={formState.issueDate}
                              onChange={(e) =>
                                setFormState({ ...formState, issueDate: e.target.value })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Tanggal Efektif
                            </label>
                            <input
                              type="date"
                              value={formState.effectiveDate}
                              onChange={(e) =>
                                setFormState({ ...formState, effectiveDate: e.target.value })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {(
                            [
                              ['definition', '1. Definisi', 3],
                              ['purpose', '2. Tujuan', 3],
                              ['policy', '3. Kebijakan', 3],
                              ['procedure', '4. Prosedur', 5],
                              ['relatedUnits', '5. Unit Terkait', 2],
                              ['references', '6. Referensi', 2],
                              ['relatedDocuments', '7. Dokumen Terkait', 2],
                            ] as const
                          ).map(([field, label, rows]) => (
                            <div
                              key={field}
                              className={field === 'procedure' ? 'md:col-span-2' : ''}
                            >
                              <label className="block text-[11px] font-semibold text-slate-700">
                                {label}
                              </label>
                              <textarea
                                rows={rows}
                                value={formState[field]}
                                onChange={(e) =>
                                  setFormState({ ...formState, [field]: e.target.value })
                                }
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Full Kebijakan Content Editor if Kebijakan with kebijakanData (tanpa Tabel Kode Divisi) */}
                    {doc.kebijakanData && (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
                        <p className="text-xs font-bold text-slate-800">
                          Perbaikan Isi Formulir Kebijakan Resmi MHKN (Word &amp; PDF otomatis
                          disinkronkan sesuai template resmi)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Tingkat Kebijakan
                            </label>
                            <select
                              value={formState.spoLevel}
                              onChange={(e) =>
                                setFormState({ ...formState, spoLevel: e.target.value as SpoLevel })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            >
                              {SPO_LEVELS.map((l) => (
                                <option key={l} value={l}>
                                  {l}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Kategori Kebijakan
                            </label>
                            <select
                              value={formState.spoCategory}
                              onChange={(e) =>
                                setFormState({
                                  ...formState,
                                  spoCategory: e.target.value as SpoCategoryType,
                                })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            >
                              {SPO_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Tanggal Terbit <span className="text-rose-600">*</span>
                            </label>
                            <input
                              type="date"
                              value={formState.issueDate}
                              onChange={(e) =>
                                setFormState({ ...formState, issueDate: e.target.value })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Tanggal Efektif <span className="text-rose-600">*</span>
                            </label>
                            <input
                              type="date"
                              value={formState.effectiveDate}
                              onChange={(e) =>
                                setFormState({ ...formState, effectiveDate: e.target.value })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {(
                            [
                              ['policyStatement', '1. Pernyataan Kebijakan *', 3],
                              ['purpose', '2. Tujuan *', 3],
                              ['scope', '3. Ruang Lingkup / Cakupan *', 3],
                              ['definition', '4. Definisi *', 3],
                              ['responsibility', '5. Tanggung Jawab *', 3],
                              ['procedure', '6. Ketentuan / Prosedur Pelaksanaan *', 5],
                              ['references', '7. Referensi (Opsional)', 2],
                              ['attachments', '8. Lampiran (Opsional)', 2],
                            ] as const
                          ).map(([field, label, rows]) => (
                            <div
                              key={field}
                              className={field === 'procedure' ? 'md:col-span-2' : ''}
                            >
                              <label className="block text-[11px] font-semibold text-slate-700">
                                {label}
                              </label>
                              <textarea
                                rows={rows}
                                value={formState[field]}
                                onChange={(e) =>
                                  setFormState({ ...formState, [field]: e.target.value })
                                }
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Upload Replacement Word & PDF */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      <div className="rounded-2xl border border-dashed border-[#0065A4]/35 bg-[#F0F6FC]/60 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileSpreadsheet className="w-4 h-4 text-[#0065A4] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900">
                                Upload Ulang Word Revisi (.doc/.docx)
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                Saat ini: {formState.wordFileName || 'Belum ada'}
                              </p>
                            </div>
                          </div>
                          <label className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white cursor-pointer whitespace-nowrap shrink-0">
                            <FileUp className="w-3.5 h-3.5" />
                            <span>Pilih Word</span>
                            <input
                              type="file"
                              accept=".docx,.doc"
                              onChange={handleWordUpload}
                              className="sr-only"
                            />
                          </label>
                        </div>
                        {formState.wordFileBase64 && (
                          <p className="text-[11px] font-mono text-emerald-700 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">Baru: {formState.wordFileName}</span>
                          </p>
                        )}
                      </div>

                      <div className="rounded-2xl border border-dashed border-[#00A63E]/35 bg-emerald-50/40 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-[#00A63E] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900">
                                Upload Ulang PDF Revisi (.pdf){' '}
                                {!policy.requiresInitialPdfPair && (
                                  <span className="font-normal text-slate-500">(Opsional)</span>
                                )}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                Saat ini: {formState.pdfFileName || 'Belum ada'}
                              </p>
                            </div>
                          </div>
                          <label className="inline-flex items-center gap-1 rounded-full border border-[#00A63E]/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white cursor-pointer whitespace-nowrap shrink-0">
                            <FileUp className="w-3.5 h-3.5" />
                            <span>Pilih PDF</span>
                            <input
                              type="file"
                              accept=".pdf"
                              onChange={handlePdfUpload}
                              className="sr-only"
                            />
                          </label>
                        </div>
                        {formState.pdfFileBase64 && (
                          <p className="text-[11px] font-mono text-emerald-700 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">Baru: {formState.pdfFileName}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Revision Summary Note */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Catatan Perbaikan Revisi (Tercatat pada Riwayat &amp; Audit Log)
                      </label>
                      <textarea
                        rows={2}
                        value={formState.revisionNote}
                        onChange={(e) =>
                          setFormState({ ...formState, revisionNote: e.target.value })
                        }
                        placeholder="Jelaskan bagian yang sudah diperbaiki sesuai arahan Approver / Departemen QR..."
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
                      />
                    </div>

                    {/* Previous File Revisions History (Downloadable, Never Overwritten) */}
                    {doc.fileRevisions.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-[#0065A4]" />
                          <span>Riwayat Versi File Sebelumnya ({doc.fileRevisions.length})</span>
                        </p>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                          {[...doc.fileRevisions].reverse().map((rev) => (
                            <div
                              key={rev.id}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800">
                                  {rev.version} · {rev.stageLabel}
                                </p>
                                <p className="text-slate-500 font-mono text-[10px]">
                                  {formatWibDateTime(rev.uploadedAt)} · {rev.uploadedBy}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {rev.wordVaultKey && rev.wordFileName && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDownloadRevisionVault(
                                        rev.wordVaultKey,
                                        rev.wordFileName,
                                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-0.5 text-[10px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white"
                                  >
                                    <Download className="w-3 h-3" />
                                    <span>Word</span>
                                  </button>
                                )}
                                {rev.pdfVaultKey && rev.pdfFileName && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDownloadRevisionVault(
                                        rev.pdfVaultKey,
                                        rev.pdfFileName,
                                        'application/pdf'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-0.5 text-[10px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white"
                                  >
                                    <Download className="w-3 h-3" />
                                    <span>PDF</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {formError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
                      >
                        {formError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={savingAction !== null}
                        onClick={() => void handleSubmitRevision(doc, false)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4]/10 disabled:opacity-50"
                      >
                        {savingAction === 'save' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>Simpan Revisi</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingAction !== null}
                        onClick={() => void handleSubmitRevision(doc, true)}
                        className="btn-shimmer inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                      >
                        {savingAction === 'resubmit' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>
                          Simpan &amp; Ajukan Kembali ke{' '}
                          {returnedByQr ||
                          currentUser?.role === 'kadiv' ||
                          currentUser?.role === 'admin_qr'
                            ? 'Review QR'
                            : currentUser?.role === 'kadep'
                            ? 'Review Kadiv'
                            : 'Review Kadep'}
                        </span>
                      </button>
                    </div>
                    </>
                    )}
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

      <PdfPreviewModal document={previewDoc} onClose={() => setPreviewDocId(null)} />
      <DocumentDetailModal document={detailDoc} onClose={() => setDetailDocId(null)} />
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  ClipboardCheck,
  Compass,
  Download,
  Eye,
  FileBarChart2,
  FilePlus2,
  FileSearch,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Lock,
  Pencil,
  Scale,
  ScrollText,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAppStore } from '../../context/AppStore';
import {
  type DocumentCategory,
  type HospitalDocument,
  type HospitalUnit,
} from '../../types/qr';
import {
  REGULATION_FOLDER_ORDER,
  VIEW_ONLY_OTHER_UNIT_LABEL,
  analyzeDocumentHealth,
  buildTitleSyncedFileName,
  canCreateRegulation,
  canDownloadDocument,
  canEditUnit,
  canViewComplianceAlertForDocument,
  canViewControlCopyAnalytics,
  formatDisplayDocNumber,
  getDocumentWorkflowPolicy,
  getRegulationFolderLabel,
  isUnitInRoleScope,
} from '../../utils/documentLogic';
import {
  buildFilesDivisionSections,
  getFilesUnitDisplayName,
  stripUnitWordPrefix,
  type FilesDivisionUnitSlot,
} from '../../data/masterData';
import { exportDocumentsToExcel } from '../../utils/excelService';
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
import { DocumentDetailModal } from './DocumentDetailModal';
import { PdfPreviewModal } from './PdfPreviewModal';
import { useServerWibClock } from '../../hooks/useServerWibClock';
import { getWibDateKey } from '../../utils/wibTime';

const CATEGORY_SQUIRCLE: Record<
  DocumentCategory,
  { gradient: string; icon: React.ComponentType<{ className?: string }> }
> = {
  SPO: { gradient: 'from-[#0065A4] to-[#0EA5E9] shadow-[#0065A4]/25', icon: FileText },
  Kebijakan: { gradient: 'from-indigo-500 to-blue-600 shadow-indigo-500/25', icon: Scale },
  Pedoman: { gradient: 'from-amber-400 to-orange-500 shadow-amber-500/25', icon: BookOpen },
  Panduan: { gradient: 'from-[#00A63E] to-[#16A34A] shadow-[#00A63E]/25', icon: Compass },
  SK: { gradient: 'from-rose-500 to-pink-600 shadow-rose-500/25', icon: ScrollText },
  'Program Kerja': { gradient: 'from-cyan-500 to-teal-600 shadow-cyan-500/25', icon: ClipboardCheck },
  'Laporan Evaluasi': { gradient: 'from-violet-500 to-purple-600 shadow-violet-500/25', icon: FileBarChart2 },
};

type UnitViewMode = 'grid' | 'all_units' | HospitalUnit;

export const DocumentFilesTab: React.FC = () => {
  const {
    visibleDocuments,
    allUnits,
    currentUser,
    filesPreset,
    setFilesPreset,
    focusedDocId,
    clearFocusedDoc,
    recordDocumentAccess,
    resolveDocBinary,
    jumpToDocuments,
    addToast,
  } = useAppStore();

  const serverNow = useServerWibClock();
  const wibDateKey = getWibDateKey(serverNow);

  const [viewMode, setViewMode] = useState<UnitViewMode>(() => {
    if (filesPreset.unit && filesPreset.unit !== 'ALL') return filesPreset.unit;
    if (
      (filesPreset.statusFilter && filesPreset.statusFilter !== 'ALL') ||
      (filesPreset.category && filesPreset.category !== 'ALL')
    ) {
      return 'all_units';
    }
    return 'grid';
  });
  const [selectedCategory, setSelectedCategory] = useState<DocumentCategory | 'ALL'>(
    filesPreset.category ?? 'ALL'
  );
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'berlaku' | 'warning' | 'expired_obsolete' | 'annual_review'
  >(filesPreset.statusFilter ?? 'ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);

  useEffect(() => {
    if (Object.keys(filesPreset).length === 0) return;
    if (filesPreset.unit && filesPreset.unit !== 'ALL') {
      setViewMode(filesPreset.unit);
      setSearchTerm('');
    } else if (
      (filesPreset.statusFilter && filesPreset.statusFilter !== 'ALL') ||
      (filesPreset.category && filesPreset.category !== 'ALL')
    ) {
      setViewMode('all_units');
    } else if (filesPreset.unit === 'ALL') {
      setViewMode('grid');
    }
    if (filesPreset.category !== undefined) setSelectedCategory(filesPreset.category);
    if (filesPreset.statusFilter !== undefined) setStatusFilter(filesPreset.statusFilter);
    setFilesPreset({});
  }, [filesPreset, setFilesPreset]);

  useEffect(() => {
    if (focusedDocId) {
      const target = visibleDocuments.find((d) => d.id === focusedDocId);
      if (target) {
        setViewMode(target.unit);
        setSelectedCategory(target.category);
      }
      setSelectedDocId(focusedDocId);
      clearFocusedDoc();
    }
  }, [focusedDocId, clearFocusedDoc, visibleDocuments]);

  const divisionSections = useMemo(
    () => buildFilesDivisionSections(allUnits),
    [allUnits]
  );

  const allDivisionSlots = useMemo(
    () => divisionSections.flatMap((sec) => sec.slots),
    [divisionSections]
  );

  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null);

  const activeUnit: HospitalUnit | null =
    viewMode !== 'grid' && viewMode !== 'all_units' ? viewMode : null;

  const activeSlot: FilesDivisionUnitSlot | null = useMemo(() => {
    if (selectedSlotKey) {
      const found = allDivisionSlots.find((s) => s.slotKey === selectedSlotKey);
      if (found) return found;
    }
    if (activeUnit) {
      return (
        allDivisionSlots.find(
          (s) => s.primaryUnit === activeUnit || s.matchUnits.includes(activeUnit)
        ) ?? null
      );
    }
    return null;
  }, [selectedSlotKey, activeUnit, allDivisionSlots]);

  const activeDisplayLabel = activeSlot
    ? activeSlot.displayName
    : activeUnit
    ? getFilesUnitDisplayName(activeUnit)
    : null;

  const selectedDoc = useMemo(
    () => visibleDocuments.find((d) => d.id === selectedDocId) ?? null,
    [visibleDocuments, selectedDocId]
  );

  const previewDoc = useMemo(
    () => visibleDocuments.find((d) => d.id === previewDocId) ?? null,
    [visibleDocuments, previewDocId]
  );

  // Per-division & per-folder overview metrics (only show compliance attention badges for in-scope units)
  const divisionDirectorySections = useMemo(() => {
    const refDate = new Date(`${wibDateKey}T05:00:00.000Z`);
    return divisionSections.map((section) => {
      const cards = section.slots.map((slot) => {
        const matchSet = new Set(slot.matchUnits.map((u) => u.toLowerCase()));
        const unitDocs = visibleDocuments.filter((d) =>
          matchSet.has(d.unit.toLowerCase())
        );
        const inComplianceScope = currentUser
          ? slot.matchUnits.some((u) => isUnitInRoleScope(currentUser, u))
          : false;
        let activeCount = 0;
        let warningCount = 0;
        let expiredCount = 0;
        const populatedCategories = new Set<DocumentCategory>();

        for (const doc of unitDocs) {
          populatedCategories.add(doc.category);
          const health = analyzeDocumentHealth(doc, refDate);
          if (health.status === 'berlaku') activeCount += 1;
          else if (
            inComplianceScope &&
            (health.status === 'mendekati_expired' || health.status === 'perlu_review')
          ) {
            warningCount += 1;
          } else if (
            inComplianceScope &&
            (health.status === 'expired' || health.status === 'obsolete')
          ) {
            expiredCount += 1;
          }
        }

        const editable = currentUser
          ? slot.matchUnits.some((u) => canEditUnit(currentUser, u))
          : false;
        const canDownloadFolder = currentUser
          ? slot.matchUnits.some((u) => isUnitInRoleScope(currentUser, u))
          : false;

        return {
          slot,
          unit: slot.primaryUnit,
          displayName: stripUnitWordPrefix(slot.displayName),
          total: unitDocs.length,
          activeCount,
          warningCount,
          expiredCount,
          populatedCategoryCount: populatedCategories.size,
          editable,
          canDownloadFolder,
        };
      });

      return {
        ...section,
        cards,
      };
    });
  }, [divisionSections, visibleDocuments, wibDateKey, currentUser]);

  // Instant live search across all visible documents when on Folder Grid overview
  const gridMatchingDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];
    const refDate = new Date(`${wibDateKey}T05:00:00.000Z`);
    return visibleDocuments
      .map((doc) => ({ doc, health: analyzeDocumentHealth(doc, refDate) }))
      .filter(({ doc, health }) => {
        const catLabel = getRegulationFolderLabel(doc.category);
        const displayNum = formatDisplayDocNumber(doc);
        const hay = `${doc.title} ${displayNum} ${doc.unit} ${getFilesUnitDisplayName(doc.unit)} ${doc.category} ${catLabel} ${doc.documentSubcategory ?? ''} ${doc.version} ${doc.picInputName ?? ''} ${doc.createdBy} ${health.statusLabel} ${(doc.tags ?? []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
  }, [visibleDocuments, searchTerm, wibDateKey]);

  const filteredDivisionSections = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const matchCountByUnitLower = new Map<string, number>();
    if (q) {
      for (const item of gridMatchingDocs) {
        const key = item.doc.unit.toLowerCase();
        matchCountByUnitLower.set(key, (matchCountByUnitLower.get(key) ?? 0) + 1);
      }
    }
    return divisionDirectorySections
      .map((section) => {
        const sectionMatches = q ? section.title.toLowerCase().includes(q) : true;
        const filteredCards = section.cards
          .map((card) => {
            const matchedCount = q
              ? card.slot.matchUnits.reduce(
                  (sum, u) => sum + (matchCountByUnitLower.get(u.toLowerCase()) ?? 0),
                  0
                )
              : 0;
            return { ...card, matchedCount };
          })
          .filter((card) => {
            if (!q || sectionMatches) return true;
            return (
              card.displayName.toLowerCase().includes(q) ||
              card.slot.matchUnits.some((u) => u.toLowerCase().includes(q)) ||
              card.matchedCount > 0
            );
          });
        return {
          ...section,
          cards: filteredCards,
        };
      })
      .filter((section) => section.cards.length > 0);
  }, [divisionDirectorySections, gridMatchingDocs, searchTerm]);

  const totalFolderCount = useMemo(
    () => divisionDirectorySections.reduce((sum, s) => sum + s.cards.length, 0),
    [divisionDirectorySections]
  );

  const visibleFilteredFolderCount = useMemo(
    () => filteredDivisionSections.reduce((sum, s) => sum + s.cards.length, 0),
    [filteredDivisionSections]
  );

  // Documents scoped to current opened folder (or all folders when viewing combined list)
  const scopedUnitDocs = useMemo(() => {
    if (activeSlot) {
      const matchSet = new Set(activeSlot.matchUnits.map((u) => u.toLowerCase()));
      return visibleDocuments.filter((d) => matchSet.has(d.unit.toLowerCase()));
    }
    if (activeUnit) {
      return visibleDocuments.filter((d) => d.unit === activeUnit);
    }
    return visibleDocuments;
  }, [visibleDocuments, activeSlot, activeUnit]);

  // Category counts inside the opened folder (or current scope)
  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { ALL: scopedUnitDocs.length };
    for (const cat of REGULATION_FOLDER_ORDER) {
      map[cat] = scopedUnitDocs.filter((d) => d.category === cat).length;
    }
    return map;
  }, [scopedUnitDocs]);

  // Filtered documents inside the active folder + selected category + search + status
  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const refDate = new Date(`${wibDateKey}T05:00:00.000Z`);
    return scopedUnitDocs
      .map((doc) => ({ doc, health: analyzeDocumentHealth(doc, refDate) }))
      .filter(({ doc, health }) => {
        if (selectedCategory !== 'ALL' && doc.category !== selectedCategory) return false;

        if (statusFilter === 'berlaku' && health.status !== 'berlaku') return false;
        if (statusFilter === 'warning') {
          if (!canViewComplianceAlertForDocument(currentUser, doc)) return false;
          if (health.status !== 'mendekati_expired' && health.status !== 'perlu_review') {
            return false;
          }
        }
        if (statusFilter === 'expired_obsolete') {
          if (!canViewComplianceAlertForDocument(currentUser, doc)) return false;
          if (health.status !== 'expired' && health.status !== 'obsolete') {
            return false;
          }
        }
        if (statusFilter === 'annual_review') {
          if (!canViewComplianceAlertForDocument(currentUser, doc)) return false;
          if (!health.annualReviewDue) return false;
        }

        if (q) {
          const catLabel = getRegulationFolderLabel(doc.category);
          const displayNum = formatDisplayDocNumber(doc);
          const hay = `${doc.title} ${displayNum} ${doc.unit} ${getFilesUnitDisplayName(doc.unit)} ${doc.category} ${catLabel} ${doc.documentSubcategory ?? ''} ${doc.version} ${doc.picInputName ?? ''} ${doc.createdBy} ${health.statusLabel} ${(doc.tags ?? []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [scopedUnitDocs, selectedCategory, statusFilter, searchTerm, wibDateKey, currentUser]);

  const handleOpenSlot = (slot: FilesDivisionUnitSlot) => {
    setSelectedSlotKey(slot.slotKey);
    setViewMode(slot.primaryUnit);
    setSelectedCategory('ALL');
    setStatusFilter('ALL');
    setSearchTerm('');
  };

  const handleOpenDoc = (doc: HospitalDocument) => {
    recordDocumentAccess(doc.id, 'view');
    setSelectedDocId(doc.id);
  };

  const handlePreviewPdf = (doc: HospitalDocument) => {
    recordDocumentAccess(doc.id, 'preview');
    setPreviewDocId(doc.id);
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
    const candidate =
      (docPolicy.requiresControlCopy && doc.ccCompleted
        ? doc.postCcWordBase64 || (await resolveDocBinary(doc.id, 'post_cc_word'))
        : null) ||
      doc.finalWordBase64 ||
      (await resolveDocBinary(doc.id, 'final_word')) ||
      doc.wordFileBase64 ||
      (await resolveDocBinary(doc.id, 'draft_word'));
    if (candidate) {
      const dataUrl = candidate.startsWith('data:')
        ? candidate
        : `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${candidate}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      return;
    }
    if (doc.spoData) {
      const blob = await generateSpoDocxBlob(doc.spoData);
      triggerBlobDownload(blob, fileName);
      return;
    }
    if (doc.kebijakanData) {
      const blob = await generateKebijakanDocxBlob(doc.kebijakanData);
      triggerBlobDownload(blob, fileName);
      return;
    }
    addToast({
      type: 'warning',
      title: 'File Word Belum Tersedia',
      description: 'Belum ada berkas Word asli yang diunggah untuk dokumen ini.',
    });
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
    const base64 =
      (docPolicy.requiresControlCopy && doc.ccCompleted
        ? doc.postCcPdfBase64 || (await resolveDocBinary(doc.id, 'post_cc_pdf'))
        : null) ||
      doc.signedPdfBase64 ||
      (await resolveDocBinary(doc.id, 'signed_pdf')) ||
      doc.pdfFileBase64 ||
      doc.uploadedPdfBase64 ||
      (await resolveDocBinary(doc.id, 'draft_pdf'));
    if (base64) {
      recordDocumentAccess(doc.id, 'download');
      const dataUrl = base64.startsWith('data:') ? base64 : `data:application/pdf;base64,${base64}`;
      triggerFileDownloadFromDataUrl(dataUrl, fileName);
      return;
    }
    if (doc.spoData) {
      recordDocumentAccess(doc.id, 'download');
      const dataUri = await generateSpoPdfDataUri(doc.spoData);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
      return;
    }
    if (doc.kebijakanData) {
      recordDocumentAccess(doc.id, 'download');
      const dataUri = await generateKebijakanPdfDataUri(doc.kebijakanData);
      triggerFileDownloadFromDataUrl(dataUri, fileName);
      return;
    }
    addToast({
      type: 'warning',
      title: 'File PDF Belum Diunggah',
      description: 'Belum ada file PDF asli yang diunggah untuk dokumen ini.',
    });
  };

  const handleExportExcel = () => {
    try {
      const docsToExport = viewMode === 'grid' ? visibleDocuments : filteredDocs.map((i) => i.doc);
      const scopeLabel = activeDisplayLabel ? activeDisplayLabel : 'Semua Bagian';
      const fileName = exportDocumentsToExcel(docsToExport, scopeLabel);
      addToast({
        type: 'success',
        title: 'Ekspor Excel (.xlsx) Berhasil',
        description: `${fileName} berisi ${docsToExport.length} dokumen terkendali + Ringkasan Kepatuhan.`,
      });
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Mengekspor Excel',
        description: 'Terjadi kendala saat membuat berkas .xlsx. Silakan coba kembali.',
      });
    }
  };

  const canAdminAnalytics = currentUser ? canViewControlCopyAnalytics(currentUser) : false;
  const canCreate = canCreateRegulation(currentUser);

  const renderStatusBadge = (health: ReturnType<typeof analyzeDocumentHealth>) => {
    const isNearExpiry = health.status === 'mendekati_expired';
    const isReviewOrExpired =
      health.status === 'perlu_review' ||
      health.status === 'expired' ||
      health.status === 'obsolete';
    const isActive = health.status === 'berlaku';

    if (isNearExpiry) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
          </span>
          <span>{health.statusLabel}</span>
        </span>
      );
    }

    if (isReviewOrExpired) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/25 bg-rose-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 whitespace-nowrap">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
          </span>
          <span>{health.statusLabel}</span>
        </span>
      );
    }

    if (isActive) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/25 bg-[#00A63E]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#008532] whitespace-nowrap">
          <span className="h-2 w-2 rounded-full bg-[#00A63E]" aria-hidden="true" />
          <span>{health.statusLabel}</span>
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#004E82] whitespace-nowrap">
        <span className="h-2 w-2 rounded-full bg-[#0065A4]" aria-hidden="true" />
        <span>{health.statusLabel}</span>
      </span>
    );
  };

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* LEVEL 1: DIVISION-GROUPED DIRECTORY GRID (TANPA TULISAN "UNIT") */}
      {viewMode === 'grid' && (
        <div className="space-y-4">
          <div className="ios-glass p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-[#0065A4] shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Direktori Folder Regulasi
                </h2>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Pilih folder di bawah sesuai bagian (Medical, Ancillary, Nursing, Komite, Management)
                untuk membuka 7 kategori regulasi (Kebijakan, Pedoman, Panduan, SK Tim, SPO, Program Kerja, dan Laporan Evaluasi).
              </p>
              {currentUser && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Hak akses Anda:{' '}
                  {currentUser.role === 'admin_qr' ? (
                    <strong className="text-[#0065A4]">
                      Input Dokumen, Review, Verifikasi &amp; Pemberian Copy (Semua Bagian)
                    </strong>
                  ) : currentUser.role === 'direktur' ? (
                    <strong className="text-[#004E82]">
                      Mode lihat saja — Lihat &amp; Unduh Seluruh Dokumen Semua Bagian
                    </strong>
                  ) : currentUser.role === 'kadiv' || currentUser.role === 'kadep' ? (
                    <strong className="text-[#008532]">
                      Input &amp; Persetujuan {currentUser.role === 'kadiv' ? 'KADIV' : 'KADEP'}:{' '}
                      {(currentUser.managedUnits ?? [currentUser.unit])
                        .map((u) => getFilesUnitDisplayName(u))
                        .join(', ')}
                    </strong>
                  ) : canCreate ? (
                    <span>
                      <strong className="text-[#0065A4]">
                        Buat &amp; Ajukan ({getFilesUnitDisplayName(currentUser.unit)})
                      </strong>
                      {' · '}
                      <span>Hanya lihat (bagian lain)</span>
                    </span>
                  ) : (
                    <span>View Only (Dokumen Rilis)</span>
                  )}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedSlotKey(null);
                  setViewMode('all_units');
                  setSelectedCategory('ALL');
                  setSearchTerm('');
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-white/85 px-3.5 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-all whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Semua Bagian ({visibleDocuments.length})</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={visibleDocuments.length === 0}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/12 px-3.5 py-2 text-xs font-semibold text-[#008532] hover:bg-[#00A63E] hover:text-white disabled:opacity-50 transition-all whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Ekspor Excel</span>
              </button>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => jumpToDocuments('input')}
                  className="btn-shimmer inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:from-[#004E82] hover:to-[#0065A4] shadow-md shadow-[#0065A4]/20 transition-all whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Tambah Dokumen</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Search Bar on Files Directory Overview */}
          <div className="ios-glass p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#0065A4] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari cepat dokumen atau bagian (judul, nomor dokumen, bagian, kategori, PIC, status)..."
                aria-label="Cari dokumen dan folder"
                className="w-full rounded-full border border-white/90 bg-white/85 pl-10 pr-9 py-2.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0065A4]/20"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <span className="rounded-full border border-white/90 bg-white/80 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums whitespace-nowrap shrink-0">
              {searchTerm.trim()
                ? `${gridMatchingDocs.length} dokumen · ${visibleFilteredFolderCount} folder`
                : `${totalFolderCount} folder · ${visibleDocuments.length} dokumen`}
            </span>
          </div>

          {/* Instant Matching Documents Panel when searching from Grid */}
          {searchTerm.trim() && (
            <div className="ios-glass p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#004E82] flex items-center gap-1.5">
                  <FileSearch className="w-4 h-4 text-[#0065A4]" />
                  <span>
                    Hasil Pencarian Dokumen Langsung untuk &ldquo;{searchTerm.trim()}&rdquo; ({gridMatchingDocs.length})
                  </span>
                </p>
                {gridMatchingDocs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSlotKey(null);
                      setViewMode('all_units');
                      setSelectedCategory('ALL');
                    }}
                    className="text-[11px] font-semibold text-[#0065A4] hover:underline"
                  >
                    Buka di Tampilan Tabel Lengkap →
                  </button>
                )}
              </div>

              {gridMatchingDocs.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  Tidak ada dokumen yang cocok dengan kata kunci &ldquo;{searchTerm.trim()}&rdquo;.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white/85 overflow-hidden">
                  {gridMatchingDocs.slice(0, 12).map(({ doc, health }) => {
                    const squircle = CATEGORY_SQUIRCLE[doc.category] ?? CATEGORY_SQUIRCLE.SPO;
                    const CatIcon = squircle.icon;
                    const allowDownload = canDownloadDocument(currentUser, doc);
                    const displayNum = formatDisplayDocNumber(doc);
                    return (
                      <div
                        key={doc.id}
                        className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/80 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenDoc(doc)}
                          className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                        >
                          <span
                            className={`w-8 h-8 rounded-[10px] bg-gradient-to-br ${squircle.gradient} text-white flex items-center justify-center shrink-0`}
                          >
                            <CatIcon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-900 hover:text-[#0065A4] line-clamp-1">
                              {doc.title}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 truncate">
                              {displayNum ? `${displayNum} · ` : ''}
                              {getFilesUnitDisplayName(doc.unit)} · {getRegulationFolderLabel(doc.category)} · PIC:{' '}
                              {doc.picInputName || doc.createdBy}
                            </p>
                          </div>
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {renderStatusBadge(health)}
                          <button
                            type="button"
                            onClick={() => handlePreviewPdf(doc)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-all"
                          >
                            <FileSearch className="w-3 h-3" />
                            <span>Pratinjau</span>
                          </button>
                          {allowDownload ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleDownloadWord(doc)}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4]/50 hover:text-[#0065A4]"
                              >
                                <Download className="w-3 h-3" />
                                <span>Word</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadPdf(doc)}
                                className="inline-flex items-center gap-1 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/10 px-2.5 py-1 text-[11px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white"
                              >
                                <Download className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-500">
                              <Lock className="w-2.5 h-2.5" />
                              <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenDoc(doc)}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-[#0065A4] hover:text-white"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Detail</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {filteredDivisionSections.length === 0 ? (
            <div className="ios-glass p-8 text-center space-y-2">
              <FolderOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-800">
                Tidak ada folder yang cocok dengan &ldquo;{searchTerm.trim()}&rdquo;
              </p>
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="inline-flex items-center rounded-full border border-[#0065A4]/30 bg-white px-4 py-1.5 text-xs font-semibold text-[#0065A4] hover:bg-[#0065A4]/10"
              >
                Tampilkan Semua Folder
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {filteredDivisionSections.map((section) => {
                const sectionDocTotal = section.cards.reduce((sum, c) => sum + c.total, 0);
                return (
                  <section
                    key={section.id}
                    aria-label={`Bagian ${section.title}`}
                    className="ios-glass p-4 sm:p-5 space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-7 w-1.5 rounded-full bg-gradient-to-b from-[#0065A4] to-[#00A63E]" />
                        <div>
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                            {section.title}
                          </h3>
                          <p className="text-[11px] text-slate-500">{section.subtitle}</p>
                        </div>
                      </div>
                      <span className="rounded-full border border-[#0065A4]/20 bg-[#0065A4]/8 px-3 py-1 font-mono text-[11px] font-bold text-[#004E82] tabular-nums">
                        {section.cards.length} folder · {sectionDocTotal} dokumen
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      {section.cards.map((item, idx) => (
                        <motion.button
                          key={item.slot.slotKey}
                          type="button"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.22, delay: Math.min(idx * 0.025, 0.16) }}
                          onClick={() => handleOpenSlot(item.slot)}
                          className="group rounded-[20px] border border-white/90 bg-white/75 p-4 sm:p-5 text-left hover:bg-white hover:-translate-y-0.5 hover:shadow-lg hover:border-[#0065A4]/35 transition-all duration-200 flex flex-col justify-between gap-4"
                        >
                          <div className="flex items-start justify-between gap-3 w-full">
                            <div className="w-11 h-11 rounded-[15px] bg-gradient-to-br from-[#0065A4] to-[#00A63E] shadow-md shadow-[#0065A4]/20 flex items-center justify-center text-white shrink-0 group-hover:scale-105 transition-transform">
                              <Folder className="w-5 h-5" />
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                                item.editable
                                  ? 'border-[#0065A4]/25 bg-[#0065A4]/10 text-[#004E82]'
                                  : item.canDownloadFolder
                                  ? 'border-[#00A63E]/25 bg-[#00A63E]/10 text-[#007E2E]'
                                  : 'border-slate-200 bg-slate-100/80 text-slate-600'
                              }`}
                            >
                              {item.editable ? (
                                <>
                                  <Pencil className="w-2.5 h-2.5" />
                                  <span>Akses Kelola</span>
                                </>
                              ) : item.canDownloadFolder ? (
                                <>
                                  <Eye className="w-2.5 h-2.5" />
                                  <span>Lihat &amp; Unduh</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Hanya Lihat</span>
                                </>
                              )}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="text-base font-extrabold text-slate-900 group-hover:text-[#0065A4] transition-colors">
                                {item.displayName}
                              </h4>
                              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0065A4] group-hover:translate-x-0.5 transition-all shrink-0" />
                            </div>
                            <p className="text-xs text-slate-500">
                              {item.populatedCategoryCount}/7 kategori regulasi terisi
                            </p>
                          </div>

                          <div className="pt-2.5 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-1.5 w-full">
                            <span className="font-mono text-xs font-extrabold text-[#0065A4] tabular-nums">
                              {item.matchedCount > 0
                                ? `${item.matchedCount} cocok / ${item.total} dok`
                                : `${item.total} dokumen`}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {item.activeCount > 0 && (
                                <span className="rounded-full bg-[#00A63E]/12 text-[#008532] border border-[#00A63E]/25 px-2 py-0.5 text-[10px] font-semibold tabular-nums">
                                  {item.activeCount} Aktif
                                </span>
                              )}
                              {item.warningCount + item.expiredCount > 0 && (
                                <span className="rounded-full bg-amber-500/12 text-amber-700 border border-amber-500/25 px-2 py-0.5 text-[10px] font-semibold tabular-nums">
                                  {item.warningCount + item.expiredCount} Perhatian
                                </span>
                              )}
                            </div>
                          </div>
                        </motion.button>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* LEVEL 2: OPENED FOLDER (OR ALL) -> 7 REGULATION CATEGORIES + SEARCH + DOC ROWS */}
      {viewMode !== 'grid' && (
        <div className="space-y-4">
          {/* Folder Header & Quick Switcher */}
          <div className="ios-glass p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSlotKey(null);
                    setViewMode('grid');
                    setSelectedCategory('ALL');
                    setStatusFilter('ALL');
                    setSearchTerm('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] transition-all whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Semua Folder</span>
                </button>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                      {activeDisplayLabel ?? 'Semua Bagian (Daftar Gabungan)'}
                    </h2>
                    <span className="rounded-full bg-[#0065A4]/12 border border-[#0065A4]/20 px-2.5 py-0.5 font-mono text-xs font-bold text-[#0065A4] tabular-nums">
                      {scopedUnitDocs.length} dokumen
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pilih salah satu dari 7 kategori regulasi atau cari langsung di dalam{' '}
                    {activeDisplayLabel ?? 'seluruh bagian'}.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={filteredDocs.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/12 px-3.5 py-2 text-xs font-semibold text-[#008532] hover:bg-[#00A63E] hover:text-white disabled:opacity-50 transition-all whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Ekspor Excel</span>
                </button>
                {canCreate && (
                  <button
                    type="button"
                    onClick={() => jumpToDocuments('input')}
                    className="btn-shimmer inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:from-[#004E82] hover:to-[#0065A4] shadow-md shadow-[#0065A4]/20 transition-all whitespace-nowrap"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Tambah Dokumen</span>
                  </button>
                )}
              </div>
            </div>

            {/* Quick Folder Switcher Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-slate-200/60">
              {allDivisionSlots.map((slot) => {
                const isCurrent = activeSlot?.slotKey === slot.slotKey;
                const matchSet = new Set(slot.matchUnits.map((u) => u.toLowerCase()));
                const count = visibleDocuments.filter((d) =>
                  matchSet.has(d.unit.toLowerCase())
                ).length;
                return (
                  <button
                    key={slot.slotKey}
                    type="button"
                    onClick={() => handleOpenSlot(slot)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 ${
                      isCurrent
                        ? 'border-transparent bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-xs'
                        : 'border-white/85 bg-white/65 text-slate-600 hover:bg-white hover:text-[#0065A4]'
                    }`}
                  >
                    <span>{stripUnitWordPrefix(slot.displayName)}</span>
                    <span
                      className={`font-mono text-[10px] tabular-nums px-1.5 py-0.2 rounded-full ${
                        isCurrent ? 'bg-white/25 text-white' : 'bg-slate-200/70 text-slate-600'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 7 Regulation Categories Folder Tabs */}
          <div className="ios-glass p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                7 Kategori Regulasi {activeDisplayLabel ? `— ${activeDisplayLabel}` : '— Semua Bagian'}
              </p>
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                  selectedCategory === 'ALL'
                    ? 'border-transparent bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-xs'
                    : 'border-slate-200 bg-white/85 text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]'
                }`}
              >
                <span>Semua Kategori</span>
                <span
                  className={`font-mono text-[11px] px-1.5 py-0.2 rounded-full tabular-nums ${
                    selectedCategory === 'ALL' ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {categoryCounts.ALL}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {REGULATION_FOLDER_ORDER.map((cat) => {
                const isSelected = selectedCategory === cat;
                const count = categoryCounts[cat] ?? 0;
                const squircle = CATEGORY_SQUIRCLE[cat];
                const CatIcon = squircle.icon;
                const label = getRegulationFolderLabel(cat);

                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(isSelected ? 'ALL' : cat)}
                    aria-pressed={isSelected}
                    className={`rounded-2xl border p-3 text-left transition-all duration-200 flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? 'border-transparent bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white shadow-md shadow-[#0065A4]/25 -translate-y-0.5'
                        : 'border-white/90 bg-white/75 text-slate-800 hover:bg-white hover:border-[#0065A4]/35 hover:shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : `bg-gradient-to-br ${squircle.gradient} text-white shadow-sm`
                        }`}
                      >
                        <CatIcon className="w-4 h-4" />
                      </span>
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums px-2 py-0.5 rounded-full ${
                          isSelected
                            ? 'bg-white/25 text-white'
                            : count > 0
                            ? 'bg-[#0065A4]/12 text-[#0065A4]'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {count}
                      </span>
                    </div>
                    <p
                      className={`text-xs font-bold leading-snug ${
                        isSelected ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {label}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unit-Scoped Search Bar + Status Filter */}
          <div className="ios-glass p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#0065A4] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={
                  activeDisplayLabel
                    ? `Cari di ${activeDisplayLabel}${
                        selectedCategory !== 'ALL'
                          ? ` · ${getRegulationFolderLabel(selectedCategory)}`
                          : ''
                      } (judul atau kode dokumen)...`
                    : 'Cari judul atau kode dokumen di semua bagian...'
                }
                aria-label="Cari dokumen"
                className="w-full rounded-full border border-white/90 bg-white/80 pl-10 pr-9 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0065A4]/20"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                aria-label="Filter status dokumen"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as
                      | 'ALL'
                      | 'berlaku'
                      | 'warning'
                      | 'expired_obsolete'
                      | 'annual_review'
                  )
                }
                className="rounded-full border border-white/90 bg-white/85 px-3.5 py-2 text-xs font-medium text-slate-700 focus:border-[#0065A4] focus:outline-none"
              >
                <option value="ALL">Semua Status</option>
                <option value="berlaku">Hijau — Berlaku (Aktif)</option>
                <option value="warning">Kuning — Mendekati Expired / Review</option>
                <option value="annual_review">Wajib Review Tahunan</option>
                <option value="expired_obsolete">Merah — Expired / Obsolete</option>
              </select>

              <span className="rounded-full border border-white/90 bg-white/75 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                {filteredDocs.length} tampil
              </span>
            </div>
          </div>

          {/* Concise Document List (Desktop Table + Mobile Cards) or Clear Empty State */}
          <div className="ios-glass p-3 sm:p-4 min-w-0 max-w-full">
            {filteredDocs.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[#0065A4]/8 border border-[#0065A4]/15 text-[#0065A4] flex items-center justify-center mx-auto">
                  <FolderOpen className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-900">
                  {searchTerm.trim() || statusFilter !== 'ALL'
                    ? 'Tidak ditemukan dokumen yang cocok dengan pencarian Anda.'
                    : selectedCategory !== 'ALL'
                    ? `Belum ada dokumen pada kategori ${getRegulationFolderLabel(selectedCategory)}${
                        activeDisplayLabel ? ` di ${activeDisplayLabel}` : ''
                      }.`
                    : `Belum ada dokumen tersimpan${activeDisplayLabel ? ` di ${activeDisplayLabel}` : ''}.`}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {searchTerm.trim() || statusFilter !== 'ALL'
                    ? 'Coba ubah kata kunci pencarian, kategori regulasi, atau filter status.'
                    : 'Dokumen yang telah diinput dan sesuai hak akses akan otomatis muncul pada kategori ini.'}
                </p>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                  {(searchTerm.trim() || statusFilter !== 'ALL' || selectedCategory !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory('ALL');
                        setStatusFilter('ALL');
                        setSearchTerm('');
                      }}
                      className="inline-flex items-center rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-[#0065A4] hover:border-[#0065A4] shadow-2xs"
                    >
                      Lihat Semua Kategori
                    </button>
                  )}
                  {canCreate && (
                    <button
                      type="button"
                      onClick={() => jumpToDocuments('input')}
                      className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>Tambah Dokumen</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Tablet & Desktop Compact Rows */}
                <HorizontalScrollContainer
                  className="hidden md:block rounded-[18px] border border-white/80 bg-white/30 overflow-hidden"
                  scrollerClassName="px-1"
                  ariaLabel="Tabel Dokumen"
                >
                  <table className="w-full min-w-[780px] text-left border-separate border-spacing-y-2">
                    <thead className="text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-2 px-3 font-bold">Judul &amp; Kode Dokumen</th>
                        <th className="py-2 px-2.5 font-bold whitespace-nowrap">Kategori</th>
                        <th className="py-2 px-2.5 font-bold whitespace-nowrap">Versi</th>
                        <th className="py-2 px-2.5 font-bold whitespace-nowrap">Status</th>
                        <th className="py-2 px-3 font-bold text-right whitespace-nowrap">Aksi</th>
                      </tr>
                    </thead>
                    <tbody
                      key={`${viewMode}-${selectedCategory}-${statusFilter}`}
                      className="text-sm"
                    >
                      {filteredDocs.map(({ doc, health }, idx) => {
                        const squircle = CATEGORY_SQUIRCLE[doc.category] ?? CATEGORY_SQUIRCLE.SPO;
                        const CatIcon = squircle.icon;
                        const allowDownload = canDownloadDocument(currentUser, doc);
                        const displayNum = formatDisplayDocNumber(doc);
                        const subtitleParts = [
                          displayNum || null,
                          !activeDisplayLabel ? getFilesUnitDisplayName(doc.unit) : null,
                        ].filter(Boolean);

                        return (
                          <motion.tr
                            key={doc.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.2, delay: Math.min(idx * 0.02, 0.18) }}
                            className="group rounded-[18px] bg-white/75 hover:bg-white shadow-2xs hover:shadow-md transition-all duration-150"
                          >
                            <td className="py-2.5 px-3 min-w-[240px] max-w-[380px] rounded-l-[18px] border-y border-l border-white/90 group-hover:border-[#0065A4]/25">
                              <button
                                type="button"
                                onClick={() => handleOpenDoc(doc)}
                                className="flex items-center gap-3 text-left w-full"
                              >
                                <span
                                  className={`w-8 h-8 rounded-[10px] bg-gradient-to-br ${squircle.gradient} shadow-sm flex items-center justify-center text-white shrink-0`}
                                >
                                  <CatIcon className="w-4 h-4" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-[#0065A4] transition-colors line-clamp-1">
                                    {doc.title}
                                  </p>
                                  {subtitleParts.length > 0 && (
                                    <p className="font-mono text-[11px] text-slate-500 truncate mt-0.5">
                                      {subtitleParts.join(' · ')}
                                    </p>
                                  )}
                                </div>
                              </button>
                            </td>

                            <td className="py-2.5 px-2.5 text-xs whitespace-nowrap border-y border-white/90 group-hover:border-[#0065A4]/25">
                              <span className="font-semibold text-slate-800 block">
                                {getRegulationFolderLabel(doc.category)}
                              </span>
                              {doc.documentSubcategory && (
                                <span className="block text-[10px] text-[#0065A4] font-medium">
                                  {doc.documentSubcategory}
                                </span>
                              )}
                            </td>

                            <td className="py-2.5 px-2.5 whitespace-nowrap border-y border-white/90 group-hover:border-[#0065A4]/25">
                              <span className="font-mono text-xs font-semibold text-slate-700 bg-slate-100 rounded-full px-2.5 py-0.5">
                                {doc.version}
                              </span>
                            </td>

                            <td className="py-2.5 px-2.5 whitespace-nowrap border-y border-white/90 group-hover:border-[#0065A4]/25">
                              {renderStatusBadge(health)}
                            </td>

                            <td className="py-2.5 px-3 text-right whitespace-nowrap rounded-r-[18px] border-y border-r border-white/90 group-hover:border-[#0065A4]/25">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handlePreviewPdf(doc)}
                                  title="Pratinjau PDF"
                                  className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-all whitespace-nowrap"
                                >
                                  <FileSearch className="w-3.5 h-3.5" />
                                  <span>Pratinjau</span>
                                </button>
                                {allowDownload ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleDownloadWord(doc)}
                                      title="Unduh Word"
                                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4]/50 hover:text-[#0065A4] transition-all whitespace-nowrap"
                                    >
                                      <Download className="w-3 h-3" />
                                      <span>Word</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDownloadPdf(doc)}
                                      title="Unduh PDF"
                                      className="inline-flex items-center gap-1 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/10 px-2.5 py-1 text-[11px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white transition-all whitespace-nowrap"
                                    >
                                      <Download className="w-3 h-3" />
                                      <span>PDF</span>
                                    </button>
                                  </>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-500">
                                    <Lock className="w-2.5 h-2.5" />
                                    <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenDoc(doc)}
                                  title={canAdminAnalytics ? 'Detail & Control Copy' : 'Lihat Detail'}
                                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-gradient-to-r hover:from-[#0065A4] hover:to-[#00A63E] hover:text-white hover:border-transparent transition-all whitespace-nowrap"
                                >
                                  {canAdminAnalytics ? (
                                    <>
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                      <span>Detail</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>Detail</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </td>
                          </motion.tr>
                        );
                      })}
                    </tbody>
                  </table>
                </HorizontalScrollContainer>

                {/* Mobile Compact Cards */}
                <div className="md:hidden space-y-2.5">
                  {filteredDocs.map(({ doc, health }, idx) => {
                    const squircle = CATEGORY_SQUIRCLE[doc.category] ?? CATEGORY_SQUIRCLE.SPO;
                    const CatIcon = squircle.icon;
                    const allowDownload = canDownloadDocument(currentUser, doc);
                    const displayNum = formatDisplayDocNumber(doc);
                    const mobileSub = [
                      displayNum || null,
                      getRegulationFolderLabel(doc.category),
                      !activeDisplayLabel ? getFilesUnitDisplayName(doc.unit) : null,
                    ].filter(Boolean);
                    return (
                      <motion.div
                        key={doc.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: Math.min(idx * 0.02, 0.16) }}
                        className="rounded-[20px] border border-white/90 bg-white/80 p-3.5 shadow-2xs space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          {renderStatusBadge(health)}
                          <span className="font-mono text-[11px] font-semibold text-slate-600 bg-slate-100 rounded-full px-2 py-0.5">
                            {doc.version}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenDoc(doc)}
                          className="flex items-start gap-2.5 text-left w-full"
                        >
                          <span
                            className={`w-9 h-9 rounded-[12px] bg-gradient-to-br ${squircle.gradient} shadow-sm flex items-center justify-center text-white shrink-0`}
                          >
                            <CatIcon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-slate-900 leading-snug">
                              {doc.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500 font-mono truncate">
                              {mobileSub.join(' · ')}
                            </p>
                          </div>
                        </button>

                        <div className="pt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => handlePreviewPdf(doc)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/10 px-2.5 py-1 text-[11px] font-semibold text-[#004E82]"
                          >
                            <FileSearch className="w-3 h-3" />
                            <span>Pratinjau</span>
                          </button>
                          {allowDownload ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleDownloadWord(doc)}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                              >
                                <Download className="w-3 h-3" />
                                <span>Word</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadPdf(doc)}
                                className="inline-flex items-center gap-1 rounded-full border border-[#00A63E]/30 bg-[#00A63E]/10 px-2.5 py-1 text-[11px] font-semibold text-[#007E2E]"
                              >
                                <Download className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-500">
                              <Lock className="w-2.5 h-2.5" />
                              <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenDoc(doc)}
                            className="ml-auto inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3 py-1 text-[11px] font-semibold text-white"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Detail</span>
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <DocumentDetailModal document={selectedDoc} onClose={() => setSelectedDocId(null)} />
      <PdfPreviewModal document={previewDoc} onClose={() => setPreviewDocId(null)} />
    </div>
  );
};

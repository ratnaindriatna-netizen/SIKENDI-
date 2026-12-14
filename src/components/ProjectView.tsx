import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  FileUp,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { motion } from 'motion/react';
import { useAppStore, type UmandEvidenceUploadMap } from '../context/AppStore';
import {
  type HospitalUnit,
  type ProjectSubTab,
  type QrTraining,
  type UmandEvidenceCategory,
  type UmandPdfAttachment,
  type UmandRecord,
} from '../types/qr';
import {
  analyzeDocumentHealth,
  canCreateRegulation,
  canInputForUnit,
} from '../utils/documentLogic';
import { triggerFileDownloadFromDataUrl } from '../utils/spoGenerator';
import {
  UMAND_EVIDENCE_CATEGORY_META,
  isPdfFileName,
  mergeUmandEvidencePdfs,
  type MergeablePdfSource,
} from '../utils/umanPdfMerger';
import { PageHeroBanner } from './PageHeroBanner';
import { HorizontalScrollContainer } from './HorizontalScrollContainer';
import { UmandFormPanel } from './UmandFormPanel';
import { AkreditasiPokjaSection } from './AkreditasiPokjaSection';
import { OFFICIAL_POKJA_LIST } from '../data/masterData';
import { formatWibDateOnly, formatWibDateTime } from '../utils/wibTime';

function getSourceBadge(rec: UmandRecord): { label: string; className: string } {
  if (rec.sourceModule === 'training_qr' || rec.linkedTrainingId) {
    return {
      label: 'Training QR',
      className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    };
  }
  if (rec.sourceModule === 'document_release') {
    return {
      label: 'Rilis Dokumen',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  return {
    label: 'Portal UMAN',
    className: 'bg-sky-50 text-[#004E82] border-sky-200',
  };
}

export const ProjectView: React.FC = () => {
  const {
    projectSubTab,
    setProjectSubTab,
    accreditation,
    pokjaFiles,
    allUnits,
    visibleDocuments,
    umands,
    trainings,
    currentUser,
    linkAccreditationDocument,
    updateUmandRecord,
    resolveVaultBinaryByKey,
    createTraining,
    updateTraining,
    toggleTrainingStatus,
    deleteTraining,
    addToast,
  } = useAppStore();

  // Portal UMAN Form, Search, Detail Modal & Unified PDF Preview State
  const [showUmandForm, setShowUmandForm] = useState(false);
  const [umanSearchQuery, setUmanSearchQuery] = useState('');
  const [selectedUmandId, setSelectedUmandId] = useState<string | null>(null);
  const [activePdfPreview, setActivePdfPreview] = useState<{
    title: string;
    fileName: string;
    dataUrl: string;
    subtitle?: string;
  } | null>(null);
  const [isMergingAllPdf, setIsMergingAllPdf] = useState(false);

  const [editingUmandId, setEditingUmandId] = useState<string | null>(null);
  const [editUmandDraft, setEditUmandDraft] = useState<{
    eventTitle: string;
    eventDate: string;
    location: string;
    participantCount: string;
  } | null>(null);

  // Training QR Search & Input UMAN (Unified Database) State
  const [trainingSearchQuery, setTrainingSearchQuery] = useState('');
  const [showTrainingUmandForm, setShowTrainingUmandForm] = useState(false);
  const [selectedTrainingForUmand, setSelectedTrainingForUmand] = useState<QrTraining | null>(null);

  // Training Form State (Admin QR — Create & Edit)
  const [showTrainingForm, setShowTrainingForm] = useState(false);
  const [editingTrainingId, setEditingTrainingId] = useState<string | null>(null);
  const [confirmDeleteTrnId, setConfirmDeleteTrnId] = useState<string | null>(null);
  const [trnTitle, setTrnTitle] = useState('');
  const [trnDate, setTrnDate] = useState(new Date().toISOString().slice(0, 10));
  const [trnTrainer, setTrnTrainer] = useState('dr. Hendra Wijaya, MARS (Dept. QR)');
  const [trnMaterial, setTrnMaterial] = useState('');
  const [trnMaterialDataUrl, setTrnMaterialDataUrl] = useState<string | undefined>(undefined);
  const [trnNotes, setTrnNotes] = useState('');
  const [trnParticipants, setTrnParticipants] = useState('30');
  const [trnStatus, setTrnStatus] = useState<'Terjadwal' | 'Selesai'>('Terjadwal');
  const [trnUnits, setTrnUnits] = useState<HospitalUnit[]>(['IGD', 'Keperawatan']);
  const [trnError, setTrnError] = useState('');

  const isAdmin = currentUser?.role === 'admin_qr';
  const isDirektur = currentUser?.role === 'direktur';
  const isKanit = canCreateRegulation(currentUser);

  const selectedUmand = useMemo(
    () => umands.find((u) => u.id === selectedUmandId) ?? null,
    [umands, selectedUmandId]
  );

  // Signature that changes whenever any UMAN PDF source is added, replaced, or removed
  const selectedUmandPdfSignature = useMemo(() => {
    if (!selectedUmand) return '';
    const evidenceSig = UMAND_EVIDENCE_CATEGORY_META.map((cat) => {
      const list = selectedUmand.evidenceFiles?.[cat.key] ?? [];
      return `${cat.key}:${list.map((a) => `${a.id}:${a.vaultKey ?? ''}:${a.fileName}`).join(',')}`;
    }).join('|');
    return `${selectedUmand.id}::${selectedUmand.inputMode ?? 'input'}::${selectedUmand.paketPdfVaultKey ?? ''}::${selectedUmand.notulenPdfVaultKey ?? ''}::${evidenceSig}`;
  }, [selectedUmand]);

  // Auto-load Paket PDF or auto-merge all individual UMAN PDFs into ONE unified preview whenever detail modal opens or source files change
  useEffect(() => {
    if (!selectedUmand) {
      setActivePdfPreview(null);
      setIsMergingAllPdf(false);
      return;
    }

    let cancelled = false;

    const buildUnifiedPreview = async () => {
      setIsMergingAllPdf(true);
      try {
        if (selectedUmand.inputMode === 'upload') {
          const key = selectedUmand.paketPdfVaultKey || selectedUmand.notulenPdfVaultKey;
          const name =
            selectedUmand.uploadedBundleFile || selectedUmand.notulenPdfFileName || 'Paket_UMAN.pdf';
          if (!key) {
            if (!cancelled) setActivePdfPreview(null);
            return;
          }
          const bin = await resolveVaultBinaryByKey(key);
          if (cancelled) return;
          if (!bin) {
            setActivePdfPreview(null);
            return;
          }
          setActivePdfPreview({
            title: 'PDF Paket UMAN Gabungan',
            fileName: name,
            dataUrl: bin.startsWith('data:') ? bin : `data:application/pdf;base64,${bin}`,
          });
          return;
        }

        const sources: MergeablePdfSource[] = [];
        for (const cat of UMAND_EVIDENCE_CATEGORY_META) {
          const directList = selectedUmand.evidenceFiles?.[cat.key];
          const items: UmandPdfAttachment[] =
            directList && directList.length > 0
              ? directList
              : cat.key === 'notulen' && selectedUmand.notulenPdfVaultKey
              ? [
                  {
                    id: 'legacy-notulen-pdf',
                    fileName: selectedUmand.notulenPdfFileName || 'Notulen_UMAN.pdf',
                    vaultKey: selectedUmand.notulenPdfVaultKey,
                    uploadedAt: selectedUmand.createdAt || '',
                  },
                ]
              : [];
          for (const item of items) {
            if (!item.vaultKey) continue;
            const bin = await resolveVaultBinaryByKey(item.vaultKey);
            if (bin) {
              sources.push({
                label: cat.shortLabel,
                fileName: item.fileName,
                dataUrl: bin.startsWith('data:') ? bin : `data:application/pdf;base64,${bin}`,
              });
            }
          }
        }

        if (cancelled) return;
        if (sources.length === 0) {
          setActivePdfPreview(null);
          return;
        }

        const merged = await mergeUmandEvidencePdfs(sources);
        if (cancelled) return;
        if (!merged.ok || !merged.dataUrl) {
          setActivePdfPreview(null);
          return;
        }

        const safeSlug = selectedUmand.eventTitle
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 48);
        setActivePdfPreview({
          title: 'PDF Gabungan Seluruh Bukti UMAN (Otomatis)',
          fileName: `UMAN_${safeSlug || selectedUmand.id}.pdf`,
          dataUrl: merged.dataUrl,
          subtitle: `${merged.mergedFileCount} berkas PDF digabung otomatis · ${merged.pageCount} halaman${
            merged.skippedFiles.length > 0
              ? ` (${merged.skippedFiles.length} file dilewati)`
              : ''
          }`,
        });
      } finally {
        if (!cancelled) setIsMergingAllPdf(false);
      }
    };

    void buildUnifiedPreview();

    return () => {
      cancelled = true;
    };
  }, [selectedUmandPdfSignature, resolveVaultBinaryByKey]);

  // Escape closes UMAN Detail Modal
  useEffect(() => {
    if (!selectedUmandId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedUmandId(null);
        setEditingUmandId(null);
        setEditUmandDraft(null);
        setActivePdfPreview(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedUmandId]);

  const filteredUmands = useMemo(() => {
    const q = umanSearchQuery.trim().toLowerCase();
    if (!q) return umands;
    return umands.filter((rec) => {
      const linkedDoc = rec.relatedDocId
        ? visibleDocuments.find((d) => d.id === rec.relatedDocId)
        : undefined;
      const haystack = [
        rec.eventTitle,
        rec.unit,
        rec.relatedDocNumber ?? linkedDoc?.docNumber ?? '',
        rec.relatedDocTitle ?? linkedDoc?.title ?? '',
        rec.submittedBy,
        rec.location,
        rec.linkedTrainingTitle ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [umands, umanSearchQuery, visibleDocuments]);

  // Revisi 9: Search filter for Training QR
  const filteredTrainings = useMemo(() => {
    const q = trainingSearchQuery.trim().toLowerCase();
    if (!q) return trainings;
    return trainings.filter((trn) => {
      const haystack = [
        trn.title,
        trn.targetUnits.join(' '),
        trn.trainer,
        trn.date,
        trn.status,
        trn.materialFile,
        trn.notes,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [trainings, trainingSearchQuery]);

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Gagal membaca file PDF.'));
      };
      reader.onerror = () => reject(reader.error ?? new Error('Gagal membaca file PDF.'));
      reader.readAsDataURL(file);
    });

  const normalizePdfDataUrl = (raw: string): string =>
    raw.startsWith('data:') ? raw : `data:application/pdf;base64,${raw}`;

  const startEditUmand = (rec: UmandRecord) => {
    setEditingUmandId(rec.id);
    setEditUmandDraft({
      eventTitle: rec.eventTitle,
      eventDate: rec.eventDate,
      location: rec.location,
      participantCount: String(rec.participantCount),
    });
  };

  const getCategoryAttachments = (
    rec: UmandRecord,
    category: UmandEvidenceCategory
  ): UmandPdfAttachment[] => {
    const direct = rec.evidenceFiles?.[category];
    if (direct && direct.length > 0) return direct;
    // Backward compatibility for legacy records that only stored notulenPdfVaultKey
    if (category === 'notulen' && rec.notulenPdfFileName) {
      return [
        {
          id: `legacy-notulen-${rec.id}`,
          fileName: rec.notulenPdfFileName,
          vaultKey: rec.notulenPdfVaultKey ?? '',
          uploadedAt: rec.updatedAt || rec.createdAt,
        },
      ];
    }
    return [];
  };

  const getLegacyFilenameForCategory = (
    rec: UmandRecord,
    category: UmandEvidenceCategory
  ): string | undefined => {
    if (category === 'undangan') return rec.undanganFile || undefined;
    if (category === 'materi') return rec.materiFile || undefined;
    if (category === 'daftar_hadir') return rec.absensiFile || undefined;
    if (category === 'notulen') return rec.notulenPdfFileName || undefined;
    if (category === 'dokumentasi') return rec.dokumentasiFile || undefined;
    return undefined;
  };

  const handlePreviewVaultPdf = async (
    title: string,
    fileName: string,
    vaultKey?: string
  ) => {
    if (!vaultKey) {
      addToast({
        type: 'warning',
        title: 'File PDF Belum Tersedia di Vault',
        description: `Silakan unggah ulang file PDF (${fileName}) agar dapat dipratinjau dan diunduh.`,
      });
      return;
    }
    const bin = await resolveVaultBinaryByKey(vaultKey);
    if (!bin) {
      addToast({
        type: 'warning',
        title: 'File PDF Tidak Ditemukan Lokal',
        description: `Unggah ulang file PDF (${fileName}) untuk menyimpannya di File Vault perangkat ini.`,
      });
      return;
    }
    setActivePdfPreview({
      title,
      fileName,
      dataUrl: normalizePdfDataUrl(bin),
    });
  };

  const handleDownloadVaultPdf = async (fileName: string, vaultKey?: string) => {
    if (!vaultKey) {
      addToast({
        type: 'warning',
        title: 'File PDF Belum Tersimpan',
        description: `Unggah file PDF untuk ${fileName} terlebih dahulu.`,
      });
      return;
    }
    const bin = await resolveVaultBinaryByKey(vaultKey);
    if (!bin) {
      addToast({
        type: 'warning',
        title: 'File PDF Tidak Ditemukan',
        description: 'Silakan unggah ulang file PDF untuk menyimpannya kembali di File Vault.',
      });
      return;
    }
    triggerFileDownloadFromDataUrl(normalizePdfDataUrl(bin), fileName);
    addToast({
      type: 'success',
      title: 'File PDF Diunduh',
      description: `${fileName} berhasil diunduh.`,
    });
  };

  // Revisi 10: "Lihat Seluruh Bukti UMAN" — merges all uploaded individual PDFs via pdf-lib or opens Paket PDF
  const handlePreviewAllUmandEvidence = async (rec: UmandRecord) => {
    if (rec.inputMode === 'upload') {
      const key = rec.paketPdfVaultKey || rec.notulenPdfVaultKey;
      const name = rec.uploadedBundleFile || rec.notulenPdfFileName || 'Paket_UMAN.pdf';
      await handlePreviewVaultPdf('Seluruh Bukti UMAN — Paket PDF', name, key);
      return;
    }

    setIsMergingAllPdf(true);
    try {
      const sources: MergeablePdfSource[] = [];
      for (const cat of UMAND_EVIDENCE_CATEGORY_META) {
        const items = getCategoryAttachments(rec, cat.key);
        for (const item of items) {
          if (!item.vaultKey) continue;
          const bin = await resolveVaultBinaryByKey(item.vaultKey);
          if (bin) {
            sources.push({
              label: cat.shortLabel,
              fileName: item.fileName,
              dataUrl: normalizePdfDataUrl(bin),
            });
          }
        }
      }

      if (sources.length === 0) {
        addToast({
          type: 'warning',
          title: 'Belum Ada File PDF Bukti UMAN',
          description:
            'Unggah file PDF bukti UMAN pada kategori yang tersedia agar dapat digabungkan dan dipratinjau.',
        });
        return;
      }

      const merged = await mergeUmandEvidencePdfs(sources);
      if (!merged.ok || !merged.dataUrl) {
        addToast({
          type: 'warning',
          title: 'Gagal Menggabungkan Preview PDF',
          description: merged.error ?? 'Pastikan seluruh berkas yang diunggah berupa PDF yang valid.',
        });
        return;
      }

      const safeSlug = rec.eventTitle
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
      setActivePdfPreview({
        title: 'Seluruh Bukti UMAN (Gabungan PDF)',
        fileName: `Seluruh_Bukti_UMAN_${safeSlug || rec.id}.pdf`,
        dataUrl: merged.dataUrl,
        subtitle: `${merged.mergedFileCount} berkas PDF digabung · ${merged.pageCount} halaman${
          merged.skippedFiles.length > 0
            ? ` (${merged.skippedFiles.length} file dilewati)`
            : ''
        }`,
      });
    } finally {
      setIsMergingAllPdf(false);
    }
  };

  const buildUpdatedEvidencePayload = (
    rec: UmandRecord,
    category: UmandEvidenceCategory,
    nextCategoryItems: Array<{
      id: string;
      fileName: string;
      vaultKey?: string;
      dataUrl?: string;
      sizeBytes?: number;
    }>
  ): UmandEvidenceUploadMap => {
    const map: UmandEvidenceUploadMap = {};
    for (const meta of UMAND_EVIDENCE_CATEGORY_META) {
      if (meta.key === category) {
        map[meta.key] = nextCategoryItems;
      } else {
        const existing = getCategoryAttachments(rec, meta.key);
        map[meta.key] = existing.map((a) => ({
          id: a.id,
          fileName: a.fileName,
          vaultKey: a.vaultKey,
          sizeBytes: a.sizeBytes,
        }));
      }
    }
    return map;
  };

  const handleAddCategoryPdfsInDetail = async (
    rec: UmandRecord,
    category: UmandEvidenceCategory,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const invalid = files.filter((f) => !isPdfFileName(f.name));
    if (invalid.length > 0) {
      addToast({
        type: 'warning',
        title: 'Format Tidak Valid',
        description: 'Semua berkas bukti UMAN wajib berformat PDF (.pdf).',
      });
      return;
    }

    try {
      const loaded = await Promise.all(
        files.map(async (file, idx) => ({
          id: `${category}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          fileName: file.name,
          dataUrl: await readFileAsDataUrl(file),
          sizeBytes: file.size,
        }))
      );
      const existing = getCategoryAttachments(rec, category).map((a) => ({
        id: a.id,
        fileName: a.fileName,
        vaultKey: a.vaultKey,
        sizeBytes: a.sizeBytes,
      }));
      const nextList = [...existing, ...loaded];
      const payload = buildUpdatedEvidencePayload(rec, category, nextList);
      updateUmandRecord(rec.id, {
        evidencePayloads: payload,
        ...(category === 'notulen' && loaded[0]
          ? {
              notulenPdfFileName: loaded[0].fileName,
              notulenPdfDataUrl: loaded[0].dataUrl,
              removeNotulenPdf: false,
            }
          : {}),
      });
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Membaca File PDF',
        description: 'Silakan coba unggah ulang berkas PDF.',
      });
    }
  };

  const handleReplaceCategoryPdfInDetail = async (
    rec: UmandRecord,
    category: UmandEvidenceCategory,
    targetId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isPdfFileName(file.name)) {
      addToast({
        type: 'warning',
        title: 'Format Tidak Valid',
        description: 'Berkas bukti UMAN wajib berformat PDF (.pdf).',
      });
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const existing = getCategoryAttachments(rec, category);
      const nextList = existing.map((a) =>
        a.id === targetId
          ? {
              id: `${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              fileName: file.name,
              dataUrl,
              sizeBytes: file.size,
            }
          : {
              id: a.id,
              fileName: a.fileName,
              vaultKey: a.vaultKey,
              sizeBytes: a.sizeBytes,
            }
      );
      const payload = buildUpdatedEvidencePayload(rec, category, nextList);
      updateUmandRecord(rec.id, {
        evidencePayloads: payload,
        ...(category === 'notulen'
          ? {
              notulenPdfFileName: file.name,
              notulenPdfDataUrl: dataUrl,
              removeNotulenPdf: false,
            }
          : {}),
      });
      setActivePdfPreview(null);
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Mengganti File PDF',
        description: 'Silakan coba unggah ulang berkas PDF.',
      });
    }
  };

  const handleDeleteCategoryPdfInDetail = (
    rec: UmandRecord,
    category: UmandEvidenceCategory,
    targetId: string
  ) => {
    const existing = getCategoryAttachments(rec, category);
    const nextList = existing
      .filter((a) => a.id !== targetId)
      .map((a) => ({
        id: a.id,
        fileName: a.fileName,
        vaultKey: a.vaultKey,
        sizeBytes: a.sizeBytes,
      }));
    const payload = buildUpdatedEvidencePayload(rec, category, nextList);
    updateUmandRecord(rec.id, {
      evidencePayloads: payload,
      ...(category === 'notulen' && nextList.length === 0 ? { removeNotulenPdf: true } : {}),
    });
    setActivePdfPreview(null);
  };

  const handleReplacePaketPdfInDetail = async (
    rec: UmandRecord,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isPdfFileName(file.name)) {
      addToast({
        type: 'warning',
        title: 'Format Tidak Valid',
        description: 'Paket UMAN wajib berformat PDF (.pdf).',
      });
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      updateUmandRecord(rec.id, {
        inputMode: 'upload',
        uploadedBundleFile: file.name,
        undanganFile: file.name,
        materiFile: file.name,
        absensiFile: file.name,
        paketPdfDataUrl: dataUrl,
        removePaketPdf: false,
      });
      setActivePdfPreview({
        title: 'Paket UMAN Gabungan (PDF)',
        fileName: file.name,
        dataUrl,
      });
    } catch {
      addToast({
        type: 'warning',
        title: 'Gagal Membaca Paket UMAN',
        description: 'Silakan coba unggah ulang file PDF Paket UMAN.',
      });
    }
  };

  const accreditationStats = useMemo(() => {
    let lengkapAktif = 0;
    let perluPerhatian = 0;
    let belumTersedia = 0;

    const rows = accreditation.map((item) => {
      const doc = item.linkedDocId
        ? visibleDocuments.find((d) => d.id === item.linkedDocId)
        : undefined;
      const health = doc ? analyzeDocumentHealth(doc) : null;
      if (!doc) {
        belumTersedia++;
      } else if (health?.status === 'berlaku') {
        lengkapAktif++;
      } else {
        perluPerhatian++;
      }
      return { item, doc, health };
    });

    const readinessPct =
      accreditation.length > 0
        ? Math.round(((lengkapAktif + perluPerhatian * 0.5) / accreditation.length) * 100)
        : 0;

    return { rows, lengkapAktif, perluPerhatian, belumTersedia, readinessPct };
  }, [accreditation, visibleDocuments]);

  const resetTrainingForm = () => {
    setEditingTrainingId(null);
    setTrnTitle('');
    setTrnDate(new Date().toISOString().slice(0, 10));
    setTrnTrainer('dr. Hendra Wijaya, MARS (Dept. QR)');
    setTrnMaterial('');
    setTrnMaterialDataUrl(undefined);
    setTrnNotes('');
    setTrnParticipants('30');
    setTrnStatus('Terjadwal');
    setTrnUnits(['IGD', 'Keperawatan']);
    setTrnError('');
  };

  const startEditTraining = (trn: QrTraining) => {
    setEditingTrainingId(trn.id);
    setTrnTitle(trn.title);
    setTrnDate(trn.date);
    setTrnTrainer(trn.trainer);
    setTrnMaterial(trn.materialFile);
    setTrnMaterialDataUrl(trn.materialFileDataUrl);
    setTrnNotes(trn.notes);
    setTrnParticipants(String(trn.participants));
    setTrnStatus(trn.status);
    setTrnUnits(trn.targetUnits);
    setTrnError('');
    setShowTrainingForm(true);
    setShowTrainingUmandForm(false);
  };

  const handleTrainingMaterialFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2_500_000) {
      setTrnError('Ukuran berkas materi maksimal 2,5 MB untuk penyimpanan lokal.');
      return;
    }
    setTrnError('');
    setTrnMaterial(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTrnMaterialDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadTrainingMaterial = (trn: QrTraining) => {
    if (trn.materialFileDataUrl) {
      triggerFileDownloadFromDataUrl(trn.materialFileDataUrl, trn.materialFile);
      addToast({
        type: 'success',
        title: 'Materi Training Diunduh',
        description: `${trn.materialFile} berhasil diunduh ke perangkat Anda.`,
      });
      return;
    }

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    pdf.setFillColor(0, 101, 164);
    pdf.rect(0, 0, 210, 30, 'F');
    pdf.setFillColor(0, 166, 62);
    pdf.rect(0, 30, 210, 2, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text('MATERI & SILABUS TRAINING DEPARTEMEN QUALITY & RISK', 14, 14);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text('Mayapada Hospital Kuningan (MHKN) · Experience Better Care', 14, 22);

    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    const titleLines = pdf.splitTextToSize(trn.title, 182);
    pdf.text(titleLines, 14, 44);

    let y = 44 + titleLines.length * 6 + 6;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.text(`Tanggal Pelaksanaan : ${trn.date}`, 14, y);
    y += 6;
    pdf.text(`Narasumber / Trainer: ${trn.trainer}`, 14, y);
    y += 6;
    pdf.text(`Unit Sasaran        : ${trn.targetUnits.join(', ')}`, 14, y);
    y += 6;
    pdf.text(`Target Peserta      : ${trn.participants} peserta`, 14, y);
    y += 6;
    pdf.text(`Status Pelaksanaan  : ${trn.status}`, 14, y);
    y += 10;

    pdf.setFont('helvetica', 'bold');
    pdf.text('Ringkasan Materi & Catatan Pembelajaran:', 14, y);
    y += 6;
    pdf.setFont('helvetica', 'normal');
    const noteLines = pdf.splitTextToSize(trn.notes || '-', 182);
    pdf.text(noteLines, 14, y);

    const outName = trn.materialFile.toLowerCase().endsWith('.pdf')
      ? trn.materialFile
      : `${trn.materialFile.replace(/\.[^.]+$/, '')}.pdf`;
    pdf.save(outName);
    addToast({
      type: 'success',
      title: 'Materi Training Diunduh',
      description: `${outName} berhasil diunduh.`,
    });
  };

  const handleTrainingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTrnError('');
    if (!trnTitle.trim() || !trnMaterial.trim()) {
      setTrnError('Judul pelatihan dan berkas materi wajib diisi.');
      return;
    }
    const payload: Omit<QrTraining, 'id'> = {
      title: trnTitle.trim(),
      date: trnDate,
      trainer: trnTrainer.trim() || 'Tim Departemen QR',
      targetUnits: trnUnits.length > 0 ? trnUnits : ['QR'],
      materialFile: trnMaterial.trim(),
      materialFileDataUrl: trnMaterialDataUrl,
      status: trnStatus,
      participants: Math.max(1, Number.parseInt(trnParticipants, 10) || 20),
      notes: trnNotes.trim() || 'Pelatihan berkala peningkatan mutu & manajemen risiko.',
    };

    if (editingTrainingId) {
      updateTraining(editingTrainingId, payload);
    } else {
      createTraining(payload);
    }
    resetTrainingForm();
    setShowTrainingForm(false);
  };

  const tabs: Array<{
    id: ProjectSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'akreditasi', label: 'Akreditasi', icon: Award },
    { id: 'umand', label: 'Portal UMAN', icon: ClipboardCheck },
    { id: 'training', label: 'Training dari QR', icon: BookOpen },
  ];

  const renderUmandDetailModal = () => {
    if (!selectedUmand || typeof window === 'undefined') return null;

    const linkedDoc = selectedUmand.relatedDocId
      ? visibleDocuments.find((d) => d.id === selectedUmand.relatedDocId)
      : undefined;
    const hasDokumentasi = Boolean(
      (selectedUmand.evidenceFiles?.dokumentasi?.length ?? 0) > 0 ||
        (selectedUmand.dokumentasiFile && selectedUmand.dokumentasiFile.trim())
    );
    const canEditRec =
      !selectedUmand.cancelledAt &&
      (isAdmin || canInputForUnit(currentUser, selectedUmand.unit));
    const isEditingThis = editingUmandId === selectedUmand.id && editUmandDraft !== null;
    const sourceBadge = getSourceBadge(selectedUmand);
    const docNumberBadge = selectedUmand.relatedDocNumber || linkedDoc?.docNumber;
    const isPaketMode = selectedUmand.inputMode === 'upload';

    return createPortal(
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="uman-detail-title"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.16 }}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            setSelectedUmandId(null);
            setEditingUmandId(null);
            setEditUmandDraft(null);
            setActivePdfPreview(null);
          }
        }}
        className="fixed inset-0 z-[60] bg-[#003254]/30 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
          className="ios-sheet rounded-[28px] w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-5 sm:px-6 py-4 border-b border-white/80 bg-white/60 flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-[#0065A4]">Unit {selectedUmand.unit}</span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-slate-600">{formatWibDateOnly(selectedUmand.eventDate)}</span>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${sourceBadge.className}`}
                >
                  {sourceBadge.label}
                </span>
                {selectedUmand.cancelledAt ? (
                  <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                    Dibatalkan
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>
                      {isPaketMode
                        ? 'Paket UMAN (PDF)'
                        : hasDokumentasi
                        ? 'UMAN + Dokumentasi'
                        : 'Tercatat'}
                    </span>
                  </span>
                )}
              </div>
              <h2
                id="uman-detail-title"
                className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug break-words"
              >
                {selectedUmand.eventTitle}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedUmandId(null);
                setEditingUmandId(null);
                setEditUmandDraft(null);
                setActivePdfPreview(null);
              }}
              aria-label="Tutup detail UMAN"
              className="rounded-full p-2 text-slate-500 bg-white/80 border border-white/90 hover:bg-white hover:text-[#0065A4] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
            {/* Action strip (Auto-Merged Unified PDF + Ubah Metadata) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isMergingAllPdf}
                  onClick={() => void handlePreviewAllUmandEvidence(selectedUmand)}
                  className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60 transition-all"
                >
                  {isMergingAllPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Layers className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isMergingAllPdf
                      ? 'Menggabungkan PDF UMAN...'
                      : 'Muat Ulang PDF Gabungan UMAN'}
                  </span>
                </button>
                {activePdfPreview && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownloadFromDataUrl(
                        activePdfPreview.dataUrl,
                        activePdfPreview.fileName
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-[#F0F6FC] px-4 py-2 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF Gabungan</span>
                  </button>
                )}
              </div>

              {canEditRec && !isEditingThis && (
                <button
                  type="button"
                  onClick={() => startEditUmand(selectedUmand)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Ubah Info Kegiatan</span>
                </button>
              )}
            </div>

            {/* Unified Auto-Merged PDF Preview Pane (Paket PDF or Auto-Merged Individual PDFs) */}
            {isMergingAllPdf && !activePdfPreview ? (
              <div className="rounded-2xl border border-[#0065A4]/20 bg-[#F0F6FC]/60 p-8 flex flex-col items-center justify-center gap-2 text-xs text-[#004E82]">
                <Loader2 className="w-5 h-5 animate-spin text-[#0065A4]" />
                <span className="font-semibold">
                  Menggabungkan seluruh file PDF bukti UMAN menjadi 1 dokumen pratinjau...
                </span>
              </div>
            ) : activePdfPreview ? (
              <div className="rounded-2xl border border-[#0065A4]/30 bg-white overflow-hidden shadow-sm">
                <div className="px-4 py-2.5 bg-[#F0F6FC] border-b border-[#0065A4]/20 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#0065A4]">
                      {activePdfPreview.title}
                    </p>
                    <p className="text-xs font-mono font-semibold text-slate-900 truncate">
                      {activePdfPreview.fileName}
                      {activePdfPreview.subtitle ? ` · ${activePdfPreview.subtitle}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        triggerFileDownloadFromDataUrl(
                          activePdfPreview.dataUrl,
                          activePdfPreview.fileName
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#004E82]"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download PDF Gabungan</span>
                    </button>
                  </div>
                </div>
                <iframe
                  src={activePdfPreview.dataUrl}
                  title={`Pratinjau ${activePdfPreview.fileName}`}
                  className="w-full h-[460px] border-0 bg-slate-100"
                />
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-5 text-center text-xs text-slate-500">
                Belum ada file PDF bukti UMAN yang tersimpan di perangkat ini. Unggah file PDF pada
                kategori di bawah untuk menampilkan pratinjau PDF gabungan secara otomatis.
              </div>
            )}

            {/* Key Info Grid */}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs rounded-2xl border border-slate-200/80 bg-white/80 p-4">
              <div>
                <dt className="text-slate-500">PIC / Penginput</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">{selectedUmand.submittedBy}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Lokasi &amp; Peserta</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {selectedUmand.location} · {selectedUmand.participantCount} peserta
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Dokumen Terkait</dt>
                <dd className="mt-0.5 text-slate-900">
                  {docNumberBadge ? (
                    <span className="font-mono font-bold text-[#0065A4]">
                      {docNumberBadge}
                      {selectedUmand.relatedDocTitle || linkedDoc?.title
                        ? ` — ${selectedUmand.relatedDocTitle || linkedDoc?.title}`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-slate-500">Kegiatan Umum / Non-Dokumen</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Mode Input &amp; Waktu Catat</dt>
                <dd className="mt-0.5 font-mono text-slate-800">
                  {isPaketMode ? 'Upload Paket UMAN (PDF)' : 'Upload per Kategori (PDF)'} ·{' '}
                  {formatWibDateTime(selectedUmand.createdAt)}
                </dd>
              </div>
              {selectedUmand.linkedTrainingTitle && (
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Sesi Training QR Terkait</dt>
                  <dd className="mt-0.5 font-semibold text-indigo-800">
                    {selectedUmand.linkedTrainingTitle}
                  </dd>
                </div>
              )}
            </dl>

            {/* Revisi 10: Evidence Files Viewer — Paket UMAN Mode vs 5-Category Individual Mode */}
            {isPaketMode ? (
              <div className="rounded-2xl border border-[#00A63E]/30 bg-emerald-50/45 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#007E2E] flex items-center gap-1.5">
                      <FileText className="w-4 h-4 shrink-0" />
                      <span>Berkas Paket UMAN Gabungan (PDF)</span>
                    </p>
                    <p className="mt-0.5 text-xs font-mono text-slate-900 break-all">
                      {selectedUmand.uploadedBundleFile ||
                        selectedUmand.undanganFile ||
                        'Belum ada berkas Paket UMAN yang diunggah.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void handlePreviewVaultPdf(
                          'Paket UMAN Gabungan (PDF)',
                          selectedUmand.uploadedBundleFile || 'Paket_UMAN.pdf',
                          selectedUmand.paketPdfVaultKey || selectedUmand.notulenPdfVaultKey
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/30 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleDownloadVaultPdf(
                          selectedUmand.uploadedBundleFile || 'Paket_UMAN.pdf',
                          selectedUmand.paketPdfVaultKey || selectedUmand.notulenPdfVaultKey
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#004E82]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                    {canEditRec && (
                      <label className="inline-flex items-center gap-1 rounded-full border border-[#00A63E]/35 bg-white px-3 py-1.5 text-[11px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white cursor-pointer transition-colors">
                        <FileUp className="w-3.5 h-3.5" />
                        <span>Ganti File (PDF)</span>
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          onChange={(e) => void handleReplacePaketPdfInDetail(selectedUmand, e)}
                          className="sr-only"
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900">
                    Sumber Berkas Bukti UMAN per Kategori (Otomatis Digabung ke Preview PDF di Atas)
                  </p>
                  <span className="text-[11px] text-slate-500">
                    Menambah, mengganti, atau menghapus berkas akan langsung memperbarui PDF gabungan.
                  </span>
                </div>

                <div className="space-y-2.5">
                  {UMAND_EVIDENCE_CATEGORY_META.map((cat) => {
                    const attachments = getCategoryAttachments(selectedUmand, cat.key);
                    const legacyName = getLegacyFilenameForCategory(selectedUmand, cat.key);

                    return (
                      <div
                        key={cat.key}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
                            <span className="text-xs font-bold text-slate-900">{cat.label}</span>
                            {attachments.length > 0 && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                {attachments.length} file
                              </span>
                            )}
                          </div>
                          {canEditRec && (
                            <label className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white cursor-pointer transition-colors">
                              <FileUp className="w-3 h-3" />
                              <span>{attachments.length > 0 ? 'Tambah PDF' : 'Unggah PDF'}</span>
                              <input
                                type="file"
                                accept=".pdf,application/pdf"
                                multiple
                                onChange={(e) =>
                                  void handleAddCategoryPdfsInDetail(selectedUmand, cat.key, e)
                                }
                                className="sr-only"
                              />
                            </label>
                          )}
                        </div>

                        {attachments.length > 0 ? (
                          <ul className="space-y-1.5">
                            {attachments.map((att) => (
                              <li
                                key={att.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              >
                                <span className="font-mono text-[11px] font-semibold text-slate-800 break-all">
                                  {att.fileName}
                                </span>
                                <div className="flex flex-wrap items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDownloadVaultPdf(att.fileName, att.vaultKey)
                                    }
                                    className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-[#004E82]"
                                  >
                                    <Download className="w-3 h-3" />
                                    <span>Unduh</span>
                                  </button>
                                  {canEditRec && (
                                    <>
                                      <label className="inline-flex items-center gap-1 rounded-full border border-[#00A63E]/30 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#007E2E] hover:bg-[#00A63E] hover:text-white cursor-pointer transition-colors">
                                        <FileUp className="w-3 h-3" />
                                        <span>Ganti</span>
                                        <input
                                          type="file"
                                          accept=".pdf,application/pdf"
                                          onChange={(e) =>
                                            void handleReplaceCategoryPdfInDetail(
                                              selectedUmand,
                                              cat.key,
                                              att.id,
                                              e
                                            )
                                          }
                                          className="sr-only"
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleDeleteCategoryPdfInDetail(
                                            selectedUmand,
                                            cat.key,
                                            att.id
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                        title="Hapus file PDF"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>
                        ) : legacyName ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 px-2.5 py-1.5 text-[11px]">
                            <span className="font-mono text-slate-700 break-all">
                              {legacyName}{' '}
                              <span className="font-sans text-amber-800">
                                (arsip nama berkas lama — unggah PDF untuk mengaktifkan preview)
                              </span>
                            </span>
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400 italic">
                            {cat.required
                              ? 'Belum ada berkas PDF diunggah.'
                              : 'Tidak dilampirkan (opsional).'}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {selectedUmand.cancelledAt && selectedUmand.cancelReason && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                <strong>Alasan Pembatalan ({selectedUmand.cancelledAt}):</strong>{' '}
                {selectedUmand.cancelReason}
              </p>
            )}

            {/* Inline Metadata Edit Form inside Detail Modal */}
            {isEditingThis && editUmandDraft && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = updateUmandRecord(selectedUmand.id, {
                    eventTitle: editUmandDraft.eventTitle.trim() || selectedUmand.eventTitle,
                    eventDate: editUmandDraft.eventDate || selectedUmand.eventDate,
                    location: editUmandDraft.location.trim() || selectedUmand.location,
                    participantCount: Math.max(
                      1,
                      Number.parseInt(editUmandDraft.participantCount, 10) ||
                        selectedUmand.participantCount
                    ),
                  });
                  if (res.ok) {
                    setEditingUmandId(null);
                    setEditUmandDraft(null);
                  }
                }}
                className="rounded-2xl border border-[#0065A4]/25 bg-white p-4 space-y-3 text-xs"
              >
                <p className="font-bold text-[#004E82]">Edit Informasi Kegiatan UMAN</p>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Judul UMAN
                  </label>
                  <input
                    type="text"
                    value={editUmandDraft.eventTitle}
                    onChange={(e) =>
                      setEditUmandDraft({ ...editUmandDraft, eventTitle: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-1.5 font-semibold"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Tanggal
                    </label>
                    <input
                      type="date"
                      value={editUmandDraft.eventDate}
                      onChange={(e) =>
                        setEditUmandDraft({ ...editUmandDraft, eventDate: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">Lokasi</label>
                    <input
                      type="text"
                      value={editUmandDraft.location}
                      onChange={(e) =>
                        setEditUmandDraft({ ...editUmandDraft, location: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Peserta
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editUmandDraft.participantCount}
                      onChange={(e) =>
                        setEditUmandDraft({ ...editUmandDraft, participantCount: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUmandId(null);
                      setEditUmandDraft(null);
                    }}
                    className="rounded-full border border-slate-200 px-3.5 py-1.5 font-semibold text-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="rounded-full bg-[#0065A4] px-4 py-1.5 font-semibold text-white hover:bg-[#004E82]"
                  >
                    Simpan Perubahan
                  </button>
                </div>
              </form>
            )}
          </div>
        </motion.div>
      </motion.div>,
      window.document.body
    );
  };

  return (
    <div data-sikendi-corporate="true" className="space-y-6 min-w-0 max-w-full">
      <PageHeroBanner
        eyebrow="Project Kendali Dokumen, Akreditasi 15 Pokja &amp; Portal UMAN"
        title="Project"
        subtitle="Pengelolaan folder 15 Pokja Akreditasi resmi MHKN, pelaporan kegiatan di Portal UMAN (Undangan, Materi, Absensi, Notulen PDF), serta jadwal pelatihan Departemen QR."
        pills={[
          { label: 'Pokja Akreditasi', value: `${OFFICIAL_POKJA_LIST.length} Pokja (${pokjaFiles.length} file)` },
          { label: 'Portal UMAN', value: `${umands.length} kegiatan` },
          { label: 'Training QR', value: `${trainings.length} sesi` },
        ]}
      />

      {/* Apple iOS Segmented Control Sub-Tabs */}
      <HorizontalScrollContainer
        controlsVariant="inline"
        ariaLabel="Sub-menu Project"
        scrollerClassName="no-scrollbar"
        contentClassName="ios-segmented inline-flex items-center gap-1 p-1.5"
      >
        <div role="tablist" aria-label="Sub-menu Project" className="inline-flex items-center gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = projectSubTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setProjectSubTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-[#0065A4] shadow-[0_4px_14px_rgba(0,101,164,0.16)]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/55'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#0065A4]' : 'text-slate-400'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </HorizontalScrollContainer>

      {/* TAB 1: AKREDITASI — 15 OFFICIAL POKJA FOLDERS */}
      {projectSubTab === 'akreditasi' && (
        <motion.div
          key="proj-akreditasi"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="space-y-5 min-w-0 max-w-full"
        >
          <AkreditasiPokjaSection />
        </motion.div>
      )}

      {/* TAB 2: PORTAL UMAN (Revisi 5: Compact Row Table + Search + Detail Modal) */}
      {projectSubTab === 'umand' && (
        <motion.div
          key="proj-umand"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="space-y-4 min-w-0 max-w-full"
        >
          <div className="glass-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900">
                Portal UMAN — Daftar Kegiatan &amp; Sosialisasi ({umands.length})
              </h2>
              <p className="text-xs text-slate-500">
                Satu database terpadu untuk Portal UMAN, Training QR, dan Rilis Dokumen. Klik{' '}
                <strong>Lihat Detail</strong> pada tiap baris untuk melihat berkas dan Formulir
                Notulen (PDF).
              </p>
            </div>
            {!isDirektur && (
              <button
                type="button"
                onClick={() => setShowUmandForm((v) => !v)}
                className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:opacity-95 shadow-[0_6px_18px_rgba(0,101,164,0.28)] transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{showUmandForm ? 'Tutup Form UMAN' : 'Input Portal UMAN'}</span>
              </button>
            )}
          </div>

          {!isDirektur && showUmandForm && (
            <UmandFormPanel sourceModule="portal_uman" onSaved={() => setShowUmandForm(false)} />
          )}

          {/* Top Search Bar (Revisi 5) */}
          <div className="glass-panel p-3.5 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#0065A4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={umanSearchQuery}
                onChange={(e) => setUmanSearchQuery(e.target.value)}
                placeholder="Cari UMAN berdasarkan judul, unit, nomor dokumen, atau PIC..."
                aria-label="Cari UMAN berdasarkan judul, unit, nomor dokumen, atau PIC"
                className="w-full rounded-full border border-slate-200 bg-white/90 pl-10 pr-4 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:outline-none focus:ring-2 focus:ring-[#0065A4]/15"
              />
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {filteredUmands.length} / {umands.length} data
              </span>
              {umanSearchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => setUmanSearchQuery('')}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Portal UMAN Compact Single-Row Table */}
          <div className="glass-panel overflow-hidden max-w-full">
            <HorizontalScrollContainer
              ariaLabel="Tabel Portal UMAN"
              hintLabel="Geser tabel Portal UMAN"
            >
              <table className="w-full min-w-[760px] text-left border-collapse">
                <thead className="bg-white/65 border-b border-slate-200/75 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-3.5 font-bold w-12">No.</th>
                    <th className="py-3 px-3.5 font-bold min-w-[230px]">Judul UMAN</th>
                    <th className="py-3 px-3 font-bold whitespace-nowrap">Unit</th>
                    <th className="py-3 px-3 font-bold whitespace-nowrap">Tanggal</th>
                    <th className="py-3 px-3 font-bold whitespace-nowrap">PIC</th>
                    <th className="py-3 px-3 font-bold min-w-[160px]">Dokumen Terkait</th>
                    <th className="py-3 px-3 font-bold whitespace-nowrap">Status</th>
                    <th className="py-3 px-3.5 font-bold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredUmands.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm font-medium text-slate-500">
                        Data UMAN tidak ditemukan.
                      </td>
                    </tr>
                  ) : (
                    filteredUmands.map((rec, index) => {
                      const linkedDoc = rec.relatedDocId
                        ? visibleDocuments.find((d) => d.id === rec.relatedDocId)
                        : undefined;
                      const docNumberBadge = rec.relatedDocNumber || linkedDoc?.docNumber;
                      const sourceBadge = getSourceBadge(rec);
                      const hasUploadedEvidence = Boolean(
                        rec.paketPdfVaultKey ||
                          rec.notulenPdfFileName ||
                          (rec.evidenceFiles &&
                            Object.values(rec.evidenceFiles).some((arr) => (arr?.length ?? 0) > 0))
                      );

                      return (
                        <tr
                          key={rec.id}
                          className={`hover:bg-[#0065A4]/[0.03] transition-colors ${
                            rec.cancelledAt ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="py-3 px-3.5 font-mono text-slate-500 tabular-nums align-middle">
                            {index + 1}
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <p className="font-bold text-slate-900 leading-snug line-clamp-2">
                              {rec.eventTitle}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${sourceBadge.className}`}
                              >
                                {sourceBadge.label}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {rec.participantCount} peserta
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-[#004E82] whitespace-nowrap align-middle">
                            {rec.unit}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-700 whitespace-nowrap tabular-nums align-middle">
                            {formatWibDateOnly(rec.eventDate)}
                          </td>
                          <td className="py-3 px-3 text-slate-700 max-w-[160px] truncate align-middle">
                            {rec.submittedBy}
                          </td>
                          <td className="py-3 px-3 align-middle">
                            {docNumberBadge ? (
                              <span className="font-mono text-[11px] font-semibold text-[#0065A4] block truncate max-w-[180px]">
                                {docNumberBadge}
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap align-middle">
                            {rec.cancelledAt ? (
                              <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                                Dibatalkan
                              </span>
                            ) : hasUploadedEvidence ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>
                                  {rec.inputMode === 'upload' ? 'Paket PDF' : 'Lengkap (PDF)'}
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#004E82]">
                                Tercatat
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-right whitespace-nowrap align-middle">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUmandId(rec.id);
                                setEditingUmandId(null);
                                setEditUmandDraft(null);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Lihat Detail</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </HorizontalScrollContainer>
          </div>
        </motion.div>
      )}

      {/* TAB 3: TRAINING DARI QR (Revisi 8: Integrated Input UMAN -> Same Unified Database) */}
      {projectSubTab === 'training' && (
        <motion.div
          key="proj-training"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="space-y-5 min-w-0 max-w-full"
        >
          <div className="glass-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900">
                Jadwal &amp; Materi Training Departemen QR ({trainings.length})
              </h2>
              <p className="text-xs text-slate-500">
                Pelatihan pengendalian dokumen, manajemen risiko klinis, RCA/FMEA, dan kesiapan
                akreditasi. Input UMAN dari Training QR otomatis tersimpan di Portal UMAN.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isDirektur && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTrainingForUmand(null);
                    setShowTrainingUmandForm((v) => !v);
                    setShowTrainingForm(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/30 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-all whitespace-nowrap"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span>{showTrainingUmandForm ? 'Tutup Form UMAN' : 'Input UMAN'}</span>
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowTrainingUmandForm(false);
                    if (showTrainingForm) {
                      resetTrainingForm();
                      setShowTrainingForm(false);
                    } else {
                      resetTrainingForm();
                      setShowTrainingForm(true);
                    }
                  }}
                  className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:opacity-95 shadow-[0_6px_18px_rgba(0,101,164,0.28)] transition-all whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>{showTrainingForm ? 'Tutup Form' : 'Tambah Jadwal Training'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Shared Unified Input UMAN Form directly inside Training QR */}
          {!isDirektur && showTrainingUmandForm && (
            <UmandFormPanel
              initialTraining={selectedTrainingForUmand}
              sourceModule="training_qr"
              onSaved={() => {
                setShowTrainingUmandForm(false);
                setSelectedTrainingForUmand(null);
              }}
            />
          )}

          {isAdmin && showTrainingForm && (
            <form onSubmit={handleTrainingSubmit} className="glass-panel p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingTrainingId
                    ? 'Edit Jadwal & Materi Pelatihan QR'
                    : 'Tambah Jadwal Pelatihan QR Baru'}
                </h3>
                {editingTrainingId && (
                  <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                    Mode Edit
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="trn-title" className="block text-xs font-semibold text-slate-700">
                    Judul Pelatihan *
                  </label>
                  <input
                    id="trn-title"
                    type="text"
                    value={trnTitle}
                    onChange={(e) => setTrnTitle(e.target.value)}
                    placeholder="Contoh: Pelatihan Audit Internal Mutu Unit"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="trn-date" className="block text-xs font-semibold text-slate-700">
                      Tanggal Pelaksanaan
                    </label>
                    <input
                      id="trn-date"
                      type="date"
                      value={trnDate}
                      onChange={(e) => setTrnDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="trn-status" className="block text-xs font-semibold text-slate-700">
                      Status
                    </label>
                    <select
                      id="trn-status"
                      value={trnStatus}
                      onChange={(e) => setTrnStatus(e.target.value as 'Terjadwal' | 'Selesai')}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="Terjadwal">Terjadwal</option>
                      <option value="Selesai">Selesai</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="trn-trainer" className="block text-xs font-semibold text-slate-700">
                    Narasumber / Trainer
                  </label>
                  <input
                    id="trn-trainer"
                    type="text"
                    value={trnTrainer}
                    onChange={(e) => setTrnTrainer(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="trn-mat" className="block text-xs font-semibold text-slate-700">
                      Berkas Materi Pelatihan * (Unggah File Asli)
                    </label>
                    <label className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-[#004E82] cursor-pointer">
                      <FileUp className="w-3 h-3" />
                      <span>Unggah Materi</span>
                      <input
                        type="file"
                        accept=".pdf,.ppt,.pptx,.doc,.docx,.xlsx,.zip"
                        onChange={handleTrainingMaterialFilePick}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <input
                    id="trn-mat"
                    type="text"
                    value={trnMaterial}
                    onChange={(e) => setTrnMaterial(e.target.value)}
                    placeholder="Modul_Pelatihan_QR.pdf"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                  {trnMaterialDataUrl && (
                    <p className="mt-1 text-[11px] text-emerald-700 font-medium">
                      Berkas asli terlampir dan siap diunduh peserta unit.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1.5">Unit Sasaran</p>
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-1">
                  {allUnits.map((u) => {
                    const active = trnUnits.includes(u);
                    return (
                      <button
                        key={u}
                        type="button"
                        onClick={() =>
                          setTrnUnits((prev) =>
                            prev.includes(u) ? prev.filter((x) => x !== u) : [...prev, u]
                          )
                        }
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          active
                            ? 'border-[#0065A4] bg-[#0065A4]/10 text-[#004E82] font-semibold'
                            : 'border-slate-200 bg-white/80 text-slate-600 hover:bg-white'
                        }`}
                      >
                        {u}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="trn-notes" className="block text-xs font-semibold text-slate-700">
                    Catatan / Ringkasan Pelatihan
                  </label>
                  <input
                    id="trn-notes"
                    type="text"
                    value={trnNotes}
                    onChange={(e) => setTrnNotes(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="trn-part" className="block text-xs font-semibold text-slate-700">
                    Target Peserta
                  </label>
                  <input
                    id="trn-part"
                    type="number"
                    min={1}
                    value={trnParticipants}
                    onChange={(e) => setTrnParticipants(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              {trnError && (
                <p role="alert" className="text-xs text-red-700 font-medium">
                  {trnError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetTrainingForm();
                    setShowTrainingForm(false);
                  }}
                  className="rounded-full border border-slate-200 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-[#0065A4] px-5 py-2 text-xs font-semibold text-white hover:bg-[#004E82] shadow-sm transition-colors"
                >
                  {editingTrainingId ? 'Simpan Perubahan Training' : 'Simpan Jadwal Training'}
                </button>
              </div>
            </form>
          )}

          {/* Revisi 9: Search Bar on Training QR */}
          <div className="glass-panel p-3.5 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#0065A4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={trainingSearchQuery}
                onChange={(e) => setTrainingSearchQuery(e.target.value)}
                placeholder="Cari Training QR berdasarkan judul, unit, narasumber/PIC, tanggal, status, atau catatan..."
                aria-label="Cari Training QR berdasarkan judul, unit, narasumber, tanggal, atau status"
                className="w-full rounded-full border border-slate-200 bg-white/90 pl-10 pr-4 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0065A4] focus:outline-none focus:ring-2 focus:ring-[#0065A4]/15"
              />
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {filteredTrainings.length} / {trainings.length} data
              </span>
              {trainingSearchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => setTrainingSearchQuery('')}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {filteredTrainings.length === 0 ? (
              <div className="glass-panel p-8 text-center text-sm font-medium text-slate-500">
                Data Training QR tidak ditemukan.
              </div>
            ) : (
              filteredTrainings.map((trn) => {
                const linkedUmands = umands.filter(
                  (u) => !u.cancelledAt && u.linkedTrainingId === trn.id
                );
                const linkedUmandCount = linkedUmands.length;

                return (
                  <article
                    key={trn.id}
                    className="glass-panel p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4 hover:-translate-y-0.5 transition-all"
                  >
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            trn.status === 'Selesai'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-sky-200 bg-sky-50 text-sky-700'
                          }`}
                        >
                          {trn.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Calendar className="w-3.5 h-3.5" />
                          {formatWibDateOnly(trn.date)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" />
                          {trn.participants} peserta
                        </span>
                        {linkedUmandCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUmandId(linkedUmands[0].id);
                              setEditingUmandId(null);
                              setEditUmandDraft(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-600 hover:text-white transition-colors"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{linkedUmandCount} UMAN Tercatat — Lihat Bukti</span>
                          </button>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-slate-900">{trn.title}</h3>
                      <p className="text-xs text-slate-600">
                        Narasumber: <strong className="text-slate-800">{trn.trainer}</strong> · Unit:{' '}
                        {trn.targetUnits.join(', ')}
                      </p>
                      <p className="text-xs text-slate-700 leading-relaxed pt-1">{trn.notes}</p>
                    </div>

                    <div className="shrink-0 flex flex-wrap items-center gap-2">
                      {!isDirektur && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTrainingForUmand(trn);
                            setShowTrainingUmandForm(true);
                            setShowTrainingForm(false);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-600 hover:text-white transition-colors whitespace-nowrap"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>Input UMAN</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDownloadTrainingMaterial(trn)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-white/85 px-3.5 py-2 text-xs font-semibold text-[#004E82] hover:bg-gradient-to-r hover:from-[#0065A4] hover:to-[#00A63E] hover:text-white hover:border-transparent transition-all whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <FileText className="w-3.5 h-3.5" />
                        <span className="max-w-[180px] truncate">{trn.materialFile}</span>
                      </button>

                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleTrainingStatus(trn.id)}
                            title="Ubah status Terjadwal / Selesai"
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-600 hover:text-white transition-colors whitespace-nowrap"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>{trn.status === 'Selesai' ? 'Buka Kembali' : 'Tandai Selesai'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditTraining(trn)}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {confirmDeleteTrnId === trn.id ? (
                            <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1">
                              <button
                                type="button"
                                onClick={() => {
                                  deleteTraining(trn.id);
                                  setConfirmDeleteTrnId(null);
                                }}
                                className="text-xs font-bold text-rose-700 hover:underline"
                              >
                                Ya, Hapus
                              </button>
                              <span className="text-slate-300">|</span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTrnId(null)}
                                className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTrnId(trn.id)}
                              aria-label={`Hapus training ${trn.title}`}
                              className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Hapus</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </motion.div>
      )}

      {renderUmandDetailModal()}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  FileWarning,
  Loader2,
  Lock,
  Stamp,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { motion } from 'motion/react';
import { useAppStore } from '../../context/AppStore';
import type { HospitalDocument } from '../../types/qr';
import { base64ToUint8Array } from '../../utils/ccStampService';
import {
  buildTitleSyncedFileName,
  canDownloadDocument,
  formatDisplayDocNumber,
  getDocumentWorkflowPolicy,
  getSyncedKebijakanData,
  getSyncedSpoData,
  VIEW_ONLY_OTHER_UNIT_LABEL,
} from '../../utils/documentLogic';
import { generateSpoPdfDataUri } from '../../utils/spoGenerator';
import { generateKebijakanPdfDataUri } from '../../utils/kebijakanGenerator';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPreviewModalProps {
  document: HospitalDocument | null;
  onClose: () => void;
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  document: doc,
  onClose,
}) => {
  const {
    currentUser,
    recordDocumentAccess,
    resolveDocBinary,
    downloadUncontrolledCopyPdf,
    addToast,
  } = useAppStore();
  const isAdminQr = currentUser?.role === 'admin_qr';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [loading, setLoading] = useState(false);
  const [noPdfUploaded, setNoPdfUploaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(1);
  const [scale, setScale] = useState(() => {
    if (typeof window === 'undefined') return 1.1;
    if (window.innerWidth < 640) return 0.6;
    if (window.innerWidth < 1024) return 0.85;
    return 1.1;
  });
  const [downloadingUc, setDownloadingUc] = useState(false);

  const policy = doc ? getDocumentWorkflowPolicy(doc.category) : null;
  const latestRevisionCount = doc?.fileRevisions?.length ?? 0;
  const historyCount = doc?.history?.length ?? 0;

  // Close modal with Escape key
  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose]);

  // Load real uploaded PDF document via pdfjs-dist whenever selected document changes
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    const docPolicy = getDocumentWorkflowPolicy(doc.category);

    const loadPdf = async () => {
      setLoading(true);
      setNoPdfUploaded(false);
      setErrorMsg('');
      setPageNumber(1);
      pdfBytesRef.current = null;

      try {
        const signedOrPostCcBase64 =
          (docPolicy.requiresControlCopy && doc.ccCompleted
            ? doc.postCcPdfBase64 || (await resolveDocBinary(doc.id, 'post_cc_pdf'))
            : null) ||
          doc.signedPdfBase64 ||
          (await resolveDocBinary(doc.id, 'signed_pdf'));

        let bytes: Uint8Array | null = null;
        if (signedOrPostCcBase64) {
          bytes = base64ToUint8Array(signedOrPostCcBase64);
        } else {
          // Single source of truth: always render form-based SPO & Kebijakan PDF fresh from canonical docNumber
          const syncedSpo = getSyncedSpoData(doc);
          const syncedKebijakan = getSyncedKebijakanData(doc);
          if (syncedSpo) {
            const spoDataUri = await generateSpoPdfDataUri(syncedSpo);
            bytes = base64ToUint8Array(spoDataUri);
          } else if (syncedKebijakan) {
            const kbDataUri = await generateKebijakanPdfDataUri(syncedKebijakan);
            bytes = base64ToUint8Array(kbDataUri);
          } else {
            const draftBase64 =
              doc.pdfFileBase64 ||
              doc.uploadedPdfBase64 ||
              (await resolveDocBinary(doc.id, 'draft_pdf'));
            if (draftBase64) {
              bytes = base64ToUint8Array(draftBase64);
            }
          }
        }

        if (cancelled) return;

        if (!bytes) {
          setNoPdfUploaded(true);
          setNumPages(1);
          setLoading(false);
          return;
        }

        pdfBytesRef.current = bytes;

        if (loadingTaskRef.current) {
          void loadingTaskRef.current.destroy();
          loadingTaskRef.current = null;
        }

        const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
        loadingTaskRef.current = loadingTask;
        const loadedPdf = await loadingTask.promise;

        if (cancelled) {
          void loadingTask.destroy();
          return;
        }

        pdfDocRef.current = loadedPdf;
        setNumPages(loadedPdf.numPages);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Gagal memuat pratinjau PDF di browser.'
          );
          setLoading(false);
        }
      }
    };

    void loadPdf();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancel errors
        }
      }
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup();
        pdfDocRef.current = null;
      }
      if (loadingTaskRef.current) {
        void loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
    };
  }, [
    doc?.id,
    doc?.docNumber,
    doc?.title,
    doc?.category,
    doc?.ccCompleted,
    doc?.postCcPdfBase64,
    doc?.postCcPdfFileName,
    doc?.signedPdfBase64,
    doc?.signedPdfFileName,
    doc?.pdfFileBase64,
    doc?.pdfFileName,
    doc?.uploadedPdfBase64,
    doc?.spoData,
    doc?.kebijakanData,
    doc?.stage,
    doc?.version,
    doc?.pdfSyncVersion,
    doc?.docNumberUpdatedAt,
    latestRevisionCount,
    historyCount,
    resolveDocBinary,
  ]);

  // Render active page onto canvas when pageNumber, scale, or loaded document changes
  useEffect(() => {
    if (!doc || loading || noPdfUploaded || errorMsg || !pdfDocRef.current || !canvasRef.current) {
      return;
    }
    let cancelled = false;

    const renderPage = async () => {
      const pdf = pdfDocRef.current;
      const canvas = canvasRef.current;
      if (!pdf || !canvas) return;

      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // Ignore cancel errors
          }
        }

        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        const renderViewport = page.getViewport({ scale: scale * dpr });

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (
          !cancelled &&
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name !== 'RenderingCancelledException'
        ) {
          setErrorMsg('Gagal merender halaman PDF.');
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
    };
  }, [doc?.id, loading, noPdfUploaded, errorMsg, pageNumber, scale, numPages]);

  if (!doc || typeof window === 'undefined') return null;

  const allowDownload = canDownloadDocument(currentUser, doc);
  const displayDocNumber = formatDisplayDocNumber(doc);

  const syncedPdfName = buildTitleSyncedFileName(
    doc.title,
    doc.postCcPdfFileName || doc.signedPdfFileName || doc.pdfFileName,
    '.pdf'
  );

  const handleDownloadPdf = () => {
    if (!allowDownload) {
      addToast({
        type: 'warning',
        title: VIEW_ONLY_OTHER_UNIT_LABEL,
        description: 'Anda hanya dapat melihat pratinjau untuk dokumen di luar cakupan Anda.',
      });
      return;
    }
    const bytes = pdfBytesRef.current;
    if (!bytes) {
      addToast({
        type: 'warning',
        title: 'File PDF Belum Tersedia',
        description: 'Belum ada file PDF asli yang diunggah untuk dokumen ini.',
      });
      return;
    }
    recordDocumentAccess(doc.id, 'download');
    const arrayCopy = new Uint8Array(bytes.byteLength);
    arrayCopy.set(bytes);
    const blob = new Blob([arrayCopy], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = syncedPdfName;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(url);

    addToast({
      type: 'success',
      title: 'File PDF Diunduh',
      description: `${syncedPdfName} berhasil diunduh dan tercatat pada Audit Log.`,
    });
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

  const hasPdf = !loading && !noPdfUploaded && !errorMsg;

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] bg-[#003254]/30 backdrop-blur-md flex items-center justify-center p-2 sm:p-5"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        className="ios-sheet rounded-[22px] sm:rounded-[32px] w-full max-w-5xl h-[94dvh] sm:h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Top Header — Mayapada Blue to Green Frosted Gradient */}
        <div className="px-3.5 sm:px-5 py-3 sm:py-4 border-b border-white/40 flex items-center justify-between gap-2.5 sm:gap-3 bg-gradient-to-r from-[#0065A4]/94 via-[#0077B6]/90 to-[#00A63E]/88 text-white shrink-0">
          <div className="min-w-0 flex items-center gap-3">
            <div className="rounded-[14px] bg-white/20 border border-white/30 p-2 text-white shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="pdf-preview-title"
                className="text-sm sm:text-base font-bold text-white truncate"
              >
                Pratinjau Dokumen — {doc.title}
              </h2>
              <p className="text-xs text-sky-100/95 font-mono truncate">
                {displayDocNumber ? `${displayDocNumber} · ` : ''}
                {doc.version} · Unit {doc.unit} · {syncedPdfName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau PDF"
            className="rounded-full p-2 text-white/85 bg-white/15 hover:bg-white/25 hover:text-white transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Viewer Controls Toolbar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-white/80 bg-white/70 backdrop-blur-md flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Page Navigation */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pageNumber <= 1 || !hasPdf}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              aria-label="Halaman sebelumnya"
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4] disabled:opacity-45"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sebelumnya</span>
            </button>

            <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums px-1.5">
              {hasPdf ? `Hal ${pageNumber} / ${numPages}` : 'Belum Ada PDF'}
            </span>

            <button
              type="button"
              disabled={pageNumber >= numPages || !hasPdf}
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
              aria-label="Halaman berikutnya"
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4] disabled:opacity-45"
            >
              <span className="hidden sm:inline">Berikutnya</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Zoom + Download Controls */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={scale <= 0.45 || !hasPdf}
              onClick={() => setScale((s) => Math.max(0.45, Number((s - 0.15).toFixed(2))))}
              aria-label="Perkecil zoom PDF"
              className="rounded-full border border-slate-200 bg-white p-1.5 text-slate-700 hover:text-[#0065A4] disabled:opacity-45"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-xs font-medium text-slate-700 tabular-nums w-11 text-center">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              disabled={scale >= 1.9 || !hasPdf}
              onClick={() => setScale((s) => Math.min(1.9, Number((s + 0.15).toFixed(2))))}
              aria-label="Perbesar zoom PDF"
              className="rounded-full border border-slate-200 bg-white p-1.5 text-slate-700 hover:text-[#0065A4] disabled:opacity-45"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-300 mx-1 hidden sm:inline" aria-hidden="true" />

            {allowDownload ? (
              <>
                {isAdminQr && policy?.requiresControlCopy && (
                  <button
                    type="button"
                    disabled={downloadingUc || !hasPdf}
                    onClick={() => void handleDownloadUc()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] disabled:opacity-50 transition-all whitespace-nowrap"
                  >
                    {downloadingUc ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Stamp className="w-3.5 h-3.5 text-[#0065A4]" />
                    )}
                    <span>Uncontrolled Copy</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!hasPdf}
                  onClick={handleDownloadPdf}
                  className="btn-shimmer inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#0284C7] px-3.5 sm:px-4 py-1.5 text-xs font-semibold text-white hover:from-[#004E82] hover:to-[#0065A4] disabled:opacity-45 shadow-md shadow-[#0065A4]/25 transition-all whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh PDF</span>
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
              </span>
            )}
          </div>
        </div>

        {/* Canvas Document Viewport with Non-Clipping Horizontal Scroll */}
        <div className="flex-1 min-h-0 flex flex-col bg-[#E6EFF8]/65 overflow-hidden">
          {loading ? (
            <div className="my-auto flex flex-col items-center gap-2 text-slate-600 p-6">
              <Loader2 className="w-6 h-6 animate-spin text-[#0065A4]" />
              <p className="text-xs font-medium">Memperbarui pratinjau...</p>
            </div>
          ) : noPdfUploaded ? (
            <div className="my-auto mx-auto rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-md p-6 text-center max-w-md space-y-2 shadow-lg">
              <div className="w-11 h-11 mx-auto rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
                <FileWarning className="w-5 h-5 text-amber-600" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                Belum Ada File PDF yang Diunggah
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Dokumen ini belum memiliki file PDF terunggah. Pratinjau PDF hanya menampilkan
                berkas PDF asli yang diunggah oleh pengguna atau hasil scan TTD basah.
              </p>
            </div>
          ) : errorMsg ? (
            <div className="my-auto mx-auto rounded-2xl border border-rose-200 bg-white/90 backdrop-blur-md p-6 text-center max-w-md space-y-2 shadow-lg">
              <p className="text-sm font-semibold text-rose-700">Gagal Memuat Pratinjau PDF</p>
              <p className="text-xs text-slate-600">{errorMsg}</p>
            </div>
          ) : (
            <HorizontalScrollContainer
              className="flex-1 min-h-0 flex flex-col"
              scrollerClassName="flex-1 overflow-y-auto p-3 sm:p-6"
              ariaLabel="Pratinjau halaman PDF"
              hintLabel="Geser kanan/kiri atau atur zoom untuk melihat seluruh halaman PDF"
            >
              <div
                onContextMenu={(e) => {
                  if (!allowDownload) e.preventDefault();
                }}
                className="mx-auto w-fit shadow-xl border border-white/90 rounded-2xl overflow-hidden bg-white select-none"
              >
                <canvas
                  ref={canvasRef}
                  data-testid="pdf-preview-canvas"
                  aria-label={`Halaman ${pageNumber} dari dokumen ${doc.title}`}
                  className="block"
                />
              </div>
            </HorizontalScrollContainer>
          )}
        </div>
      </motion.div>
    </motion.div>,
    window.document.body
  );
};

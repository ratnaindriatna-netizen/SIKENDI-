import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileWarning,
  Loader2,
  Lock,
  Stamp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useAppStore } from '../../context/AppStore';
import type { HospitalDocument } from '../../types/qr';
import { base64ToUint8Array } from '../../utils/ccStampService';
import {
  buildTitleSyncedFileName,
  canDownloadDocument,
  getDocumentWorkflowPolicy,
  getSyncedKebijakanData,
  getSyncedSpoData,
  VIEW_ONLY_OTHER_UNIT_LABEL,
} from '../../utils/documentLogic';
import { generateSpoPdfDataUri } from '../../utils/spoGenerator';
import { generateKebijakanPdfDataUri } from '../../utils/kebijakanGenerator';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface EmbeddedPdfViewerProps {
  document: HospitalDocument;
  heightClassName?: string;
}

export const EmbeddedPdfViewer: React.FC<EmbeddedPdfViewerProps> = ({
  document: doc,
  heightClassName = 'h-[58vh]',
}) => {
  const {
    currentUser,
    recordDocumentAccess,
    resolveDocBinary,
    downloadUncontrolledCopyPdf,
    addToast,
  } = useAppStore();
  const isAdminQr = currentUser?.role === 'admin_qr';
  const allowDownload = canDownloadDocument(currentUser, doc);
  const policy = getDocumentWorkflowPolicy(doc.category);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [loading, setLoading] = useState(true);
  const [noPdfUploaded, setNoPdfUploaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(1);
  const [scale, setScale] = useState(() => {
    if (typeof window === 'undefined') return 1.05;
    if (window.innerWidth < 640) return 0.6;
    if (window.innerWidth < 1024) return 0.85;
    return 1.05;
  });
  const [downloadingUc, setDownloadingUc] = useState(false);

  const latestRevisionCount = doc.fileRevisions?.length ?? 0;
  const historyCount = doc.history?.length ?? 0;

  useEffect(() => {
    let cancelled = false;

    const loadPdf = async () => {
      setLoading(true);
      setNoPdfUploaded(false);
      setErrorMsg('');
      setPageNumber(1);
      pdfBytesRef.current = null;

      try {
        const signedOrPostCcBase64 =
          (policy.requiresControlCopy && doc.ccCompleted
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
            const kebijakanDataUri = await generateKebijakanPdfDataUri(syncedKebijakan);
            bytes = base64ToUint8Array(kebijakanDataUri);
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
    doc.id,
    doc.docNumber,
    doc.title,
    doc.category,
    doc.ccCompleted,
    doc.postCcPdfBase64,
    doc.postCcPdfFileName,
    doc.signedPdfBase64,
    doc.signedPdfFileName,
    doc.pdfFileBase64,
    doc.pdfFileName,
    doc.uploadedPdfBase64,
    doc.spoData,
    doc.kebijakanData,
    doc.stage,
    doc.version,
    doc.pdfSyncVersion,
    doc.docNumberUpdatedAt,
    latestRevisionCount,
    historyCount,
    policy.requiresControlCopy,
    resolveDocBinary,
  ]);

  useEffect(() => {
    if (loading || noPdfUploaded || errorMsg || !pdfDocRef.current || !canvasRef.current) return;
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
  }, [doc.id, loading, noPdfUploaded, errorMsg, pageNumber, scale, numPages]);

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
    const downloadFileName = buildTitleSyncedFileName(
      doc.title,
      doc.postCcPdfFileName || doc.signedPdfFileName || doc.pdfFileName,
      '.pdf'
    );
    link.download = downloadFileName;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(url);

    addToast({
      type: 'success',
      title: 'File PDF Diunduh',
      description: `${downloadFileName} berhasil diunduh dan tercatat pada Audit Log.`,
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

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden bg-white flex flex-col">
      {/* Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={pageNumber <= 1 || !hasPdf}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            aria-label="Halaman sebelumnya"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </button>

          <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums px-2">
            {hasPdf ? `Hal ${pageNumber} / ${numPages}` : 'Belum Ada PDF'}
          </span>

          <button
            type="button"
            disabled={pageNumber >= numPages || !hasPdf}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            aria-label="Halaman berikutnya"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={scale <= 0.45 || !hasPdf}
            onClick={() => setScale((s) => Math.max(0.45, Number((s - 0.15).toFixed(2))))}
            aria-label="Perkecil zoom PDF"
            className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-45"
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
            className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <span className="h-4 w-px bg-slate-300 mx-1 hidden sm:inline" aria-hidden="true" />

          {allowDownload ? (
            <>
              {isAdminQr && policy.requiresControlCopy && (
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
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-45 shadow-sm transition-all whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh PDF</span>
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 whitespace-nowrap">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{VIEW_ONLY_OTHER_UNIT_LABEL}</span>
            </span>
          )}
        </div>
      </div>

      {/* Canvas Viewport */}
      {loading ? (
        <div className={`${heightClassName} bg-slate-200/75 p-4 flex items-center justify-center`}>
          <div className="flex flex-col items-center gap-2 text-slate-600">
            <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
            <p className="text-xs font-medium">Memperbarui pratinjau...</p>
          </div>
        </div>
      ) : noPdfUploaded ? (
        <div className={`${heightClassName} bg-slate-200/75 p-4 flex items-center justify-center`}>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center max-w-md space-y-2 shadow-sm">
            <div className="w-10 h-10 mx-auto rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
              <FileWarning className="w-5 h-5 text-amber-600" />
            </div>
            <p className="text-sm font-bold text-slate-800">
              Belum Ada File PDF yang Diunggah
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Dokumen ini belum memiliki file PDF terunggah. Pratinjau PDF akan otomatis menampilkan
              berkas PDF asli segera setelah file PDF (atau scan TTD basah) diunggah.
            </p>
          </div>
        </div>
      ) : errorMsg ? (
        <div className={`${heightClassName} bg-slate-200/75 p-4 flex items-center justify-center`}>
          <div className="rounded-xl border border-red-200 bg-white p-6 text-center max-w-md space-y-2">
            <p className="text-sm font-semibold text-red-700">Gagal Memuat Pratinjau PDF</p>
            <p className="text-xs text-slate-600">{errorMsg}</p>
          </div>
        </div>
      ) : (
        <HorizontalScrollContainer
          ariaLabel="Pratinjau halaman PDF"
          hintLabel="Geser pratinjau dokumen"
          className="bg-slate-200/75"
          scrollerClassName={`${heightClassName} overflow-y-auto p-3 sm:p-4`}
          contentClassName="min-w-full w-max flex justify-center items-start"
        >
          <div
            onContextMenu={(e) => {
              if (!allowDownload) e.preventDefault();
            }}
            className="shadow-md border border-slate-300 bg-white select-none"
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
  );
};

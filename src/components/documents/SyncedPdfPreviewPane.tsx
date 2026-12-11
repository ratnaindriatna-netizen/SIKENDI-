import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Printer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { WordToPdfVerification } from '../../utils/wordToPdfConverter';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface SyncedPdfPreviewPaneProps {
  pdfBase64: string;
  conversionKey: string;
  fileName: string;
  verification?: WordToPdfVerification | null;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64.trim();
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export const SyncedPdfPreviewPane: React.FC<SyncedPdfPreviewPaneProps> = ({
  pdfBase64,
  conversionKey,
  fileName,
  verification,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const pdfBytesRef = useRef<Uint8Array | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(1);
  const [scale, setScale] = useState(1.0);

  // Reload PDF bytes cleanly whenever conversionKey or pdfBase64 changes (zero stale cache)
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      setPageNumber(1);
      pdfBytesRef.current = null;

      try {
        const bytes = base64ToUint8Array(pdfBase64);
        if (bytes.byteLength === 0) {
          throw new Error('Data PDF pratinjau kosong.');
        }
        pdfBytesRef.current = bytes;

        if (loadingTaskRef.current) {
          void loadingTaskRef.current.destroy();
          loadingTaskRef.current = null;
        }

        const task = pdfjsLib.getDocument({ data: bytes.slice() });
        loadingTaskRef.current = task;
        const loaded = await task.promise;

        if (cancelled) {
          void task.destroy();
          return;
        }

        pdfDocRef.current = loaded;
        setNumPages(loaded.numPages);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Gagal memuat hasil pratinjau PDF.'
          );
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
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
  }, [pdfBase64, conversionKey]);

  useEffect(() => {
    if (loading || errorMsg || !pdfDocRef.current || !canvasRef.current) return;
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
            // ignore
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
          setErrorMsg('Gagal merender halaman pratinjau PDF.');
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
    };
  }, [conversionKey, loading, errorMsg, pageNumber, scale, numPages]);

  const handleDownload = () => {
    const bytes = pdfBytesRef.current;
    if (!bytes) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handlePrint = () => {
    const bytes = pdfBytesRef.current;
    if (!bytes) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const printFrame = document.createElement('iframe');
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';
    printFrame.src = url;
    printFrame.onload = () => {
      try {
        printFrame.contentWindow?.focus();
        printFrame.contentWindow?.print();
      } finally {
        window.setTimeout(() => {
          if (printFrame.parentNode) printFrame.parentNode.removeChild(printFrame);
          URL.revokeObjectURL(url);
        }, 4000);
      }
    };
    document.body.appendChild(printFrame);
  };

  const warnings = verification?.fidelityWarnings ?? [];

  return (
    <div className="flex flex-col">
      {/* Honest fidelity warnings (if any aspect could not be guaranteed identical) */}
      {warnings.length > 0 && (
        <div
          role="alert"
          className="px-4 py-3 bg-amber-50/90 border-b border-amber-200 flex items-start gap-2.5 text-xs text-amber-900"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-amber-950">
              Catatan Pemeriksaan Kesesuaian Pratinjau:
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px] leading-relaxed">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="px-3.5 py-2 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={pageNumber <= 1 || loading || Boolean(errorMsg)}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </button>

          <span className="font-mono text-[11px] font-bold text-slate-800 tabular-nums px-1.5">
            Hal {pageNumber} / {numPages}
          </span>

          <button
            type="button"
            disabled={pageNumber >= numPages || loading || Boolean(errorMsg)}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {verification?.coverPreservedOnPage1 && pageNumber === 1 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-800">
              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
              <span>Cover · Halaman 1</span>
            </span>
          )}

          {verification && verification.tableCountWord > 0 && verification.tablesMatched && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/20 bg-[#0065A4]/8 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#004E82]">
              <CheckCircle2 className="w-3 h-3 text-[#0065A4]" />
              <span>{verification.tableCountRendered} tabel sinkron</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={scale <= 0.65 || loading}
            onClick={() => setScale((s) => Math.max(0.65, Number((s - 0.15).toFixed(2))))}
            aria-label="Perkecil pratinjau"
            className="rounded-full border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums w-10 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            disabled={scale >= 1.8 || loading}
            onClick={() => setScale((s) => Math.min(1.8, Number((s + 0.15).toFixed(2))))}
            aria-label="Perbesar pratinjau"
            className="rounded-full border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-45"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={loading || Boolean(errorMsg)}
            onClick={handlePrint}
            className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4] hover:text-[#0065A4] disabled:opacity-45 transition-colors"
          >
            <Printer className="w-3 h-3" />
            <span>Cetak</span>
          </button>

          <button
            type="button"
            disabled={loading || Boolean(errorMsg)}
            onClick={handleDownload}
            className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#004E82] disabled:opacity-45 transition-colors"
          >
            <Download className="w-3 h-3" />
            <span>Unduh PDF</span>
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="h-[540px] overflow-auto bg-slate-200/75 p-4 flex justify-center items-start">
        {loading ? (
          <div className="my-auto flex flex-col items-center gap-2 text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin text-[#0065A4]" />
            <p className="text-xs font-medium">Menyiapkan halaman pratinjau PDF...</p>
          </div>
        ) : errorMsg ? (
          <div className="my-auto rounded-xl border border-rose-200 bg-white p-5 text-center max-w-md space-y-1.5">
            <p className="text-xs font-bold text-rose-700">Gagal Menampilkan Pratinjau PDF</p>
            <p className="text-xs text-slate-600">{errorMsg}</p>
          </div>
        ) : (
          <div className="shadow-md border border-slate-300 bg-white">
            <canvas
              ref={canvasRef}
              aria-label={`Pratinjau halaman ${pageNumber} dari ${numPages} (${fileName})`}
              className="block"
            />
          </div>
        )}
      </div>
    </div>
  );
};

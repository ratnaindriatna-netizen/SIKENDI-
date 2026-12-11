import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink, QrCode } from 'lucide-react';
import type { HospitalDocument } from '../types/qr';
import { buildControlledDocumentUrl } from '../utils/documentLogic';
import { useAppStore } from '../context/AppStore';

interface ControlledDocumentQrCardProps {
  document: HospitalDocument;
}

export const ControlledDocumentQrCard: React.FC<ControlledDocumentQrCardProps> = ({
  document: doc,
}) => {
  const { addToast } = useAppStore();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const officialUrl = useMemo(() => buildControlledDocumentUrl(doc), [doc]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(officialUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#004E82',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [officialUrl]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(officialUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      addToast({
        type: 'success',
        title: 'Tautan Resmi Disalin',
        description: `URL dokumen terkendali ${doc.docNumber} berhasil disalin ke clipboard.`,
      });
    } catch {
      addToast({
        type: 'info',
        title: 'Tautan Dokumen Terkendali',
        description: officialUrl,
      });
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const link = window.document.createElement('a');
    link.href = qrDataUrl;
    link.download = `QR_${doc.docNumber.replace(/\//g, '_')}_${doc.version}.png`;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    addToast({
      type: 'success',
      title: 'QR Code Diunduh (PNG)',
      description: `QR tautan resmi ${doc.docNumber} siap ditempel pada lembar kontrol unit.`,
    });
  };

  return (
    <div className="rounded-[24px] border border-[#0065A4]/20 bg-gradient-to-br from-[#0065A4]/[0.07] via-white/85 to-[#00A63E]/[0.07] p-4 sm:p-5 shadow-xs">
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <div className="rounded-2xl bg-white p-2.5 border border-white shadow-md shadow-[#0065A4]/10 shrink-0">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR Code tautan resmi ${doc.docNumber}`}
              className="w-28 h-28 rounded-xl block"
            />
          ) : (
            <div className="w-28 h-28 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
              <QrCode className="w-8 h-8" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-[12px] bg-gradient-to-br from-[#0065A4] to-[#00A63E] text-white flex items-center justify-center shadow-sm shrink-0">
              <QrCode className="w-4 h-4" />
            </span>
            <div>
              <p className="text-xs font-bold text-slate-900">
                QR Code Tautan Dokumen Terkendali Resmi (MHKN)
              </p>
              <p className="text-[11px] text-slate-600">
                Pindai untuk membuka langsung dokumen aktif versi terbaru di QR Portal Mayapada
                Hospital Kuningan.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-white/90 bg-white/85 px-3 py-2 font-mono text-[11px] text-slate-700 break-all">
            {officialUrl}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0065A4]/40 hover:text-[#0065A4] hover:shadow-xs transition-all whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#00A63E]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copied ? 'Tautan Tersalin' : 'Salin Tautan Resmi'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadQrPng}
              disabled={!qrDataUrl}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#0284C7] px-3.5 py-1.5 text-xs font-semibold text-white hover:from-[#004E82] hover:to-[#0065A4] shadow-sm shadow-[#0065A4]/20 disabled:opacity-50 transition-all whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh QR (PNG)</span>
            </button>

            <a
              href={officialUrl}
              className="inline-flex items-center gap-1 rounded-full border border-transparent px-2.5 py-1.5 text-xs font-semibold text-[#0065A4] hover:text-[#004E82] transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka Jalur Resmi</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

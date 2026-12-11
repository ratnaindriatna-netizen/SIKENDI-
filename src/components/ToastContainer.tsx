import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useAppStore } from '../context/AppStore';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useAppStore();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 right-3 left-3 sm:left-auto sm:right-5 sm:w-[380px] max-w-[calc(100vw-24px)] z-[75] flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const iconMap = {
          success: <CheckCircle2 className="w-4 h-4 text-[#00A63E] shrink-0 mt-0.5" />,
          info: <Info className="w-4 h-4 text-[#0065A4] shrink-0 mt-0.5" />,
          warning: <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />,
          error: <XCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />,
        };

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-[16px] border border-[#DCE6F1] bg-[#FFFFFF] px-4 py-3 shadow-[0_8px_24px_rgba(15,40,80,0.15)] transition-all duration-200"
          >
            {iconMap[toast.type]}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#12263F]">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-xs text-[#5B6B80] leading-relaxed">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label={`Tutup notifikasi ${toast.title}`}
              className="rounded p-1 text-[#5B6B80] hover:bg-[#EEF4FA] hover:text-[#12263F] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

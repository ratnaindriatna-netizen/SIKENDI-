import React from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Compass } from 'lucide-react';
import {
  groupMissingFieldsByStep,
  type MissingRequiredField,
  type MissingStepGroup,
} from '../../utils/submissionValidation';

export type FormStepKey = 'identitas' | 'persetujuan' | 'isi' | 'berkas';

interface MissingFieldsJumpMenuProps {
  missingFields: MissingRequiredField[];
  stepLabels?: Partial<Record<FormStepKey, string>>;
  activeStep?: string;
  headline?: string;
  /** 'error' = red alert box after blocked submit; 'checklist' = live status panel (e.g. on Pratinjau step) */
  variant?: 'error' | 'checklist';
  showReadyBanner?: boolean;
  readyMessage?: string;
  onJumpToStep?: (step: FormStepKey, firstField?: MissingRequiredField) => void;
  onJumpToField: (field: MissingRequiredField) => void;
}

const SHORT_STEP_BADGE: Record<FormStepKey, string> = {
  identitas: 'Tab A',
  persetujuan: 'Tab B',
  isi: 'Tab C',
  berkas: 'Berkas',
};

export const MissingFieldsJumpMenu: React.FC<MissingFieldsJumpMenuProps> = ({
  missingFields,
  stepLabels,
  activeStep,
  headline,
  variant = 'error',
  showReadyBanner = false,
  readyMessage = 'Seluruh kolom wajib telah terisi lengkap — dokumen siap diajukan untuk review.',
  onJumpToStep,
  onJumpToField,
}) => {
  const groups: MissingStepGroup[] = groupMissingFieldsByStep(missingFields, stepLabels);

  if (missingFields.length === 0) {
    if (!showReadyBanner) return null;
    return (
      <div className="rounded-2xl border border-[#00A63E]/30 bg-[#E6F6EE] px-4 py-3 flex items-center gap-2.5 text-xs text-[#007A2E]">
        <CheckCircle2 className="w-4 h-4 shrink-0 text-[#00A63E]" />
        <span className="font-semibold">{readyMessage}</span>
      </div>
    );
  }

  const isError = variant === 'error';
  const containerClass = isError
    ? 'rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 space-y-3 shadow-xs'
    : 'rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-3 shadow-xs';
  const titleText =
    headline ||
    (isError
      ? `Masih ada ${missingFields.length} kolom wajib yang belum diisi. Klik 1x di bawah untuk langsung menuju tab yang belum lengkap:`
      : `Menu Cepat: ${missingFields.length} kolom wajib belum diisi — klik 1x untuk langsung melengkapi:`);

  return (
    <div role={isError ? 'alert' : 'status'} className={containerClass}>
      <div className="flex items-start gap-2.5">
        {isError ? (
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
        ) : (
          <Compass className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        )}
        <div className="flex-1 min-w-0 space-y-2.5">
          <p className={`font-bold leading-snug ${isError ? 'text-rose-900' : 'text-amber-950'}`}>
            {titleText}
          </p>

          {/* Row 1: 1-Click Tab Jump Buttons */}
          {groups.length > 0 && (
            <div className="space-y-1.5">
              <p
                className={`text-[11px] font-semibold ${
                  isError ? 'text-rose-800' : 'text-amber-900'
                }`}
              >
                Lompat 1 Klik ke Tab yang Belum Lengkap:
              </p>
              <div className="flex flex-wrap gap-2">
                {groups.map((group) => {
                  const isCurrent = activeStep === group.step;
                  const firstField = group.fields[0];
                  return (
                    <button
                      key={group.step}
                      type="button"
                      onClick={() => {
                        if (onJumpToStep) {
                          onJumpToStep(group.step, firstField);
                        } else if (firstField) {
                          onJumpToField(firstField);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors shadow-2xs ${
                        isError
                          ? isCurrent
                            ? 'bg-rose-700 text-white hover:bg-rose-800'
                            : 'bg-white text-rose-800 border border-rose-300 hover:bg-rose-600 hover:text-white hover:border-rose-600'
                          : isCurrent
                          ? 'bg-amber-700 text-white hover:bg-amber-800'
                          : 'bg-white text-amber-900 border border-amber-300 hover:bg-amber-600 hover:text-white hover:border-amber-600'
                      }`}
                    >
                      <span>{group.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                          isCurrent
                            ? 'bg-white/20 text-white'
                            : isError
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {group.fields.length} belum diisi
                      </span>
                      <ArrowRight className="w-3 h-3 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Row 2: 1-Click Direct Field Jump Chips */}
          <div className="space-y-1">
            <p
              className={`text-[11px] font-semibold ${
                isError ? 'text-rose-800' : 'text-amber-900'
              }`}
            >
              Atau klik langsung kolom yang belum diisi ({missingFields.length}):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {missingFields.map((field) => {
                const stepKey: FormStepKey = field.step ?? 'identitas';
                return (
                  <button
                    key={`${stepKey}-${field.key}`}
                    type="button"
                    onClick={() => onJumpToField(field)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      isError
                        ? 'border-rose-200 bg-white text-rose-800 hover:bg-rose-100'
                        : 'border-amber-200 bg-white text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    <span
                      className={`rounded px-1 py-0.5 font-mono text-[9.5px] font-bold ${
                        isError
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {SHORT_STEP_BADGE[stepKey]}
                    </span>
                    <span>{field.label}</span>
                    <ArrowRight className="w-2.5 h-2.5 opacity-70" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Scrolls smoothly to and focuses a form field identified by `data-field-key="<key>"`
 * (or fallback element ID), with a brief visual highlight ring.
 */
export function focusDocumentFormField(fieldKey: string, fallbackId?: string): void {
  if (typeof document === 'undefined') return;
  window.setTimeout(() => {
    const container =
      document.querySelector<HTMLElement>(`[data-field-key="${CSS.escape(fieldKey)}"]`) ??
      (fallbackId ? document.getElementById(fallbackId) : null);
    if (!container) return;

    container.scrollIntoView({ behavior: 'smooth', block: 'center' });
    container.classList.add('ring-2', 'ring-rose-500', 'ring-offset-2', 'rounded-xl');
    window.setTimeout(() => {
      container.classList.remove('ring-2', 'ring-rose-500', 'ring-offset-2', 'rounded-xl');
    }, 2200);

    const focusTarget =
      container.matches('input, textarea, select, button')
        ? container
        : container.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select');
    focusTarget?.focus({ preventScroll: true });
  }, 75);
}

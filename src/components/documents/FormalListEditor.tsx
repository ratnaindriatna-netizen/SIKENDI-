import React, { useRef } from 'react';
import { IndentDecrease, IndentIncrease, List, ListOrdered } from 'lucide-react';
import {
  applyFormalListStyle,
  handleFormalEnter,
  handleFormalTab,
  type FormalListStyle,
} from '../../utils/formalListHelper';

interface FormalListEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  rows?: number;
  placeholder?: string;
  hasError?: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

const STYLE_BUTTONS: Array<{
  style: FormalListStyle;
  label: string;
  title: string;
}> = [
  { style: 'decimal', label: '1. 2.', title: 'Penomoran angka (1. 2. 3.)' },
  { style: 'decimal_sub', label: '1.1', title: 'Sub-penomoran bertingkat (1.1 1.2)' },
  { style: 'alpha_lower', label: 'a. b.', title: 'Penomoran huruf kecil (a. b. c.)' },
  { style: 'alpha_upper', label: 'A. B.', title: 'Penomoran huruf besar (A. B. C.)' },
  { style: 'roman_lower', label: 'i. ii.', title: 'Romawi kecil (i. ii. iii.)' },
  { style: 'roman_upper', label: 'I. II.', title: 'Romawi besar (I. II. III.)' },
  { style: 'bullet', label: '•', title: 'Poin bullet (•)' },
];

export const FormalListEditor: React.FC<FormalListEditorProps> = ({
  value,
  onChange,
  rows = 5,
  placeholder,
  hasError = false,
  disabled = false,
  compact = false,
  className = '',
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const restoreSelection = (start: number, end: number) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      try {
        el.setSelectionRange(start, end);
      } catch {
        // Ignore if element is detached
      }
    });
  };

  const handleApplyStyle = (style: FormalListStyle) => {
    if (disabled) return;
    const el = textareaRef.current;
    const selStart = el?.selectionStart ?? value.length;
    const selEnd = el?.selectionEnd ?? value.length;
    const result = applyFormalListStyle(value, selStart, selEnd, style);
    onChange(result.value);
    restoreSelection(result.selectionStart, result.selectionEnd);
  };

  const handleIndent = (shiftKey: boolean) => {
    if (disabled) return;
    const el = textareaRef.current;
    const selStart = el?.selectionStart ?? value.length;
    const selEnd = el?.selectionEnd ?? value.length;
    const result = handleFormalTab(value, selStart, selEnd, shiftKey);
    onChange(result.value);
    restoreSelection(result.selectionStart, result.selectionEnd);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const el = e.currentTarget;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? 0;

    if (e.key === 'Tab') {
      e.preventDefault();
      const result = handleFormalTab(value, selStart, selEnd, e.shiftKey);
      onChange(result.value);
      restoreSelection(result.selectionStart, result.selectionEnd);
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const result = handleFormalEnter(value, selStart, selEnd);
      if (result) {
        e.preventDefault();
        onChange(result.value);
        restoreSelection(result.selectionStart, result.selectionEnd);
      }
    }
  };

  return (
    <div
      className={`rounded-xl border transition-colors overflow-hidden bg-white ${
        hasError
          ? 'border-rose-400 ring-2 ring-rose-100'
          : 'border-slate-200 focus-within:border-[#0065A4] focus-within:ring-2 focus-within:ring-[#0065A4]/15'
      } ${className}`}
    >
      {/* Formal Numbering & Multi-Level Indent Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 bg-slate-50/90 ${
          compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 mr-1">
            <ListOrdered className="w-3.5 h-3.5 text-[#0065A4]" />
            <span className="hidden sm:inline">Penomoran:</span>
          </span>
          {STYLE_BUTTONS.map((btn) => (
            <button
              key={btn.style}
              type="button"
              disabled={disabled}
              title={btn.title}
              onClick={() => handleApplyStyle(btn.style)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4]/50 hover:bg-[#0065A4]/5 hover:text-[#004E82] disabled:opacity-50 transition-colors"
            >
              {btn.label}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
          <button
            type="button"
            disabled={disabled}
            title="Indent / Sub-poin (Tab)"
            onClick={() => handleIndent(false)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4]/50 hover:bg-[#0065A4]/5 hover:text-[#004E82] disabled:opacity-50 transition-colors"
          >
            <IndentIncrease className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Tab</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            title="Outdent / Kembali Level (Shift+Tab)"
            onClick={() => handleIndent(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-[#0065A4]/50 hover:bg-[#0065A4]/5 hover:text-[#004E82] disabled:opacity-50 transition-colors"
          >
            <IndentDecrease className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Shift+Tab</span>
          </button>
        </div>

        <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
          <List className="w-3 h-3 shrink-0 text-slate-400" />
          <span>Tab = sub-poin · Shift+Tab = kembali · Enter = lanjut nomor</span>
        </span>
      </div>

      <textarea
        ref={textareaRef}
        rows={rows}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        style={{ tabSize: 4 }}
        className="w-full bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 font-sans"
      />
    </div>
  );
};

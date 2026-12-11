import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface HorizontalScrollContainerProps {
  children: React.ReactNode;
  className?: string;
  scrollerClassName?: string;
  contentClassName?: string;
  ariaLabel?: string;
  scrollStepPx?: number;
  /**
   * 'bar' renders a slim non-overlapping control bar above the scroll viewport (ideal for tables & A4 previews).
   * 'inline' renders compact left/right chevron buttons flanking the strip (ideal for horizontal tab strips).
   */
  controlsVariant?: 'bar' | 'inline';
  hintLabel?: string;
}

/**
 * Responsive horizontal scroll container with automatic overflow detection.
 * - Shows left/right scroll arrow buttons ONLY when content overflows horizontally.
 * - Never overlaps or obscures table cells, text, or document previews.
 * - Supports smooth touch/wheel/button scrolling across mobile, tablet, and desktop.
 */
export const HorizontalScrollContainer: React.FC<HorizontalScrollContainerProps> = ({
  children,
  className = '',
  scrollerClassName = '',
  contentClassName = '',
  ariaLabel = 'Konten dapat digeser horizontal',
  scrollStepPx = 280,
  controlsVariant = 'bar',
  hintLabel = 'Geser kanan/kiri untuk melihat seluruh kolom',
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [hasOverflow, setHasOverflow] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    const overflowing = maxScrollLeft > 4;
    setHasOverflow(overflowing);
    setCanScrollLeft(overflowing && el.scrollLeft > 2);
    setCanScrollRight(overflowing && el.scrollLeft < maxScrollLeft - 2);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    updateScrollState();
    const rafId = requestAnimationFrame(updateScrollState);

    const onScroll = () => updateScrollState();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateScrollState);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => updateScrollState());
      observer.observe(el);
      if (contentRef.current) {
        observer.observe(contentRef.current);
      }
    }

    return () => {
      cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScrollState);
      observer?.disconnect();
    };
  }, [updateScrollState]);

  const scrollByAmount = (direction: 'left' | 'right') => {
    const el = scrollerRef.current;
    if (!el) return;
    const dynamicStep = Math.max(180, Math.min(scrollStepPx, Math.round(el.clientWidth * 0.72)));
    el.scrollBy({
      left: direction === 'left' ? -dynamicStep : dynamicStep,
      behavior: 'smooth',
    });
  };

  if (controlsVariant === 'inline') {
    return (
      <div className={`flex items-center gap-1.5 min-w-0 max-w-full ${className}`}>
        {hasOverflow && (
          <button
            type="button"
            onClick={() => scrollByAmount('left')}
            disabled={!canScrollLeft}
            aria-label="Geser ke kiri"
            title="Geser ke kiri"
            className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200 bg-white text-slate-600 shadow-xs hover:bg-slate-50 hover:text-[#0065A4] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
        <div
          ref={scrollerRef}
          aria-label={ariaLabel}
          className={`flex-1 min-w-0 overflow-x-auto no-scrollbar scroll-smooth ${scrollerClassName}`}
        >
          <div ref={contentRef} className={`w-max min-w-full ${contentClassName}`}>
            {children}
          </div>
        </div>
        {hasOverflow && (
          <button
            type="button"
            onClick={() => scrollByAmount('right')}
            disabled={!canScrollRight}
            aria-label="Geser ke kanan"
            title="Geser ke kanan"
            className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200 bg-white text-slate-600 shadow-xs hover:bg-slate-50 hover:text-[#0065A4] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`min-w-0 max-w-full ${className}`}>
      {hasOverflow && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50/95 border-b border-slate-200/80 text-[11px] text-slate-500">
          <span className="truncate font-medium">{hintLabel}</span>
          <div className="inline-flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => scrollByAmount('left')}
              disabled={!canScrollLeft}
              aria-label="Geser tabel ke kiri"
              title="Geser ke kiri"
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-[#0065A4]/10 hover:text-[#0065A4] hover:border-[#0065A4]/30 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount('right')}
              disabled={!canScrollRight}
              aria-label="Geser tabel ke kanan"
              title="Geser ke kanan"
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-[#0065A4]/10 hover:text-[#0065A4] hover:border-[#0065A4]/30 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      <div
        ref={scrollerRef}
        aria-label={ariaLabel}
        className={`w-full overflow-x-auto dashboard-scroll scroll-smooth ${scrollerClassName}`}
      >
        <div ref={contentRef} className={`min-w-full w-max ${contentClassName}`}>
          {children}
        </div>
      </div>
    </div>
  );
};

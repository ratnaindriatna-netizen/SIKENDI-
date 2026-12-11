import React from 'react';
import { motion } from 'motion/react';

export interface HeroGlassPill {
  label: string;
  value: string | number;
}

interface PageHeroBannerProps {
  title: string;
  subtitle: string;
  greeting?: string;
  eyebrow?: string;
  icon?: React.ReactNode;
  pills?: HeroGlassPill[];
  actions?: React.ReactNode;
}

export const PageHeroBanner: React.FC<PageHeroBannerProps> = ({
  title,
  subtitle,
  greeting,
  eyebrow,
  icon,
  pills = [],
  actions,
}) => {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="relative overflow-hidden rounded-[22px] sm:rounded-[26px] bg-gradient-to-r from-[#0065A4]/92 via-[#0077B6]/88 to-[#00A63E]/86 backdrop-blur-2xl border border-white/45 p-4 sm:p-6 text-white shadow-[0_14px_40px_rgba(0,101,164,0.22),inset_0_1px_1px_rgba(255,255,255,0.45)]"
    >
      {/* Subtle translucent grid pattern */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hero-grid-pattern opacity-65"
      />

      {/* Specular top glass highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/75 to-transparent"
      />

      {/* Luminous Mayapada Light Ornaments */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-12 h-64 w-64 rounded-full bg-white/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-1/4 h-56 w-56 rounded-full bg-sky-300/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 right-1/4 h-44 w-44 rounded-full bg-emerald-300/25 blur-3xl"
      />

      <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-4 sm:gap-5">
        <div className="min-w-0 max-w-2xl">
          {eyebrow && (
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-white/18 backdrop-blur-md border border-white/30 px-3 py-1 text-[11px] font-semibold tracking-wide text-white shadow-sm max-w-full">
              {icon}
              <span className="truncate">{eyebrow}</span>
            </div>
          )}
          {greeting && (
            <p
              title={greeting}
              className="mb-1 text-sm sm:text-[15px] font-semibold text-sky-100/95 break-words"
            >
              {greeting}
            </p>
          )}
          <h1 className="text-xl sm:text-2xl md:text-[28px] font-extrabold tracking-tight text-white leading-tight text-balance drop-shadow-[0_1px_2px_rgba(0,60,110,0.2)]">
            {title}
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-sky-50/92 leading-relaxed">{subtitle}</p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap xl:flex-col xl:items-end gap-3 shrink-0">
          {pills.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {pills.map((pill) => (
                <div
                  key={pill.label}
                  className="inline-flex items-center gap-2 rounded-full bg-white/18 backdrop-blur-md border border-white/30 px-3.5 py-1.5 text-xs text-white shadow-sm"
                >
                  <span className="text-sky-50/90 font-medium">{pill.label}</span>
                  <span className="font-mono font-bold text-white tabular-nums">{pill.value}</span>
                </div>
              ))}
            </div>
          )}

          {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
        </div>
      </div>
    </motion.section>
  );
};

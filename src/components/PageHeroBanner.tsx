import React, { useId } from 'react';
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
  const uid = useId().replace(/:/g, '');
  const ribbonAId = `heroRibbonA-${uid}`;
  const ribbonBId = `heroRibbonB-${uid}`;

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="sikendi-banner-surface relative overflow-hidden rounded-[22px] sm:rounded-[26px] border border-white/35 p-4 sm:p-6 text-white"
    >
      {/* Subtle organic curved cyan-teal ribbons on right side matching SIKENDI reference */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 220"
        preserveAspectRatio="none"
        className="pointer-events-none select-none absolute inset-0 z-0 h-full w-full"
        fill="none"
      >
        <defs>
          <linearGradient id={ribbonAId} x1="45%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#1F7BC4" stopOpacity="0.06" />
            <stop offset="48%" stopColor="#0EA5C6" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#18B8B0" stopOpacity="0.44" />
          </linearGradient>
          <linearGradient id={ribbonBId} x1="55%" y1="100%" x2="100%" y2="15%">
            <stop offset="0%" stopColor="#0EA5C6" stopOpacity="0.04" />
            <stop offset="52%" stopColor="#14A3A0" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#5EEAD4" stopOpacity="0.34" />
          </linearGradient>
        </defs>
        <path
          d="M540 220 C670 195, 795 102, 955 56 C1050 28, 1135 20, 1200 22 L1200 220 Z"
          fill={`url(#${ribbonAId})`}
        />
        <path
          d="M680 220 C800 184, 920 126, 1065 92 C1120 79, 1165 76, 1200 78 L1200 220 Z"
          fill={`url(#${ribbonBId})`}
        />
      </svg>

      {/* Specular top glass highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-px bg-gradient-to-r from-transparent via-white/70 to-transparent"
      />

      {/* Luminous Deep Blue -> Teal Light Ornaments */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-12 z-0 h-64 w-64 rounded-full bg-teal-300/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-1/4 z-0 h-56 w-56 rounded-full bg-sky-400/18 blur-3xl"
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

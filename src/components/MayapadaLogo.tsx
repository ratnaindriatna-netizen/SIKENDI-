import React, { useState } from 'react';

interface MayapadaLogoProps {
  variant?: 'full' | 'mark' | 'sidebar';
  className?: string;
}

const OFFICIAL_LOGO_URL = '/assets/aistudio/LOGO_684a4f40.png';

/**
 * Crisp SVG fallback of the signature Mayapada dual-arc heart/wing emblem
 * in official Mayapada Blue (#0065A4) and Mayapada Green (#00A63E).
 */
export const MayapadaWingMark: React.FC<{ className?: string }> = ({ className = 'w-9 h-7' }) => (
  <svg
    viewBox="0 0 120 88"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Left Mayapada Blue Wing / Heart Arc */}
    <path
      d="M54.5 34.5C40.5 22.2 14.5 16.4 5.8 24.4C-2.8 32.3 10.6 55.4 33.8 66.2C48.5 73.1 65.5 75.5 77.2 74.6C65.2 71.1 50.8 64.2 42.1 55.1C33.4 46 31.8 36.2 38.4 33.6C44.5 31.2 51.2 33.6 54.5 34.5Z"
      fill="#0065A4"
    />
    {/* Right Mayapada Green Wing / Heart Arc */}
    <path
      d="M54.5 34.5C61.2 16.5 79.4 2.4 91.6 4.1C103.8 5.8 97.6 33.4 81.8 53.5C69.4 69.3 49.4 79.8 37.8 83.2C48.6 74.8 61.5 61.5 67.6 48.2C73.2 36 72.1 26.8 66.2 26.2C61.1 25.7 56.8 30.8 54.5 34.5Z"
      fill="#00A63E"
    />
  </svg>
);

export const MayapadaLogo: React.FC<MayapadaLogoProps> = ({
  variant = 'sidebar',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (variant === 'mark') {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-[16px] bg-white/95 border border-white shadow-[0_6px_20px_rgba(0,101,164,0.14),inset_0_1px_1px_rgba(255,255,255,1)] p-2 ${className}`}
      >
        <MayapadaWingMark className="w-8 h-6" />
      </div>
    );
  }

  if (variant === 'full') {
    return (
      <div
        className={`inline-flex items-center gap-3 rounded-[22px] bg-white/90 backdrop-blur-xl border border-white/95 px-4 py-2.5 shadow-[0_8px_28px_rgba(0,101,164,0.12),inset_0_1px_1px_rgba(255,255,255,1)] ${className}`}
      >
        {!imgFailed ? (
          <img
            src={OFFICIAL_LOGO_URL}
            alt="Mayapada Hospital — Experience Better Care"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-10 sm:h-11 w-auto object-contain select-none"
          />
        ) : (
          <div className="flex items-center gap-2.5">
            <MayapadaWingMark className="w-10 h-8 shrink-0" />
            <div className="leading-none">
              <p className="text-lg font-extrabold tracking-tight text-[#0065A4]">
                mayapada hospital
              </p>
              <p className="text-[11px] font-semibold italic text-[#00A63E] mt-0.5">
                Experience Better Care
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Sidebar / Header lockup: crisp white glass tile containing official Mayapada mark + MHKN QR Portal title
  return (
    <div className={`flex items-center gap-3 min-w-0 ${className}`}>
      <div className="shrink-0 rounded-[16px] bg-white/95 border border-white p-1.5 shadow-[0_6px_18px_rgba(0,101,164,0.14),inset_0_1px_1px_rgba(255,255,255,1)] flex items-center justify-center">
        {!imgFailed ? (
          <img
            src={OFFICIAL_LOGO_URL}
            alt="Mayapada Hospital Kuningan"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-7 w-auto max-w-[92px] object-contain object-left select-none"
          />
        ) : (
          <MayapadaWingMark className="w-8 h-6" />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-[14px] font-extrabold tracking-tight text-[#0065A4] leading-tight truncate">
          QR Portal
        </p>
        <p className="text-[10.5px] font-semibold text-slate-600 truncate leading-tight mt-0.5">
          Mayapada Hospital Kuningan
        </p>
        <p className="text-[9.5px] font-semibold italic text-[#00A63E] truncate leading-tight mt-0.5">
          Experience Better Care
        </p>
      </div>
    </div>
  );
};

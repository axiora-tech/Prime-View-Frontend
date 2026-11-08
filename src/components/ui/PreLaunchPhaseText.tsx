'use client';

import React from 'react';

interface PreLaunchPhaseTextProps {
  className?: string;
}

export const PreLaunchPhaseText: React.FC<PreLaunchPhaseTextProps> = ({ className = '' }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/95 backdrop-blur-md border border-[#2E6A4F]/35 shadow-[0_2px_10px_rgba(0,0,0,0.12),0_0_12px_rgba(37,211,102,0.3)] font-sans font-extrabold text-[11px] sm:text-xs uppercase tracking-wider text-[#12372A] select-none ${className}`}
    >
      {/* Vibrant Pulsing Green Live Radar Dot */}
      <span className="relative flex h-2 w-2 shrink-0">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#25D366] shadow-[0_0_6px_rgba(37,211,102,0.8)]" />
      </span>
      <span className="whitespace-nowrap drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)]">Pre-Launch Phase</span>
    </span>
  );
};

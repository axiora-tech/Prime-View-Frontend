'use client';

import React from 'react';

interface PreLaunchPhaseTextProps {
  className?: string;
}

export const PreLaunchPhaseText: React.FC<PreLaunchPhaseTextProps> = ({ className = '' }) => {
  return (
    <span
      className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-full bg-black/45 backdrop-blur-md border border-[#F6D072]/50 shadow-[0_0_12px_rgba(246,208,114,0.35)] font-sans font-extrabold text-[10px] sm:text-[10.5px] uppercase tracking-wider text-[#FDE68A] select-none animate-pulse motion-reduce:animate-none ${className}`}
      style={{
        textShadow: '0 0 8px rgba(253, 230, 138, 0.8), 0 0 16px rgba(246, 208, 114, 0.5)',
      }}
    >
      <span className="whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">Pre-Launch Phase</span>
    </span>
  );
};

'use client';

import React from 'react';

interface PreLaunchPhaseTextProps {
  className?: string;
}

export const PreLaunchPhaseText: React.FC<PreLaunchPhaseTextProps> = ({ className = '' }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-sans font-bold uppercase tracking-wider text-amber-300 drop-shadow-[0_0_12px_rgba(245,158,11,0.85)] animate-pulse motion-reduce:animate-none select-none ${className}`}
      style={{
        textShadow: '0 0 10px rgba(251, 191, 36, 0.8), 0 0 20px rgba(245, 158, 11, 0.5)',
      }}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)] motion-reduce:animate-none" />
      <span>Pre-Launch Phase</span>
    </span>
  );
};

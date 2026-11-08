'use client';

import React from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';

export const RomanBuildersFloatingButton: React.FC = () => {
  const pathname = usePathname();

  // Hide floating button completely on both Admin and Member Portals
  if (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/society-members')
  ) {
    return null;
  }

  return (
    <a
      id="global-roman-builders-fab"
      href="http://romanbuilders.pk/"
      target="_blank"
      rel="noopener noreferrer"
      className="no-print print:hidden fixed bottom-24 right-6 z-50 flex items-center justify-center w-14 h-14 bg-white hover:bg-neutral-50 text-neutral-900 rounded-full border border-[#E2D6C3] shadow-[0_6px_24px_rgba(0,0,0,0.14)] hover:shadow-[0_8px_30px_rgba(46,106,79,0.3)] hover:border-[#2E6A4F] transition-all duration-300 ease-out hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6A4F]"
      aria-label="Visit Roman Builders"
      title="Visit Roman Builders"
    >
      <div className="relative w-8 h-8 flex items-center justify-center">
        <Image
          src="/new assests/client-update-nov/roman-builders-icon.webp"
          alt="Roman Builders"
          fill
          sizes="32px"
          className="object-contain"
        />
      </div>
    </a>
  );
};

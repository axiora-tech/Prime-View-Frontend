'use client';

import React from 'react';
import { SOCIETY_CONTACT } from '@/lib/constants/societyContact';

export const INSTALLMENT_PLAN_TITLE = 'INSTALLMENT PLAN';
export const DEFAULT_RECEIPT_TITLE = 'PAYMENT RECEIPT';

export interface SocietyLetterheadProps {
  badgeMain?: string;
  badgeSub?: string;
  title?: string;
  showDividers?: boolean;
  className?: string;
}

export const SocietyLetterhead: React.FC<SocietyLetterheadProps> = ({
  badgeMain = 'ADMIN COPY',
  badgeSub = '(OFFICIAL VERIFIED RECEIPT)',
  title = DEFAULT_RECEIPT_TITLE,
  showDividers = true,
  className = '',
}) => {
  return (
    <div className={`relative shrink-0 ${className}`}>
      <div className="flex items-start justify-between gap-2">
        {/* Left logo: Prime View laurel brand emblem */}
        <div className="w-24 shrink-0 flex items-center justify-center pt-0.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/new%20assests/updated%20Logo/prime-view-main-brand-logo.png"
            alt="Prime View Official Brand Mark"
            className="h-[74px] w-auto object-contain block"
            onError={(e) => {
              e.currentTarget.src = '/invoice/prime-view-main-brand-logo.png';
            }}
          />
        </div>

        {/* Center: EXACT TEXT
            PRIME VIEW COOPERATIVE HOUSING SOCIETY
            Head Office & Site Office lines with phones */}
        <div className="grow text-center px-1">
          <h1 className="font-serif font-black text-2xl tracking-[0.14em] text-[#1c3829] leading-tight">
            {SOCIETY_CONTACT.name.toUpperCase()}
          </h1>
          <div className="text-[10px] font-semibold text-[#2d5a3f] mt-1 space-y-0.5 leading-normal">
            <div>
              <strong>Head Office:</strong> {SOCIETY_CONTACT.headOffice}
            </div>
            <div>
              <strong>Site Office:</strong> {SOCIETY_CONTACT.siteOffice}
            </div>
            <div>
              <strong>Phones:</strong> {SOCIETY_CONTACT.phones}
            </div>
          </div>

          {/* Decorative mountain icon line below society header */}
          <div className="flex items-center justify-center gap-2 mt-1 w-48 mx-auto">
            <div className="h-[1px] bg-amber-700/50 grow" />
            <svg
              className="w-5 h-3 text-amber-700/80 shrink-0"
              viewBox="0 0 24 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 12 L7 4 L11 9 L15 2 L22 12" />
            </svg>
            <div className="h-[1px] bg-amber-700/50 grow" />
          </div>
        </div>

        {/* Right logo: Co-operative Department KPK mark + Badge */}
        <div className="w-28 shrink-0 flex flex-col items-center pt-0.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/new%20assests/updated%20Logo/cooperative-department-kpk-logo.png"
            alt="Co-operative Department KPK"
            className="h-[68px] w-auto object-contain block"
            onError={(e) => {
              e.currentTarget.src = '/invoice/cooperative-department-kpk-logo.png';
            }}
          />
          {badgeMain && (
            <div
              className="mt-1 px-2.5 py-0.5 rounded-full border border-slate-400 text-center shadow-2xs w-full max-w-[125px]"
              style={{
                backgroundColor: '#f1f5f1',
                borderColor: '#94a3b8',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <div className="text-[8px] font-black tracking-wider leading-tight text-[#1c3829] uppercase">
                {badgeMain}
              </div>
              {badgeSub && (
                <div className="text-[6.5px] font-bold text-slate-600 tracking-tight leading-tight uppercase">
                  {badgeSub}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Title pill with side divider lines */}
      {title && (
        <div className="flex items-center justify-center gap-3 my-1.5">
          {showDividers && (
            <div className="h-[1.5px] bg-gradient-to-r from-transparent via-amber-700/40 to-amber-700/70 w-24" />
          )}
          <div
            className="px-7 py-0.5 rounded-full bg-[#edf2ec] border border-[#c6d7c4] shadow-2xs"
            style={{
              backgroundColor: '#edf2ec',
              borderColor: '#c6d7c4',
              WebkitPrintColorAdjust: 'exact',
              printColorAdjust: 'exact',
            }}
          >
            <span className="font-serif font-black text-base sm:text-lg tracking-[0.2em] text-[#1a3826]">
              {title}
            </span>
          </div>
          {showDividers && (
            <div className="h-[1.5px] bg-gradient-to-l from-transparent via-amber-700/40 to-amber-700/70 w-24" />
          )}
        </div>
      )}
    </div>
  );
};


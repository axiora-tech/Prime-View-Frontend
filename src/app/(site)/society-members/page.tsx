"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { membershipCriteriaList } from "@/data/team";
import { Search, CheckCircle2, LogIn } from "lucide-react";

export default function SocietyMembersPage() {
  const [searchTerm, setSearchTerm] = useState("");

  const filteredCriteria = membershipCriteriaList.filter((item) =>
    item.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="bg-[#F8F7F5] text-[#151914] min-h-screen">
      {/* ── HERO HEADER (SAME AS OUR PLANS PAGE) ── */}
      <div className="relative pt-28 sm:pt-36 pb-20 sm:pb-24 lg:pb-32 px-6 sm:px-8 lg:px-12 text-center overflow-hidden w-full">
        {/* Hero Background — Mountain Valley Landscape */}
        <div className="absolute inset-0 z-0">
          <Image
            src="/new assests/our plan assests/hero background.jpeg?v=2"
            alt="Prime View Society Members Hero Background"
            fill
            priority
            className="object-cover object-center"
            sizes="100vw"
          />
          {/* Gradient: dark at top for text, fades to cream at bottom */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to bottom, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.15) 45%, rgba(248,247,245,0.7) 80%, #F8F7F5 100%)',
            }}
          />
        </div>

        <div className="relative z-10 max-w-4xl mx-auto space-y-4">
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl text-white tracking-tight font-bold leading-[1.05] uppercase drop-shadow-[0_2px_16px_rgba(0,0,0,0.85)]">
            Society Members
          </h1>
          <p className="text-white/90 text-sm sm:text-base font-medium drop-shadow-[0_1px_8px_rgba(0,0,0,0.8)] tracking-wide max-w-2xl mx-auto leading-relaxed">
            Eligibility Rules, Society Bylaws &amp; Member File Verification
          </p>
        </div>
      </div>

      <div className="pb-20 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 sm:space-y-10 relative z-10 -mt-12 sm:-mt-18 lg:-mt-24">

        {/* Main Content Container */}
        <div className="bg-[#FAF9F7] rounded-3xl sm:rounded-[2rem] border border-black/[0.08] p-4 sm:p-6 md:p-8 space-y-6 shadow-[0_12px_40px_rgba(0,0,0,0.06)]">

          {/* Verbatim Eligibility Bullet Points */}
          <div className="space-y-4 pt-2">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-black/[0.06] pb-3">
              <h3 className="font-display text-lg font-bold text-[#151914] w-full md:w-auto">
                Membership Eligibility Criteria
              </h3>
              <Link
                href="/society-members/login"
                className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#43612B] hover:bg-[#344d21] text-white font-semibold text-xs tracking-wide shadow-[0_4px_20px_rgba(0,0,0,0.15)] transition-all min-h-[44px]"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Member Portal Login</span>
              </Link>
            </div>
            {filteredCriteria.length > 0 ? (
              <ul className="space-y-3">
                {filteredCriteria.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 bg-white p-4 rounded-xl border border-black/[0.06] shadow-xs"
                  >
                    <CheckCircle2 className="w-5 h-5 text-[#43612B] shrink-0 mt-0.5" />
                    <span className="text-xs sm:text-sm text-[#151914] leading-relaxed font-medium">
                      {item}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#6B7462] py-6 text-center">
                No matching membership guidelines found for &ldquo;{searchTerm}&rdquo;.
              </p>
            )}
          </div>
        </div>

        {/* Bylaws Regulatory Footer Box - same inset, radius, and border as criteria card */}
        <div className="bg-[#FAF9F7] rounded-3xl sm:rounded-[2rem] border border-black/[0.08] p-4 sm:p-6 md:p-8 text-xs text-[#6B7462] space-y-1 shadow-[0_12px_40px_rgba(0,0,0,0.06)]">
          <p className="font-bold text-[#151914] font-sans uppercase tracking-wider text-[11px]">
            PrimeView Cooperative Housing Society
          </p>
          <p className="leading-relaxed">
            Membership applications and file allotment transfers are processed strictly according to the Co-operative Societies Act 1925 (Amended 2020) &amp; Co-operative Societies Rules 1927.
          </p>
        </div>
      </div>
    </div>
  );
}

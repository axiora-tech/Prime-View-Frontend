import React from "react";
import Image from "next/image";
import Link from "next/link";
import { pagesData } from "@/data/pages";
import {
  Compass,
  Building,
  Zap,
  ShieldCheck,
  HardHat,
  Layers,
  ArrowRight,
  Sparkles,
} from "lucide-react";

export const metadata = {
  title: pagesData["engineering-development"]?.title || "Engineering & Development - Prime View Housing Society",
  description:
    pagesData["engineering-development"]?.description ||
    "Town planning, civil infrastructure, and sustainable community engineering at Prime View Abbottabad.",
};

const pillars = [
  {
    icon: Compass,
    title: "Town Planning & Master Design",
    description:
      "Precision spatial layout conforming to statutory master planning bylaws, featuring scenic view corridors, generous open green spaces, an 80-foot central boulevard, and optimized vehicular circulation.",
  },
  {
    icon: Building,
    title: "Civil & Structural Engineering",
    description:
      "Advanced hillside civil works, rigorous cut-and-fill slope stabilization, engineered retaining structures, and road grading tailored to the natural topography of Tata Suchian, Havelian.",
  },
  {
    icon: Zap,
    title: "Smart Utilities & Modern Systems",
    description:
      "Underground electrical distribution network, multi-tiered potable water filtration reservoirs, gravity-assisted stormwater drainage, and eco-conscious sewage treatment infrastructure.",
  },
  {
    icon: ShieldCheck,
    title: "Quality Assurance & Compliance",
    description:
      "Strict conformance with C&W building standards, seismic building safety codes, soil compaction load testing, and comprehensive environmental impact assessment (EIA) protocols.",
  },
];

export default function EngineeringDevelopmentPage() {
  return (
    <div className="bg-[#F8F7F5] text-[#151914] min-h-screen">
      {/* ── HERO HEADER (MATCHES TEAM CATEGORY STYLE) ── */}
      <div className="relative pt-28 sm:pt-36 pb-16 sm:pb-20 lg:pb-24 px-6 sm:px-8 lg:px-12 text-center overflow-hidden w-full">
        {/* Hero Background — Mountain Valley Landscape */}
        <div className="absolute inset-0 z-0">
          <Image
            src="/new assests/our plan assests/hero background.jpeg?v=2"
            alt="Prime View Engineering & Development Hero Background"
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
                "linear-gradient(to bottom, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.15) 45%, rgba(248,247,245,0.7) 80%, #F8F7F5 100%)",
            }}
          />
        </div>

        <div className="relative z-10 max-w-4xl mx-auto space-y-4">
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl text-white tracking-tight font-bold leading-[1.05] uppercase drop-shadow-[0_2px_16px_rgba(0,0,0,0.85)]">
            Engineering &amp; Development
          </h1>
          <p className="text-white/90 text-sm sm:text-base font-medium drop-shadow-[0_1px_8px_rgba(0,0,0,0.8)] tracking-wide max-w-2xl mx-auto leading-relaxed">
            Town Planning, Civil Infrastructure &amp; Sustainable Community Architecture
          </p>
        </div>
      </div>

      {/* ── MAIN CONTENT SECTION ── */}
      <div className="pb-24 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 -mt-6 sm:-mt-8 lg:-mt-10 space-y-8">
        {/* Core Narrative Card */}
        <div className="bg-[#F6F3EA] rounded-[22px] border border-[#E4DCC8] shadow-[0_16px_45px_rgba(20,28,24,0.08)] p-6 sm:p-9 md:p-12 relative overflow-hidden">
          <div className="relative z-10 max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1C3D32]/5 border border-[#1C3D32]/15 text-[#1C3D32] text-xs font-semibold uppercase tracking-wider mb-4">
              <HardHat className="w-3.5 h-3.5 text-[#A6843D]" />
              Infrastructure Division Overview
            </div>

            <h2
              className="text-2xl sm:text-3xl md:text-4xl font-semibold text-[#1C3D32] mb-4 tracking-tight leading-tight"
              style={{
                fontFamily:
                  "var(--font-cormorant), 'Cormorant Garamond', Georgia, serif",
              }}
            >
              Building a Resilient, Modern &amp; Naturally Integrated Community
            </h2>

            <p className="text-[#5E6862] text-sm sm:text-base leading-relaxed mb-4">
              The Engineering &amp; Development division oversees the holistic
              physical execution of PrimeView Cooperative Housing Society.
              Positioned in the panoramic landscape of Havelian, Abbottabad, our
              engineering roadmap harmonizes state-of-the-art municipal
              infrastructure with the pristine natural environment.
            </p>
            <p className="text-[#5E6862] text-sm sm:text-base leading-relaxed">
              Every phase—from initial geotechnical soil mechanics, topographic
              surveying, and slope stability modeling to road sub-base
              compaction, underground utility conduit placement, and rainwater
              harvesting channels—is executed under certified civil standards and
              independent quality audits.
            </p>
          </div>
        </div>

        {/* 4 Pillars Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          {pillars.map((pillar, idx) => {
            const Icon = pillar.icon;
            return (
              <div
                key={idx}
                className="bg-[#FAF9F5] rounded-[20px] p-6 sm:p-7 border border-[#E4DCC8] shadow-xs hover:shadow-md transition-all duration-300 flex flex-col justify-between"
              >
                <div>
                  <div className="w-12 h-12 rounded-2xl bg-[#1C3D32]/5 border border-[#1C3D32]/10 flex items-center justify-center text-[#1C3D32] mb-4">
                    <Icon className="w-6 h-6 stroke-[1.8]" />
                  </div>
                  <h3
                    className="text-xl sm:text-2xl font-semibold text-[#1C3D32] mb-2 tracking-tight"
                    style={{
                      fontFamily:
                        "var(--font-cormorant), 'Cormorant Garamond', Georgia, serif",
                    }}
                  >
                    {pillar.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#5E6862] leading-relaxed">
                    {pillar.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Notice Card: Engineering Profiles Under Cataloging */}
        <div className="bg-[#1C3D32] text-white rounded-[22px] p-6 sm:p-8 md:p-10 relative overflow-hidden shadow-lg border border-[#C4A265]/30">
          <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E5D7B7] uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5 text-[#C4A265]" />
                Team Profiles in Progress
              </div>
              <h3
                className="text-2xl sm:text-3xl font-semibold text-white tracking-tight"
                style={{
                  fontFamily:
                    "var(--font-cormorant), 'Cormorant Garamond', Georgia, serif",
                }}
              >
                Engineering &amp; Technical Consultants Directory
              </h3>
              <p className="text-white/80 text-xs sm:text-sm leading-relaxed">
                Individual profiles of our principal civil consultants, town
                planners, site supervisors, and technical advisors are being
                compiled and will be published here upon regulatory approval.
              </p>
            </div>

            <Link
              href="/map-2"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#C4A265] text-[#151914] text-xs sm:text-sm font-bold hover:bg-[#d4b478] transition-colors shrink-0 shadow-sm"
            >
              <span>Explore Master Plan</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Quick Team Category Switcher */}
        <div className="pt-6 border-t border-black/[0.08] flex flex-wrap items-center justify-center gap-2 sm:gap-3 text-xs font-semibold text-[#1C3D32]">
          <span className="text-[#85724C] uppercase tracking-wider text-[11px] mr-2">
            Team Categories:
          </span>
          <Link
            href="/owners"
            className="px-3.5 py-1.5 rounded-full bg-white border border-[#E4DCC8] hover:bg-[#1C3D32] hover:text-white transition-colors"
          >
            Managing Committee
          </Link>
          <Link
            href="/marketing-sales-partner"
            className="px-3.5 py-1.5 rounded-full bg-white border border-[#E4DCC8] hover:bg-[#1C3D32] hover:text-white transition-colors"
          >
            Marketing Partner
          </Link>
          <Link
            href="/legal-team"
            className="px-3.5 py-1.5 rounded-full bg-white border border-[#E4DCC8] hover:bg-[#1C3D32] hover:text-white transition-colors"
          >
            Legal Team
          </Link>
          <Link
            href="/society-members"
            className="px-3.5 py-1.5 rounded-full bg-white border border-[#E4DCC8] hover:bg-[#1C3D32] hover:text-white transition-colors"
          >
            Society Members
          </Link>
          <Link
            href="/software-developers"
            className="px-3.5 py-1.5 rounded-full bg-white border border-[#E4DCC8] hover:bg-[#1C3D32] hover:text-white transition-colors"
          >
            Software Developers
          </Link>
        </div>
      </div>
    </div>
  );
}


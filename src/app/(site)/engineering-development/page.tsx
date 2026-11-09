import React from "react";
import Image from "next/image";
import { pagesData } from "@/data/pages";
import { TeamBentoGrid } from "@/components/sections/TeamBentoGrid";
import { executiveTeamProfiles } from "@/data/team";

export const metadata = {
  title: pagesData["engineering-development"]?.title || "Engineering & Development - Prime View Housing Society",
  description:
    pagesData["engineering-development"]?.description ||
    "Town planning, civil infrastructure, and sustainable community engineering at Prime View Abbottabad.",
};

export default function EngineeringDevelopmentPage() {
  const engineeringList = executiveTeamProfiles.filter(
    (m) => m.category === "Engineering & Development"
  );

  return (
    <div className="bg-[#F8F7F5] text-[#151914] min-h-screen">
      {/* ── HERO HEADER (SAME AS OTHER TEAM CATEGORIES) ── */}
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

      <div className="pb-20 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 -mt-6 sm:-mt-8 lg:-mt-10">
        {/* Bento Grid (ready for cards once added) */}
        <TeamBentoGrid members={engineeringList} />
      </div>
    </div>
  );
}

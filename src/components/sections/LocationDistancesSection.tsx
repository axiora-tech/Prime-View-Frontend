"use client";

import React from "react";
import Image from "next/image";
import { ScrollReveal } from "@/components/ui/ScrollReveal";

export const LocationDistancesSection: React.FC = () => {
  return (
    <section className="pt-8 sm:pt-12 pb-8 sm:pb-12 bg-soft-white relative overflow-hidden border-t border-stone">
      {/* Header Area */}
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 mb-8 sm:mb-10 text-center relative z-20">
        <ScrollReveal
          variant="blur-word"
          className="font-display text-4xl sm:text-5xl lg:text-6xl font-black text-charcoal tracking-tight"
        >
          Where Convenience Meets Home
        </ScrollReveal>
        <p className="mt-4 font-sans text-sm sm:text-base text-charcoal/85 max-w-2xl mx-auto">
          Just minutes away from the Motorway, Railway Station, and major city hubs.
        </p>
      </div>

      {/* Map Diagram Area — Rounded Container with PrimeView Distance Map */}
      <div className="px-4 sm:px-6 lg:px-8 max-w-[1300px] mx-auto">
        <div className="relative w-full aspect-[1684/1191] bg-[#FAF9F7] rounded-3xl sm:rounded-[2.5rem] overflow-hidden border border-black/[0.08] shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
          <Image
            src="/new assests/client-update-nov/primeview-map-distance.webp"
            alt="Prime View Location and Distance Map — Where Convenience Meets Home"
            fill
            sizes="(max-width: 1300px) 100vw, 1300px"
            className="object-cover w-full h-full"
            priority
          />
        </div>
      </div>
    </section>
  );
};

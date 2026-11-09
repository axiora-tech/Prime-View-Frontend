"use client";

import React from "react";
import Image from "next/image";
import {
  MapPin,
  Navigation,
  Building2,
  Map as MapIcon,
  MountainSnow,
  ArrowRight,
  Maximize2,
} from "lucide-react";

// Highway / Expressway icon matching the reference design
const HighwayRoadIcon: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M4 21L8 3H10L7.2 21H4ZM14 3H16L20 21H16.8L14 3ZM11 5H13V8H11V5ZM11 11H13V15H11V11ZM11 18H13V22H11V18Z" />
  </svg>
);

// Railway Station Train icon matching the design system
const RailwayStationIcon: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M4 15.5C4 17.43 5.57 19 7.5 19L6 20.5V21H18V20.5L16.5 19C18.43 19 20 17.43 20 15.5V5C20 2.5 16.42 2 12 2C7.58 2 4 2.5 4 5V15.5ZM12 4C16.5 4 18 4.42 18 5.5V10H6V5.5C6 4.42 7.5 4 12 4ZM7.5 17C6.67 17 6 16.33 6 15.5C6 14.67 6.67 14 7.5 14C8.33 14 9 14.67 9 15.5C9 16.33 8.33 17 7.5 17ZM16.5 17C15.67 17 15 16.33 15 15.5C15 14.67 15.67 14 16.5 14C17.33 14 18 14.67 18 15.5C18 16.33 17.33 17 16.5 17ZM6 12H18V13H6V12Z" />
  </svg>
);

export const LocationMapCard: React.FC = () => {
  const coordinates = "34.065722,73.196583";
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${coordinates}`;
  const mapImagePng = "/new assests/client-update-nov/prime-view-distance-map.png";
  const mapImageWebp = "/new assests/client-update-nov/prime-view-distance-map.webp";

  const landmarks = [
    {
      title: "Abbottabad Havelian Interchange",
      duration: "05 km",
      icon: HighwayRoadIcon,
    },
    {
      title: "GT Road",
      duration: "02 km",
      icon: HighwayRoadIcon,
    },
    {
      title: "Havelian City",
      duration: "04 km",
      icon: Building2,
    },
    {
      title: "Havelian Railway Station",
      duration: "04 km",
      icon: RailwayStationIcon,
    },
    {
      title: "Abbottabad City",
      duration: "12 km",
      icon: Building2,
    },
    {
      title: "Nathia Gali",
      duration: "35 km",
      icon: MountainSnow,
    },
    {
      title: "Haripur City",
      duration: "15 km",
      icon: Building2,
    },
  ];

  return (
    <div className="w-full space-y-8 sm:space-y-10">
      {/* ── MAIN LOCATION CARD (DESTINATION DISTANCES MAP) ── */}
      <div className="bg-white rounded-3xl p-4 sm:p-7 lg:p-8 border border-[#E4EAE1] shadow-[0_12px_40px_rgba(0,0,0,0.06)] space-y-5 sm:space-y-6">
        
        {/* Card Header: Title, Subtitle, and Action Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#F0F3EE] pb-5">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-full bg-[#1C3E24] text-white flex items-center justify-center shrink-0 shadow-sm">
              <MapPin className="w-5 h-5 fill-white text-[#1C3E24]" />
            </div>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#182315] tracking-tight">
                Prime View Abbottabad Location
              </h2>
              <p className="font-sans text-xs sm:text-sm text-[#647160] mt-0.5">
                Tata Suchian, Havelian, PrimeView Cooperative Housing Society, Khyber Pakhtunkhwa
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
            <a
              href={mapImagePng}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-[#FAFBF9] hover:bg-[#F3F8F1] text-[#1C3E24] border border-[#D5E3D2] text-xs sm:text-sm font-semibold px-4 py-2.5 rounded-full transition-all duration-200 shadow-2xs hover:shadow-xs group"
            >
              <Maximize2 className="w-3.5 h-3.5 group-hover:scale-110 transition-transform" />
              <span>View Full HD Map</span>
            </a>
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 bg-[#1C3E24] hover:bg-[#15301B] active:scale-[0.98] text-white text-xs sm:text-sm font-semibold px-5 py-2.5 rounded-full shadow-[0_4px_14px_rgba(28,62,36,0.25)] transition-all duration-200 group"
            >
              <Navigation className="w-3.5 h-3.5 fill-current text-white -rotate-45 group-hover:translate-x-0.5 transition-transform" />
              <span>Get Directions</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </a>
          </div>
        </div>

        {/* Map Image Graphic Display */}
        <div className="relative w-full rounded-2xl overflow-hidden border border-black/[0.08] bg-[#FAF9F5] shadow-xs">
          <a
            href={mapImagePng}
            target="_blank"
            rel="noopener noreferrer"
            className="block relative w-full group cursor-zoom-in"
            title="Click to view full high-resolution map"
          >
            <Image
              src={mapImageWebp}
              alt="PrimeView Destination Distances Map — Approximate Distances From PrimeView Co-operative Housing Society"
              width={2526}
              height={1786}
              priority
              className="w-full h-auto object-contain transition-transform duration-500 group-hover:scale-[1.008]"
              sizes="(max-width: 1200px) 100vw, 1200px"
            />
            {/* Hover overlay hint */}
            <div className="absolute bottom-3 right-3 bg-black/65 backdrop-blur-sm text-white text-xs font-medium px-3.5 py-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center gap-1.5 pointer-events-none shadow-md">
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Click to open full size</span>
            </div>
          </a>
        </div>

      </div>

      {/* ── NEARBY LANDMARKS SECTION ── */}
      <div className="space-y-4 pt-2">
        {/* Landmarks Header */}
        <div className="flex items-start gap-3">
          <div className="mt-0.5 text-[#1C3E24]">
            <MapIcon className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-display text-xl sm:text-2xl font-bold text-[#182315] tracking-tight">
              Nearby Landmarks &amp; Destination Distances
            </h3>
            <p className="font-sans text-xs sm:text-sm text-[#647160] mt-0.5">
              Key regional destinations and approximate travel distances from PrimeView Co-operative Housing Society.
            </p>
          </div>
        </div>

        {/* 7 Landmark Cards - Responsive Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-3 sm:gap-4 pt-2">
          {landmarks.map((item, index) => {
            const Icon = item.icon;
            return (
              <div
                key={index}
                className="bg-[#FAFBF9] hover:bg-white rounded-2xl p-3.5 sm:p-5 border border-[#E4EAE1] hover:border-[#1C3E24]/30 hover:shadow-md transition-all duration-200 flex flex-col items-center justify-between text-center min-h-[155px] h-full group"
              >
                <div className="text-[#1C3E24] mb-2 group-hover:scale-110 transition-transform duration-200 shrink-0">
                  <Icon className="w-6 h-6" />
                </div>
                <div className="my-auto flex items-center justify-center min-h-[40px] w-full px-1">
                  <h4 className="font-bold text-xs sm:text-[13px] text-[#182315] leading-snug break-words">
                    {item.title}
                  </h4>
                </div>
                <span className="text-xs sm:text-[13px] font-bold text-[#1C3E24] bg-[#EAF2E8] border border-[#D5E3D2] px-3 py-1 rounded-full mt-auto tracking-wide">
                  {item.duration}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

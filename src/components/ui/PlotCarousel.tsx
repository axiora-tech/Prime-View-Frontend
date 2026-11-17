"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Calendar,
  Clock,
  KeyRound,
  ArrowUpRight,
} from "lucide-react";
import { normalizePlanCardImage, ImageCropData } from "@/lib/images";
import { useFadeInImage } from "@/lib/hooks/useFadeInImage";

// Warm palette colors matching society brand
const GREEN = "#43622A";
const GREEN_HOVER = "#364F22";
const TEXT = "#151914";
const MUTED = "#556052";

export interface ImageAdjustment {
  zoom: number;
  x: number;
  y: number;
  crop?: ImageCropData;
}

export interface PlotItem {
  id?: string;
  title: string;
  subtitle?: string;
  content?: string;
  price?: number | string | null;
  size?: string | null;
  downPayment?: string | null;
  monthly?: string | null;
  halfYearly?: string | null;
  possession?: string | null;
  image?: string;
  imageAdjustment?: ImageAdjustment;
  tags?: string[];
  featured?: boolean;
}

// Retained for external type compatibility, but contains zero invented dummy cards
export const plots: PlotItem[] = [];

function PlanCardImage({
  src,
  alt,
  imageAdjustment,
  loading,
  decoding,
  fetchPriority,
}: {
  src: string;
  alt: string;
  imageAdjustment?: ImageAdjustment;
  loading: "eager" | "lazy";
  decoding: "auto" | "async";
  fetchPriority: "high" | "auto" | "low";
}) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [hasError, setHasError] = useState(false);
  const { imgRef, isLoaded, handleLoad } = useFadeInImage(currentSrc);

  useEffect(() => {
    setCurrentSrc(src);
    setHasError(false);
  }, [src]);

  const handleError = () => {
    setHasError(true);
  };

  const adj = imageAdjustment || { zoom: 1, x: 0, y: 0 };
  const transformStyle = hasError
    ? undefined
    : `translate(${adj.x}%, ${adj.y}%) scale(${adj.zoom})`;

  if (hasError || !currentSrc) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400 text-xs font-medium">
        Picture unavailable
      </div>
    );
  }

  return (
    <img
      ref={imgRef}
      src={currentSrc}
      alt={alt}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      onLoad={handleLoad}
      onError={handleError}
      className="w-full h-full object-cover object-center pointer-events-none select-none"
      style={{
        opacity: isLoaded ? 1 : 0,
        transition: "opacity 400ms ease-out",
        transform: transformStyle,
        transformOrigin: "center center",
      }}
    />
  );
}

function formatDimensions(size?: string | null): string {
  if (!size) return "";
  const trimmed = size.trim();
  const withoutParen = trimmed.replace(/\s*\([^)]*\)/g, "").trim();
  return withoutParen || trimmed;
}

function formatTotalPrice(priceVal?: number | string | null): string | null {
  if (priceVal === undefined || priceVal === null || priceVal === "") return null;
  if (typeof priceVal === "number") {
    return `Rs ${priceVal.toLocaleString("en-PK")}`;
  }
  const str = String(priceVal).trim();
  if (!str) return null;
  const cleaned = str.replace(/^(PKR|Rs\.?)\s*/i, "").trim();
  const num = Number(cleaned.replace(/[^\d.]/g, ""));
  if (!isNaN(num) && num > 0) {
    return `Rs ${num.toLocaleString("en-PK")}`;
  }
  return str.startsWith("Rs") ? str : `Rs ${str}`;
}

function parseDownPayment(val?: string | null): { label: string; value: string } | null {
  if (!val || !val.trim()) return null;
  const str = val.trim();
  const pctMatch = str.match(/\(?(\d+(?:\.\d+)?%)\)?/);
  const pct = pctMatch ? `(${pctMatch[1]})` : "";
  const cleaned = str.replace(/\(?\d+(?:\.\d+)?%\)?/g, "").replace(/^(PKR|Rs\.?)\s*/i, "").trim();
  const num = Number(cleaned.replace(/[^\d.]/g, ""));
  const amountStr = !isNaN(num) && num > 0 ? `Rs ${num.toLocaleString("en-PK")}` : (cleaned || str);
  return {
    label: pct ? `Down Payment ${pct}` : "Down Payment",
    value: amountStr,
  };
}

function parseMonthly(val?: string | null): { label: string; value: string } | null {
  if (!val || !val.trim()) return null;
  const str = val.trim();
  const multMatch = str.match(/(?:x\s*(\d+)|\(x\s*(\d+)\)|\((\d+)\))/i);
  const multCount = multMatch ? (multMatch[1] || multMatch[2] || multMatch[3]) : null;
  const mult = multCount ? `(x${multCount})` : "";
  const cleaned = str
    .replace(/(?:x\s*\d+|\(x\s*\d+\)|\(\d+\))/gi, "")
    .replace(/^(PKR|Rs\.?)\s*/i, "")
    .trim();
  const num = Number(cleaned.replace(/[^\d.]/g, ""));
  const amountStr = !isNaN(num) && num > 0 ? `Rs ${num.toLocaleString("en-PK")}` : (cleaned || str);
  return {
    label: mult ? `Monthly Installment ${mult}` : "Monthly Installment",
    value: amountStr,
  };
}

function parseHalfYearly(val?: string | null): { label: string; value: string } | null {
  if (!val || !val.trim()) return null;
  const str = val.trim();
  const multMatch = str.match(/(?:x\s*(\d+)|\(x\s*(\d+)\)|\((\d+)\))/i);
  const multCount = multMatch ? (multMatch[1] || multMatch[2] || multMatch[3]) : null;
  const mult = multCount ? `(x${multCount})` : "";
  const cleaned = str
    .replace(/(?:x\s*\d+|\(x\s*\d+\)|\(\d+\))/gi, "")
    .replace(/^(PKR|Rs\.?)\s*/i, "")
    .trim();
  const num = Number(cleaned.replace(/[^\d.]/g, ""));
  const amountStr = !isNaN(num) && num > 0 ? `Rs ${num.toLocaleString("en-PK")}` : (cleaned || str);
  return {
    label: mult ? `Half Yearly ${mult}` : "Half Yearly",
    value: amountStr,
  };
}

function parsePossession(val?: string | null): { label: string; value: string } | null {
  if (!val || !val.trim()) return null;
  const str = val.trim();
  const cleaned = str.replace(/^(PKR|Rs\.?)\s*/i, "").trim();
  const num = Number(cleaned.replace(/[^\d.]/g, ""));
  const amountStr = !isNaN(num) && num > 0 ? `Rs ${num.toLocaleString("en-PK")}` : (cleaned || str);
  return {
    label: "At the Time of Possession",
    value: amountStr,
  };
}

export function PlotCarousel({ items }: { items?: PlotItem[] } = {}) {
  const data = items || [];
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [gap, setGap] = useState(400);
  const [cardWidth, setCardWidth] = useState(375);
  const [isMobile, setIsMobile] = useState(false);

  // Responsive card sizing and track gap calculation
  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      if (w < 640) {
        setIsMobile(true);
        setCardWidth(Math.min(w - 32, 340));
        setGap(w);
      } else if (w < 1024) {
        setIsMobile(false);
        setCardWidth(340);
        setGap(365);
      } else {
        setIsMobile(false);
        setCardWidth(375);
        setGap(400);
      }
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Auto-play timer
  useEffect(() => {
    if (isHovered || data.length <= 1) return;
    const interval = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % data.length);
    }, 4500);
    return () => clearInterval(interval);
  }, [isHovered, data.length]);

  const handleNext = () => {
    if (data.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % data.length);
  };

  const handlePrev = () => {
    if (data.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + data.length) % data.length);
  };

  // Card positioning
  const getPositionStyles = (index: number) => {
    let offset = (index - activeIndex + data.length) % data.length;
    if (offset > data.length / 2) offset -= data.length;

    const isActive = offset === 0;
    const isVisible = Math.abs(offset) <= (isMobile ? 0 : 1);
    const scale = isActive ? 1 : 0.96;
    const translateY = isActive && !isMobile ? "-52%" : "-50%";

    return {
      transform: `translate(-50%, ${translateY}) translateX(${offset * gap}px) scale(${scale})`,
      opacity: isVisible ? 1 : 0,
      zIndex: isActive ? 20 : 10 - Math.abs(offset),
      pointerEvents: isActive || (!isMobile && Math.abs(offset) === 1) ? ("auto" as const) : ("none" as const),
      transition: "transform 500ms cubic-bezier(0.25, 1, 0.5, 1), opacity 400ms ease, box-shadow 500ms ease",
    };
  };

  // Empty state if CMS has no published cards — zero invented fallback cards
  if (data.length === 0) {
    return (
      <div className="w-full flex items-center justify-center min-h-[300px]">
        <div className="text-center p-8 rounded-2xl bg-white/70 border border-black/[0.06] shadow-xs max-w-md">
          <p className="text-sm font-semibold text-[#3D4935]">No development plans published yet.</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="w-full flex flex-col items-center"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Physical Swapping Stage */}
      <div className="relative w-full max-w-6xl h-[680px] sm:h-[720px] mx-auto overflow-hidden">
        {data.map((plot, index) => {
          let offset = (index - activeIndex + data.length) % data.length;
          if (offset > data.length / 2) offset -= data.length;

          const isActive = offset === 0;
          const isSide = !isMobile && Math.abs(offset) === 1;
          const isVisible = isActive || isSide;

          const imgLoading: "eager" | "lazy" = isVisible ? "eager" : "lazy";
          const imgDecoding: "auto" | "async" = isVisible ? "auto" : "async";
          const imgFetchPriority: "high" | "auto" | "low" = isActive ? "high" : isSide ? "auto" : "low";

          const dimensionText = formatDimensions(plot.size);
          const formattedPrice = formatTotalPrice(plot.price);

          const downRow = parseDownPayment(plot.downPayment);
          const monthlyRow = parseMonthly(plot.monthly);
          const halfYearlyRow = parseHalfYearly(plot.halfYearly);
          const possessionRow = parsePossession(plot.possession);

          const paymentRows = [
            downRow ? { ...downRow, icon: <FileText className="w-4 h-4 text-[#43622A] shrink-0" /> } : null,
            monthlyRow ? { ...monthlyRow, icon: <Calendar className="w-4 h-4 text-[#43622A] shrink-0" /> } : null,
            halfYearlyRow ? { ...halfYearlyRow, icon: <Clock className="w-4 h-4 text-[#43622A] shrink-0" /> } : null,
            possessionRow ? { ...possessionRow, icon: <KeyRound className="w-4 h-4 text-[#43622A] shrink-0" /> } : null,
          ].filter(Boolean) as Array<{ label: string; value: string; icon: React.ReactNode }>;

          return (
            <div
              key={plot.id || `${plot.title}-${index}`}
              className="absolute top-1/2 left-1/2 cursor-pointer"
              style={{
                width: `${cardWidth}px`,
                ...getPositionStyles(index),
              }}
              onClick={() => setActiveIndex(index)}
            >
              <div
                className={`
                  relative rounded-[22px] overflow-hidden transition-all duration-300
                  ${isActive
                    ? "shadow-[0_12px_36px_rgba(0,0,0,0.12)] ring-1 ring-black/[0.08]"
                    : "shadow-[0_4px_18px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.05] hover:shadow-[0_8px_24px_rgba(0,0,0,0.10)]"
                  }
                `}
                style={{ background: "#FAF9F7" }}
              >
                {/* Tags overlay (Top-Left) */}
                {plot.tags && plot.tags.length > 0 && (
                  <div className="absolute top-3.5 left-3.5 z-10 flex flex-wrap gap-1.5 max-w-[calc(100%-80px)]">
                    {plot.tags.map((badgeTag, tagIdx) => (
                      <span
                        key={tagIdx}
                        className="text-white text-xs font-semibold px-3 py-1 rounded-[8px] shadow-xs"
                        style={{ background: GREEN }}
                      >
                        {badgeTag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Featured Badge (Top-Right) */}
                {plot.featured && (
                  <div className="absolute top-3.5 right-3.5 z-10">
                    <span className="inline-flex items-center gap-1 bg-amber-500 text-white text-[11px] font-bold px-2.5 py-1 rounded-[6px] shadow-xs tracking-wide uppercase">
                      ★ Featured
                    </span>
                  </div>
                )}

                {/* Card Image — fixed landscape frame with saved crop adjustments */}
                <div className="relative w-full aspect-[16/10] overflow-hidden bg-[#FAF9F7]">
                  {plot.image ? (
                    <PlanCardImage
                      src={normalizePlanCardImage(plot.image)}
                      imageAdjustment={plot.imageAdjustment}
                      alt={plot.title || "Plan Picture"}
                      loading={imgLoading}
                      decoding={imgDecoding}
                      fetchPriority={imgFetchPriority}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400 text-xs font-medium">
                      No picture uploaded
                    </div>
                  )}
                </div>

                {/* Card Body */}
                <div className="px-5 pt-4 pb-5 space-y-3.5">
                  {/* Title & Plot Size / Dimensions */}
                  <div className="flex items-baseline justify-between gap-2">
                    <h3
                      className="font-serif text-2xl sm:text-[1.75rem] font-bold leading-tight tracking-tight text-[#151914] min-w-0"
                    >
                      {plot.title}
                    </h3>
                    {dimensionText && (
                      <span
                        className="font-sans text-base sm:text-lg font-bold text-[#151914] shrink-0 tracking-tight"
                        title="Plot Size / Dimensions"
                      >
                        {dimensionText}
                      </span>
                    )}
                  </div>

                  {/* TOTAL PRICE */}
                  {formattedPrice && (
                    <div>
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#556052] mb-0.5">
                        TOTAL PRICE
                      </p>
                      <p className="text-2xl sm:text-[1.75rem] font-extrabold text-[#151914] tracking-tight leading-tight">
                        {formattedPrice}
                      </p>
                    </div>
                  )}

                  {/* Installment Rows */}
                  {paymentRows.length > 0 && (
                    <div className="border-t border-black/[0.07] pt-1">
                      {paymentRows.map((row, rIdx) => (
                        <div
                          key={rIdx}
                          className="flex items-center justify-between py-2 sm:py-2.5 gap-2 border-b border-black/[0.05] text-[13px]"
                        >
                          <span className="flex items-center gap-2 font-normal text-neutral-700 min-w-0">
                            {row.icon}
                            <span className="leading-snug">{row.label}</span>
                          </span>
                          <span className="font-bold whitespace-nowrap ml-2 shrink-0 text-right text-neutral-900 leading-snug">
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Contact Us ↗ Button */}
                  <div className="pt-1">
                    <Link
                      href="/contact"
                      onClick={(e) => e.stopPropagation()}
                      className="w-full py-3 px-4 rounded-xl text-white font-semibold text-sm sm:text-[15px] flex items-center justify-center gap-2 transition-all duration-200 active:scale-[0.99] shadow-xs cursor-pointer"
                      style={{ background: GREEN }}
                      onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.background = GREEN_HOVER)}
                      onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.background = GREEN)}
                    >
                      <span>Contact Us</span>
                      <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Navigation Controls */}
      {data.length > 1 && (
        <div className="flex items-center justify-center gap-4 pb-4 mt-2">
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Previous plot plan"
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shadow-sm transition-all duration-200 active:scale-90 cursor-pointer border"
            style={{ background: "#FAF9F7", color: GREEN, borderColor: `${GREEN}33` }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = GREEN;
              (e.currentTarget as HTMLButtonElement).style.color = "#fff";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = "#FAF9F7";
              (e.currentTarget as HTMLButtonElement).style.color = GREEN;
            }}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          {/* Dot Indicators */}
          <div className="flex items-center gap-1.5">
            {data.map((_, i) => (
              <button
                key={i}
                onClick={() => setActiveIndex(i)}
                aria-label={`Plot ${i + 1}`}
                className="rounded-full transition-all duration-300 cursor-pointer"
                style={{
                  width: i === activeIndex ? "24px" : "8px",
                  height: "8px",
                  background: i === activeIndex ? GREEN : `${GREEN}40`,
                }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={handleNext}
            aria-label="Next plot plan"
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shadow-sm transition-all duration-200 active:scale-90 cursor-pointer border"
            style={{ background: "#FAF9F7", color: GREEN, borderColor: `${GREEN}33` }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = GREEN;
              (e.currentTarget as HTMLButtonElement).style.color = "#fff";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = "#FAF9F7";
              (e.currentTarget as HTMLButtonElement).style.color = GREEN;
            }}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
}

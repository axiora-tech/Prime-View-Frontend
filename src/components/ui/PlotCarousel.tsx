"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, FileText, CalendarDays, Clock, ArrowUpRight, KeyRound } from "lucide-react";
import { normalizePlanCardImage, ImageCropData } from "@/lib/images";
import { useFadeInImage } from "@/lib/hooks/useFadeInImage";

// Warm ivory palette
const GREEN = "#43612B";
const TEXT  = "#151914";
const MUTED = "#3D4935";

export interface ImageAdjustment {
  zoom: number;
  x: number;
  y: number;
  crop?: ImageCropData;
}

export interface PlotItem {
  id?: string;
  size: string;
  tag: string;
  tags?: string[];
  dimensions: string;
  totalPrice: string;
  downPayment: string;
  downPaymentPercent?: string;
  monthly: string;
  monthlyCount?: number;
  halfYearly: string;
  halfYearlyCount?: number;
  possession?: string;
  image: string;
  imageAdjustment?: ImageAdjustment;
}

export const plots: PlotItem[] = [
  {
    id: "plan-05-marla",
    size: "05 Marla",
    tag: "Residential",
    tags: ["Residential"],
    dimensions: "25 x 50",
    totalPrice: "2,500,000",
    downPayment: "625,000",
    downPaymentPercent: "25%",
    monthly: "24,500",
    monthlyCount: 39,
    halfYearly: "90,000",
    halfYearlyCount: 8,
    possession: "200,000",
    image: "/new assests/our plan assests/card 1.webp",
  },
  {
    id: "plan-7-5-marla",
    size: "7.5 Marla",
    tag: "Residential",
    tags: ["Residential"],
    dimensions: "30 x 40",
    totalPrice: "3,600,000",
    downPayment: "900,000",
    downPaymentPercent: "25%",
    monthly: "35,000",
    monthlyCount: 39,
    halfYearly: "130,000",
    halfYearlyCount: 8,
    possession: "295,000",
    image: "/new assests/our plan assests/card 2.webp",
  },
  {
    id: "plan-10-marla",
    size: "10 Marla",
    tag: "Residential",
    tags: ["Residential"],
    dimensions: "35 x 70",
    totalPrice: "4,900,000",
    downPayment: "1,225,000",
    downPaymentPercent: "25%",
    monthly: "48,000",
    monthlyCount: 39,
    halfYearly: "175,000",
    halfYearlyCount: 8,
    possession: "400,000",
    image: "/new assests/our plan assests/card 3.webp",
  },
  {
    id: "plan-13-marla",
    size: "13 Marla",
    tag: "Residential",
    tags: ["Residential"],
    dimensions: "40 x 80",
    totalPrice: "6,400,000",
    downPayment: "1,600,000",
    downPaymentPercent: "25%",
    monthly: "60,000",
    monthlyCount: 39,
    halfYearly: "230,000",
    halfYearlyCount: 8,
    possession: "620,000",
    image: "/new assests/our plan assests/card 4.webp",
  },
  {
    id: "plan-01-kanal",
    size: "01 Kanal",
    tag: "Residential",
    tags: ["Residential"],
    dimensions: "50 x 100",
    totalPrice: "10,000,000",
    downPayment: "2,500,000",
    downPaymentPercent: "25%",
    monthly: "98,000",
    monthlyCount: 39,
    halfYearly: "360,000",
    halfYearlyCount: 8,
    possession: "800,000",
    image: "/new assests/our plan assests/card 5.webp",
  },
  {
    id: "plan-02-kanal",
    size: "02 Kanal",
    tag: "Residential",
    tags: ["Residential"],
    dimensions: "75 x 120",
    totalPrice: "30,000,000",
    downPayment: "9,000,000",
    downPaymentPercent: "30%",
    monthly: "294,000",
    monthlyCount: 39,
    halfYearly: "1,080,000",
    halfYearlyCount: 8,
    image: "/new assests/our plan assests/card 6.webp",
  },
];

function PlanCardImage({
  src,
  alt,
  fallbackSrc,
  imageAdjustment,
  loading,
  decoding,
  fetchPriority,
}: {
  src: string;
  alt: string;
  fallbackSrc?: string;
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
    if (!hasError && fallbackSrc && currentSrc !== fallbackSrc) {
      setHasError(true);
      setCurrentSrc(fallbackSrc);
    }
  };

  const adj = imageAdjustment || { zoom: 1, x: 0, y: 0 };
  const transformStyle = hasError
    ? undefined
    : `translate(${adj.x}%, ${adj.y}%) scale(${adj.zoom})`;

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

export function PlotCarousel({ items }: { items?: PlotItem[] } = {}) {
  // Use CMS items when provided and non-empty; otherwise fall back to the static array
  const data = items && items.length > 0 ? items : plots;
  const [activeIndex, setActiveIndex] = useState(data.length > 1 ? 1 : 0);
  const [isHovered, setIsHovered]     = useState(false);
  const [gap, setGap]                 = useState(380);
  const [cardWidth, setCardWidth]     = useState(360);
  const [isMobile, setIsMobile]       = useState(false);

  // Responsive card sizing and track gap calculation
  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      if (w < 640) {
        setIsMobile(true);
        setCardWidth(Math.min(w - 48, 330));
        setGap(w);
      } else if (w < 1024) {
        setIsMobile(false);
        setCardWidth(320);
        setGap(345);
      } else {
        setIsMobile(false);
        setCardWidth(360);
        setGap(385);
      }
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Auto-play timer (advances forward every 4.5s)
  useEffect(() => {
    if (isHovered) return;
    const interval = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % data.length);
    }, 4500);
    return () => clearInterval(interval);
   }, [isHovered, data.length]);

  const handleNext = () => setActiveIndex((prev) => (prev + 1) % data.length);
  const handlePrev = () => setActiveIndex((prev) => (prev - 1 + data.length) % data.length);

  // True physical card offset styles — all cards exist in the DOM and glide horizontally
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
      pointerEvents: (isActive || (!isMobile && Math.abs(offset) === 1)) ? ("auto" as const) : ("none" as const),
      transition: "transform 500ms cubic-bezier(0.25, 1, 0.5, 1), opacity 400ms ease, box-shadow 500ms ease",
    };
  };

  return (
    <div
      className="w-full flex flex-col items-center"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* 5-Card Physical Swapping Stage */}
      <div className="relative w-full max-w-6xl h-[670px] sm:h-[700px] mx-auto overflow-hidden">
        {data.map((plot, index) => {
          let offset = (index - activeIndex + data.length) % data.length;
          if (offset > data.length / 2) offset -= data.length;

          const isActive = offset === 0;
          const isSide = !isMobile && Math.abs(offset) === 1;
          const isVisible = isActive || isSide;

          const imgLoading: "eager" | "lazy" = isVisible ? "eager" : "lazy";
          const imgDecoding: "auto" | "async" = isVisible ? "auto" : "async";
          const imgFetchPriority: "high" | "auto" | "low" = isActive
            ? "high"
            : isSide
            ? "auto"
            : "low";

          return (
            <div
              key={plot.id || `${plot.size}-${index}`}
              className="absolute top-1/2 left-1/2 cursor-pointer"
              style={{
                width: `${cardWidth}px`,
                ...getPositionStyles(index),
              }}
              onClick={() => setActiveIndex(index)}
            >
              <div
                className={`
                  relative rounded-[18px] overflow-hidden transition-all duration-300
                  ${isActive
                    ? "shadow-[0_8px_32px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.08]"
                    : "shadow-[0_2px_14px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.06] hover:shadow-[0_4px_20px_rgba(0,0,0,0.12)]"
                  }
                `}
                style={{ background: "#FAF9F7" }}
              >
                {/* Tag overlay — each tag rendered as an individual badge */}
                {(() => {
                  const cardTags = plot.tags && plot.tags.length > 0 ? plot.tags : (plot.tag ? [plot.tag] : []);
                  if (cardTags.length === 0) return null;
                  return (
                    <div className="absolute top-3.5 left-3.5 z-10 flex flex-wrap gap-1.5 max-w-[calc(100%-28px)]">
                      {cardTags.map((badgeTag, tagIdx) => (
                        <span
                          key={tagIdx}
                          className="text-white text-[11px] font-semibold px-2.5 py-1 rounded-[6px] shadow-xs"
                          style={{ background: GREEN }}
                        >
                          {badgeTag}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* Card Image — fixed landscape 16:9 frame */}
                <div className="relative w-full aspect-[16/9] overflow-hidden bg-[#FAF9F7]">
                  <PlanCardImage
                    src={normalizePlanCardImage(plot.image)}
                    fallbackSrc={plots[index % plots.length]?.image || '/new assests/our plan assests/card 1.webp'}
                    imageAdjustment={plot.imageAdjustment}
                    alt={`Prime View ${plot.size} plot`}
                    loading={imgLoading}
                    decoding={imgDecoding}
                    fetchPriority={imgFetchPriority}
                  />
                </div>

                {/* Card Body */}
                <div className="px-5 pt-4 pb-5">
                  {/* Size Title & Bold Dimensions */}
                  <div className="flex items-baseline justify-between mb-3">
                    <h3
                      className="font-display text-[2.1rem] font-bold leading-none tracking-tight"
                      style={{ color: TEXT }}
                    >
                      {plot.size}
                    </h3>
                    <span
                      className="font-sans text-base sm:text-lg font-bold tracking-wide"
                      style={{ color: TEXT }}
                    >
                      {plot.dimensions}
                    </span>
                  </div>

                  {/* Total Price */}
                  <div className="mb-4">
                    <p
                      className="text-[10px] font-semibold uppercase tracking-[0.13em] mb-0.5"
                      style={{ color: MUTED }}
                    >
                      Total Price
                    </p>
                    <p
                      className="text-[1.55rem] font-bold leading-tight"
                      style={{ color: TEXT }}
                    >
                      Rs {plot.totalPrice}
                    </p>
                  </div>

                    {/* Payment Details with Dividers */}
                    <div className="space-y-0 text-[13px]">
                      {[
                        { icon: <FileText className="w-4 h-4" />,     label: plot.downPaymentPercent ? `Down Payment (${plot.downPaymentPercent})` : "Down Payment", value: plot.downPayment },
                        { icon: <CalendarDays className="w-4 h-4" />,  label: plot.monthlyCount ? `Monthly Installment (x${plot.monthlyCount})` : "Monthly Installment", value: plot.monthly },
                        { icon: <Clock className="w-4 h-4" />,         label: plot.halfYearlyCount ? `Half Yearly (x${plot.halfYearlyCount})` : "Half Yearly", value: plot.halfYearly },
                        ...(plot.possession ? [{ icon: <KeyRound className="w-4 h-4" />, label: "At the Time of Possession", value: plot.possession }] : []),
                      ].map((row, i) => (
                        <div
                          key={i}
                          className="flex items-start justify-between py-2 sm:py-2.5 gap-2"
                          style={{ borderTop: "1px solid rgba(0,0,0,0.07)" }}
                        >
                          <span className="flex items-start gap-2 font-normal min-w-0" style={{ color: MUTED }}>
                            <span style={{ color: "#4D6040" }} className="shrink-0 mt-0.5">{row.icon}</span>
                            <span className="leading-snug">{row.label}</span>
                          </span>
                          <span className="font-bold whitespace-nowrap ml-2 sm:ml-3 shrink-0 text-right leading-snug" style={{ color: TEXT }}>
                            Rs {row.value}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Contact Us Button with High Contrast */}
                    <Link
                      href="/contact"
                      onClick={(e) => e.stopPropagation()}
                      className="w-full mt-4 py-2.5 sm:py-3 px-4 rounded-xl font-bold text-xs sm:text-sm text-white flex items-center justify-center gap-1.5 transition-all duration-200 shadow-[0_4px_14px_rgba(67,97,43,0.35)] hover:shadow-[0_6px_20px_rgba(67,97,43,0.45)] active:scale-[0.98] group/btn min-h-[44px]"
                      style={{ background: GREEN }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "#2F441E"; }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = GREEN; }}
                    >
                      <span>Contact Us</span>
                      <ArrowUpRight className="w-4 h-4 stroke-[2.5] transition-transform duration-200 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Navigation Controls - 44px tap targets */}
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

          {/* Dot Indicators for all 5 Cards */}
          <div className="flex items-center gap-1.5">
            {data.map((_, i) => (
              <button
                key={i}
                onClick={() => setActiveIndex(i)}
                aria-label={`Plot ${i + 1}`}
                className="rounded-full transition-all duration-300 cursor-pointer"
                style={{
                  width:      i === activeIndex ? "24px" : "8px",
                  height:     "8px",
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
    </div>
  );
}

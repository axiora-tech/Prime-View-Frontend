"use client";

import React from "react";
import { Play, Calendar, MapPin, ArrowRight } from "lucide-react";
import { EventData } from "@/data/events";
import { ImageAdjustment } from "@/components/ui/PlotCarousel";
import { getEventImageUrls, normalizeImagePath, getCropImageStyle } from "@/lib/images";
import { useFadeInImage } from "@/lib/hooks/useFadeInImage";
import { isRealVideo } from "@/lib/video";

interface EventCardProps {
  event: EventData;
  layout?: "horizontal" | "vertical";
  isFirst?: boolean;
  onClick: () => void;
}

function EventCoverImage({
  src,
  alt,
  isFirst,
  imageAdjustment,
}: {
  src: string;
  alt: string;
  isFirst: boolean;
  imageAdjustment?: ImageAdjustment;
}) {
  const { imgRef, isLoaded, handleLoad } = useFadeInImage(src);
  const cropStyle = getCropImageStyle(imageAdjustment);
  const adj = imageAdjustment || { zoom: 1, x: 0, y: 0 };
  const baseTransform = `translate(${adj.x}%, ${adj.y}%) scale(${adj.zoom})`;

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading={isFirst ? "eager" : "lazy"}
      decoding="async"
      onLoad={handleLoad}
      className={`pointer-events-none select-none ${cropStyle ? '' : 'w-full h-full object-contain object-center'}`}
      style={{
        opacity: isLoaded ? 1 : 0,
        transition: "opacity 400ms ease-out",
        ...(cropStyle || {
          transform: baseTransform,
          transformOrigin: "center center",
        }),
      }}
    />
  );
}

function EventGalleryThumb({
  src,
  alt,
  imageAdjustment,
}: {
  src: string;
  alt: string;
  imageAdjustment?: ImageAdjustment;
}) {
  const { imgRef, isLoaded, handleLoad } = useFadeInImage(src);
  const cropStyle = getCropImageStyle(imageAdjustment);
  const adj = imageAdjustment || { zoom: 1, x: 0, y: 0 };
  const baseTransform = `translate(${adj.x}%, ${adj.y}%) scale(${adj.zoom})`;

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={handleLoad}
      className={`pointer-events-none select-none ${cropStyle ? '' : 'w-full h-full object-contain object-center'}`}
      style={{
        opacity: isLoaded ? 1 : 0,
        transition: "opacity 400ms ease-out",
        ...(cropStyle || {
          transform: baseTransform,
          transformOrigin: "center center",
        }),
      }}
    />
  );
}

export const EventCard: React.FC<EventCardProps> = ({ event, layout = "vertical", isFirst = false, onClick }) => {
  const isHorizontal = layout === "horizontal";
  const { thumb: coverThumb } = getEventImageUrls(event.coverImage);
  const displayCover = coverThumb || event.coverImage;

  return (
    <div
      onClick={onClick}
      className={`group w-full rounded-[28px] bg-white overflow-hidden cursor-pointer transition-all duration-300 shadow-[0_4px_24px_rgba(0,0,0,0.06)] hover:shadow-[0_16px_40px_rgba(0,0,0,0.12)] hover:-translate-y-1 border border-black/[0.08] hover:border-[#43612B]/40 flex ${
        isHorizontal ? "flex-col md:flex-row" : "flex-col"
      } justify-between h-full relative`}
    >
      {/* Decorative Green Glow on Hover */}
      <div className="absolute inset-0 bg-[#43612B]/[0.02] opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-0 pointer-events-none" />

      {/* Cover Image Area — consistent 3:2 landscape frame with rounded corners */}
      <div
        className={`relative aspect-[3/2] overflow-hidden shrink-0 z-10 bg-[#161D18] ${
          isHorizontal
            ? "w-full rounded-t-[28px] md:w-[48%] md:self-center md:m-3.5 md:rounded-2xl"
            : "w-full rounded-t-[28px]"
        }`}
      >
        {displayCover && (
          <EventCoverImage
            src={displayCover}
            alt={`${event.title} Cover`}
            isFirst={isFirst}
            imageAdjustment={event.imageAdjustment}
          />
        )}
        {/* Subtle Gradient Overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-60 group-hover:opacity-30 transition-opacity duration-300" />

        {/* Play button overlay if the event has a real video */}
        {isRealVideo(event.videoPreview) && (
          <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none opacity-90 group-hover:opacity-100 transition-opacity">
            <div className="w-12 h-12 rounded-full bg-[#43612B]/90 backdrop-blur-md flex items-center justify-center transition-transform duration-300 group-hover:scale-110 shadow-lg border border-white/40 relative overflow-hidden">
              <Play className="w-5 h-5 text-white ml-0.5 fill-white relative z-10" />
            </div>
          </div>
        )}
      </div>

      {/* Details Area — flex-col justify-between flex-1 ensures uniform stretch */}
      <div className="p-4 sm:p-6 md:p-8 flex flex-col justify-between flex-1 z-10">

        <div className="flex flex-col items-start">
          {/* Date & Venue: icons share the same left x edge */}
          <div className="flex flex-wrap items-center gap-4 mb-3 text-xs font-semibold text-[#43612B]">
            {event.date && (
              <span className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#43612B] shrink-0" />
                <span>{event.date}</span>
              </span>
            )}
            {event.venue && (
              <span className="flex items-center gap-1.5 text-[#333C30]">
                <MapPin className="w-4 h-4 text-[#43612B] shrink-0" />
                <span>{event.venue.split(",")[0]}</span>
              </span>
            )}
          </div>

          <h3
            className={`font-display font-bold text-[#151914] mb-1.5 leading-tight transition-colors duration-200 group-hover:text-[#43612B] ${
              isHorizontal ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"
            }`}
          >
            {event.title}
          </h3>

          {/* Green accent line sharing same x */}
          <div className="w-12 h-0.5 bg-[#43612B] rounded-full my-2" />

          {event.subtitle && (
            <p className="font-sans text-xs sm:text-sm font-semibold text-[#43612B] tracking-wide mb-2 uppercase">
              {event.subtitle}
            </p>
          )}

          <p className="font-sans text-sm sm:text-[15px] text-[#2C3629] leading-relaxed line-clamp-3 mb-4 font-normal">
            {event.summary || event.fullDescription}
          </p>
        </div>

        <div className="flex flex-col mt-auto pt-2">
          {/* Mini Gallery Preview: thumbnails and +4 vertically centered in one row inside card */}
          {isHorizontal && event.gallery.length > 0 && (
            <div className="flex items-center gap-2 sm:gap-2.5 mb-4 overflow-x-auto py-1">
              {event.gallery.slice(0, 4).map((img, idx) => {
                const { thumb: thumbUrl } = getEventImageUrls(img);
                const displayThumb = thumbUrl || img;
                const imgAdj = event.galleryAdjustments?.[img] || event.galleryAdjustments?.[normalizeImagePath(img)];
                return (
                  <div
                    key={idx}
                    className="relative w-16 aspect-[3/2] rounded-lg overflow-hidden border border-black/10 shadow-2xs group/thumb shrink-0 self-center bg-[#161D18]"
                  >
                    {displayThumb && (
                      <EventGalleryThumb
                        src={displayThumb}
                        alt="Gallery Preview"
                        imageAdjustment={imgAdj}
                      />
                    )}
                  </div>
                );
              })}
              {event.gallery.length > 4 && (
                <div className="w-14 h-10 sm:w-16 sm:h-11 rounded-lg bg-[#FAF9F5] border border-black/[0.08] flex items-center justify-center text-[#43612B] text-xs font-bold shrink-0 self-center">
                  +{event.gallery.length - 4}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#151914] transition-colors group-hover:text-[#43612B]">
              View Event &amp; Gallery
              <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1 stroke-[2.5]" />
            </span>
          </div>
        </div>

      </div>
    </div>
  );
};

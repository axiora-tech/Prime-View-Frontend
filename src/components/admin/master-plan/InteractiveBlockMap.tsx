'use client';

import React, { useState, useRef, useMemo, useEffect } from 'react';
import Image from 'next/image';
import { 
  ZoomIn, 
  ZoomOut, 
  RotateCcw, 
  Lock, 
  BookmarkCheck, 
  Sparkles, 
  AlertCircle,
  HelpCircle,
  Building2,
  AlertTriangle,
  User,
  Clock,
} from 'lucide-react';
import { Plot } from '@/lib/mock/types';
import { PLOT_STATUS_STYLES, SPECIAL_PLOT_STYLES, getPlotStyle } from '@/lib/constants/plotStatusStyles';

function formatTimeAgo(dateInput?: string | Date | number | null): string {
  if (!dateInput) return 'recently';
  const time = typeof dateInput === 'number' ? dateInput : new Date(dateInput).getTime();
  const diffMs = Date.now() - time;
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return `${Math.max(1, diffSec)}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

import { getBlockMapConfig, loadBlockMapConfig } from '@/lib/map/blockRegistry';
import { TracedPlotArea, BlockMapConfig } from '@/lib/map/types';

interface InteractiveBlockMapProps {
  blockId: string;
  plots: Plot[];
  selectedPlot: Plot | null;
  onSelectPlot: (plot: Plot) => void;
  searchFilter?: string;
  statusFilter?: 'all' | 'available' | 'pending' | 'reserved' | 'booked' | 'allotted' | 'disputed' | 'adjustment';
  categoryFilter?: 'all' | 'residential' | 'commercial' | 'farm_house' | 'amenity';
  focusPlotId?: string | null;
}

export default function InteractiveBlockMap({
  blockId,
  plots,
  selectedPlot,
  onSelectPlot,
  searchFilter = '',
  statusFilter = 'all',
  categoryFilter = 'all',
  focusPlotId = null,
}: InteractiveBlockMapProps) {
  const [config, setConfig] = useState<BlockMapConfig | null>(() => getBlockMapConfig(blockId) || null);
  const [loadingMap, setLoadingMap] = useState<boolean>(() => !config);
  const [imageLoaded, setImageLoaded] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    const cached = getBlockMapConfig(blockId);
    if (cached) {
      setConfig(cached);
      setLoadingMap(false);
      return;
    }
    setLoadingMap(true);
    loadBlockMapConfig(blockId).then((loaded) => {
      if (isMounted) {
        setConfig(loaded || null);
        setLoadingMap(false);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [blockId]);

  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Zoom & Pan State
  const [scale, setScale] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Hover Tooltip State
  const [hoveredArea, setHoveredArea] = useState<TracedPlotArea | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [groupedToast, setGroupedToast] = useState<string | null>(null);
  const [highlightedAreaSlug, setHighlightedAreaSlug] = useState<string | null>(null);

  // Track handled focusPlotId so auto-focus runs only once and does not fight modal close
  const handledFocusPlotRef = useRef<string | null>(null);

  // Reset handled focus ref whenever focusPlotId is cleared or dismissed
  useEffect(() => {
    if (!focusPlotId) {
      handledFocusPlotRef.current = null;
    }
  }, [focusPlotId]);

  // Auto pan/zoom and focus when focusPlotId is provided
  useEffect(() => {
    if (!focusPlotId || !config || plots.length === 0) return;
    if (handledFocusPlotRef.current === focusPlotId) return;

    const targetPlot = plots.find((p) => p.id === focusPlotId);
    if (!targetPlot) return;
    handledFocusPlotRef.current = focusPlotId;

    // Find area matching plotNumber
    const targetArea = config.areas.find(
      (a) =>
        a.plotNumber &&
        (a.plotNumber.toLowerCase() === targetPlot.plotNumber.toLowerCase() ||
          a.plotNumber.toLowerCase() === targetPlot.plotNumber.replace(/^[a-z]+-/i, '').toLowerCase())
    );

    if (!targetArea) return;

    // Compute centroid of polygon points
    const xs = targetArea.points.map((pt) => pt.x);
    const ys = targetArea.points.map((pt) => pt.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    const containerWidth = containerRef.current?.clientWidth || 1000;
    const containerHeight = containerRef.current?.clientHeight || 750;

    const scaleFactorX = containerWidth / config.naturalWidth;
    const scaleFactorY = containerHeight / config.naturalHeight;

    const targetScale = 1.85;
    const targetPanX = (containerWidth / 2) - (centerX * scaleFactorX * targetScale);
    const targetPanY = (containerHeight / 2) - (centerY * scaleFactorY * targetScale);

    setScale(targetScale);
    setPan({ x: targetPanX, y: targetPanY });
    setHighlightedAreaSlug(targetArea.slug);
    onSelectPlot(targetPlot);

    const timer = setTimeout(() => {
      setHighlightedAreaSlug(null);
    }, 5000);

    return () => clearTimeout(timer);
  }, [focusPlotId, config, plots, onSelectPlot]);

  // Quick lookup map: plotNumber -> Plot
  const plotLookup = useMemo(() => {
    const map = new Map<string, Plot>();

    // Seed traced amenity areas from map config as fallback plots so public amenities
    // like Prime View Club (Plot 170) are recognized even if not seeded in backend DB
    if (config?.areas) {
      config.areas.forEach((area) => {
        if (!area.isGroupedRange && area.plotNumber && area.category === 'amenity') {
          const amenityTitle =
            area.amenityName === 'primeViewClub' || area.amenityType === 'primeViewClub'
              ? 'Prime View Club'
              : area.amenityName || (area.amenityType ? area.amenityType.replace(/([A-Z])/g, ' $1').trim() : 'Public Amenity');

          const fallbackAmenity: Plot = {
            id: `plot-${area.blockId}-${area.plotNumber}`,
            blockId: area.blockId,
            plotNumber: area.plotNumber,
            size: area.sizeLabel,
            category: 'amenity',
            plotType: `amenity_${area.amenityType || 'general'}`,
            price: 0,
            status: 'available',
            amenityName: amenityTitle,
          };
          map.set(area.plotNumber.toLowerCase(), fallbackAmenity);
          const stripped = area.plotNumber.replace(/^[a-z]+-/i, '').toLowerCase();
          if (stripped !== area.plotNumber.toLowerCase()) {
            map.set(stripped, fallbackAmenity);
          }
          const unpadded = stripped.replace(/^0+/, '');
          if (unpadded && unpadded !== stripped) {
            map.set(unpadded, fallbackAmenity);
          }
        }
      });
    }

    plots.forEach((p) => {
      map.set(p.plotNumber.toLowerCase(), p);
      // Also map without prefixes if present (e.g. 'el-233' -> '233', 'A-01' -> '01' & '1')
      const stripped = p.plotNumber.replace(/^[a-z]+-/i, '').toLowerCase();
      if (stripped !== p.plotNumber.toLowerCase()) {
        map.set(stripped, p);
      }
      const unpadded = stripped.replace(/^0+/, '');
      if (unpadded && unpadded !== stripped) {
        map.set(unpadded, p);
      }
    });
    return map;
  }, [plots, config]);

  if (loadingMap || !config) {
    return (
      <div className="relative w-full rounded-2xl bg-white p-8 border border-slate-200/80 shadow-xs flex flex-col items-center justify-center min-h-[460px] animate-pulse">
        <div className="w-8 h-8 border-3 border-emerald-600/20 border-t-emerald-600 rounded-full animate-spin mb-3" />
        <p className="text-xs font-semibold text-slate-500">Loading interactive block map...</p>
      </div>
    );
  }

  const { naturalWidth, naturalHeight, imageSrc, blockName, areas } = config;

  const handleZoomIn = () => setScale((s) => Math.min(s + 0.35, 3.5));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.35, 0.8));
  const handleResetZoom = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return; // Left click only
    setIsPanning(true);
    setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    setMousePos({
      x: e.clientX,
      y: e.clientY,
    });

    if (isPanning) {
      setPan({
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
    }
  };

  const handleMouseUp = () => setIsPanning(false);

  const handleAreaClick = (area: TracedPlotArea) => {
    if (area.isGroupedRange) {
      const msg = area.slug.includes('commercial')
        ? 'Commercial retail strip — plots 59–65, 4 Marla each.'
        : `Grouped region (${area.rangeSpan || 'range'}) — not individually actionable.`;
      setGroupedToast(msg);
      setTimeout(() => setGroupedToast(null), 4000);
      return;
    }

    if (!area.plotNumber) return;

    let plot = plotLookup.get(area.plotNumber.toLowerCase());
    if (!plot && area.category === 'amenity') {
      const amenityTitle =
        area.amenityName === 'primeViewClub' || area.amenityType === 'primeViewClub'
          ? 'Prime View Club'
          : area.amenityName || (area.amenityType ? area.amenityType.replace(/([A-Z])/g, ' $1').trim() : 'Public Amenity');

      plot = {
        id: `plot-${area.blockId}-${area.plotNumber}`,
        blockId: area.blockId,
        plotNumber: area.plotNumber,
        size: area.sizeLabel,
        category: 'amenity',
        plotType: `amenity_${area.amenityType || 'general'}`,
        price: 0,
        status: 'available',
        amenityName: amenityTitle,
      };
    }

    if (plot) {
      onSelectPlot(plot);
    } else {
      setGroupedToast(`Plot ${area.plotNumber} is not registered in active society inventory.`);
      setTimeout(() => setGroupedToast(null), 3500);
    }
  };

  // Dynamically compute tooltip position so the detail card is always right beside the pointer
  const getTooltipStyle = (): React.CSSProperties => {
    const containerWidth = typeof window !== 'undefined' ? window.innerWidth : 1000;
    const containerHeight = typeof window !== 'undefined' ? window.innerHeight : 800;

    // Use measured dimensions if available, or compact realistic defaults
    const cardWidth = tooltipRef.current?.offsetWidth || (hoveredArea?.isGroupedRange ? 260 : 270);
    const cardHeight = tooltipRef.current?.offsetHeight || (hoveredArea?.isGroupedRange ? 110 : 120);

    // 1. Horizontal: position slightly to the right of the pointer (+14px)
    // If it would overflow past the right boundary, flip to the left side (-cardWidth - 14px)
    let left = mousePos.x + 14;
    if (left + cardWidth > containerWidth - 12) {
      left = mousePos.x - cardWidth - 14;
    }
    // Safety clamp within container
    left = Math.max(10, Math.min(left, containerWidth - cardWidth - 10));

    // 2. Vertical: position directly above the pointer (-cardHeight - 10px) so the card is right beside it
    // If placed too close to the top (< 12px from container top), flip to sit directly below the pointer (+14px)
    let top = mousePos.y - cardHeight - 10;
    if (top < 12) {
      top = mousePos.y + 14;
    }
    // Safety clamp within container
    top = Math.max(10, Math.min(top, containerHeight - cardHeight - 10));

    return {
      left: `${left}px`,
      top: `${top}px`,
    };
  };

  return (
    <div className="relative w-full rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xl select-none">
      {/* Map Header Controls Bar */}
      <div className="absolute top-4 left-4 right-4 z-20 flex items-center justify-between pointer-events-none">
        {/* Map Legend & Pills */}
        <div className="flex flex-col gap-2 pointer-events-auto items-start">
          <div className="bg-slate-100/95 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-slate-300/80 flex flex-wrap items-center gap-3 text-[11px] text-slate-700 shadow-md">
            
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shadow-xs" style={{ backgroundColor: PLOT_STATUS_STYLES.available.fill }} />
              <span className="font-bold text-emerald-600">Available</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shadow-xs" style={{ backgroundColor: PLOT_STATUS_STYLES.reserved.fill }} />
              <span className="font-bold text-amber-500">Reserve</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shadow-xs" style={{ backgroundColor: PLOT_STATUS_STYLES.booked.fill }} />
              <span className="font-bold text-red-600">Book</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shadow-xs bg-black" />
              <span className="font-bold text-slate-900">Allotted</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shadow-xs border border-dashed border-[#475569] bg-[#94a3b8]" />
              <span className="font-bold text-slate-700">Pending Approval</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shadow-xs" style={{ backgroundColor: SPECIAL_PLOT_STYLES.adjustment.fill }} />
              <span className="font-bold text-blue-600">Adjust</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="w-3.5 h-3.5 rounded-full border border-red-600 shadow-xs inline-block"
                style={{
                  background: 'repeating-linear-gradient(45deg, #dc2626, #dc2626 2.5px, #ffffff 2.5px, #ffffff 5px)',
                }}
              />
              <span className="font-bold text-red-600">Disputed</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full shadow-xs" style={{ backgroundColor: SPECIAL_PLOT_STYLES.amenity.fill }} />
              <span className="font-bold text-purple-600">Amenity</span>
            </div>
          </div>

          {/* D1 Pill directly under Traced Map */}
          <div className="bg-slate-100/95 backdrop-blur-md px-3 py-1 rounded-xl border border-slate-300/80 text-[11px] font-medium text-amber-800 shadow-sm flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
            <span>Color scale is not applicable to amenities</span>
          </div>
        </div>

        {/* Zoom Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-white/95 backdrop-blur-md p-1.5 rounded-2xl border border-slate-200 shadow-md">
          <button
            onClick={handleZoomIn}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-all"
            title="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={handleZoomOut}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-all"
            title="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={handleResetZoom}
            className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-all"
            title="Reset Zoom"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <span className="px-2 font-mono text-[10px] text-slate-600 font-bold border-l border-slate-200">
            {Math.round(scale * 100)}%
          </span>
        </div>
      </div>

      {/* Grouped Area Toast Notification */}
      {groupedToast && (
        <div data-testid="grouped-toast" className="absolute top-18 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 border border-amber-500/50 text-amber-200 px-4 py-2.5 rounded-2xl text-xs font-semibold shadow-2xl backdrop-blur-md flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
          <HelpCircle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{groupedToast}</span>
        </div>
      )}

      {/* Main Interactive Map Canvas */}
      <div
        ref={containerRef}
        style={{ paddingBottom: naturalWidth ? `${(naturalHeight / naturalWidth) * 100}%` : '80.52%' }}
        className={`relative w-full overflow-hidden cursor-grab ${
          isPanning ? 'cursor-grabbing' : ''
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          handleMouseUp();
          setHoveredArea(null);
        }}
      >
        <div
          className="absolute inset-0 origin-top-left transition-transform duration-75 ease-out"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
          }}
        >
          {/* Pulsing placeholder until map image loads */}
          {!imageLoaded && (
            <div className="absolute inset-0 bg-slate-100 flex items-center justify-center animate-pulse z-10">
              <div className="w-16 h-16 rounded-2xl bg-slate-200 animate-pulse" />
            </div>
          )}

          {/* Base PNG Map Layer */}
          <Image
            src={imageSrc}
            alt={blockName}
            fill
            priority
            sizes="(max-width: 2048px) 100vw, 2048px"
            className="object-contain pointer-events-none select-none"
            onLoad={() => setImageLoaded(true)}
          />

          {/* Scalable SVG Polygon Overlay */}
          <svg
            viewBox={`0 0 ${naturalWidth} ${naturalHeight}`}
            className="absolute inset-0 w-full h-full"
            preserveAspectRatio="xMidYMid meet"
            onPointerLeave={() => setHoveredArea(null)}
          >
            <defs>
              {/* Disputed Striped Pattern: alternating red and white stripes */}
              <pattern
                id="disputedHatch"
                width="14"
                height="14"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="14" height="14" fill="#dc2626" />
                <line x1="7" y1="0" x2="7" y2="14" stroke="#ffffff" strokeWidth="4" />
              </pattern>
            </defs>

            {areas.map((area, idx) => {
              const pointsStr = area.points.map((pt) => `${pt.x},${pt.y}`).join(' ');
              const isGrouped = area.isGroupedRange;
              const plot = area.plotNumber ? plotLookup.get(area.plotNumber.toLowerCase()) : null;
              const isSelected = selectedPlot && plot && selectedPlot.id === plot.id;
              const isHovered = hoveredArea?.slug === area.slug;

              // Filter checks: strictly hide non-matching plots when a filter is active
              let matchesFilter = true;
              const hasFilterActive = statusFilter !== 'all' || categoryFilter !== 'all' || Boolean(searchFilter && searchFilter.trim());

              if (searchFilter && searchFilter.trim()) {
                const q = searchFilter.toLowerCase().trim();
                const matchesNum = area.plotNumber ? area.plotNumber.toLowerCase().includes(q) : false;
                const matchesSize = plot?.size ? plot.size.toLowerCase().includes(q) : false;
                const matchesAmenity = plot?.amenityName ? plot.amenityName.toLowerCase().includes(q) : false;
                if (!matchesNum && !matchesSize && !matchesAmenity) matchesFilter = false;
              }

              if (statusFilter !== 'all') {
                const isPending = Boolean(plot?.lockReason === 'booking_request_pending' || plot?.displayStatus === 'pending' || plot?.status === 'pending');
                const visualStatus = isPending ? 'pending' : (plot?.displayStatus || plot?.status);
                const isDisputed = Boolean(visualStatus === 'disputed' || plot?.isDisputed);
                if (!plot) {
                  matchesFilter = false;
                } else if (statusFilter === 'adjustment') {
                  if (!plot.isAdjustment) matchesFilter = false;
                } else if (statusFilter === 'disputed') {
                  if (!isDisputed) matchesFilter = false;
                } else if (isDisputed) {
                  // Any genuine disputed plot belongs ONLY to the 'disputed' filter, not 'booked' or other statuses
                  matchesFilter = false;
                } else if (statusFilter === 'pending') {
                  if (!isPending) matchesFilter = false;
                } else if (statusFilter === 'available') {
                  if (visualStatus !== 'available' || plot.category === 'amenity' || plot.isAdjustment || isPending) {
                    matchesFilter = false;
                  }
                } else if (visualStatus !== statusFilter) {
                  matchesFilter = false;
                }
              }

              if (categoryFilter !== 'all') {
                if (!plot || plot.category !== categoryFilter) {
                  matchesFilter = false;
                }
              }

              // When any filter is active, completely omit non-matching plots so ONLY matching plots are rendered
              if (hasFilterActive && !matchesFilter) {
                return null;
              }

              // Styling calculation
              let fillColor = PLOT_STATUS_STYLES.available.fill; // available green default
              let fillOpacity = 0.38;
              let strokeColor = PLOT_STATUS_STYLES.available.stroke;
              let strokeWidth = 1.8;
              let isPulsing = false;
              const isLocked = Boolean(plot?.lockedBy);
              const lockReason = plot?.lockReason;

              if (isGrouped) {
                fillColor = '#38bdf8';
                fillOpacity = isHovered ? 0.45 : 0.2;
                strokeColor = '#0284c7';
                strokeWidth = 2.5;
              } else if (plot) {
                const visualStatus = plot.displayStatus || plot.status;
                const isDisputed = Boolean(visualStatus === 'disputed' || plot.isDisputed);

                // - Priority 1: Disputed plot gets red with white lines (striped hatch pattern)
                if (isDisputed) {
                  fillColor = 'url(#disputedHatch)';
                  fillOpacity = 1.0;
                  strokeColor = isHovered ? '#ffffff' : '#dc2626';
                  strokeWidth = isHovered ? 3.5 : 2.5;
                  isPulsing = false;
                } else if (visualStatus === 'allotted') {
                  fillColor = PLOT_STATUS_STYLES.allotted.fill; // #000000 (black)
                  strokeColor = PLOT_STATUS_STYLES.allotted.stroke; // #000000
                  fillOpacity = isHovered ? 1.0 : 0.95;
                  strokeWidth = 2.5;
                  isPulsing = false;
                } else if (visualStatus === 'booked' || (isLocked && lockReason === 'book')) {
                  fillColor = PLOT_STATUS_STYLES.booked.fill; // #ef4444 (red)
                  strokeColor = PLOT_STATUS_STYLES.booked.stroke;
                  fillOpacity = isHovered ? 0.88 : 0.65;
                  strokeWidth = 2.5;
                  isPulsing = false; // steady red
                } else if (isLocked && lockReason === 'reserve') {
                  fillColor = PLOT_STATUS_STYLES.reserved.fill; // #f59e0b (yellow)
                  strokeColor = PLOT_STATUS_STYLES.reserved.stroke;
                  fillOpacity = isHovered ? 0.85 : 0.65;
                  strokeWidth = 2.5;
                  isPulsing = true; // blinking yellow while reserving
                } else if (isLocked && lockReason === 'adjust') {
                  fillColor = SPECIAL_PLOT_STYLES.adjustment.fill; // #2563eb (blue)
                  strokeColor = SPECIAL_PLOT_STYLES.adjustment.stroke;
                  fillOpacity = isHovered ? 0.88 : 0.65;
                  strokeWidth = 2.5;
                  isPulsing = false; // steady blue
                } else if (isLocked && lockReason === 'booking_request_pending') {
                  fillColor = '#94a3b8'; // Slate grey fill (Point 4)
                  strokeColor = '#475569'; // Dark slate outline
                  fillOpacity = isHovered ? 0.95 : 0.8;
                  strokeWidth = 2;
                  isPulsing = false; // Steady slate grey
                } else if (isLocked) {
                  fillColor = PLOT_STATUS_STYLES.booked.fill;
                  strokeColor = PLOT_STATUS_STYLES.booked.stroke;
                  fillOpacity = 0.65;
                  strokeWidth = 2.5;
                  isPulsing = false;
                } else if (visualStatus === 'reserved') {
                  fillColor = PLOT_STATUS_STYLES.reserved.fill; // #f59e0b (yellow)
                  strokeColor = PLOT_STATUS_STYLES.reserved.stroke;
                  fillOpacity = isHovered ? 0.75 : 0.55;
                  strokeWidth = 2;
                  isPulsing = false; // steady yellow
                } else if (plot.isAdjustment) {
                  fillColor = SPECIAL_PLOT_STYLES.adjustment.fill; // #2563eb (blue)
                  strokeColor = SPECIAL_PLOT_STYLES.adjustment.stroke;
                  fillOpacity = isHovered ? 0.88 : 0.65;
                  strokeWidth = 2.5;
                  isPulsing = false; // steady blue
                } else if (plot.category === 'amenity') {
                  const style = SPECIAL_PLOT_STYLES.amenity;
                  fillColor = style.fill;
                  fillOpacity = isHovered ? 0.6 : 0.35;
                  strokeColor = style.stroke;
                  strokeWidth = 2;
                } else {
                  const style = getPlotStyle(plot);
                  fillColor = style.fill;
                  strokeColor = style.stroke;
                  fillOpacity = isHovered ? 0.75 : 0.42;
                  strokeWidth = 2;
                }
              } else if (area.category === 'amenity') {
                const style = SPECIAL_PLOT_STYLES.amenity;
                fillColor = style.fill;
                fillOpacity = isHovered ? 0.6 : 0.35;
                strokeColor = style.stroke;
                strokeWidth = 2;
              } else {
                // Not registered fallback
                fillColor = '#64748b';
                fillOpacity = 0.25;
                strokeColor = '#475569';
                strokeWidth = 1;
              }

              if (isSelected) {
                strokeColor = '#ffffff';
                strokeWidth = 4;
                fillOpacity = Math.min(fillOpacity + 0.3, 0.9);
              }


              const isHighlighted = highlightedAreaSlug === area.slug;
              if (isHighlighted) {
                strokeColor = '#facc15';
                strokeWidth = 4.5;
                fillOpacity = Math.max(fillOpacity, 0.85);
                isPulsing = true;
              } else if (isHovered && !isSelected) {
                strokeColor = '#ffffff';
                strokeWidth = 3;
                fillOpacity = Math.min(fillOpacity + 0.25, 0.88);
              }

              const status = plot?.status;
              const visualStatus = plot ? (plot.displayStatus || plot.status) : null;
              const isStatusAllotted = status === 'allotted' || visualStatus === 'allotted';
              const isDisputed = Boolean(plot && (visualStatus === 'disputed' || plot.isDisputed));
              const labelClass = isStatusAllotted ? 'text-white fill-white font-bold' : '';

              // Calculate centroid for plot label
              const center = area.points.length > 0
                ? area.points.reduce(
                    (acc, pt) => ({ x: acc.x + pt.x / area.points.length, y: acc.y + pt.y / area.points.length }),
                    { x: 0, y: 0 }
                  )
                : { x: 0, y: 0 };
              const plotLabelNumber = area.plotNumber ? area.plotNumber.replace(/^[a-z]+-/i, '') : '';

              return (
                <g key={`${area.slug}-${idx}`} className="select-none">
                  <polygon
                    data-slug={area.slug}
                    data-plot-number={area.plotNumber || ''}
                    data-grouped={isGrouped ? 'true' : 'false'}
                    data-disputed={plot && ((plot.displayStatus || plot.status) === 'disputed' || plot.isDisputed || (plot.activeReservationCount ?? 0) > 1) ? 'true' : 'false'}
                    data-highlighted={isHighlighted ? 'true' : 'false'}
                    points={pointsStr}
                    fill={fillColor}
                    fillOpacity={fillOpacity}
                    stroke={strokeColor}
                    strokeWidth={strokeWidth}
                    strokeDasharray={isLocked && lockReason === 'booking_request_pending' ? '4,3' : isGrouped ? '6,4' : undefined}
                    className={`cursor-pointer transition-all duration-150 ${
                      isPulsing ? 'animate-pulse' : ''
                    }`}
                    onMouseEnter={(e) => {
                      setHoveredArea(area);
                      const rect = containerRef.current?.getBoundingClientRect();
                      if (rect) {
                        setMousePos({
                          x: e.clientX - rect.left,
                          y: e.clientY - rect.top,
                        });
                      }
                    }}
                    onMouseMove={(e) => {
                      const rect = containerRef.current?.getBoundingClientRect();
                      if (rect) {
                        setMousePos({
                          x: e.clientX - rect.left,
                          y: e.clientY - rect.top,
                        });
                      }
                    }}
                    onMouseLeave={() => setHoveredArea((cur) => (cur?.slug === area.slug ? null : cur))}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAreaClick(area);
                    }}
                  />
                  {/* Clock icon for pending approval plot when there is room */}
                  {isLocked && lockReason === 'booking_request_pending' && area.points.length > 0 && (
                    <g
                      transform={`translate(${center.x - 7}, ${center.y - 7})`}
                      className="pointer-events-none select-none"
                    >
                      <circle cx="7" cy="7" r="6" fill="#f8fafc" stroke="#475569" strokeWidth="1.2" />
                      <line x1="7" y1="7" x2="7" y2="3.8" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
                      <line x1="7" y1="7" x2="9.8" y2="7" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
                    </g>
                  )}
                  {/* Allotted plot label (white text on black) & Disputed plot label (white text with dark red halo) */}
                  {(isStatusAllotted || isDisputed) && plotLabelNumber && (
                    <text
                      x={center.x}
                      y={center.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={14}
                      fill="#FFFFFF"
                      stroke={isDisputed ? '#991b1b' : undefined}
                      strokeWidth={isDisputed ? 2.5 : undefined}
                      style={isDisputed ? { paintOrder: 'stroke fill' } : undefined}
                      className={`pointer-events-none select-none font-bold ${labelClass}`}
                      data-plot-id={plot?.id || ''}
                      data-plot-label={plotLabelNumber}
                      data-status={visualStatus || status}
                    >
                      {plotLabelNumber}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Hover Tooltip Overlay */}
        {hoveredArea && (
          <div
            ref={tooltipRef}
            className="pointer-events-none fixed z-50 transition-opacity duration-150 ease-out"
            style={getTooltipStyle()}
          >
            {(() => {
              if (hoveredArea.isGroupedRange) {
                return (
                  <div className="w-64 rounded-2xl border border-sky-500/40 bg-slate-900/95 p-3 text-white shadow-2xl backdrop-blur-md">
                    <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase font-bold text-sky-400">
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Grouped Area ({hoveredArea.rangeSpan})</span>
                    </div>
                    <div className="mt-1 font-serif text-sm font-bold text-slate-100">
                      Commercial Retail Strip
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400 leading-snug">
                      Visual placeholder area covering unplotted span {hoveredArea.rangeSpan}. Click for information.
                    </p>
                  </div>
                );
              }

              const plot = hoveredArea.plotNumber
                ? plotLookup.get(hoveredArea.plotNumber.toLowerCase())
                : null;

              if (!plot) {
                if (hoveredArea.category === 'amenity') {
                  const title =
                    hoveredArea.amenityName === 'primeViewClub' || hoveredArea.amenityType === 'primeViewClub'
                      ? 'Prime View Club'
                      : hoveredArea.amenityName || hoveredArea.amenityType || 'Public Amenity';
                  return (
                    <div className="w-56 rounded-2xl border border-purple-500/40 bg-slate-900/95 p-3 text-white shadow-2xl backdrop-blur-md">
                      <div className="text-[10px] font-mono text-purple-400 uppercase font-bold">Public Amenity</div>
                      <div className="font-bold text-sm text-slate-100">{title}</div>
                      <div className="text-xs text-slate-400 mt-1">Size: {hoveredArea.sizeLabel}</div>
                    </div>
                  );
                }
                return (
                  <div className="w-56 rounded-2xl border border-slate-700 bg-slate-900/95 p-3 text-white shadow-2xl backdrop-blur-md">
                    <div className="text-[10px] font-mono text-slate-400 uppercase font-bold">Unregistered Plot</div>
                    <div className="font-bold text-sm text-slate-200">Plot {hoveredArea.plotNumber}</div>
                    <div className="text-xs text-slate-400 mt-1">Size: {hoveredArea.sizeLabel}</div>
                  </div>
                );
              }

              const visualStatus = plot.displayStatus || plot.status;
              const isDisputed = Boolean(visualStatus === 'disputed' || plot.isDisputed);
              const isConflict = Boolean(plot.activeReservationCount && plot.activeReservationCount > 1);
              const isLocked = Boolean(plot.lockedBy);
              const lockReason = plot.lockReason;
              const isReserving = Boolean((plot.reservingUsers && plot.reservingUsers.length > 0) || plot.reservingByName);
              const isAmenity = plot.category === 'amenity';

              return (
                <div className="w-[280px] rounded-2xl border border-slate-700 bg-slate-900/95 p-3.5 text-white shadow-2xl backdrop-blur-md">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-mono font-bold text-base text-white">
                      Plot {plot.plotNumber}
                    </span>
                    <span
                      className={`text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border ${
                        isDisputed
                          ? 'bg-rose-950 text-rose-200 border-rose-600 animate-pulse font-bold'
                          : isConflict
                          ? 'bg-amber-950 text-amber-200 border-amber-600 font-bold'
                          : (isLocked && lockReason === 'booking_request_pending')
                          ? 'bg-slate-800 text-slate-100 border-slate-600 font-bold'
                          : (isLocked && lockReason === 'adjust') || (!isLocked && plot.isAdjustment)
                          ? 'bg-blue-950 text-blue-300 border-blue-500 font-bold lowercase'
                          : visualStatus === 'allotted'
                          ? 'bg-black text-white border-slate-700 font-bold'
                          : (isLocked && lockReason === 'book') || visualStatus === 'booked'
                          ? 'bg-rose-950 text-rose-300 border-rose-700'
                          : (isLocked && lockReason === 'reserve') || visualStatus === 'reserved'
                          ? 'bg-amber-950 text-amber-300 border-amber-700'
                          : isLocked
                          ? 'bg-rose-950 text-rose-300 border-rose-700'
                          : isAmenity
                          ? 'bg-purple-950 text-purple-300 border-purple-700'
                          : 'bg-emerald-950 text-emerald-300 border-emerald-700'
                      }`}
                    >
                      {isDisputed
                        ? 'Disputed'
                        : isConflict
                        ? `Conflict (${plot.activeReservationCount})`
                        : (isLocked && lockReason === 'booking_request_pending')
                        ? 'Pending Approval'
                        : (isLocked && lockReason === 'adjust') || (!isLocked && plot.isAdjustment)
                        ? 'adjustment'
                        : (isLocked && lockReason === 'book')
                        ? 'Book'
                        : (isLocked && lockReason === 'reserve')
                        ? (visualStatus === 'reserved' ? 'Reserved' : 'Reserve')
                        : isLocked
                        ? 'Locked'
                        : isAmenity
                        ? 'Amenity'
                        : visualStatus === 'allotted'
                        ? (plot.isCustomerSuspended ? 'Allotted (Suspended)' : 'Allotted')
                        : visualStatus === 'booked'
                        ? (plot.isCustomerSuspended ? 'Booked (Suspended)' : 'Booked')
                        : visualStatus === 'reserved'
                        ? 'Reserved'
                        : 'Available'}
                    </span>
                  </div>

                  {/* Adjustment Notice */}
                  {plot.isAdjustment && (
                    <div className="mb-2 p-1.5 rounded-lg bg-blue-950/90 border border-blue-500 text-[10px] text-blue-200 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse shrink-0" />
                      <span className="font-bold lowercase">
                        adjustment: {plot.adjustmentReason || 'boundary review'}
                      </span>
                    </div>
                  )}

                  {/* Customer Suspension Warning */}
                  {plot.isCustomerSuspended && (
                    <div className="mb-2 p-1.5 rounded-lg bg-amber-950/80 border border-amber-500 text-[10px] text-amber-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="font-bold">
                        {plot.customerSuspensionReason || 'Customer Account Suspended: Associated member account is suspended.'}
                      </span>
                    </div>
                  )}

                  {/* Reservation Conflict Warning */}
                  {isConflict && !isDisputed && (
                    <div className="mb-2 p-1.5 rounded-lg bg-amber-950/80 border border-amber-500 text-[10px] text-amber-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="font-bold">
                        {plot.activeReservationCount} competing reservations — needs resolution.
                      </span>
                    </div>
                  )}

                  {/* Genuine Legal Disputed Warning */}
                  {isDisputed && (
                    <div className="mb-2 p-1.5 rounded-lg bg-rose-950/80 border border-rose-500 text-[10px] text-rose-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span className="font-bold">
                        {plot.displayStatusReason || 'Plot is currently marked as disputed.'}
                      </span>
                    </div>
                  )}

                  {isLocked && (
                    <div
                      className={`mb-2 p-1.5 rounded-lg text-[10px] flex items-center gap-1.5 border ${
                        lockReason === 'booking_request_pending'
                          ? 'bg-slate-800/90 border-slate-600 text-slate-200'
                          : lockReason === 'reserve'
                          ? 'bg-amber-900/50 border-amber-700/50 text-amber-200'
                          : lockReason === 'adjust'
                          ? 'bg-blue-900/50 border-blue-700/50 text-blue-200'
                          : 'bg-rose-900/50 border-rose-700/50 text-rose-200'
                      }`}
                    >
                      {lockReason === 'booking_request_pending' ? (
                        <Clock className="w-3.5 h-3.5 shrink-0 text-slate-300" />
                      ) : (
                        <Lock
                          className={`w-3.5 h-3.5 shrink-0 ${
                            lockReason === 'reserve'
                              ? 'text-amber-400'
                              : lockReason === 'adjust'
                              ? 'text-blue-400'
                              : 'text-rose-400'
                          }`}
                        />
                      )}
                      <span>
                        {lockReason === 'booking_request_pending'
                          ? `Booking request pending approval — requested by ${plot.lockedByName || 'Sub Admin'}, ${formatTimeAgo(plot.lockedAt)}`
                          : `Held by: ${plot.lockedByName || 'Admin'}`}
                      </span>
                    </div>
                  )}

                  {isReserving && !isLocked && (
                    <div className="mb-2 p-1.5 rounded-lg bg-amber-900/50 border border-amber-700/50 text-[10px] text-amber-200 flex items-center gap-1.5">
                      <BookmarkCheck className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>
                        Being reserved by{' '}
                        {plot.reservingUsers && plot.reservingUsers.length > 0
                          ? plot.reservingUsers.map((u) => u.adminName.split(' ')[0]).join(', ')
                          : plot.reservingByName?.split(' ')[0] || 'Admin'}
                      </span>
                    </div>
                  )}

                  <div className="text-xs text-slate-300 mt-1">
                    {isAmenity ? (
                      <div className="font-semibold text-purple-300">{plot.amenityName}</div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="capitalize">{plot.size} • {String(plot.category).replace(/_/g, ' ')}</span>
                        <span className="font-mono font-bold text-emerald-400">
                          {plot.price > 0 ? `PKR ${(plot.price / 1000000).toFixed(1)}M` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-800 text-[10px] text-slate-400 flex items-center justify-between">
                    <span>Click to {isAmenity ? 'view utility details' : 'open action drawer'}</span>
                    <span className="font-mono">ID: {plot.id}</span>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileEdit,
  Layers,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Save,
  X,
  ShieldAlert,
  Tag,
  Sparkles,
  MapPin,
  DollarSign,
  Maximize2,
  RefreshCw,
  Plus,
  Trash2,
  Image as ImageIcon,
  CreditCard,
  Upload,
  Loader2,
  ZoomIn,
  ZoomOut,
  Move,
  RotateCcw,
  Sliders,
  Crop,
} from 'lucide-react';
import { ImageAdjustment } from '@/components/ui/PlotCarousel';
import { uploadContentImage } from '@/lib/utils/contentImageUpload';
import { AdminSession, ContentBlock, ContentSection } from '@/lib/mock/types';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import {
  getContentBlocks,
  saveContentBlock,
  createContentBlock,
  deleteContentBlock,
} from '@/lib/dal/content';
import { AdminContentCrmSkeleton } from '@/components/ui/skeleton';
import { getCache, setCache, reconcileItems } from '@/lib/dal/apiCache';
import { runLane1, runLane2 } from '@/lib/requestLanes';
import { AdminActionToast } from '@/components/admin/AdminActionToast';
import { toSafeErrorMessage } from '@/lib/safeError';
import { formatYouTubeEmbedUrl } from '@/lib/dal/youtube';
import { normalizeImagePath, getCropImageStyle, ImageCropData, ImageAdjustmentData, convert16x9To3x2Crop } from '@/lib/images';

const PAGE_SIZE = 10;

/**
 * Normalizes multiple tags and legacy category into a clean, deduplicated array of tags.
 */
function normalizeTags(tagsInput?: any, legacyCategory?: any): string[] {
  const list: string[] = [];
  if (Array.isArray(tagsInput)) {
    for (const item of tagsInput) {
      if (typeof item === 'string' && item.trim()) list.push(item.trim());
    }
  } else if (typeof tagsInput === 'string' && tagsInput.trim()) {
    for (const item of tagsInput.split(',')) {
      if (item.trim()) list.push(item.trim());
    }
  }

  if (legacyCategory && typeof legacyCategory === 'string' && legacyCategory.trim()) {
    list.push(legacyCategory.trim());
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of list) {
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(tag);
    }
  }
  return result;
}

export default function ContentCMSPage() {
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState<ContentSection>('plans');
  const [blocks, setBlocks] = useState<ContentBlock[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [page, setPage] = useState<number>(1);
  const [totalRecords, setTotalRecords] = useState<number>(0);
  // Edit / Create Drawer state
  const [editingBlock, setEditingBlock] = useState<ContentBlock | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [editForm, setEditForm] = useState<{
    title: string;
    subtitle: string;
    category: string;
    content: string;
    price?: number;
    size?: string;
    downPayment?: string;
    monthly?: string;
    halfYearly?: string;
    possession?: string;
    date?: string;
    location?: string;
    imageUrl?: string;
    galleryImages: string[];
    videoUrl?: string;
    tagsString?: string;
    imageAdjustment?: ImageAdjustment;
    galleryAdjustments?: Record<string, ImageAdjustment>;
    featured: boolean;
  }>({
    title: '',
    subtitle: '',
    category: '',
    content: '',
    galleryImages: [],
    videoUrl: '',
    imageAdjustment: { zoom: 1, x: 0, y: 0 },
    galleryAdjustments: {},
    featured: false,
  });
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [galleryWarning, setGalleryWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Cloudflare R2 / Storage Upload State
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [uploadSuccessMessage, setUploadSuccessMessage] = useState<string | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

  // Manual Image Adjustment (Position & Zoom) State for Plans & Events
  interface AdjustTarget {
    type: 'cover' | 'gallery';
    imageUrl: string;
    imageKey?: string;
    galleryIndex?: number;
  }
  const [adjustTarget, setAdjustTarget] = useState<AdjustTarget | null>(null);
  const [isAdjustingImage, setIsAdjustingImage] = useState(false);
  const [tempAdjustment, setTempAdjustment] = useState<ImageAdjustment>({ zoom: 1, x: 0, y: 0 });
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [editorNaturalDims, setEditorNaturalDims] = useState<{ width: number; height: number } | null>(null);
  const dragStartRef = useRef<{ startX: number; startY: number; initX: number; initY: number } | null>(null);
  const imgBoxRef = useRef<HTMLDivElement | null>(null);
  const cropDragRef = useRef<{ startX: number; startY: number; initCropX: number; initCropY: number; boxWidthPx: number; boxHeightPx: number } | null>(null);

  // Optimistic Concurrency Control (OCC) conflict state
  const [conflictError, setConflictError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const pageRef = useRef(page);
  useEffect(() => { pageRef.current = page; }, [page]);
  const activeSectionRef = useRef<ContentSection>(activeSection);
  useEffect(() => { activeSectionRef.current = activeSection; }, [activeSection]);

  const handleSectionSwitch = (newSection: ContentSection) => {
    if (newSection === activeSection) return;
    setActiveSection(newSection);
    activeSectionRef.current = newSection;
    setPage(1);
    const s = session || getActiveAdminSession();
    if (s) {
      const cacheKey = `/content:${newSection}:${s.adminId}`;
      const cached = getCache<ContentBlock[]>(cacheKey, true);
      if (cached && cached.length > 0) {
        setBlocks(cached);
        setLoading(false);
      } else {
        setBlocks([]);
        setLoading(true);
      }
      loadData(s, newSection, 1, false, false);
    }
  };

  // Load content blocks
  const loadData = useCallback(async (currentSession: AdminSession, section: ContentSection, p = 1, isLoadMore = false, isBackground = false) => {
    const fetchPage = isLoadMore ? p : 1;
    const fetchPageSize = isLoadMore ? PAGE_SIZE : p * PAGE_SIZE;
    const cacheKey = `/content:${section}:${currentSession.adminId}`;

    if (!isBackground && !isLoadMore) {
      const cached = getCache<ContentBlock[]>(cacheKey, true);
      if (cached && cached.length > 0) {
        setBlocks(cached);
        setLoading(false);
      } else {
        setBlocks([]);
        setLoading(true);
      }
    }

    const currentReq = ++reqIdRef.current;
    const fetcher = async (signal?: AbortSignal) => {
      return await getContentBlocks(currentSession, section, {
        page: fetchPage,
        pageSize: fetchPageSize
      }, signal);
    };

    try {
      let res: any;
      if (isBackground) {
        res = await runLane2({
          screen: 'content-cms',
          key: cacheKey,
          isRefresh: true,
          fn: fetcher,
        });
      } else {
        res = await runLane1({
          screen: 'content-cms',
          key: cacheKey,
          fn: fetcher,
        });
      }

      if (!res || currentReq !== reqIdRef.current || section !== activeSectionRef.current) return;

      if (res.ok) {
        if (isLoadMore) {
          setBlocks((prev) => {
            const existing = new Set(prev.map((b: ContentBlock) => b.id));
            const newItems = res.blocks.filter((b: ContentBlock) => !existing.has(b.id));
            return [...prev, ...newItems];
          });
        } else {
          setBlocks(res.blocks || []);
        }
        setTotalRecords(res.total || 0);
        if (fetchPage === 1) {
          setCache(cacheKey, res.blocks.slice(0, PAGE_SIZE));
        }
      }
    } catch (err: any) {
      if (err?.message === 'REQUEST_SUPERSEDED') return;
      if (currentReq !== reqIdRef.current) return;
    } finally {
      if (!isBackground && currentReq === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    const cur = getActiveAdminSession();
    if (!cur) {
      router.push('/admin/login');
      return;
    }
    setSession(cur);
    loadData(cur, activeSectionRef.current, 1, false, false);

    // Auto-refresh content list every 60 seconds in Lane 2
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const latestSession = getActiveAdminSession();
      if (latestSession) {
        loadData(latestSession, activeSectionRef.current, pageRef.current, false, true);
      }
    }, 60000);

    return () => clearInterval(intervalId);
  }, [router, loadData]);

  useEffect(() => {
    setPage(1);
  }, [activeSection]);

  const observerTarget = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loading && blocks.length < totalRecords) {
          const nextPage = page + 1;
          setPage(nextPage);
          if (session) {
            setLoading(true);
            loadData(session, activeSection, nextPage, true);
          }
        }
      },
      { threshold: 0.1 }
    );

    if (observerTarget.current) {
      observer.observe(observerTarget.current);
    }

    return () => {
      if (observerTarget.current) observer.unobserve(observerTarget.current);
    };
  }, [loading, blocks.length, totalRecords, page, session, activeSection, loadData]);

  // Flash feedback timer
  useEffect(() => {
    if (feedback) {
      const t = setTimeout(() => setFeedback(null), 4500);
      return () => clearTimeout(t);
    }
  }, [feedback]);

  // Start editing an existing block (Optimistic Concurrency Control)
  const handleStartEdit = (block: ContentBlock) => {
    if (!session) return;
    setEditError(null);
    setConflictError(null);
    setIsCreating(false);
    setEditingBlock(block);
    setEditForm({
      title: block.title,
      subtitle: block.subtitle || '',
      category: block.category || '',
      content: block.content,
      price: typeof block.metadata.price === 'number'
        ? block.metadata.price
        : (block.metadata.price ? Number(String(block.metadata.price).replace(/,/g, '')) || undefined : undefined),
      size: block.metadata.size,
      downPayment: (block.metadata.downPayment as string) || '',
      monthly: (block.metadata.monthly as string) || '',
      halfYearly: (block.metadata.halfYearly as string) || '',
      possession: (block.metadata.possession as string) || '',
      date: block.metadata.date,
      location: block.metadata.location,
      imageUrl: normalizeImagePath(block.metadata.imageUrl || '') || (block.id === 'plan-02-kanal' ? '/new assests/our plan assests/card 6.webp' : (block.id.includes('pre-launch') ? '/new assests/Events and media/event1/QAS07033.JPG_2K_202609031135.webp' : '')),
      galleryImages: Array.isArray(block.metadata.galleryImages) && block.metadata.galleryImages.length > 0 && !block.metadata.galleryImages[0].includes('sample')
        ? (block.metadata.galleryImages as string[]).map((img) => normalizeImagePath(img)).slice(0, 9)
        : (block.id.includes('pre-launch')
          ? [
            '/new assests/Events and media/event1/WhatsApp Image 2026-09-06 at 3.10.12 PM.webp',
            '/new assests/Events and media/event1/QAS07025.JPG_202609031129.webp',
            '/new assests/Events and media/event1/QAS07031.JPG_2K_202609031134.webp',
            '/new assests/Events and media/event1/QAS07033.JPG_2K_202609031135.webp',
            '/new assests/Events and media/event1/QAS07562_improved.webp',
            '/new assests/Events and media/event1/QAS07590_glow.webp',
            '/new assests/Events and media/event1/QAS07600.png_2K_202609031145.webp',
            '/new assests/Events and media/event1/QAS07627.JPG_202609031125.webp',
          ]
          : []),
      videoUrl: (block.metadata.videoUrl as string) || '',
      tagsString: normalizeTags(block.metadata.tags, block.category || block.metadata.category).join(', '),
      imageAdjustment: block.metadata?.imageAdjustment && typeof block.metadata.imageAdjustment === 'object'
        ? {
            zoom: Number((block.metadata.imageAdjustment as any).zoom) || 1,
            x: Number((block.metadata.imageAdjustment as any).x) || 0,
            y: Number((block.metadata.imageAdjustment as any).y) || 0,
            crop: (block.metadata.imageAdjustment as any).crop && typeof (block.metadata.imageAdjustment as any).crop === 'object'
              ? (block.metadata.imageAdjustment as any).crop
              : undefined,
          }
        : { zoom: 1, x: 0, y: 0 },
      galleryAdjustments: block.metadata?.galleryAdjustments && typeof block.metadata.galleryAdjustments === 'object'
        ? (block.metadata.galleryAdjustments as Record<string, ImageAdjustment>)
        : {},
      featured: Boolean(block.metadata.featured),
    });
    setNewGalleryUrl('');
    setGalleryWarning(null);
  };

  // Reload latest version after concurrency conflict (OCC)
  const handleReloadLatest = async () => {
    if (!editingBlock || !session) return;
    setSaving(true);
    const res = await getContentBlocks(session, editingBlock.section);
    if (res.ok) {
      const latest = res.blocks.find((b) => b.id === editingBlock.id);
      if (latest) {
        setEditingBlock(latest);
        setEditForm({
          title: latest.title,
          subtitle: latest.subtitle || '',
          category: latest.category || '',
          content: latest.content,
          price: typeof latest.metadata.price === 'number'
            ? latest.metadata.price
            : (latest.metadata.price ? Number(String(latest.metadata.price).replace(/,/g, '')) || undefined : undefined),
          size: latest.metadata.size,
          downPayment: (latest.metadata.downPayment as string) || '',
          monthly: (latest.metadata.monthly as string) || '',
          halfYearly: (latest.metadata.halfYearly as string) || '',
          possession: (latest.metadata.possession as string) || '',
          date: latest.metadata.date,
          location: latest.metadata.location,
          imageUrl: normalizeImagePath(latest.metadata.imageUrl || ''),
          galleryImages: Array.isArray(latest.metadata.galleryImages)
            ? latest.metadata.galleryImages.map((img) => normalizeImagePath(img))
            : [],
          videoUrl: (latest.metadata.videoUrl as string) || '',
          tagsString: normalizeTags(latest.metadata.tags, latest.category || latest.metadata.category).join(', '),
          imageAdjustment: latest.metadata?.imageAdjustment && typeof latest.metadata.imageAdjustment === 'object'
            ? {
                zoom: Number((latest.metadata.imageAdjustment as any).zoom) || 1,
                x: Number((latest.metadata.imageAdjustment as any).x) || 0,
                y: Number((latest.metadata.imageAdjustment as any).y) || 0,
                crop: (latest.metadata.imageAdjustment as any).crop && typeof (latest.metadata.imageAdjustment as any).crop === 'object'
                  ? (latest.metadata.imageAdjustment as any).crop
                  : undefined,
              }
            : { zoom: 1, x: 0, y: 0 },
          galleryAdjustments: latest.metadata?.galleryAdjustments && typeof latest.metadata.galleryAdjustments === 'object'
            ? (latest.metadata.galleryAdjustments as Record<string, ImageAdjustment>)
            : {},
          featured: Boolean(latest.metadata.featured),
        });
        setConflictError(null);
        setEditError(null);
        setFeedback({
          type: 'success',
          message: `Reloaded latest version (v${latest.version}) of "${latest.title}".`,
        });
      }
    }
    setSaving(false);
  };

  // Start creating a new block
  const handleStartCreate = () => {
    if (!session) return;
    setEditingBlock(null);
    setIsCreating(true);
    setEditError(null);
    setEditForm({
      title: '',
      subtitle: '',
      category: activeSection === 'plans' ? 'residential' : 'ceremony',
      content: '',
      price: undefined,
      size: '',
      downPayment: '',
      monthly: '',
      halfYearly: '',
      possession: '',
      date: '',
      location: '',
      imageUrl: '',
      galleryImages: [],
      videoUrl: '',
      tagsString: '',
      imageAdjustment: { zoom: 1, x: 0, y: 0 },
      galleryAdjustments: {},
      featured: false,
    });
    setNewGalleryUrl('');
    setGalleryWarning(null);
  };

  // Close / Cancel modal instantaneously
  const handleCancelModal = () => {
    setIsCreating(false);
    setEditingBlock(null);
    setEditError(null);
    setConflictError(null);
  };

  // Close modal on Escape key press
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (editingBlock || isCreating)) {
        handleCancelModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingBlock, isCreating, session, activeSection]);

  // Handlers for Cloudflare R2 direct image upload
  const handleCoverFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !session) return;
    setUploadingCover(true);
    setEditError(null);
    setUploadSuccessMessage(null);

    const contentId = editingBlock?.id || (isCreating ? 'new' : 'general');
    const res = await uploadContentImage({
      file,
      token: session.token,
      section: activeSection,
      contentId,
      purpose: 'cover',
    });

    setUploadingCover(false);
    if (coverFileInputRef.current) {
      coverFileInputRef.current.value = '';
    }

    if (!res.ok || !res.fileUrl) {
      setEditError(res.error || 'Failed to upload cover picture. Try again later.');
      return;
    }

    setEditForm((prev) => ({
      ...prev,
      imageUrl: normalizeImagePath(res.fileUrl),
      imageAdjustment: { zoom: 1, x: 0, y: 0, crop: undefined },
    }));
    setUploadSuccessMessage('Cover image uploaded. Click "Save Changes" to publish.');
  };

  // Helper to compute a true 3:2 crop box within the original image boundaries
  const compute3x2Crop = (
    naturalWidth: number,
    naturalHeight: number,
    zoom: number,
    xPosPercent: number, // 0 = left, 50 = center, 100 = right
    yPosPercent: number  // 0 = top, 50 = center, 100 = bottom
  ): ImageCropData => {
    const targetAspect = 3 / 2; // 1.5:1 (3:2)
    const imgAspect = naturalWidth / naturalHeight;
    const z = Math.max(1, Math.min(zoom || 1, 3.5));

    let widthPercent: number;
    let heightPercent: number;

    if (imgAspect >= targetAspect) {
      // Wider than 3:2 -> fits height, wider horizontally
      const baseWidth = naturalHeight * targetAspect;
      widthPercent = (baseWidth / naturalWidth) * (100 / z);
      heightPercent = 100 / z;
    } else {
      // Taller than 3:2 -> fits width, taller vertically
      const baseHeight = naturalWidth / targetAspect;
      widthPercent = 100 / z;
      heightPercent = (baseHeight / naturalHeight) * (100 / z);
    }

    widthPercent = Math.min(Math.max(widthPercent, 1), 100);
    heightPercent = Math.min(Math.max(heightPercent, 1), 100);

    const maxLeft = 100 - widthPercent;
    const maxTop = 100 - heightPercent;

    const clampedXPos = Math.min(Math.max(xPosPercent, 0), 100);
    const clampedYPos = Math.min(Math.max(yPosPercent, 0), 100);

    const x = maxLeft > 0 ? (clampedXPos / 100) * maxLeft : 0;
    const y = maxTop > 0 ? (clampedYPos / 100) * maxTop : 0;

    return {
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      width: Number(widthPercent.toFixed(4)),
      height: Number(heightPercent.toFixed(4)),
      naturalWidth,
      naturalHeight,
      aspectRatio: '3:2',
    };
  };

  const handleUpdateCrop = (newZoom: number, xPosPercent: number, yPosPercent: number) => {
    if (!editorNaturalDims) return;
    const crop = compute3x2Crop(
      editorNaturalDims.width,
      editorNaturalDims.height,
      newZoom,
      xPosPercent,
      yPosPercent
    );
    setTempAdjustment({
      zoom: Number(newZoom.toFixed(2)),
      x: Math.round(((crop.x + crop.width / 2) - 50) * 1.5),
      y: Math.round(((crop.y + crop.height / 2) - 50) * 1.5),
      crop,
    });
  };

  // Pointer drag for the 3:2 crop box over the stage
  const handleCropBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {}

    const imgBox = imgBoxRef.current;
    if (!imgBox || !tempAdjustment.crop) return;

    const rect = imgBox.getBoundingClientRect();
    cropDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initCropX: tempAdjustment.crop.x,
      initCropY: tempAdjustment.crop.y,
      boxWidthPx: rect.width,
      boxHeightPx: rect.height,
    };
    setIsDraggingImage(true);
  };

  const handleCropBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropDragRef.current || !tempAdjustment.crop) return;
    const { startX, startY, initCropX, initCropY, boxWidthPx, boxHeightPx } = cropDragRef.current;
    if (boxWidthPx <= 0 || boxHeightPx <= 0) return;

    const deltaX = e.clientX - startX;
    const deltaY = e.clientY - startY;

    const deltaXPercent = (deltaX / boxWidthPx) * 100;
    const deltaYPercent = (deltaY / boxHeightPx) * 100;

    const maxLeft = 100 - tempAdjustment.crop.width;
    const maxTop = 100 - tempAdjustment.crop.height;

    const nextX = maxLeft > 0 ? Math.min(Math.max(initCropX + deltaXPercent, 0), maxLeft) : 0;
    const nextY = maxTop > 0 ? Math.min(Math.max(initCropY + deltaYPercent, 0), maxTop) : 0;

    setTempAdjustment((prev) => {
      if (!prev.crop) return prev;
      return {
        ...prev,
        x: Math.round(((nextX + prev.crop.width / 2) - 50) * 1.5),
        y: Math.round(((nextY + prev.crop.height / 2) - 50) * 1.5),
        crop: {
          ...prev.crop,
          x: Number(nextX.toFixed(4)),
          y: Number(nextY.toFixed(4)),
        },
      };
    });
  };

  const handleCropBoxPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch {}
    cropDragRef.current = null;
    setIsDraggingImage(false);
  };

  // Manual Image Adjustment Handlers for Development Plans & Society Events
  const handleOpenCoverAdjustment = () => {
    if (!editForm.imageUrl?.trim()) return;
    setAdjustTarget({
      type: 'cover',
      imageUrl: editForm.imageUrl.trim(),
    });
    let adj = editForm.imageAdjustment || { zoom: 1, x: 0, y: 0 };
    if (activeSection === 'events' && adj.crop && adj.crop.aspectRatio === '16:9') {
      adj = { ...adj, crop: convert16x9To3x2Crop(adj.crop) };
    }
    setTempAdjustment(adj);
    setEditorNaturalDims(null);
    setIsAdjustingImage(true);
  };

  const handleOpenGalleryAdjustment = (imageUrl: string, index: number) => {
    if (!imageUrl?.trim()) return;
    const normKey = normalizeImagePath(imageUrl.trim());
    let current = editForm.galleryAdjustments?.[normKey] || editForm.galleryAdjustments?.[imageUrl.trim()] || { zoom: 1, x: 0, y: 0 };
    if (current.crop && current.crop.aspectRatio === '16:9') {
      current = { ...current, crop: convert16x9To3x2Crop(current.crop) };
    }
    setAdjustTarget({
      type: 'gallery',
      imageUrl: imageUrl.trim(),
      imageKey: normKey,
      galleryIndex: index,
    });
    setTempAdjustment(current);
    setEditorNaturalDims(null);
    setIsAdjustingImage(true);
  };

  const handleApplyAdjustment = () => {
    if (!adjustTarget) return;
    if (adjustTarget.type === 'cover') {
      setEditForm((prev) => ({
        ...prev,
        imageAdjustment: tempAdjustment,
      }));
    } else {
      const key = adjustTarget.imageKey || normalizeImagePath(adjustTarget.imageUrl);
      setEditForm((prev) => ({
        ...prev,
        galleryAdjustments: {
          ...(prev.galleryAdjustments || {}),
          [key]: tempAdjustment,
        },
      }));
    }
    setIsAdjustingImage(false);
    setAdjustTarget(null);
  };

  const handleCancelAdjustment = () => {
    setIsAdjustingImage(false);
    setAdjustTarget(null);
  };

  const handleResetAdjustment = () => {
    setTempAdjustment({ zoom: 1, x: 0, y: 0, crop: undefined });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {}
    setIsDraggingImage(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: tempAdjustment.x,
      initY: tempAdjustment.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingImage || !dragStartRef.current) return;
    const deltaX = e.clientX - dragStartRef.current.startX;
    const deltaY = e.clientY - dragStartRef.current.startY;
    const factor = 0.22 / Math.max(tempAdjustment.zoom || 1, 0.5);
    const newX = Math.min(Math.max(Math.round(dragStartRef.current.initX + deltaX * factor), -60), 60);
    const newY = Math.min(Math.max(Math.round(dragStartRef.current.initY + deltaY * factor), -60), 60);
    setTempAdjustment((prev) => ({ ...prev, x: newX, y: newY }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch {}
    setIsDraggingImage(false);
    dragStartRef.current = null;
  };

  const handleGalleryFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !session) return;

    if (editForm.galleryImages.length >= 9) {
      setGalleryWarning('The tenth gallery picture is refused. At most 9 gallery pictures are allowed.');
      if (galleryFileInputRef.current) galleryFileInputRef.current.value = '';
      return;
    }

    setUploadingGallery(true);
    setGalleryWarning(null);
    setEditError(null);
    setUploadSuccessMessage(null);

    const contentId = editingBlock?.id || (isCreating ? 'new' : 'general');
    const res = await uploadContentImage({
      file,
      token: session.token,
      section: 'events',
      contentId,
      purpose: 'gallery',
    });

    setUploadingGallery(false);
    if (galleryFileInputRef.current) {
      galleryFileInputRef.current.value = '';
    }

    if (!res.ok || !res.fileUrl) {
      setEditError(res.error || 'Failed to upload gallery picture. Try again later.');
      return;
    }

    setEditForm((prev) => ({
      ...prev,
      galleryImages: [...prev.galleryImages, res.fileUrl!],
    }));
    setUploadSuccessMessage('Gallery image uploaded. Click "Save Changes" to publish.');
  };

  // Save changes (Create or Update)
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setSaving(true);
    setEditError(null);

    const normalizedTags = normalizeTags(editForm.tagsString);
    const primaryCategory = activeSection === 'plans'
      ? (normalizedTags[0] || 'residential')
      : (editForm.category?.trim() || normalizedTags[0] || 'ceremony');

    const finalImageUrl = normalizeImagePath(editForm.imageUrl?.trim()) || null;

    const metadata: Record<string, unknown> = {
      imageUrl: finalImageUrl,
      featured: editForm.featured,
      tags: normalizedTags,
    };

    if (activeSection === 'plans') {
      metadata.category = primaryCategory;
      metadata.price = editForm.price !== undefined && !isNaN(editForm.price) ? editForm.price : null;
      metadata.size = editForm.size?.trim() || null;
      metadata.downPayment = editForm.downPayment?.trim() || null;
      metadata.monthly = editForm.monthly?.trim() || null;
      metadata.halfYearly = editForm.halfYearly?.trim() || null;
      metadata.possession = editForm.possession?.trim() || null;
      if (editForm.imageAdjustment) {
        metadata.imageAdjustment = {
          zoom: Math.min(Math.max(Number(editForm.imageAdjustment.zoom) || 1, 0.5), 4),
          x: Math.min(Math.max(Number(editForm.imageAdjustment.x) || 0, -100), 100),
          y: Math.min(Math.max(Number(editForm.imageAdjustment.y) || 0, -100), 100),
        };
      }
    } else {
      metadata.date = editForm.date?.trim() || null;
      metadata.location = editForm.location?.trim() || null;
      metadata.videoUrl = editForm.videoUrl?.trim()
        ? formatYouTubeEmbedUrl(editForm.videoUrl) || editForm.videoUrl.trim()
        : null;

      if (editForm.galleryImages.length > 9) {
        setEditError('The tenth gallery picture is refused. Maximum of 9 gallery pictures allowed.');
        setSaving(false);
        return;
      }
      const cleanGallery = editForm.galleryImages
        .map((img) => normalizeImagePath(img.trim()))
        .filter(Boolean)
        .slice(0, 9);
      metadata.galleryImages = cleanGallery;

      if (editForm.imageAdjustment) {
        metadata.imageAdjustment = {
          zoom: Math.min(Math.max(Number(editForm.imageAdjustment.zoom) || 1, 0.5), 4),
          x: Math.min(Math.max(Number(editForm.imageAdjustment.x) || 0, -100), 100),
          y: Math.min(Math.max(Number(editForm.imageAdjustment.y) || 0, -100), 100),
          ...(editForm.imageAdjustment.crop ? { crop: editForm.imageAdjustment.crop } : {}),
        };
      }

      if (editForm.galleryAdjustments && typeof editForm.galleryAdjustments === 'object') {
        const validNormKeys = new Set(cleanGallery);
        const cleanGalleryAdj: Record<string, ImageAdjustment> = {};
        for (const [k, adj] of Object.entries(editForm.galleryAdjustments)) {
          const normK = normalizeImagePath(k);
          if (validNormKeys.has(normK) || validNormKeys.has(k)) {
            cleanGalleryAdj[normK] = {
              zoom: Math.min(Math.max(Number(adj.zoom) || 1, 0.5), 4),
              x: Math.min(Math.max(Number(adj.x) || 0, -100), 100),
              y: Math.min(Math.max(Number(adj.y) || 0, -100), 100),
              ...(adj.crop ? { crop: adj.crop } : {}),
            };
          }
        }
        if (Object.keys(cleanGalleryAdj).length > 0) {
          metadata.galleryAdjustments = cleanGalleryAdj;
        }
      }
    }

    const payloadContent = activeSection === 'plans'
      ? (editForm.content.trim() || editForm.title.trim() || 'Plan Details')
      : editForm.content.trim();
    const payloadSubtitle = activeSection === 'plans'
      ? undefined
      : (editForm.subtitle.trim() || undefined);

    try {
      if (isCreating) {
        const res = await runLane1({
          screen: 'content-cms',
          isSave: true,
          fn: async () => createContentBlock(session, {
            section: activeSection,
            title: editForm.title.trim(),
            subtitle: payloadSubtitle,
            category: primaryCategory,
            content: payloadContent,
            metadata,
          }),
        });

        if (!res.ok) {
          setEditError(toSafeErrorMessage(res.error || 'Failed to create content block.'));
          return;
        }

        if (res.block) {
          setBlocks((prev) => [res.block as ContentBlock, ...prev]);
        }
        setIsCreating(false);
        setFeedback({
          type: 'success',
          message: `${activeSection === 'plans' ? 'Plan card' : 'Event'} "${editForm.title}" published successfully.`,
        });

        // Broadcast update for automatic real-time UI refresh across tabs and pages
        window.dispatchEvent(new CustomEvent('cms-content-updated', { detail: { section: activeSection } }));
        try {
          const ch = new BroadcastChannel('cms_updates');
          ch.postMessage({ type: 'CONTENT_UPDATED', section: activeSection });
          ch.close();
        } catch { }
        try {
          localStorage.setItem('cms_last_update', Date.now().toString());
        } catch { }

        loadData(session, activeSection);
        return;
      }

      if (editingBlock) {
        const blockId = editingBlock.id;
        const res = await runLane1({
          screen: 'content-cms',
          isSave: true,
          fn: async () => saveContentBlock(session, blockId, {
            version: editingBlock.version,
            title: editForm.title.trim(),
            subtitle: payloadSubtitle,
            category: primaryCategory,
            content: payloadContent,
            metadata,
          }),
        });

        if (!res.ok) {
          if (res.error === 'CONTENT_VERSION_CONFLICT') {
            setConflictError(
              'This content was modified by another administrator while you were editing. Your unsaved changes are preserved below. Review them and click "Reload Latest Version" to update.'
            );
          } else {
            setEditError(toSafeErrorMessage(res.error || 'Failed to save content block.'));
          }
          return;
        }

        if (res.block) {
          setBlocks((prev) => prev.map((b) => (b.id === blockId ? (res.block as ContentBlock) : b)));
        }
        setEditingBlock(null);
        setFeedback({
          type: 'success',
          message: `Content block "${editForm.title}" updated and published successfully.`,
        });

        // Broadcast update for automatic real-time UI refresh across tabs and pages
        window.dispatchEvent(new CustomEvent('cms-content-updated', { detail: { section: activeSection, blockId } }));
        try {
          const ch = new BroadcastChannel('cms_updates');
          ch.postMessage({ type: 'CONTENT_UPDATED', section: activeSection, blockId });
          ch.close();
        } catch { }
        try {
          localStorage.setItem('cms_last_update', Date.now().toString());
        } catch { }

        loadData(session, activeSection);
      }
    } catch (err: any) {
      setEditError(toSafeErrorMessage(err?.message || 'Failed to save content block.'));
    } finally {
      setSaving(false);
    }
  };

  // Delete a block with confirmation
  const handleDeleteBlock = async (block: ContentBlock) => {
    if (!session) return;
    if (!confirm(`Are you sure you want to delete "${block.title}"? This cannot be undone.`)) {
      return;
    }

    try {
      const res = await runLane1({
        screen: 'content-cms',
        isSave: true,
        fn: async () => deleteContentBlock(session, block.id),
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: toSafeErrorMessage(res.error || 'Failed to delete content block.'),
        });
        return;
      }

      setFeedback({
        type: 'success',
        message: `Content block "${block.title}" deleted.`,
      });
      loadData(session, activeSection);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: toSafeErrorMessage(err?.message || 'Failed to delete content block.'),
      });
    }
  };

  // Format countdown seconds into mm:ss
  const formatCountdown = (totalSecs: number | null) => {
    if (totalSecs === null || isNaN(totalSecs)) return '--:--';
    const m = Math.floor(totalSecs / 60);
    const s = totalSecs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (!mounted || !session) {
    return <AdminContentCrmSkeleton />;
  }

  // Permission Guard
  const canAccess = session?.role === 'super_admin' || Boolean(session?.permissions?.can_edit_content);
  if (!canAccess) {
    return (
      <div className="max-w-2xl mx-auto mt-12 bg-white rounded-2xl border border-rose-200 p-8 shadow-sm text-center">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2 font-serif">Access Denied: Content CRM</h2>
        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Your administrative account does not have permission to edit website plans or society events. Contact administration to adjust your privileges.
        </p>
        <button
          onClick={() => router.push('/admin/dashboard')}
          className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition shadow-xs cursor-pointer"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Action Toast Feedback Popup */}
      <AdminActionToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Header & Section Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-50 border border-violet-100 flex items-center justify-center text-violet-600">
              <FileEdit className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 font-serif tracking-tight">
                Plans & Events Content CRM
              </h1>
              <p className="text-xs text-slate-500">
                Manage development plans and official society events with optimistic concurrency protection.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {/* Tabs */}
            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-bold">
              <button
                id="tab-plans"
                type="button"
                onClick={() => handleSectionSwitch('plans')}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-all cursor-pointer ${activeSection === 'plans'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                  }`}
              >
                <Layers className="w-3.5 h-3.5 text-emerald-600" />
                <span>Development Plans ({blocks.length && activeSection === 'plans' ? blocks.length : 6})</span>
              </button>
              <button
                id="tab-events"
                type="button"
                onClick={() => handleSectionSwitch('events')}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-all cursor-pointer ${activeSection === 'events'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                  }`}
              >
                <Calendar className="w-3.5 h-3.5 text-violet-600" />
                <span>Society Events</span>
              </button>
            </div>

            {/* Create New Block Button */}
            <button
              id="add-content-btn"
              onClick={handleStartCreate}
              className="flex items-center gap-2 px-4 py-2 bg-[#10251E] hover:bg-[#18392C] text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#D4AF37]" />
              <span>{activeSection === 'plans' ? 'Add Plan Card' : 'Add Event'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Content Blocks Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-1">
        {loading && blocks.length === 0 ? (
          [...Array(4)].map((_, i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs animate-pulse space-y-4"
            >
              <div className="h-40 bg-slate-100 rounded-xl w-full" />
              <div className="h-5 bg-slate-200 rounded w-2/3" />
              <div className="h-4 bg-slate-100 rounded w-1/2" />
              <div className="h-16 bg-slate-50 rounded w-full" />
            </div>
          ))
        ) : blocks.length === 0 ? (
          <div className="col-span-full py-12 text-center text-slate-400">
            No content cards found.
          </div>
        ) : (
          blocks.map((block) => {
            const isLockedByMe = block.lockedBy === session?.adminId;
            const isLockedByOther = block.lockedBy && block.lockedBy !== session?.adminId;

            return (
              <div
                key={block.id}
                className="bg-white rounded-2xl border border-slate-200/80 hover:border-slate-300 transition-all duration-200 shadow-xs overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Image Banner if available */}
                  {block.metadata.imageUrl && (
                    <div className="relative h-44 w-full bg-slate-900 overflow-hidden border-b border-slate-100 group">
                      {(() => {
                        const adj = block.metadata?.imageAdjustment as any;
                        const cropStyle = block.section === 'events' ? getCropImageStyle(adj) : undefined;
                        return (
                          <img
                            src={normalizeImagePath(block.metadata.imageUrl as string)}
                            alt={block.title}
                            className={cropStyle ? 'pointer-events-none select-none' : `w-full h-full ${block.section === 'events' ? 'object-contain' : 'object-cover'} group-hover:scale-105 transition-transform duration-500`}
                            style={cropStyle || (adj && typeof adj === 'object' ? {
                              transform: `translate(${adj.x || 0}%, ${adj.y || 0}%) scale(${adj.zoom || 1})`,
                              transformOrigin: 'center center',
                            } : undefined)}
                          />
                        );
                      })()}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20" />
                      {block.metadata.featured && (
                        <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-white shadow-md">
                          <Sparkles className="w-3 h-3" />
                          Featured
                        </span>
                      )}
                      <span className="absolute bottom-3 left-3 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-xs text-white border border-white/20">
                        {block.category || block.section}
                      </span>
                    </div>
                  )}

                  <div className="p-6 space-y-3">
                    {/* Status Bar (if no image banner) */}
                    {!block.metadata.imageUrl && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                          {block.category || block.section}
                        </span>
                        {block.metadata.featured && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300">
                            <Sparkles className="w-3 h-3 text-amber-600" />
                            Featured
                          </span>
                        )}
                      </div>
                    )}

                    {/* Version Badge */}
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
                        v{block.version ?? 1}
                      </span>
                      {block.metadata.imageUrl && !block.metadata.featured && (
                        <span className="text-[10px] text-slate-400">ID: {block.id}</span>
                      )}
                    </div>

                    {/* Title & Subtitle */}
                    <div>
                      <h3 className="font-serif font-bold text-base text-slate-900 tracking-tight">
                        {block.title}
                      </h3>
                      {block.subtitle && (
                        <div className="text-xs text-slate-500 mt-0.5 font-medium">{block.subtitle}</div>
                      )}
                    </div>

                    {/* Content snippet */}
                    <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">
                      {block.content}
                    </p>

                    {/* Metadata Pills */}
                    <div className="pt-2 flex flex-wrap gap-2 text-[11px] text-slate-600 border-t border-slate-100">
                      {block.metadata.price && (
                        <span className="flex items-center gap-1 bg-emerald-50 text-emerald-900 px-2 py-0.5 rounded-md border border-emerald-200 font-mono font-bold">
                          <DollarSign className="w-3 h-3 text-emerald-700" />
                          PKR {block.metadata.price.toLocaleString()}
                        </span>
                      )}
                      {block.metadata.size && (
                        <span className="flex items-center gap-1 bg-slate-100 text-slate-800 px-2 py-0.5 rounded-md border border-slate-200 font-medium">
                          <Maximize2 className="w-3 h-3 text-slate-500" />
                          {block.metadata.size}
                        </span>
                      )}
                      {Boolean(block.metadata.downPayment) && (
                        <span className="flex items-center gap-1 bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200 font-mono text-[10px] font-semibold">
                          <CreditCard className="w-3 h-3 text-amber-700" />
                          Down: {String(block.metadata.downPayment)}
                        </span>
                      )}
                      {Boolean(block.metadata.monthly) && (
                        <span className="flex items-center gap-1 bg-blue-50 text-blue-900 px-2 py-0.5 rounded-md border border-blue-200 font-mono text-[10px] font-semibold">
                          Monthly: {String(block.metadata.monthly)}
                        </span>
                      )}
                      {Boolean(block.metadata.halfYearly) && (
                        <span className="flex items-center gap-1 bg-purple-50 text-purple-900 px-2 py-0.5 rounded-md border border-purple-200 font-mono text-[10px] font-semibold">
                          Half-Yr: {String(block.metadata.halfYearly)}
                        </span>
                      )}
                      {Boolean(block.metadata.possession) && (
                        <span className="flex items-center gap-1 bg-emerald-50 text-emerald-900 px-2 py-0.5 rounded-md border border-emerald-200 font-mono text-[10px] font-semibold">
                          Possession: {String(block.metadata.possession)}
                        </span>
                      )}
                      {Boolean(block.metadata.date) && (
                        <span className="flex items-center gap-1 bg-violet-50 text-violet-900 px-2 py-0.5 rounded-md border border-violet-200 font-medium">
                          <Calendar className="w-3 h-3 text-violet-600" />
                          {String(block.metadata.date)}
                        </span>
                      )}
                      {Boolean(block.metadata.location) && (
                        <span className="flex items-center gap-1 bg-slate-100 text-slate-800 px-2 py-0.5 rounded-md border border-slate-200 font-medium">
                          <MapPin className="w-3 h-3 text-slate-500" />
                          {String(block.metadata.location)}
                        </span>
                      )}
                    </div>

                    {/* Tags */}
                    {(() => {
                      const displayTags = normalizeTags(block.metadata.tags, block.category || block.metadata.category);
                      if (displayTags.length === 0) return null;
                      return (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {displayTags.map((tag: string) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-1 text-[10px] bg-slate-50 text-slate-700 px-2 py-0.5 rounded-md border border-slate-200/80 font-medium"
                            >
                              <Tag className="w-2.5 h-2.5 text-slate-400" />
                              {tag}
                            </span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Card Footer */}
                <div className="p-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-[11px] text-slate-400">
                    Modified by {block.lastModifiedBy || 'Administrator'}
                  </span>

                  <div className="flex items-center gap-2">
                    {/* Delete Block */}
                    <button
                      type="button"
                      title="Delete Block"
                      onClick={() => handleDeleteBlock(block)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    {/* Edit Block */}
                    <button
                      type="button"
                      onClick={() => handleStartEdit(block)}
                      className="px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs bg-[#10251E] hover:bg-[#18392C] text-white"
                    >
                      <FileEdit className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Edit Block</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          }))}
      </div>

      {/* Infinite Scroll Trigger */}
      {blocks.length < totalRecords && (
        <div ref={observerTarget} className="flex justify-center py-8">
          <div className="flex items-center gap-2 text-slate-500">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span className="text-sm font-medium">Loading more content...</span>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* 30-MINUTE EDIT LOCK DRAWER / CREATE MODAL            */}
      {/* ==================================================== */}
      {(editingBlock || isCreating) && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCancelModal();
          }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl shadow-2xl overflow-hidden my-8 max-h-[90vh] flex flex-col cursor-default"
          >
            {/* Modal Header */}
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-950 border border-emerald-700 flex items-center justify-center text-emerald-400">
                  {isCreating ? <Plus className="w-4 h-4" /> : <FileEdit className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="font-serif font-bold text-base">
                    {isCreating
                      ? `Create New ${activeSection === 'plans' ? 'Development Plan' : 'Society Event'}`
                      : 'Editing Content Block'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Section: {(editingBlock?.section || activeSection).toUpperCase()}
                  </p>
                </div>
              </div>

              {/* OCC Version Badge */}
              <div className="flex items-center gap-3">
                {!isCreating && editingBlock && (
                  <div className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 px-3 py-1 rounded-xl text-xs font-mono font-bold text-slate-300">
                    <span>Version: v{editingBlock.version ?? 1}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleCancelModal}
                  className="text-slate-400 hover:text-white p-1 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmitForm} className="flex flex-col grow overflow-hidden">
              <div className="p-6 space-y-4 overflow-y-auto grow">
                {editError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{editError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Title *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={activeSection === 'plans' ? 'e.g. 10 Marla' : 'e.g. Pre-Launch Ceremony'}
                      value={editForm.title}
                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-emerald-600"
                    />
                  </div>

                  {activeSection !== 'plans' && (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Subtitle / Summary
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Prime View Cooperative Housing Society Abbottabad"
                          value={editForm.subtitle}
                          onChange={(e) => setEditForm({ ...editForm, subtitle: e.target.value })}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-emerald-600"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Category Tag
                        </label>
                        <input
                          type="text"
                          value={editForm.category}
                          onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                          placeholder="e.g. ceremony, milestone"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-emerald-600"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Full Description / Details *
                        </label>
                        <textarea
                          required
                          rows={4}
                          placeholder="Enter complete overview, payment milestones, invitation details, or project description..."
                          value={editForm.content}
                          onChange={(e) => setEditForm({ ...editForm, content: e.target.value })}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-emerald-600 leading-relaxed font-sans"
                        />
                      </div>
                    </>
                  )}

                  {/* Section Specific Fields */}
                  {activeSection === 'plans' ? (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Total Price (PKR)
                        </label>
                        <input
                          type="number"
                          min={1}
                          step="any"
                          placeholder="e.g. 4900000"
                          value={editForm.price || ''}
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) =>
                            setEditForm({ ...editForm, price: Number(e.target.value) || undefined })
                          }
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Plot Size / Dimensions
                        </label>
                        <input
                          type="text"
                          value={editForm.size || ''}
                          onChange={(e) => setEditForm({ ...editForm, size: e.target.value })}
                          placeholder="e.g. 35 x 70 (10 Marla)"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Down Payment
                        </label>
                        <input
                          type="text"
                          value={editForm.downPayment || ''}
                          onChange={(e) => setEditForm({ ...editForm, downPayment: e.target.value })}
                          placeholder="e.g. PKR 1,225,000 (25%)"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Monthly Installments
                        </label>
                        <input
                          type="text"
                          value={editForm.monthly || ''}
                          onChange={(e) => setEditForm({ ...editForm, monthly: e.target.value })}
                          placeholder="e.g. PKR 48,000 x 39"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Half-Yearly Installments
                        </label>
                        <input
                          type="text"
                          value={editForm.halfYearly || ''}
                          onChange={(e) => setEditForm({ ...editForm, halfYearly: e.target.value })}
                          placeholder="e.g. PKR 175,000 x 8"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          On Possession
                        </label>
                        <input
                          type="text"
                          value={editForm.possession || ''}
                          onChange={(e) => setEditForm({ ...editForm, possession: e.target.value })}
                          placeholder="e.g. PKR 400,000"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Event Date & Time
                        </label>
                        <input
                          type="text"
                          value={editForm.date || ''}
                          onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                          placeholder="e.g. Monday, 17 August | 12:00 PM"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Location / Venue
                        </label>
                        <input
                          type="text"
                          value={editForm.location || ''}
                          onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                          placeholder="e.g. Rosecliff Marquee, Main Margalla Road, E-11/1, Islamabad"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                        />
                      </div>
                    </>
                  )}

                  {uploadSuccessMessage && (
                    <div className="md:col-span-2 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium flex items-center justify-between">
                      <span>{uploadSuccessMessage}</span>
                      <button
                        type="button"
                        onClick={() => setUploadSuccessMessage(null)}
                        className="text-emerald-600 hover:text-emerald-800 text-xs font-bold ml-2 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {activeSection === 'plans' ? (
                    <>
                      <div className="md:col-span-2">
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-slate-700">
                          Plan Picture (One plan picture only)
                        </label>
                        <div>
                          <input
                            ref={coverFileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/avif"
                            className="hidden"
                            onChange={handleCoverFileUpload}
                          />
                          <button
                            type="button"
                            disabled={uploadingCover}
                            onClick={() => coverFileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition cursor-pointer disabled:opacity-50"
                          >
                            {uploadingCover ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Uploading...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-3 h-3" />
                                <span>Upload Picture</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                      <div className="relative flex items-center">
                        <input
                          type="text"
                          value={editForm.imageUrl || ''}
                          onChange={(e) => setEditForm({ ...editForm, imageUrl: e.target.value })}
                          onBlur={() => setEditForm({ ...editForm, imageUrl: normalizeImagePath(editForm.imageUrl) })}
                          placeholder="/new assests/our plan assests/card 1.png or https://..."
                          className="w-full px-3 py-2 pr-9 text-xs rounded-xl border border-slate-300 font-mono"
                        />
                        {editForm.imageUrl && (
                          <button
                            type="button"
                            onClick={() => setEditForm({ ...editForm, imageUrl: '' })}
                            className="absolute right-2.5 p-1 text-slate-400 hover:text-rose-600 rounded-md transition cursor-pointer"
                            title="Remove picture link"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {editForm.imageUrl?.trim() && (
                        <div className="mt-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-700">16:9 Landscape Card Preview</span>
                            <button
                              type="button"
                              onClick={handleOpenCoverAdjustment}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg transition cursor-pointer shadow-xs"
                            >
                              <Sliders className="w-3.5 h-3.5 text-purple-600" />
                              <span>Adjust Picture</span>
                            </button>
                          </div>

                          {/* Fixed 16:9 Landscape Preview Frame */}
                          <div className="relative w-full max-w-[320px] aspect-[16/9] rounded-xl overflow-hidden border border-slate-300 bg-slate-900 group shadow-xs">
                            <img
                              src={normalizeImagePath(editForm.imageUrl.trim())}
                              alt="Preview"
                              className="w-full h-full object-cover select-none pointer-events-none"
                              style={{
                                transform: editForm.imageAdjustment
                                  ? `translate(${editForm.imageAdjustment.x || 0}%, ${editForm.imageAdjustment.y || 0}%) scale(${editForm.imageAdjustment.zoom || 1})`
                                  : undefined,
                                transformOrigin: 'center center',
                              }}
                              onError={(e) => {
                                (e.target as HTMLElement).style.opacity = '0.5';
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => setEditForm({ ...editForm, imageUrl: '', imageAdjustment: { zoom: 1, x: 0, y: 0 } })}
                              className="absolute top-2 right-2 bg-black/70 hover:bg-rose-600 text-white p-1 rounded-full text-xs opacity-0 group-hover:opacity-100 transition cursor-pointer shadow-xs"
                              title="Remove picture"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Adjustment Stats & Reset */}
                          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                            <span>
                              Zoom: <strong>{Number(editForm.imageAdjustment?.zoom || 1).toFixed(2)}x</strong> · Position: (<strong>{Number(editForm.imageAdjustment?.x || 0) > 0 ? '+' : ''}{Number(editForm.imageAdjustment?.x || 0)}%</strong>, <strong>{Number(editForm.imageAdjustment?.y || 0) > 0 ? '+' : ''}{Number(editForm.imageAdjustment?.y || 0)}%</strong>)
                            </span>
                            {(Number(editForm.imageAdjustment?.zoom || 1) !== 1 || Number(editForm.imageAdjustment?.x || 0) !== 0 || Number(editForm.imageAdjustment?.y || 0) !== 0) && (
                              <button
                                type="button"
                                onClick={() => setEditForm((prev) => ({ ...prev, imageAdjustment: { zoom: 1, x: 0, y: 0 } }))}
                                className="text-slate-400 hover:text-rose-600 underline cursor-pointer"
                              >
                                Reset to default
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                    <>
                      <div className="md:col-span-2">
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-bold text-slate-700">
                            Event Cover Image (One cover only)
                          </label>
                          <div>
                            <input
                              ref={coverFileInputRef}
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/avif"
                              className="hidden"
                              onChange={handleCoverFileUpload}
                            />
                            <button
                              type="button"
                              disabled={uploadingCover}
                              onClick={() => coverFileInputRef.current?.click()}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition cursor-pointer disabled:opacity-50"
                            >
                              {uploadingCover ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  <span>Uploading...</span>
                                </>
                              ) : (
                                <>
                                  <Upload className="w-3 h-3" />
                                  <span>Upload Cover</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            value={editForm.imageUrl || ''}
                            onChange={(e) => setEditForm({ ...editForm, imageUrl: e.target.value })}
                            onBlur={() => setEditForm({ ...editForm, imageUrl: normalizeImagePath(editForm.imageUrl) })}
                            placeholder="/new assests/Events and media/event1/QAS07033.JPG_2K_202609031135.jpeg or https://..."
                            className="w-full px-3 py-2 pr-9 text-xs rounded-xl border border-slate-300 font-mono"
                          />
                          {editForm.imageUrl && (
                            <button
                              type="button"
                              onClick={() => setEditForm({ ...editForm, imageUrl: '' })}
                              className="absolute right-2.5 p-1 text-slate-400 hover:text-rose-600 rounded-md transition cursor-pointer"
                              title="Remove cover picture link"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {editForm.imageUrl?.trim() && (
                          <div className="mt-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-700">3:2 Cover Preview</span>
                              <button
                                type="button"
                                onClick={handleOpenCoverAdjustment}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg transition cursor-pointer shadow-xs"
                              >
                                <Sliders className="w-3.5 h-3.5 text-purple-600" />
                                <span>Adjust Picture</span>
                              </button>
                            </div>

                            {/* Fixed 3:2 Preview Frame */}
                            <div className="relative w-full max-w-[320px] aspect-[3/2] rounded-xl overflow-hidden border border-slate-300 bg-[#161D18] group shadow-xs">
                              {(() => {
                                const cropStyle = getCropImageStyle(editForm.imageAdjustment);
                                return (
                                  <img
                                    src={normalizeImagePath(editForm.imageUrl.trim())}
                                    alt="Event Cover Preview"
                                    className={`select-none pointer-events-none ${cropStyle ? '' : 'w-full h-full object-contain'}`}
                                    style={cropStyle || (editForm.imageAdjustment ? {
                                      transform: `translate(${editForm.imageAdjustment.x || 0}%, ${editForm.imageAdjustment.y || 0}%) scale(${editForm.imageAdjustment.zoom || 1})`,
                                      transformOrigin: 'center center',
                                    } : undefined)}
                                    onError={(e) => {
                                      (e.target as HTMLElement).style.opacity = '0.5';
                                    }}
                                  />
                                );
                              })()}
                              <button
                                type="button"
                                onClick={() => setEditForm({ ...editForm, imageUrl: '', imageAdjustment: { zoom: 1, x: 0, y: 0, crop: undefined } })}
                                className="absolute top-2 right-2 bg-black/70 hover:bg-rose-600 text-white p-1 rounded-full text-xs opacity-0 group-hover:opacity-100 transition cursor-pointer shadow-xs z-10"
                                title="Remove cover picture"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Adjustment Stats & Reset */}
                            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                              <span>
                                {editForm.imageAdjustment?.crop ? (
                                  <>
                                    Selection: <strong>{editForm.imageAdjustment.crop.aspectRatio || '3:2'} Crop ({editForm.imageAdjustment.crop.width}% × {editForm.imageAdjustment.crop.height}%)</strong> · Zoom: <strong>{Number(editForm.imageAdjustment?.zoom || 1).toFixed(2)}x</strong>
                                  </>
                                ) : (
                                  <>
                                    Display: <strong>Full Original (Uncropped)</strong>
                                  </>
                                )}
                              </span>
                              {(editForm.imageAdjustment?.crop || Number(editForm.imageAdjustment?.zoom || 1) !== 1 || Number(editForm.imageAdjustment?.x || 0) !== 0 || Number(editForm.imageAdjustment?.y || 0) !== 0) && (
                                <button
                                  type="button"
                                  onClick={() => setEditForm((prev) => ({ ...prev, imageAdjustment: { zoom: 1, x: 0, y: 0, crop: undefined } }))}
                                  className="text-slate-400 hover:text-rose-600 underline cursor-pointer"
                                >
                                  Reset
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-2">
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-bold text-slate-700">
                            Event Gallery Pictures (Up to 9 pictures)
                          </label>
                          <div className="flex items-center gap-3">
                            {editForm.galleryImages.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setEditForm({ ...editForm, galleryImages: [] })}
                                className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer transition"
                                title="Delete all gallery pictures"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Clear All</span>
                              </button>
                            )}
                            <span className="text-[11px] font-mono font-semibold text-slate-500">
                              {editForm.galleryImages.length} / 9
                            </span>
                          </div>
                        </div>

                        {galleryWarning && (
                          <p className="text-xs text-rose-600 font-medium mb-2">{galleryWarning}</p>
                        )}

                        <div>
                          <input
                            ref={galleryFileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/avif"
                            className="hidden"
                            onChange={handleGalleryFileUpload}
                          />
                          <button
                            type="button"
                            disabled={uploadingGallery || editForm.galleryImages.length >= 9}
                            onClick={() => galleryFileInputRef.current?.click()}
                            className="w-full py-3 px-4 border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/50 hover:bg-emerald-50 rounded-2xl flex items-center justify-center gap-2 text-xs font-bold text-emerald-800 transition cursor-pointer disabled:opacity-50"
                          >
                            {uploadingGallery ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                                <span>Uploading gallery image...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-4 h-4 text-emerald-600" />
                                <span>Upload Image to Gallery ({editForm.galleryImages.length}/9)</span>
                              </>
                            )}
                          </button>
                        </div>

                        {editForm.galleryImages.length > 0 && (
                          <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {editForm.galleryImages.map((url, idx) => {
                              const normKey = normalizeImagePath(url);
                              const adj = editForm.galleryAdjustments?.[normKey] || editForm.galleryAdjustments?.[url] || { zoom: 1, x: 0, y: 0 };
                              const hasCustomAdj = Number(adj.zoom || 1) !== 1 || Number(adj.x || 0) !== 0 || Number(adj.y || 0) !== 0;

                              return (
                                <div key={idx} className="relative group rounded-xl border border-slate-200 bg-white p-2 flex flex-col gap-2 shadow-xs hover:border-purple-200 transition">
                                  {/* 3:2 Thumbnail preview with live CSS transform */}
                                  <div className="relative w-full aspect-[3/2] rounded-lg overflow-hidden bg-[#161D18] border border-slate-200">
                                    {(() => {
                                      const cropStyle = getCropImageStyle(adj);
                                      return (
                                        <img
                                          src={normKey}
                                          alt={`Gallery ${idx + 1}`}
                                          className={`pointer-events-none select-none ${cropStyle ? '' : 'w-full h-full object-contain'}`}
                                          style={cropStyle || (adj ? {
                                            transform: `translate(${adj.x || 0}%, ${adj.y || 0}%) scale(${adj.zoom || 1})`,
                                            transformOrigin: 'center center',
                                          } : undefined)}
                                        />
                                      );
                                    })()}
                                    {/* Remove button */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setGalleryWarning(null);
                                        const removedUrl = editForm.galleryImages[idx];
                                        const removedNorm = normalizeImagePath(removedUrl);
                                        setEditForm((prev) => {
                                          const nextGallery = prev.galleryImages.filter((_, i) => i !== idx);
                                          const nextAdjustments = { ...(prev.galleryAdjustments || {}) };
                                          delete nextAdjustments[removedNorm];
                                          delete nextAdjustments[removedUrl];
                                          return {
                                            ...prev,
                                            galleryImages: nextGallery,
                                            galleryAdjustments: nextAdjustments,
                                          };
                                        });
                                      }}
                                      className="absolute top-1.5 right-1.5 bg-black/75 hover:bg-rose-600 text-white p-1 rounded-full text-xs opacity-0 group-hover:opacity-100 transition cursor-pointer shadow-xs z-10"
                                      title="Remove picture"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                    {hasCustomAdj && (
                                      <span className="absolute bottom-1 left-1 bg-purple-700/90 text-white text-[9px] font-mono px-1.5 py-0.5 rounded shadow-xs">
                                        {Number(adj.zoom || 1).toFixed(1)}x
                                      </span>
                                    )}
                                  </div>

                                  {/* Action Row */}
                                  <div className="flex items-center justify-between pt-0.5">
                                    <span className="text-[11px] font-bold text-slate-600">
                                      #{idx + 1}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenGalleryAdjustment(url, idx)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-md transition cursor-pointer"
                                    >
                                      <Sliders className="w-3 h-3 text-purple-600" />
                                      <span>Adjust Picture</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          YouTube Video Link
                        </label>
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            value={editForm.videoUrl || ''}
                            onChange={(e) => setEditForm({ ...editForm, videoUrl: e.target.value })}
                            placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/... or shorts"
                            className="w-full px-3 py-2 pr-9 text-xs rounded-xl border border-slate-300 font-mono"
                          />
                          {editForm.videoUrl && (
                            <button
                              type="button"
                              onClick={() => setEditForm({ ...editForm, videoUrl: '' })}
                              className="absolute right-2.5 p-1 text-slate-400 hover:text-rose-600 rounded-md transition cursor-pointer"
                              title="Remove video link"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {editForm.videoUrl && formatYouTubeEmbedUrl(editForm.videoUrl) && (
                          <div className="mt-1 flex items-center justify-between text-[11px] text-emerald-700 font-mono font-medium">
                            <span>Saves as embed: {formatYouTubeEmbedUrl(editForm.videoUrl)}</span>
                            <button
                              type="button"
                              onClick={() => setEditForm({ ...editForm, videoUrl: '' })}
                              className="text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-1 font-sans cursor-pointer ml-2 shrink-0"
                              title="Remove video link"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Tags (Comma-separated)
                    </label>
                    <input
                      type="text"
                      value={editForm.tagsString || ''}
                      onChange={(e) => setEditForm({ ...editForm, tagsString: e.target.value })}
                      placeholder={activeSection === 'plans' ? 'Residential, Premium, Overseas' : 'Ceremony, Milestone, Rosecliff'}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Separate multiple tags with commas. Each tag is displayed as an individual badge on the public plan card.
                    </p>
                  </div>

                  <div className="md:col-span-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 select-none cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.featured}
                        onChange={(e) => setEditForm({ ...editForm, featured: e.target.checked })}
                        className="rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                      <span>Highlight as Featured on Portal Landing</span>
                    </label>
                  </div>
                </div>
              </div>

              {conflictError && (
                <div className="mx-6 mb-4 p-4 bg-amber-50 border border-amber-300 rounded-xl flex items-start justify-between gap-3 text-amber-900 text-xs">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-amber-950">Content Version Conflict</p>
                      <p className="mt-0.5 text-amber-800">{conflictError}</p>
                      <p className="text-[11px] text-amber-700 mt-1">Your unsaved form inputs have been preserved. If you click Reload, the form will be updated with the latest saved version.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleReloadLatest}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg shrink-0 transition cursor-pointer"
                  >
                    Reload Latest Version
                  </button>
                </div>
              )}

              {/* Sticky Footer Action Bar */}
              <div className="p-4 bg-slate-100/90 backdrop-blur-xs border-t border-slate-200 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={handleCancelModal}
                  className="px-5 py-2.5 bg-white hover:bg-rose-50 text-slate-800 hover:text-rose-700 text-xs font-bold rounded-xl border-2 border-slate-300 hover:border-rose-300 transition-all shadow-sm cursor-pointer flex items-center gap-2"
                >
                  <X className="w-4 h-4 text-slate-500 hover:text-rose-600" />
                  <span>Cancel</span>
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer flex items-center gap-2"
                >
                  {saving ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Saving & Broadcasting...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>{isCreating ? 'Create & Publish' : 'Save Changes & Publish'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Image Positioning & Cropping Modal (16:9 Landscape Frame) */}
      {isAdjustingImage && adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs select-none">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 overflow-y-auto max-h-[92vh] space-y-5 animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-purple-600" />
                  <span>
                    {adjustTarget.type === 'cover'
                      ? (activeSection === 'plans' ? 'Adjust Plan Picture' : 'Adjust Event Cover Picture')
                      : `Adjust Gallery Picture #${(adjustTarget.galleryIndex ?? 0) + 1}`}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Drag the image inside the 16:9 frame to pan, or adjust zoom and coordinates. Changes are non-destructive and preserve original quality.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCancelAdjustment}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Interactive Canvas / Crop Stage */}
            {activeSection === 'plans' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Move className="w-3.5 h-3.5 text-purple-600" />
                    <span>16:9 Landscape Frame (Interactive Pan & Drag)</span>
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Hold & drag to position
                  </span>
                </div>

                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="relative w-full aspect-[16/9] rounded-xl overflow-hidden border-2 border-purple-500 bg-slate-950 shadow-inner cursor-grab active:cursor-grabbing touch-none select-none"
                >
                  {/* Transformed Target Image */}
                  <img
                    src={normalizeImagePath(adjustTarget.imageUrl)}
                    alt="Adjusting Target"
                    className="w-full h-full object-cover pointer-events-none select-none"
                    style={{
                      transform: `translate(${tempAdjustment.x}%, ${tempAdjustment.y}%) scale(${tempAdjustment.zoom})`,
                      transformOrigin: 'center center',
                    }}
                    draggable={false}
                  />

                  {/* 3x3 Rule-of-Thirds Grid Overlay */}
                  <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 divide-x divide-y divide-white/20">
                    <div /><div /><div />
                    <div /><div /><div />
                    <div /><div /><div />
                  </div>

                  {/* Badge Overlay */}
                  <div className="absolute top-3.5 left-3.5 pointer-events-none z-10 flex flex-wrap gap-1.5 max-w-[calc(100%-28px)]">
                    {normalizeTags(editForm.tagsString).slice(0, 3).map((tag, idx) => (
                      <span
                        key={idx}
                        className="text-white text-[10px] font-semibold px-2 py-0.5 rounded-[5px] shadow-sm"
                        style={{ background: '#43612B' }}
                      >
                        {tag}
                      </span>
                    ))}
                    {normalizeTags(editForm.tagsString).length === 0 && (
                      <span
                        className="text-white text-[10px] font-semibold px-2 py-0.5 rounded-[5px] shadow-sm"
                        style={{ background: '#43612B' }}
                      >
                        Residential
                      </span>
                    )}
                  </div>

                  {/* Helper Badge */}
                  <div className={`absolute bottom-3 right-3 pointer-events-none transition-opacity duration-200 ${isDraggingImage ? 'opacity-0' : 'opacity-85'}`}>
                    <span className="text-[10px] font-medium bg-black/70 backdrop-blur-xs text-white px-2 py-1 rounded-md border border-white/20">
                      Drag to pan image
                    </span>
                  </div>
                </div>

                {/* Slider Controls for Plans */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                      <span className="flex items-center gap-1.5">
                        <ZoomIn className="w-3.5 h-3.5 text-slate-500" />
                        <span>Zoom Scale</span>
                      </span>
                      <span className="font-mono text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                        {tempAdjustment.zoom.toFixed(2)}x
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setTempAdjustment((prev) => ({ ...prev, zoom: Math.max(1, parseFloat((prev.zoom - 0.1).toFixed(2))) }))}
                        className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition"
                        title="Zoom Out"
                      >
                        <ZoomOut className="w-4 h-4" />
                      </button>
                      <input
                        type="range"
                        min="1"
                        max="3"
                        step="0.05"
                        value={tempAdjustment.zoom}
                        onChange={(e) => setTempAdjustment({ ...tempAdjustment, zoom: parseFloat(e.target.value) })}
                        className="w-full accent-purple-600 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setTempAdjustment((prev) => ({ ...prev, zoom: Math.min(3, parseFloat((prev.zoom + 0.1).toFixed(2))) }))}
                        className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition"
                        title="Zoom In"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                        <span>Horizontal (X)</span>
                        <span className="font-mono text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                          {tempAdjustment.x > 0 ? `+${tempAdjustment.x}%` : `${tempAdjustment.x}%`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setTempAdjustment((prev) => ({ ...prev, x: Math.max(-50, prev.x - 2) }))}
                          className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                        >
                          ◀
                        </button>
                        <input
                          type="range"
                          min="-50"
                          max="50"
                          step="1"
                          value={tempAdjustment.x}
                          onChange={(e) => setTempAdjustment({ ...tempAdjustment, x: parseInt(e.target.value, 10) })}
                          className="w-full accent-purple-600 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => setTempAdjustment((prev) => ({ ...prev, x: Math.min(50, prev.x + 2) }))}
                          className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                        >
                          ▶
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                        <span>Vertical (Y)</span>
                        <span className="font-mono text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                          {tempAdjustment.y > 0 ? `+${tempAdjustment.y}%` : `${tempAdjustment.y}%`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setTempAdjustment((prev) => ({ ...prev, y: Math.max(-50, prev.y - 2) }))}
                          className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                        >
                          ▲
                        </button>
                        <input
                          type="range"
                          min="-50"
                          max="50"
                          step="1"
                          value={tempAdjustment.y}
                          onChange={(e) => setTempAdjustment({ ...tempAdjustment, y: parseInt(e.target.value, 10) })}
                          className="w-full accent-purple-600 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => setTempAdjustment((prev) => ({ ...prev, y: Math.min(50, prev.y + 2) }))}
                          className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                        >
                          ▼
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleResetAdjustment}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                      <span>Reset to Center (1.0x)</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Society Events: True 3:2 Selection & Crop Editor */
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Move className="w-3.5 h-3.5 text-purple-600" />
                    <span>Visual 3:2 Selection Editor (Drag Box on Photo)</span>
                  </span>
                  {editorNaturalDims && (
                    <span className="text-[11px] font-mono text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                      Original: {editorNaturalDims.width} × {editorNaturalDims.height} px
                    </span>
                  )}
                </div>

                {/* Stage displaying the complete original image with 3:2 spotlight crop box */}
                <div className="relative w-full aspect-[3/2] max-h-[360px] bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center p-2 border-2 border-purple-500 shadow-inner select-none touch-none">
                  {(() => {
                    const stageAspect = 3 / 2;
                    const imgAspect = editorNaturalDims ? editorNaturalDims.width / editorNaturalDims.height : stageAspect;
                    const isWider = imgAspect >= stageAspect;
                    const imgBoxStyle: React.CSSProperties = isWider
                      ? {
                          width: '100%',
                          height: `${Math.min(100, (stageAspect / imgAspect) * 100)}%`,
                          position: 'relative',
                        }
                      : {
                          height: '100%',
                          width: `${Math.min(100, (imgAspect / stageAspect) * 100)}%`,
                          position: 'relative',
                        };

                    return (
                      <div ref={imgBoxRef} style={imgBoxStyle} className="overflow-hidden shadow-2xl">
                        <img
                          src={normalizeImagePath(adjustTarget.imageUrl)}
                          alt="Full Original"
                          onLoad={(e) => {
                            const dims = { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight };
                            setEditorNaturalDims(dims);
                          }}
                          className="w-full h-full object-fill pointer-events-none select-none"
                        />

                        {tempAdjustment.crop ? (
                          <div
                            onPointerDown={handleCropBoxPointerDown}
                            onPointerMove={handleCropBoxPointerMove}
                            onPointerUp={handleCropBoxPointerUp}
                            onPointerCancel={handleCropBoxPointerUp}
                            style={{
                              position: 'absolute',
                              left: `${tempAdjustment.crop.x}%`,
                              top: `${tempAdjustment.crop.y}%`,
                              width: `${tempAdjustment.crop.width}%`,
                              height: `${tempAdjustment.crop.height}%`,
                            }}
                            className="border-2 border-purple-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.65)] cursor-grab active:cursor-grabbing touch-none z-20 group"
                          >
                            {/* 3x3 Grid Overlay */}
                            <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 divide-x divide-y divide-white/20">
                              <div /><div /><div />
                              <div /><div /><div />
                              <div /><div /><div />
                            </div>
                            {/* 3:2 Badge */}
                            <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-purple-700/90 text-white text-[9px] font-mono pointer-events-none shadow-xs">
                              3:2 Frame
                            </div>
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                              <div className="p-1.5 rounded-full bg-black/70 text-white shadow-md">
                                <Move className="w-4 h-4" />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-2 p-4 text-center z-20">
                            <span className="text-xs text-white/95 font-medium">
                              Complete photo currently visible (No automatic crop applied).
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateCrop(1, 50, 50)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-lg shadow-md transition cursor-pointer"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              <span>Select 3:2 Crop Area</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Crop & Position Controls */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3.5">
                  {tempAdjustment.crop ? (() => {
                    const maxLeft = 100 - tempAdjustment.crop.width;
                    const maxTop = 100 - tempAdjustment.crop.height;
                    const currentXPos = maxLeft > 0 ? Math.round((tempAdjustment.crop.x / maxLeft) * 100) : 50;
                    const currentYPos = maxTop > 0 ? Math.round((tempAdjustment.crop.y / maxTop) * 100) : 50;
                    const currentZoom = tempAdjustment.zoom || 1;

                    return (
                      <>
                        {/* Quick Alignment Presets */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-200">
                          <span className="text-xs font-bold text-slate-700">Quick Align:</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleUpdateCrop(currentZoom, currentXPos, 0)}
                              className="px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                            >
                              Top
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateCrop(currentZoom, 50, 50)}
                              className="px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                            >
                              Center
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateCrop(currentZoom, currentXPos, 100)}
                              className="px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                            >
                              Bottom
                            </button>
                            {maxLeft > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCrop(currentZoom, 0, currentYPos)}
                                  className="px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                                >
                                  Left
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCrop(currentZoom, 100, currentYPos)}
                                  className="px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                                >
                                  Right
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Zoom Scale */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                            <span className="flex items-center gap-1.5">
                              <ZoomIn className="w-3.5 h-3.5 text-slate-500" />
                              <span>Zoom Scale</span>
                            </span>
                            <span className="font-mono text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                              {currentZoom.toFixed(2)}x
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleUpdateCrop(Math.max(1, currentZoom - 0.1), currentXPos, currentYPos)}
                              className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition"
                              title="Zoom Out"
                            >
                              <ZoomOut className="w-4 h-4" />
                            </button>
                            <input
                              type="range"
                              min="1"
                              max="3"
                              step="0.05"
                              value={currentZoom}
                              onChange={(e) => handleUpdateCrop(parseFloat(e.target.value), currentXPos, currentYPos)}
                              className="w-full accent-purple-600 cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={() => handleUpdateCrop(Math.min(3, currentZoom + 0.1), currentXPos, currentYPos)}
                              className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition"
                              title="Zoom In"
                            >
                              <ZoomIn className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Position Sliders */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                          {/* Vertical Shift */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                              <span>Vertical Position (Y)</span>
                              <span className="font-mono text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                                {currentYPos}% {currentYPos === 0 ? '(Top)' : currentYPos === 100 ? '(Bottom)' : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={maxTop <= 0}
                                onClick={() => handleUpdateCrop(currentZoom, currentXPos, Math.max(0, currentYPos - 5))}
                                className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40"
                              >
                                ▲
                              </button>
                              <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                disabled={maxTop <= 0}
                                value={currentYPos}
                                onChange={(e) => handleUpdateCrop(currentZoom, currentXPos, parseInt(e.target.value, 10))}
                                className="w-full accent-purple-600 cursor-pointer disabled:opacity-40"
                              />
                              <button
                                type="button"
                                disabled={maxTop <= 0}
                                onClick={() => handleUpdateCrop(currentZoom, currentXPos, Math.min(100, currentYPos + 5))}
                                className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40"
                              >
                                ▼
                              </button>
                            </div>
                          </div>

                          {/* Horizontal Shift */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                              <span>Horizontal Position (X)</span>
                              <span className="font-mono text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                                {currentXPos}% {currentXPos === 0 ? '(Left)' : currentXPos === 100 ? '(Right)' : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={maxLeft <= 0}
                                onClick={() => handleUpdateCrop(currentZoom, Math.max(0, currentXPos - 5), currentYPos)}
                                className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40"
                              >
                                ◀
                              </button>
                              <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                disabled={maxLeft <= 0}
                                value={currentXPos}
                                onChange={(e) => handleUpdateCrop(currentZoom, parseInt(e.target.value, 10), currentYPos)}
                                className="w-full accent-purple-600 cursor-pointer disabled:opacity-40"
                              />
                              <button
                                type="button"
                                disabled={maxLeft <= 0}
                                onClick={() => handleUpdateCrop(currentZoom, Math.min(100, currentXPos + 5), currentYPos)}
                                className="px-2 py-1 text-xs font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40"
                              >
                                ▶
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Reset to unadjusted full view */}
                        <div className="flex items-center justify-between pt-1 border-t border-slate-200 text-xs">
                          <span className="text-[11px] text-slate-500">
                            Selected Area: <strong>{tempAdjustment.crop.width}%</strong> × <strong>{tempAdjustment.crop.height}%</strong>
                          </span>
                          <button
                            type="button"
                            onClick={handleResetAdjustment}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 rounded-lg transition cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset (Show Full Image)</span>
                          </button>
                        </div>
                      </>
                    );
                  })() : (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-500">
                        No crop applied. The entire photo will display inside the 3:2 container.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUpdateCrop(1, 50, 50)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-lg shadow-sm transition cursor-pointer"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Activate 3:2 Crop</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Live Mini Card Preview */}
            <div className="space-y-2 pt-1 border-t border-slate-100">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                <span>Live Public Card Appearance (Preview)</span>
              </span>

              {adjustTarget.type === 'cover' && activeSection === 'plans' ? (
                <div className="max-w-[340px] mx-auto rounded-[18px] overflow-hidden bg-[#FAF9F7] border border-black/[0.08] shadow-sm">
                  <div className="relative w-full aspect-[16/9] overflow-hidden bg-[#FAF9F7]">
                    <img
                      src={normalizeImagePath(adjustTarget.imageUrl)}
                      alt="Preview Card"
                      className="w-full h-full object-cover pointer-events-none select-none"
                      style={{
                        transform: `translate(${tempAdjustment.x}%, ${tempAdjustment.y}%) scale(${tempAdjustment.zoom})`,
                        transformOrigin: 'center center',
                      }}
                    />
                    <div className="absolute top-3.5 left-3.5 z-10 flex flex-wrap gap-1.5 max-w-[calc(100%-28px)]">
                      {normalizeTags(editForm.tagsString).slice(0, 3).map((tag, idx) => (
                        <span
                          key={idx}
                          className="text-white text-[11px] font-semibold px-2.5 py-1 rounded-[6px] shadow-xs"
                          style={{ background: '#43612B' }}
                        >
                          {tag}
                        </span>
                      ))}
                      {normalizeTags(editForm.tagsString).length === 0 && (
                        <span
                          className="text-white text-[11px] font-semibold px-2.5 py-1 rounded-[6px] shadow-xs"
                          style={{ background: '#43612B' }}
                        >
                          Residential
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="px-5 pt-3.5 pb-4">
                    <div className="flex items-baseline justify-between mb-2">
                      <h4 className="font-bold text-lg text-slate-900 leading-tight">
                        {editForm.size?.trim() || editForm.title?.trim() || '05 Marla'}
                      </h4>
                      <span className="text-xs font-bold text-slate-800">
                        {editForm.subtitle?.trim() || '25 x 50'}
                      </span>
                    </div>
                    <div className="text-[10px] uppercase font-semibold text-slate-500">Total Price</div>
                    <div className="text-sm font-bold text-slate-900">
                      Rs {typeof editForm.price === 'number' ? editForm.price.toLocaleString('en-PK') : (editForm.price ? String(editForm.price) : '2,500,000')}
                    </div>
                  </div>
                </div>
              ) : adjustTarget.type === 'cover' && activeSection === 'events' ? (
                <div className="max-w-[340px] mx-auto rounded-[20px] overflow-hidden bg-white border border-black/[0.08] shadow-sm">
                  <div className="relative w-full aspect-[3/2] overflow-hidden bg-[#161D18]">
                    {(() => {
                      const cropStyle = getCropImageStyle(tempAdjustment);
                      return (
                        <img
                          src={normalizeImagePath(adjustTarget.imageUrl)}
                          alt="Event Preview"
                          className={cropStyle ? 'pointer-events-none select-none' : 'w-full h-full object-contain pointer-events-none select-none'}
                          style={cropStyle || {
                            transform: `translate(${tempAdjustment.x}%, ${tempAdjustment.y}%) scale(${tempAdjustment.zoom})`,
                            transformOrigin: 'center center',
                          }}
                        />
                      );
                    })()}
                    <div className="absolute top-3 left-3 z-10">
                      <span className="text-white text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#43612B] shadow-xs">
                        {editForm.category?.trim() || 'Pre-Launch'}
                      </span>
                    </div>
                  </div>
                  <div className="p-4">
                    <h4 className="font-bold text-base text-slate-900 leading-snug line-clamp-1 mb-1">
                      {editForm.title?.trim() || 'Event Title'}
                    </h4>
                    <p className="text-xs text-slate-500 line-clamp-2">
                      {editForm.subtitle?.trim() || editForm.content?.slice(0, 80) || 'Prime View Cooperative Housing Society Abbottabad'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="max-w-[340px] mx-auto rounded-xl overflow-hidden bg-[#161D18] border border-slate-700 shadow-sm">
                  <div className="relative w-full aspect-[3/2] overflow-hidden bg-[#161D18]">
                    {(() => {
                      const cropStyle = getCropImageStyle(tempAdjustment);
                      return (
                        <img
                          src={normalizeImagePath(adjustTarget.imageUrl)}
                          alt="Gallery Preview"
                          className={cropStyle ? 'pointer-events-none select-none' : 'w-full h-full object-contain pointer-events-none select-none'}
                          style={cropStyle || {
                            transform: `translate(${tempAdjustment.x}%, ${tempAdjustment.y}%) scale(${tempAdjustment.zoom})`,
                            transformOrigin: 'center center',
                          }}
                        />
                      );
                    })()}
                  </div>
                  <div className="p-2.5 bg-slate-800 text-slate-300 text-[11px] flex items-center justify-between">
                    <span>Gallery Item #{(adjustTarget.galleryIndex ?? 0) + 1}</span>
                    <span className="font-mono text-purple-300">{tempAdjustment.zoom.toFixed(2)}x</span>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleCancelAdjustment}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyAdjustment}
                className="px-5 py-2 text-xs font-bold text-white bg-purple-700 hover:bg-purple-800 rounded-xl transition cursor-pointer shadow-sm flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Apply Adjustments</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

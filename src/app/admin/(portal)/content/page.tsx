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
} from 'lucide-react';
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

const PAGE_SIZE = 10;
import { formatYouTubeEmbedUrl } from '@/lib/dal/youtube';
import { normalizeImagePath } from '@/lib/images';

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
    svgUrl?: string;
    featured: boolean;
  }>({
    title: '',
    subtitle: '',
    category: '',
    content: '',
    galleryImages: [],
    videoUrl: '',
    svgUrl: '',
    featured: false,
  });
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [galleryWarning, setGalleryWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Cloudflare R2 / Storage Upload State
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [uploadingSvg, setUploadingSvg] = useState(false);
  const [uploadSuccessMessage, setUploadSuccessMessage] = useState<string | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);
  const svgFileInputRef = useRef<HTMLInputElement | null>(null);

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

    // Auto-refresh content list every 30 seconds in Lane 2
    const intervalId = setInterval(() => {
      const latestSession = getActiveAdminSession();
      if (latestSession) {
        loadData(latestSession, activeSectionRef.current, pageRef.current, false, true);
      }
    }, 30000);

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
      svgUrl: (block.metadata.svgUrl as string) || (block.metadata.svgAsset as string) || (block.metadata.svgPath as string) || '',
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
          svgUrl: (latest.metadata.svgUrl as string) || (latest.metadata.svgAsset as string) || (latest.metadata.svgPath as string) || '',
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
      svgUrl: '',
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
      imageUrl: res.fileUrl,
    }));
    setUploadSuccessMessage('Cover image uploaded. Click "Save Changes" to publish.');
  };

  const handleSvgFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !session) return;
    setUploadingSvg(true);
    setEditError(null);
    setUploadSuccessMessage(null);

    const contentId = editingBlock?.id || (isCreating ? 'new' : 'general');
    const res = await uploadContentImage({
      file,
      token: session.token,
      section: activeSection,
      contentId,
      purpose: 'svg',
    });

    setUploadingSvg(false);
    if (svgFileInputRef.current) {
      svgFileInputRef.current.value = '';
    }

    if (!res.ok || !res.fileUrl) {
      setEditError(res.error || 'Failed to upload SVG asset. Try again later.');
      return;
    }

    setEditForm((prev) => ({
      ...prev,
      svgUrl: res.fileUrl,
    }));
    setUploadSuccessMessage('SVG asset uploaded successfully. Click "Save Changes" to publish.');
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
      metadata.svgUrl = editForm.svgUrl?.trim() || null;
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
      metadata.galleryImages = editForm.galleryImages
        .map((img) => normalizeImagePath(img.trim()))
        .filter(Boolean)
        .slice(0, 9);
    }

    if (isCreating) {
      const res = await runLane1({
        screen: 'content-cms',
        isSave: true,
        fn: async () => createContentBlock(session, {
          section: activeSection,
          title: editForm.title.trim(),
          subtitle: editForm.subtitle.trim() || undefined,
          category: primaryCategory,
          content: editForm.content.trim(),
          metadata,
        }),
      });

      if (!res.ok) {
        setSaving(false);
        setEditError(toSafeErrorMessage(res.error || 'Failed to create content block.'));
        return;
      }

      if (res.block) {
        setBlocks((prev) => [res.block as ContentBlock, ...prev]);
      }
      setIsCreating(false);
      setSaving(false);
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
          subtitle: editForm.subtitle.trim() || undefined,
          category: primaryCategory,
          content: editForm.content.trim(),
          metadata,
        }),
      });

      if (!res.ok) {
        setSaving(false);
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
      setSaving(false);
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
  };

  // Delete a block with confirmation
  const handleDeleteBlock = async (block: ContentBlock) => {
    if (!session) return;
    if (!confirm(`Are you sure you want to delete "${block.title}"? This cannot be undone.`)) {
      return;
    }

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
                      <img
                        src={normalizeImagePath(block.metadata.imageUrl as string)}
                        alt={block.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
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
                      {Boolean(block.metadata.svgUrl) && (
                        <span className="flex items-center gap-1 bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200 font-mono text-[10px] font-semibold" title={String(block.metadata.svgUrl)}>
                          <Sparkles className="w-3 h-3 text-amber-700" />
                          SVG Vector Attached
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
                    Modified by {block.lastModifiedBy || 'Super Admin'}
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
                      placeholder={activeSection === 'plans' ? 'e.g. 10 Marla Residential Plot' : 'e.g. Pre-Launch Ceremony'}
                      value={editForm.title}
                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-emerald-600"
                    />
                  </div>

                  <div className={activeSection === 'plans' ? 'md:col-span-2' : ''}>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Subtitle / Summary
                    </label>
                    <input
                      type="text"
                      placeholder={activeSection === 'plans' ? 'e.g. Dimensions: 35 x 70 • Total Price: PKR 4,900,000' : 'e.g. Prime View Cooperative Housing Society Abbottabad'}
                      value={editForm.subtitle}
                      onChange={(e) => setEditForm({ ...editForm, subtitle: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-emerald-600"
                    />
                  </div>

                  {activeSection !== 'plans' && (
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
                  )}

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

                  {/* Section Specific Fields */}
                  {activeSection === 'plans' ? (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Starting / Total Price (PKR)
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
                        <div className="relative mt-2 h-24 w-40 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 group">
                          <img
                            src={normalizeImagePath(editForm.imageUrl.trim())}
                            alt="Preview"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setEditForm({ ...editForm, imageUrl: '' })}
                            className="absolute top-1.5 right-1.5 bg-black/70 hover:bg-rose-600 text-white p-1 rounded-full text-xs opacity-0 group-hover:opacity-100 transition cursor-pointer shadow-xs"
                            title="Remove picture"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Field 12: SVG Upload Picture */}
                    <div className="md:col-span-2 pt-3 border-t border-slate-100">
                      <div className="flex items-center justify-between mb-1">
                        <div>
                          <label className="block text-xs font-bold text-slate-700">
                            SVG Upload Picture (Vector Asset)
                          </label>
                          <p className="text-[11px] text-slate-500">
                            Optional vector SVG asset for this plan. Preserved separately from the plan cover image.
                          </p>
                        </div>
                        <div>
                          <input
                            ref={svgFileInputRef}
                            type="file"
                            accept="image/svg+xml,.svg"
                            className="hidden"
                            onChange={handleSvgFileUpload}
                          />
                          <button
                            type="button"
                            disabled={uploadingSvg}
                            onClick={() => svgFileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition cursor-pointer disabled:opacity-50"
                          >
                            {uploadingSvg ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Uploading SVG...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-3 h-3" />
                                <span>Upload SVG</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                      <div className="relative flex items-center">
                        <input
                          type="text"
                          value={editForm.svgUrl || ''}
                          onChange={(e) => setEditForm({ ...editForm, svgUrl: e.target.value })}
                          placeholder="/new assests/...svg or https://..."
                          className="w-full px-3 py-2 pr-9 text-xs rounded-xl border border-slate-300 font-mono"
                        />
                        {editForm.svgUrl && (
                          <button
                            type="button"
                            onClick={() => setEditForm({ ...editForm, svgUrl: '' })}
                            className="absolute right-2.5 p-1 text-slate-400 hover:text-rose-600 rounded-md transition cursor-pointer"
                            title="Remove SVG link"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {editForm.svgUrl?.trim() && (
                        <div className="relative mt-2 h-20 w-32 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 p-2 flex items-center justify-center group">
                          <img
                            src={normalizeImagePath(editForm.svgUrl.trim())}
                            alt="SVG Preview"
                            className="max-h-full max-w-full object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => setEditForm({ ...editForm, svgUrl: '' })}
                            className="absolute top-1.5 right-1.5 bg-black/70 hover:bg-rose-600 text-white p-1 rounded-full text-xs opacity-0 group-hover:opacity-100 transition cursor-pointer shadow-xs"
                            title="Remove SVG asset"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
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
                          <div className="relative mt-2 h-24 w-40 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 group">
                            <img
                              src={normalizeImagePath(editForm.imageUrl.trim())}
                              alt="Preview"
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => setEditForm({ ...editForm, imageUrl: '' })}
                              className="absolute top-1.5 right-1.5 bg-black/70 hover:bg-rose-600 text-white p-1 rounded-full text-xs opacity-0 group-hover:opacity-100 transition cursor-pointer shadow-xs"
                              title="Remove cover picture"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
                          <div className="mt-3 grid grid-cols-3 sm:grid-cols-5 gap-2">
                            {editForm.galleryImages.map((url, idx) => (
                              <div key={idx} className="relative group rounded-lg overflow-hidden border border-slate-200 bg-slate-50 h-20">
                                <img src={normalizeImagePath(url)} alt={`Gallery ${idx + 1}`} className="w-full h-full object-cover" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGalleryWarning(null);
                                    setEditForm({
                                      ...editForm,
                                      galleryImages: editForm.galleryImages.filter((_, i) => i !== idx),
                                    });
                                  }}
                                  className="absolute top-1 right-1 bg-black/75 hover:bg-rose-600 text-white p-1 rounded-full text-xs opacity-0 group-hover:opacity-100 transition cursor-pointer shadow-xs"
                                  title="Remove picture"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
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
    </div>
  );
}

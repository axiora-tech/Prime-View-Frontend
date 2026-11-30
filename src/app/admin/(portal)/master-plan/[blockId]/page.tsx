'use client';

import React, { useEffect, useState, useCallback, useRef, Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { 
  ArrowLeft, 
  Search, 
  Lock, 
  ShieldAlert, 
  ShieldCheck,
  BookmarkCheck, 
  Building2, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  AlertCircle,
  X, 
  Phone, 
  Mail, 
  User, 
  Sparkles, 
  RotateCcw, 
  Map as MapIcon, 
  LayoutGrid,
  ChevronDown,
  Check,
  Loader2,
  Send,
} from 'lucide-react';
import { AdminMasterPlanSkeleton } from '@/components/ui/skeleton';
import { PlotCategory, Block, Plot, AdminSession, Customer, Booking, Reservation } from '@/lib/mock/types';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import { 
  getAdminBlockPlots, 
  getAdminPlotDetails,
  getActiveOrLatestBooking,
  acquireLock, 
  releaseLock,
  startReservingPlot,
  cancelReservingPlot,
  reservePlot, 
  togglePlotAdjustment,
  updatePlotPrice,
  applyPlotDispute,
  resolvePlotDispute,
  getBlockLocks,
  BlockPlotLockSync
} from '@/lib/dal/adminPlots';
import { releaseReservation } from '@/lib/dal/reservations';
import { createMinimalBooking, PickerMember } from '@/lib/dal/customers';
import { QuickBookingModal } from '@/components/admin/booking/QuickBookingModal';
import LiveMemberPicker from '@/components/admin/customers/LiveMemberPicker';
import LiveCnicMemberPicker from '@/components/admin/customers/LiveCnicMemberPicker';
import { getCache, setCache, reconcileItems, clearCachePrefix } from '@/lib/dal/apiCache';
import { formatCnic, isValidCnic } from '@/lib/utils/cnic';
import { formatPhone } from '@/lib/utils/phone';
import { runLane1, runLane2, enqueueLane2 } from '@/lib/requestLanes';
import { toSafeErrorMessage } from '@/lib/safeError';

import InteractiveBlockMap from '@/components/admin/master-plan/InteractiveBlockMap';
import { hasBlockMap } from '@/lib/map/blockRegistry';
import { formatRemainingHoldTime } from '@/lib/utils/reservationHold';
import { getSupabaseBrowserClient } from '@/lib/supabaseClient';

const CATEGORY_COLORS: Record<string, string> = {
  residential: 'bg-blue-100 text-blue-800 border-blue-300', // Residential in Blue per user specification
  commercial: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  farm_house: 'bg-amber-100 text-amber-800 border-amber-300',
  amenity: 'bg-purple-100 text-purple-800 border-purple-300',
};

const CATEGORY_OPTIONS: { id: 'all' | PlotCategory; label: string; dot: string }[] = [
  { id: 'all', label: 'All Categories', dot: 'bg-slate-400' },
  { id: 'residential', label: 'Residential', dot: 'bg-blue-600' },
  { id: 'commercial', label: 'Commercial', dot: 'bg-indigo-600' },
  { id: 'farm_house', label: 'Farm House', dot: 'bg-amber-600' },
  { id: 'amenity', label: 'Public Amenity', dot: 'bg-purple-600' },
];

function BlockPlotsContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const blockId = params.blockId as string;
  const focusPlotId = searchParams?.get('focusPlot');
  const requestBookingParam = searchParams?.get('requestBooking') === 'true';
  const reservationIdParam = searchParams?.get('reservationId') || '';
  const customerNameParam = searchParams?.get('customerName') || '';
  const customerPhoneParam = searchParams?.get('customerPhone') || '';
  const customerEmailParam = searchParams?.get('customerEmail') || '';
  const customerIdParam = searchParams?.get('customerId') || '';
  const reservedPriceParam = searchParams?.get('reservedPrice') ? Number(searchParams.get('reservedPrice')) : undefined;

  const getInit = () => {
    if (typeof window === 'undefined') return null;
    const s = getActiveAdminSession();
    if (!s) return null;
    const adminId = s.adminId || s.username || 'admin';
    return getCache<{block: Block, plots: Plot[]}>(`/master-plan/${blockId}:${adminId}`, true);
  };
  const init = getInit();

  const [session, setSession] = useState<AdminSession | null>(() => {
    if (typeof window === 'undefined') return null;
    return getActiveAdminSession();
  });
  const [block, setBlock] = useState<Block | null>(init?.block || null);
  const [plots, setPlots] = useState<Plot[]>(init?.plots || []);
  const [loading, setLoading] = useState<boolean>(!init);
  const [outOfScope, setOutOfScope] = useState<boolean>(false);
  const [highlightedPlotId, setHighlightedPlotId] = useState<string | null>(null);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState<boolean>(false);

  // Filters
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'pending' | 'reserved' | 'booked' | 'allotted' | 'disputed' | 'adjustment'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'residential' | 'commercial' | 'farm_house' | 'amenity'>('all');
  const [isCategoryOpen, setIsCategoryOpen] = useState<boolean>(false);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);

  // Close category dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(e.target as Node)) {
        setIsCategoryOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const hasTraced = hasBlockMap(blockId);
  const [viewMode, setViewMode] = useState<'map' | 'grid'>('map');

  // Selected plot for action
  const [selectedPlot, setSelectedPlot] = useState<Plot | null>(null);
  const [selectedPlotOwner, setSelectedPlotOwner] = useState<Customer | null>(null);
  const [selectedPlotBooking, setSelectedPlotBooking] = useState<Booking | null>(null);
  const [isLoadingPlotDetails, setIsLoadingPlotDetails] = useState<boolean>(false);
  const [plotReservations, setPlotReservations] = useState<Reservation[]>([]);

  // Stable refs to prevent async race conditions & unwanted reopening of plot drawer
  const activeSelectedPlotIdRef = useRef<string | null>(null);
  const handledFocusPlotRef = useRef<string | null>(null);
  const dismissedFocusPlotRef = useRef<string | null>(null);
  const handledRequestBookingRef = useRef<string | null>(null);

  // Clear tracking refs if URL param changes/clears
  useEffect(() => {
    if (!focusPlotId) {
      handledFocusPlotRef.current = null;
      dismissedFocusPlotRef.current = null;
      handledRequestBookingRef.current = null;
    }
  }, [focusPlotId]);

  // Modals
  const [isReserveModalOpen, setIsReserveModalOpen] = useState<boolean>(false);
  const [isMinimalBookModalOpen, setIsMinimalBookModalOpen] = useState<boolean>(false);
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState<boolean>(false);
  const [adjustmentReasonInput, setAdjustmentReasonInput] = useState<string>('');
  const [isApplyDisputeModalOpen, setIsApplyDisputeModalOpen] = useState<boolean>(false);
  const [isResolveDisputeModalOpen, setIsResolveDisputeModalOpen] = useState<boolean>(false);
  const [disputeReasonInput, setDisputeReasonInput] = useState<string>('');
  const [resolveDisputeNoteInput, setResolveDisputeNoteInput] = useState<string>('');
  const [disputeSubmitting, setDisputeSubmitting] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [submissionSuccessBanner, setSubmissionSuccessBanner] = useState<{
    plotNumber: string;
    customerName: string;
    requestId?: string;
    price: number;
  } | null>(null);

  // Admin 3-Field Quick Booking Form State (CR 07 §5)
  const [minimalForm, setMinimalForm] = useState<{
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    cnic: string;
    city: string;
    nokCnic: string;
    lockToken: string;
    customerId: string;
    reservationId: string;
    price: string;
    reservedPrice?: number;
  }>({
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    cnic: '',
    city: '',
    nokCnic: '',
    lockToken: '',
    customerId: '',
    reservationId: '',
    price: '',
    reservedPrice: undefined,
  });
  const [minimalSelectedMember, setMinimalSelectedMember] = useState<PickerMember | null>(null);
  const [minimalFieldErrors, setMinimalFieldErrors] = useState<{
    customerName?: string;
    cnic?: string;
    city?: string;
    nokCnic?: string;
    price?: string;
  }>({});

  // Reservation Form State
  const [reserveForm, setReserveForm] = useState({
    customerName: '',
    customerPhone: '',
    customerCity: '',
    customerEmail: '',
    tokenFee: 5000,
    note: '',
    customerId: '',
  });
  const [reserveSelectedMember, setReserveSelectedMember] = useState<PickerMember | null>(null);

  // Super Admin direct price editing
  const [isEditingPrice, setIsEditingPrice] = useState<boolean>(false);
  const [newPriceInput, setNewPriceInput] = useState<string>('');
  const [newPriceReason, setNewPriceReason] = useState<string>('');
  const [priceSaving, setPriceSaving] = useState<boolean>(false);
  const [releasingReservationId, setReleasingReservationId] = useState<string | null>(null);
  const [releasingFreeze, setReleasingFreeze] = useState<boolean>(false);

  const handleSavePrice = async () => {
    if (!session || !selectedPlot) return;
    const num = Number(newPriceInput);
    if (!num || num <= 0) {
      alert('Price must be greater than 0.');
      return;
    }
    setPriceSaving(true);
    const res = await updatePlotPrice(session, selectedPlot.id, num, newPriceReason);
    setPriceSaving(false);
    if (res.ok && res.plot) {
      setIsEditingPrice(false);
      setNewPriceReason('');
      setSelectedPlot(res.plot);
      await loadPlots(session);
    } else {
      alert(toSafeErrorMessage(res.message || res.error || 'Failed to update plot price.'));
      setIsEditingPrice(false);
      setNewPriceReason('');
    }
  };

  const loadPlots = useCallback(async (s: AdminSession, isBackground = false) => {
    const adminId = s.adminId || s.username || 'admin';
    const cacheKey = `/master-plan/${blockId}:${adminId}`;
    const runner = isBackground
      ? (fn: (signal?: AbortSignal) => Promise<any>) => runLane2({ screen: `block-${blockId}`, isRefresh: true, fn })
      : (fn: (signal?: AbortSignal) => Promise<any>) => runLane1({ screen: `block-${blockId}`, key: cacheKey, fn });

    try {
      const res = await runner(async (signal) => {
        return await getAdminBlockPlots(s, blockId, undefined, signal);
      });

      if (!res) return;

      if (!res.ok) {
        if (res.error === 'OUT_OF_SCOPE') {
          setOutOfScope(true);
        }
      } else {
        setBlock(res.block || null);
        setPlots((prev) => reconcileItems(prev, res.plots || [], (p) => p.id));
        if (res.block && res.plots) {
          setCache(cacheKey, { block: res.block, plots: res.plots });
        }
      }
    } catch {
      // request superseded or failed; do not paint
    } finally {
      setLoading(false);
    }
  }, [blockId]);

  // Compute visible filtered plots based on active search, status and category filters
  const filteredPlots = React.useMemo(() => {
    return plots.filter((plot) => {
      if (search && search.trim()) {
        const q = search.toLowerCase().trim();
        const matchNum = plot.plotNumber.toLowerCase().includes(q);
        const matchSize = plot.size.toLowerCase().includes(q);
        const matchAmenity = plot.amenityName?.toLowerCase().includes(q);
        if (!matchNum && !matchSize && !matchAmenity) return false;
      }
      if (statusFilter !== 'all') {
        const isPending = Boolean(plot.lockReason === 'booking_request_pending' || plot.status === 'pending' || plot.displayStatus === 'pending');
        const visualStatus = isPending ? 'pending' : (plot.displayStatus || plot.status);
        const isDisputed = Boolean(
          visualStatus === 'disputed' || plot.isDisputed
        );
        if (statusFilter === 'adjustment') {
          if (!plot.isAdjustment) return false;
        } else if (statusFilter === 'disputed') {
          if (!isDisputed) return false;
        } else if (isDisputed) {
          // Any genuine disputed plot belongs ONLY to the 'disputed' filter; excluded from booked, allotted, etc.
          return false;
        } else if (statusFilter === 'pending') {
          if (!isPending) return false;
        } else if (statusFilter === 'available') {
          if (visualStatus !== 'available' || plot.category === 'amenity' || plot.isAdjustment || isPending) return false;
        } else if (visualStatus !== statusFilter) {
          return false;
        }
      }
      if (categoryFilter !== 'all') {
        if (plot.category !== categoryFilter) return false;
      }
      return true;
    });
  }, [plots, search, statusFilter, categoryFilter]);


  useEffect(() => {
    const s = getActiveAdminSession();
    if (s) {
      setSession(s);
      const canAccess = s.role === 'super_admin' || Boolean(s.permissions?.can_view_master_plan || (s.permissions?.can_reserve && s.permissions?.can_book));
      if (canAccess) {
        loadPlots(s, false);
      } else {
        setLoading(false);
      }
    }
  }, [loadPlots]);

  // Reusable lightweight lock sync for open block
  const syncBlockLocks = useCallback(async () => {
    const s = getActiveAdminSession();
    if (!s) return;
    try {
      const res = await getBlockLocks(s, blockId);
      if (res.ok && Array.isArray(res.locks)) {
        const lockMap = new Map<string, BlockPlotLockSync>();
        res.locks.forEach((l) => lockMap.set(l.id, l));

        setPlots((prev) => {
          let changed = false;
          const updated = prev.map((p) => {
            const syncItem = lockMap.get(p.id);
            if (!syncItem) return p;

            const isLongLock = syncItem.lockReason === 'booking_request_pending' || syncItem.status === 'pending';
            const nextStatus = isLongLock ? 'pending' : syncItem.status;
            const nextDisplayStatus = isLongLock ? 'pending' : (syncItem.displayStatus || p.displayStatus);
            const nextDisplayStatusReason = syncItem.displayStatusReason !== undefined ? syncItem.displayStatusReason : p.displayStatusReason;
            const nextIsDisputed = syncItem.isDisputed !== undefined ? syncItem.isDisputed : Boolean(nextDisplayStatus === 'disputed' || p.isDisputed);

            const nextIsCustomerSuspended = syncItem.isCustomerSuspended !== undefined ? syncItem.isCustomerSuspended : p.isCustomerSuspended;
            const nextCustomerSuspensionReason = syncItem.customerSuspensionReason !== undefined ? syncItem.customerSuspensionReason : p.customerSuspensionReason;

            const statusChanged = p.status !== nextStatus || p.displayStatus !== nextDisplayStatus || p.isDisputed !== nextIsDisputed || p.isCustomerSuspended !== nextIsCustomerSuspended;
            const lockChanged =
              p.lockedBy !== (syncItem.lockedBy || undefined) ||
              p.lockedByName !== (syncItem.lockedByName || undefined) ||
              p.lockReason !== (syncItem.lockReason || null);

            if (statusChanged || lockChanged) {
              changed = true;
              return {
                ...p,
                status: nextStatus as any,
                displayStatus: nextDisplayStatus as any,
                displayStatusReason: nextDisplayStatusReason,
                isDisputed: nextIsDisputed,
                isCustomerSuspended: nextIsCustomerSuspended,
                customerSuspensionReason: nextCustomerSuspensionReason,
                lockedBy: syncItem.lockedBy || undefined,
                lockedByName: syncItem.lockedByName || undefined,
                lockedAt: syncItem.lockedAt ? new Date(syncItem.lockedAt).getTime() : undefined,
                lockReason: syncItem.lockReason || null,
              };
            }
            return p;
          });
          return changed ? updated : prev;
        });

        setSelectedPlot((prev) => {
          if (!prev) return null;
          const syncItem = lockMap.get(prev.id);
          if (!syncItem) return prev;
          const isLongLock = syncItem.lockReason === 'booking_request_pending' || syncItem.status === 'pending';
          const nextStatus = isLongLock ? 'pending' : syncItem.status;
          const nextDisplayStatus = isLongLock ? 'pending' : (syncItem.displayStatus || prev.displayStatus);
          const nextDisplayStatusReason = syncItem.displayStatusReason !== undefined ? syncItem.displayStatusReason : prev.displayStatusReason;
          const nextIsDisputed = syncItem.isDisputed !== undefined ? syncItem.isDisputed : Boolean(nextDisplayStatus === 'disputed' || prev.isDisputed);
          const nextIsCustomerSuspended = syncItem.isCustomerSuspended !== undefined ? syncItem.isCustomerSuspended : prev.isCustomerSuspended;
          const nextCustomerSuspensionReason = syncItem.customerSuspensionReason !== undefined ? syncItem.customerSuspensionReason : prev.customerSuspensionReason;
          if (
            prev.status !== nextStatus ||
            prev.displayStatus !== nextDisplayStatus ||
            prev.isDisputed !== nextIsDisputed ||
            prev.isCustomerSuspended !== nextIsCustomerSuspended ||
            prev.lockedBy !== (syncItem.lockedBy || undefined) ||
            prev.lockedByName !== (syncItem.lockedByName || undefined) ||
            prev.lockReason !== (syncItem.lockReason || null)
          ) {
            return {
              ...prev,
              status: nextStatus as any,
              displayStatus: nextDisplayStatus as any,
              displayStatusReason: nextDisplayStatusReason,
              isDisputed: nextIsDisputed,
              isCustomerSuspended: nextIsCustomerSuspended,
              customerSuspensionReason: nextCustomerSuspensionReason,
              lockedBy: syncItem.lockedBy || undefined,
              lockedByName: syncItem.lockedByName || undefined,
              lockedAt: syncItem.lockedAt ? new Date(syncItem.lockedAt).getTime() : undefined,
              lockReason: syncItem.lockReason || null,
            };
          }
          return prev;
        });
      }
    } catch {
      // non-blocking fallback
    }
  }, [blockId]);

  // Supabase Realtime channel subscription for block:{blockId} (cross-computer live sync)
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let isSubscribed = true;
    const channelName = `block:${blockId}`;
    const channel = supabase.channel(channelName);

    channel
      .on('broadcast', { event: 'PLOT_LOCKED' }, ({ payload }) => {
        if (!payload || !payload.plotId) return;
        const { plotId, lockReason, lockedBy, lockedByName, lockedAt, status } = payload;
        const isPending = lockReason === 'booking_request_pending' || status === 'pending';
        setPlots((prev) =>
          prev.map((p) => {
            if (p.id === plotId) {
              return {
                ...p,
                lockedBy: lockedBy || p.lockedBy,
                lockedByName: lockedByName || p.lockedByName || 'Admin',
                lockedAt: lockedAt ? (typeof lockedAt === 'number' ? lockedAt : new Date(lockedAt).getTime()) : Date.now(),
                lockReason: lockReason || 'book',
                status: (isPending ? 'pending' : (status || p.status)) as any,
                displayStatus: (isPending ? 'pending' : p.displayStatus) as any,
              };
            }
            return p;
          })
        );
        setSelectedPlot((prev) => {
          if (prev && prev.id === plotId) {
            return {
              ...prev,
              lockedBy: lockedBy || prev.lockedBy,
              lockedByName: lockedByName || prev.lockedByName || 'Admin',
              lockedAt: lockedAt ? (typeof lockedAt === 'number' ? lockedAt : new Date(lockedAt).getTime()) : Date.now(),
              lockReason: lockReason || 'book',
              status: (isPending ? 'pending' : (status || prev.status)) as any,
              displayStatus: (isPending ? 'pending' : prev.displayStatus) as any,
            };
          }
          return prev;
        });
      })
      .on('broadcast', { event: 'PLOT_UNLOCKED' }, ({ payload }) => {
        if (!payload || !payload.plotId) return;
        const { plotId, status } = payload;
        setPlots((prev) =>
          prev.map((p) => {
            if (p.id === plotId) {
              return {
                ...p,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
                status: (status || p.status) as any,
              };
            }
            return p;
          })
        );
        setSelectedPlot((prev) => {
          if (prev && prev.id === plotId) {
            return {
              ...prev,
              lockedBy: undefined,
              lockedByName: undefined,
              lockedAt: undefined,
              lockReason: null,
              status: (status || prev.status) as any,
            };
          }
          return prev;
        });
      })
      .on('broadcast', { event: 'PLOT_RESERVED' }, ({ payload }) => {
        if (!payload || !payload.plotId) return;
        const { plotId } = payload;
        setPlots((prev) =>
          prev.map((p) => {
            if (p.id === plotId) {
              return {
                ...p,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
                status: 'reserved',
                displayStatus: 'reserved',
              };
            }
            return p;
          })
        );
        setSelectedPlot((prev) => {
          if (prev && prev.id === plotId) {
            return {
              ...prev,
              lockedBy: undefined,
              lockedByName: undefined,
              lockedAt: undefined,
              lockReason: null,
              status: 'reserved',
              displayStatus: 'reserved',
            };
          }
          return prev;
        });
      })
      .on('broadcast', { event: 'PLOT_BOOKED' }, ({ payload }) => {
        if (!payload || !payload.plotId) return;
        const { plotId } = payload;
        setPlots((prev) =>
          prev.map((p) => {
            if (p.id === plotId) {
              return {
                ...p,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
                status: 'booked',
                displayStatus: 'booked',
              };
            }
            return p;
          })
        );
        setSelectedPlot((prev) => {
          if (prev && prev.id === plotId) {
            return {
              ...prev,
              lockedBy: undefined,
              lockedByName: undefined,
              lockedAt: undefined,
              lockReason: null,
              status: 'booked',
              displayStatus: 'booked',
            };
          }
          return prev;
        });
      })
      .on('broadcast', { event: 'PLOT_ADJUSTMENT_TOGGLED' }, ({ payload }) => {
        if (!payload || !payload.plotId) return;
        const { plotId, lockReason, status } = payload;
        const isAdj = lockReason === 'adjust';
        setPlots((prev) =>
          prev.map((p) => {
            if (p.id === plotId) {
              return {
                ...p,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: lockReason || null,
                isAdjustment: isAdj,
                status: (status || (isAdj ? p.status : 'available')) as any,
                displayStatus: (isAdj ? p.displayStatus : 'available') as any,
              };
            }
            return p;
          })
        );
        setSelectedPlot((prev) => {
          if (prev && prev.id === plotId) {
            return {
              ...prev,
              lockedBy: undefined,
              lockedByName: undefined,
              lockedAt: undefined,
              lockReason: lockReason || null,
              isAdjustment: isAdj,
              status: (status || (isAdj ? prev.status : 'available')) as any,
              displayStatus: (isAdj ? prev.displayStatus : 'available') as any,
            };
          }
          return prev;
        });
      })
      .on('broadcast', { event: 'PLOT_DISPUTED' }, ({ payload }) => {
        if (!payload || !payload.plotId) return;
        const { plotId, disputeReason } = payload;
        setPlots((prev) =>
          prev.map((p) => {
            if (p.id === plotId) {
              return {
                ...p,
                status: 'disputed',
                displayStatus: 'disputed',
                displayStatusReason: disputeReason || 'Plot is marked as disputed',
                isDisputed: true,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
              };
            }
            return p;
          })
        );
        setSelectedPlot((prev) => {
          if (prev && prev.id === plotId) {
            return {
              ...prev,
              status: 'disputed',
              displayStatus: 'disputed',
              displayStatusReason: disputeReason || 'Plot is marked as disputed',
              isDisputed: true,
              lockedBy: undefined,
              lockedByName: undefined,
              lockedAt: undefined,
              lockReason: null,
            };
          }
          return prev;
        });
      })
      .on('broadcast', { event: 'PLOT_DISPUTE_RESOLVED' }, ({ payload }) => {
        if (!payload || !payload.plotId) return;
        const { plotId, status, lockReason, lockedBy, lockedByName } = payload;
        const restored = (status || 'available') as any;
        setPlots((prev) =>
          prev.map((p) => {
            if (p.id === plotId) {
              return {
                ...p,
                status: restored,
                displayStatus: restored,
                displayStatusReason: null,
                isDisputed: false,
                lockReason: lockReason || null,
                lockedBy: lockedBy || undefined,
                lockedByName: lockedByName || undefined,
              };
            }
            return p;
          })
        );
        setSelectedPlot((prev) => {
          if (prev && prev.id === plotId) {
            return {
              ...prev,
              status: restored,
              displayStatus: restored,
              displayStatusReason: null,
              isDisputed: false,
              lockReason: lockReason || null,
              lockedBy: lockedBy || undefined,
              lockedByName: lockedByName || undefined,
            };
          }
          return prev;
        });
      })
      .subscribe((subscribeStatus) => {
        if (!isSubscribed) return;
        if (subscribeStatus === 'SUBSCRIBED') {
          setIsRealtimeConnected(true);
          // When the channel first becomes SUBSCRIBED, call the existing GET /plots/sync/locks once for the open block
          // and apply those locks to local state, so a lock that happened during the join is painted.
          // Do not start a timer while the channel stays subscribed.
          void syncBlockLocks();
        } else if (subscribeStatus === 'CLOSED' || subscribeStatus === 'CHANNEL_ERROR' || subscribeStatus === 'TIMED_OUT') {
          setIsRealtimeConnected(false);
        }
      });

    return () => {
      isSubscribed = false;
      setIsRealtimeConnected(false);
      supabase.removeChannel(channel);
    };
  }, [blockId, syncBlockLocks]);

  // Same-computer BroadcastChannel sync for multiple tabs
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('prime-view-sync');
      channel.onmessage = (event) => {
        const data = event.data;
        if (!data || !data.type) return;

        if (data.type === 'PLOT_LOCKED') {
          const { plotId, lockedBy, lockedByName, lockedAt, lockReason, status } = data;
          const isPending = lockReason === 'booking_request_pending' || status === 'pending';
          setPlots((prev) =>
            prev.map((p) => {
              if (p.id === plotId) {
                return {
                  ...p,
                  lockedBy: lockedBy || p.lockedBy,
                  lockedByName: lockedByName || p.lockedByName || 'Admin',
                  lockedAt: lockedAt ? (typeof lockedAt === 'number' ? lockedAt : new Date(lockedAt).getTime()) : Date.now(),
                  lockReason: lockReason || p.lockReason || 'book',
                  status: (isPending ? 'pending' : (status || p.status)) as any,
                  displayStatus: (isPending ? 'pending' : p.displayStatus) as any,
                };
              }
              return p;
            })
          );
          setSelectedPlot((prev) => {
            if (prev && prev.id === plotId) {
              return {
                ...prev,
                lockedBy: lockedBy || prev.lockedBy,
                lockedByName: lockedByName || prev.lockedByName || 'Admin',
                lockedAt: lockedAt ? (typeof lockedAt === 'number' ? lockedAt : new Date(lockedAt).getTime()) : Date.now(),
                lockReason: lockReason || prev.lockReason || 'book',
                status: (isPending ? 'pending' : (status || prev.status)) as any,
                displayStatus: (isPending ? 'pending' : prev.displayStatus) as any,
              };
            }
            return prev;
          });
        } else if (data.type === 'PLOT_UNLOCKED') {
          const { plotId } = data;
          setPlots((prev) =>
            prev.map((p) => {
              if (p.id === plotId) {
                return {
                  ...p,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                };
              }
              return p;
            })
          );
          setSelectedPlot((prev) => {
            if (prev && prev.id === plotId) {
              return {
                ...prev,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
              };
            }
            return prev;
          });
        } else if (data.type === 'PLOT_RESERVED') {
          const { plotId } = data;
          setPlots((prev) =>
            prev.map((p) =>
              p.id === plotId
                ? {
                    ...p,
                    lockedBy: undefined,
                    lockedByName: undefined,
                    lockedAt: undefined,
                    lockReason: null,
                    status: 'reserved' as any,
                    displayStatus: 'reserved' as any,
                  }
                : p
            )
          );
          setSelectedPlot((prev) =>
            prev && prev.id === plotId
              ? {
                  ...prev,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                  status: 'reserved' as any,
                  displayStatus: 'reserved' as any,
                }
              : prev
          );
        } else if (data.type === 'PLOT_BOOKED') {
          const { plotId } = data;
          setPlots((prev) =>
            prev.map((p) =>
              p.id === plotId
                ? {
                    ...p,
                    lockedBy: undefined,
                    lockedByName: undefined,
                    lockedAt: undefined,
                    lockReason: null,
                    status: 'booked' as any,
                    displayStatus: 'booked' as any,
                  }
                : p
            )
          );
          setSelectedPlot((prev) =>
            prev && prev.id === plotId
              ? {
                  ...prev,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                  status: 'booked' as any,
                  displayStatus: 'booked' as any,
                }
              : prev
          );
        }
      };
    } catch {
      // BroadcastChannel unavailable
    }

    return () => {
      if (channel) {
        channel.close();
      }
    };
  }, []);

  // 5-second lightweight lock and status sync for the open block only (fallback when realtime disconnected)
  useEffect(() => {
    // Keep the 5-second poll off while the browser channel status is SUBSCRIBED,
    // and on only when that status is CHANNEL_ERROR, CLOSED, or TIMED_OUT.
    // Do not start a timer while the channel stays subscribed.
    if (isRealtimeConnected) return;

    void syncBlockLocks();
    const intervalId = setInterval(syncBlockLocks, 5000);
    return () => clearInterval(intervalId);
  }, [isRealtimeConnected, syncBlockLocks]);

  // Close Plot Action Drawer and clean up deep-link query param if present
  const handleCloseDrawer = useCallback(() => {
    activeSelectedPlotIdRef.current = null;
    const dismissedId = focusPlotId;
    if (dismissedId) {
      dismissedFocusPlotRef.current = dismissedId;
    }
    // 1. Hide the card immediately on the same click
    setSelectedPlot(null);
    setSelectedPlotOwner(null);
    setSelectedPlotBooking(null);
    setPlotReservations([]);
    setIsLoadingPlotDetails(false);
    setActionError(null);
    setIsEditingPrice(false);

    // 2. Clear page address in history immediately without blocking, then sync Next router without reopening
    if (dismissedId) {
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', `/admin/master-plan/${blockId}`);
      }
      setTimeout(() => {
        router.replace(`/admin/master-plan/${blockId}`, { scroll: false });
      }, 50);
    }
  }, [focusPlotId, router, blockId]);

  // Open Plot Action Drawer
  const handleSelectPlot = useCallback((plot: Plot) => {
    activeSelectedPlotIdRef.current = plot.id;
    setSelectedPlot(plot);
    setActionError(null);
    setIsEditingPrice(false);

    // If that plot has reservations, show them immediately
    if (Array.isArray(plot.reservations) && plot.reservations.length > 0) {
      setPlotReservations(
        plot.reservations.map((r: any) => ({
          ...r,
          tokenFee: Number(r.tokenFee) || 0,
        }))
      );
    } else {
      setPlotReservations([]);
    }

    // If currentOwner already has fullName, show that member immediately
    if (plot.currentOwner && plot.currentOwner.fullName) {
      setSelectedPlotOwner(plot.currentOwner);
    } else {
      setSelectedPlotOwner(null);
    }

    // If bookings already present on plot, show immediately
    if (Array.isArray(plot.bookings)) {
      const b = getActiveOrLatestBooking(plot.bookings, plot.id);
      setSelectedPlotBooking(b || null);
    } else {
      setSelectedPlotBooking(null);
    }
    
    setIsLoadingPlotDetails(true);
    const s = getActiveAdminSession();
    if (s) {
      const targetPlotId = plot.id;
      runLane1({
        screen: 'block-plot-details',
        fn: async (signal) => getAdminPlotDetails(s, targetPlotId, signal),
      }).then((res) => {
        // Drop response completely if the user closed the drawer or switched plots while fetch was in flight
        if (activeSelectedPlotIdRef.current !== targetPlotId) {
          return;
        }
        if (res.ok) {
          if (res.plot) setSelectedPlot(res.plot);
          if (res.reservations) setPlotReservations(res.reservations);
          if (res.owner) setSelectedPlotOwner(res.owner);
          if (res.booking) setSelectedPlotBooking(res.booking);
        } else {
          setActionError(toSafeErrorMessage(res.error || 'Failed to load plot details.'));
        }
        setIsLoadingPlotDetails(false);
      }).catch((err) => {
        if (err?.message !== 'REQUEST_SUPERSEDED' && activeSelectedPlotIdRef.current === targetPlotId) {
          setActionError('Failed to load plot details.');
          setIsLoadingPlotDetails(false);
        }
      });
    } else {
      setIsLoadingPlotDetails(false);
    }
  }, []);

  // Deep-link auto-scroll and highlight for Card Grid mode
  useEffect(() => {
    if (!focusPlotId || plots.length === 0) return;
    if (handledFocusPlotRef.current === focusPlotId || dismissedFocusPlotRef.current === focusPlotId) return;

    const target = plots.find((p) => p.id === focusPlotId);
    if (!target) return;

    if (!hasTraced || viewMode === 'grid') {
      handledFocusPlotRef.current = focusPlotId;
      const el = document.getElementById(`plot-card-${focusPlotId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedPlotId(focusPlotId);
        handleSelectPlot(target);
        const timer = setTimeout(() => setHighlightedPlotId(null), 4500);
        return () => clearTimeout(timer);
      }
    }
  }, [focusPlotId, plots, hasTraced, viewMode, handleSelectPlot]);

  // Auto-open Quick Booking modal when redirected from Reservations page with requestBooking=true
  useEffect(() => {
    if (!focusPlotId || !requestBookingParam || plots.length === 0) return;
    const reqKey = `${focusPlotId}:${reservationIdParam}`;
    if (handledRequestBookingRef.current === reqKey) return;

    const target = plots.find((p) => p.id === focusPlotId);
    if (!target) return;

    handledRequestBookingRef.current = reqKey;
    handledFocusPlotRef.current = focusPlotId;

    handleSelectPlot(target);

    setMinimalForm({
      customerName: customerNameParam,
      customerPhone: customerPhoneParam,
      customerEmail: customerEmailParam,
      cnic: '',
      city: '',
      nokCnic: '',
      lockToken: '',
      customerId: customerIdParam,
      reservationId: reservationIdParam,
      price: target.price > 0 ? String(target.price) : (reservedPriceParam ? String(reservedPriceParam) : ''),
      reservedPrice: reservedPriceParam,
    });
    setMinimalSelectedMember(null);
    setIsMinimalBookModalOpen(true);
  }, [
    focusPlotId,
    requestBookingParam,
    reservationIdParam,
    customerNameParam,
    customerPhoneParam,
    customerEmailParam,
    customerIdParam,
    reservedPriceParam,
    plots,
    handleSelectPlot,
  ]);

  // Keyboard shortcut: Escape to close drawer and modals immediately
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isReserveModalOpen) {
          closeReserveModal();
        } else if (isMinimalBookModalOpen) {
          closeMinimalBookModal();
        } else if (isAdjustmentModalOpen) {
          closeAdjustmentModal();
        } else if (selectedPlot) {
          handleCloseDrawer();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedPlot, isReserveModalOpen, isMinimalBookModalOpen, isAdjustmentModalOpen, handleCloseDrawer]);

  // Open Reserve Modal (Requirement 1: Colour yellow and blinking immediately on click)
  const openReserve = async () => {
    if (!selectedPlot || !session) return;
    const targetPlotId = selectedPlot.id;
    const officerId = session.adminId || session.username || 'admin';
    const officerName = session.fullName || session.username || 'Admin';

    // 1. Optimistic paint: yellow & blinking immediately on click, holder = this officer
    setPlots((prev) =>
      prev.map((p) =>
        p.id === targetPlotId
          ? {
              ...p,
              lockedBy: officerId,
              lockedByName: officerName,
              lockedAt: Date.now(),
              lockReason: 'reserve',
            }
          : p
      )
    );
    setSelectedPlot((prev) =>
      prev && prev.id === targetPlotId
        ? {
            ...prev,
            lockedBy: officerId,
            lockedByName: officerName,
            lockedAt: Date.now(),
            lockReason: 'reserve',
          }
        : prev
    );

    setReserveSelectedMember(null);
    setReserveForm({
      customerName: '',
      customerPhone: '',
      customerCity: '',
      customerEmail: '',
      tokenFee: 5000,
      note: '',
      customerId: '',
    });
    setActionError(null);
    setIsReserveModalOpen(true);
    setActionLoading(true);

    // 2. Send the lock
    const lockRes = await startReservingPlot(session, targetPlotId);
    setActionLoading(false);

    if (!lockRes.ok) {
      if (lockRes.error === 'LOCKED_BY_ANOTHER' || lockRes.reason === 'LOCKED_BY_ANOTHER') {
        const holder = lockRes.lockedByName || 'Another Officer';
        const holderId = lockRes.lockedBy || 'locked';
        const holderReason = lockRes.lockReason || 'reserve';
        setActionError(`Plot is currently held by ${holder}.`);
        // Remove this colour and show that officer's name & lockReason
        setPlots((prev) =>
          prev.map((p) =>
            p.id === targetPlotId
              ? {
                  ...p,
                  lockedBy: holderId,
                  lockedByName: holder,
                  lockReason: holderReason,
                }
              : p
          )
        );
        setSelectedPlot((prev) =>
          prev && prev.id === targetPlotId
            ? {
                ...prev,
                lockedBy: holderId,
                lockedByName: holder,
                lockReason: holderReason,
              }
            : prev
        );
      } else {
        setActionError(lockRes.message || 'Failed to acquire reservation lock.');
        // Revert optimistic paint
        setPlots((prev) =>
          prev.map((p) =>
            p.id === targetPlotId
              ? {
                  ...p,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : p
          )
        );
        setSelectedPlot((prev) =>
          prev && prev.id === targetPlotId
            ? {
                ...prev,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
              }
            : prev
        );
      }
    }
  };

  // Cancel / Close Reserve Modal: close window first immediately, then cancel reserve in background
  const closeReserveModal = () => {
    const plotToCancel = selectedPlot;
    setReserveSelectedMember(null);
    setIsReserveModalOpen(false);

    if (session && plotToCancel && plotToCancel.lockedBy === (session.adminId || session.username)) {
      cancelReservingPlot(session, plotToCancel.id)
        .catch(() => {})
        .finally(() => {
          setPlots((prev) =>
            prev.map((p) =>
              p.id === plotToCancel.id
                ? {
                    ...p,
                    lockedBy: undefined,
                    lockedByName: undefined,
                    lockedAt: undefined,
                    lockReason: null,
                  }
                : p
            )
          );
          setSelectedPlot((prev) =>
            prev && prev.id === plotToCancel.id
              ? {
                  ...prev,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : prev
          );
        });
    }
  };

  // Cancel / Close Minimal Booking Modal: close window first immediately, then release lock in background
  const closeMinimalBookModal = () => {
    const plotToRelease = selectedPlot;
    setMinimalSelectedMember(null);
    setIsMinimalBookModalOpen(false);
    setActionError(null);
    setMinimalFieldErrors({});

    if (session && plotToRelease && plotToRelease.lockedBy === (session.adminId || session.username)) {
      releaseLock(session, plotToRelease.id)
        .catch(() => {})
        .finally(() => {
          setPlots((prev) =>
            prev.map((p) =>
              p.id === plotToRelease.id
                ? {
                    ...p,
                    lockedBy: undefined,
                    lockedByName: undefined,
                    lockedAt: undefined,
                    lockReason: null,
                  }
                : p
            )
          );
          setSelectedPlot((prev) =>
            prev && prev.id === plotToRelease.id
              ? {
                  ...prev,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : prev
          );
        });
    }
  };

  // Submit Admin Minimal Quick Booking
  const handleMinimalBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !selectedPlot) return;

    // Field-specific validation
    const errors: { customerName?: string; cnic?: string; city?: string; nokCnic?: string; price?: string } = {};

    if (!minimalForm.customerName.trim()) {
      errors.customerName = 'Please enter customer full name.';
    }

    if (!minimalForm.cnic.trim()) {
      errors.cnic = 'Customer CNIC is required.';
    } else if (!isValidCnic(minimalForm.cnic)) {
      errors.cnic = 'CNIC must be exactly 13 digits in 00000-0000000-0 format.';
    }

    if (!minimalForm.city.trim()) {
      errors.city = 'City is required.';
    }

    if (!minimalForm.nokCnic.trim()) {
      errors.nokCnic = 'Next of Kin CNIC is required.';
    } else if (!isValidCnic(minimalForm.nokCnic)) {
      errors.nokCnic = 'Next of Kin CNIC must be exactly 13 digits in 00000-0000000-0 format.';
    }

    const parsedPrice = Number(minimalForm.price);
    if (!minimalForm.price || !parsedPrice || parsedPrice <= 0 || isNaN(parsedPrice)) {
      errors.price = 'Plot price must be greater than 0.';
    } else if (parsedPrice % 10 !== 0 || !Number.isInteger(parsedPrice)) {
      errors.price = 'Plot price must end in 0 (e.g. 2,500,000).';
    }

    if (Object.keys(errors).length > 0) {
      setMinimalFieldErrors(errors);
      const FIELD_ORDER = ['customerName', 'cnic', 'city', 'nokCnic', 'price'];
      for (const field of FIELD_ORDER) {
        if ((errors as any)[field]) {
          const el = document.getElementById(`minimal_${field}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if ('focus' in el && typeof (el as any).focus === 'function') {
              (el as any).focus();
            } else {
              const inputEl = el.querySelector('input, select') as HTMLElement | null;
              if (inputEl && typeof inputEl.focus === 'function') inputEl.focus();
            }
          }
          break;
        }
      }
      return;
    }

    setMinimalFieldErrors({});
    setActionLoading(true);
    setActionError(null);

    try {
      const res = await createMinimalBooking(session, {
        plotId: selectedPlot.id,
        customerName: minimalForm.customerName,
        cnic: minimalForm.cnic,
        city: minimalForm.city,
        nokCnic: minimalForm.nokCnic,
        lockToken: minimalForm.lockToken || undefined,
        customerId: minimalSelectedMember?.id || minimalForm.customerId || undefined,
        plotPrice: parsedPrice,
      });

      if (res.ok) {
        setIsMinimalBookModalOpen(false);
        // Paint booked: red immediately, clear lock
        setPlots((prev) =>
          prev.map((p) =>
            p.id === selectedPlot.id
              ? {
                  ...p,
                  status: 'booked',
                  displayStatus: 'booked',
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : p
          )
        );
        activeSelectedPlotIdRef.current = null;
        setSelectedPlot(null);
        clearCachePrefix(`/master-plan/${blockId}`);
      } else {
        const msg = toSafeErrorMessage(res.message || res.error || 'Failed to complete quick booking.');
        const lowerMsg = msg.toLowerCase();
        let failedField: string | null = null;
        if (lowerMsg.includes('price')) {
          setMinimalFieldErrors(prev => ({ ...prev, price: msg }));
          failedField = 'price';
        } else if (lowerMsg.includes('nok') || lowerMsg.includes('kin') || lowerMsg.includes('nominee')) {
          setMinimalFieldErrors(prev => ({ ...prev, nokCnic: msg }));
          failedField = 'nokCnic';
        } else if (lowerMsg.includes('cnic')) {
          setMinimalFieldErrors(prev => ({ ...prev, cnic: msg }));
          failedField = 'cnic';
        } else if (lowerMsg.includes('name')) {
          setMinimalFieldErrors(prev => ({ ...prev, customerName: msg }));
          failedField = 'customerName';
        } else if (lowerMsg.includes('city')) {
          setMinimalFieldErrors(prev => ({ ...prev, city: msg }));
          failedField = 'city';
        } else {
          setActionError(msg);
        }
        if (failedField) {
          const el = document.getElementById(`minimal_${failedField}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if ('focus' in el && typeof (el as any).focus === 'function') {
              (el as any).focus();
            } else {
              const inputEl = el.querySelector('input, select') as HTMLElement | null;
              if (inputEl && typeof inputEl.focus === 'function') inputEl.focus();
            }
          }
        }
      }
    } catch {
      setActionError('An unexpected error occurred during quick booking.');
    } finally {
      setActionLoading(false);
    }
  };

  // Safety net: cleanup reserving badge and locks on tab close/navigate
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (isReserveModalOpen && session && selectedPlot) {
        cancelReservingPlot(session, selectedPlot.id);
      }
      if (isMinimalBookModalOpen && session && selectedPlot) {
        releaseLock(session, selectedPlot.id);
      }
      if (isAdjustmentModalOpen && session && selectedPlot) {
        releaseLock(session, selectedPlot.id);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isReserveModalOpen, isMinimalBookModalOpen, isAdjustmentModalOpen, session, selectedPlot]);

  // Submit Reservation
  const handleReserveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !selectedPlot) return;
    const cleanPhone = reserveForm.customerPhone.replace(/\D/g, '');
    if (cleanPhone.length > 11) {
      setActionError('Phone number cannot be greater than 11 digits.');
      return;
    }
    if (cleanPhone.length < 10) {
      setActionError('Please enter a valid 11-digit phone number (e.g. 0300-1234567).');
      return;
    }

    const fee = Number(reserveForm.tokenFee);
    if (isNaN(fee) || fee < 5000) {
      setActionError('Minimum token fee is Rs 5,000.');
      return;
    }
    setActionLoading(true);
    setActionError(null);

    try {
      const res = await reservePlot(session, {
        plotId: selectedPlot.id,
        customerName: reserveForm.customerName,
        customerPhone: reserveForm.customerPhone,
        customerCity: reserveForm.customerCity,
        customerEmail: reserveForm.customerEmail,
        tokenFee: fee,
        note: reserveForm.note,
        customerId: reserveSelectedMember?.id || reserveForm.customerId || undefined,
      });

      if (res.ok) {
        setIsReserveModalOpen(false);
        // Paint reserved: yellow steady immediately, clear lock
        setPlots((prev) =>
          prev.map((p) =>
            p.id === selectedPlot.id
              ? {
                  ...p,
                  status: 'reserved',
                  displayStatus: 'reserved',
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : p
          )
        );
        if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
          try {
            const bc = new BroadcastChannel('prime-view-sync');
            bc.postMessage({
              type: 'PLOT_RESERVED',
              plotId: selectedPlot.id,
              status: 'reserved',
            });
            bc.close();
          } catch {}
        }
        activeSelectedPlotIdRef.current = null;
        setSelectedPlot(null);
        clearCachePrefix(`/master-plan/${blockId}`);
      } else {
        setActionError(toSafeErrorMessage(res.error || 'Failed to place reservation.'));
      }
    } catch {
      setActionError('An unexpected error occurred during reservation.');
    } finally {
      setActionLoading(false);
    }
  };

  // Release / Cancel an Active Reservation (Enforces Ownership & Audit)
  const handleReleaseReservation = async (res: Reservation) => {
    if (!session || !selectedPlot) return;
    if (releasingReservationId || actionLoading) return;
    const isOwner = res.reservedByAdminId === session.adminId;
    const isSuperAdmin = session.role === 'super_admin';

    const confirmMsg = !isOwner && isSuperAdmin
      ? `ADMIN OVERRIDE:\n\nAre you sure you want to release the reservation for ${res.customerName} on Plot ${selectedPlot.plotNumber}?\n\nThis reservation was created by ${res.reservedByAdminName}. Your override will be recorded in the official audit ledger.`
      : `Are you sure you want to release the reservation for ${res.customerName} on Plot ${selectedPlot.plotNumber}?\n\nThis will revoke the active token reservation and release the plot back to society inventory.`;

    if (!confirm(confirmMsg)) {
      return;
    }
    setReleasingReservationId(res.id);
    setActionLoading(true);
    setActionError(null);

    try {
      const result = await releaseReservation(
        session,
        res.id,
        isOwner ? 'Released by reserving admin via Master Plan' : 'Released by Super Admin override via Master Plan'
      );
      if (result.ok) {
        // Update single plot on screen immediately without reloading every plot, customer, and booking!
        const remainingReservations = plotReservations.filter((r) => r.id !== res.id);
        setPlotReservations(remainingReservations);

        setSelectedPlot((prev) => {
          if (!prev) return null;
          const isNowAvailable = remainingReservations.length === 0 && (!prev.bookings || prev.bookings.length === 0);
          return {
            ...prev,
            reservations: remainingReservations,
            status: isNowAvailable ? 'available' : prev.status,
            displayStatus: isNowAvailable ? 'available' : prev.displayStatus,
            activeReservationCount: remainingReservations.length,
          };
        });

        setPlots((prev) => prev.map((p) => {
          if (p.id !== selectedPlot.id) return p;
          const remaining = (p.reservations || []).filter((r: any) => r.id !== res.id);
          const isNowAvailable = remaining.length === 0 && (!p.bookings || p.bookings.length === 0);
          return {
            ...p,
            reservations: remaining,
            status: isNowAvailable ? 'available' : p.status,
            displayStatus: isNowAvailable ? 'available' : p.displayStatus,
            activeReservationCount: remaining.length,
          };
        }));

        clearCachePrefix(`/master-plan/${blockId}`);
        clearCachePrefix('GET:/reservations');
        enqueueLane2(() => loadPlots(session, true), `block-${blockId}`, 'master-plan');
      } else {
        if (result.error === 'NOT_RESERVATION_OWNER') {
          setActionError(`Access Denied: Only the original reserving officer (${res.reservedByAdminName}) can release this reservation.`);
        } else {
          setActionError('Failed to release reservation. Please try again.');
        }
      }
    } catch {
      setActionError('An unexpected error occurred while releasing the reservation.');
    } finally {
      setActionLoading(false);
      setReleasingReservationId(null);
    }
  };

  // Open Adjust Plot Dialog with the plot already on screen (Requirement 1: Colour blue immediately on click)
  const handleOpenAdjustPlot = async (plot: Plot, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!session) return;

    const isPlotReserved = plot.status === 'reserved' ||
      plot.displayStatus === 'reserved' ||
      plot.lockReason === 'reserve' ||
      Boolean(plot.reservations?.some((r: any) => r.status === 'active')) ||
      (Number(plot.activeReservationCount || 0) > 0);
    if (isPlotReserved || plot.status !== 'available') {
      setActionError('Cannot adjust plot while it is reserved or not available.');
      return;
    }

    const targetPlotId = plot.id;
    const officerId = session.adminId || session.username || 'admin';
    const officerName = session.fullName || session.username || 'Admin';

    activeSelectedPlotIdRef.current = plot.id;

    // 1. Colour on the click: paint blue immediately, holder = this officer
    setPlots((prev) =>
      prev.map((p) =>
        p.id === targetPlotId
          ? {
              ...p,
              lockedBy: officerId,
              lockedByName: officerName,
              lockedAt: Date.now(),
              lockReason: 'adjust',
            }
          : p
      )
    );
    setSelectedPlot({
      ...plot,
      lockedBy: officerId,
      lockedByName: officerName,
      lockedAt: Date.now(),
      lockReason: 'adjust',
    });
    setAdjustmentReasonInput('');
    setActionError(null);
    setIsAdjustmentModalOpen(true);

    // 2. Send the lock
    const lockRes = await acquireLock(session, targetPlotId, 'adjust');
    if (!lockRes.ok) {
      if (lockRes.error === 'LOCKED_BY_ANOTHER') {
        const holder = lockRes.lockedByName || 'Another Officer';
        const holderId = lockRes.lockedBy || 'locked';
        const holderReason = lockRes.lockReason || 'adjust';
        setActionError(`Plot is currently held by ${holder}.`);
        setPlots((prev) =>
          prev.map((p) =>
            p.id === targetPlotId
              ? {
                  ...p,
                  lockedBy: holderId,
                  lockedByName: holder,
                  lockReason: holderReason,
                }
              : p
          )
        );
        setSelectedPlot((prev) =>
          prev && prev.id === targetPlotId
            ? {
                ...prev,
                lockedBy: holderId,
                lockedByName: holder,
                lockReason: holderReason,
              }
            : prev
        );
      } else {
        setActionError(lockRes.message || 'Failed to acquire adjustment lock.');
        setPlots((prev) =>
          prev.map((p) =>
            p.id === targetPlotId
              ? {
                  ...p,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : p
          )
        );
        setSelectedPlot((prev) =>
          prev && prev.id === targetPlotId
            ? {
                ...prev,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
              }
            : prev
        );
      }
    }
  };

  // Close Adjust Plot Dialog: release lock if held by this officer
  const closeAdjustmentModal = () => {
    const plotToRelease = selectedPlot;
    setIsAdjustmentModalOpen(false);

    if (session && plotToRelease && plotToRelease.lockedBy === (session.adminId || session.username)) {
      releaseLock(session, plotToRelease.id)
        .catch(() => {})
        .finally(() => {
          setPlots((prev) =>
            prev.map((p) =>
              p.id === plotToRelease.id
                ? {
                    ...p,
                    lockedBy: undefined,
                    lockedByName: undefined,
                    lockedAt: undefined,
                    lockReason: null,
                  }
                : p
            )
          );
          setSelectedPlot((prev) =>
            prev && prev.id === plotToRelease.id
              ? {
                  ...prev,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : prev
          );
        });
    }
  };

  // Toggle Master Plan Adjustment (Town Planning / Boundary Re-survey Freeze - Super Admin Only)
  const handleApplyAdjustment = async () => {
    if (!session || !selectedPlot) return;
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await togglePlotAdjustment(session, selectedPlot.id, true, adjustmentReasonInput);
      if (res.ok && res.plot) {
        setIsAdjustmentModalOpen(false);
        setAdjustmentReasonInput('');
        const updated = res.plot;
        setSelectedPlot(updated);
        // Immediately update the plot in local plots array with adjust color
        setPlots((prev) => prev.map((p) => p.id === updated.id ? {
          ...p,
          ...updated,
          isAdjustment: true,
          adjustmentReason: updated.adjustmentReason || undefined,
          lockedBy: undefined,
          lockedByName: undefined,
          lockedAt: undefined,
          lockReason: 'adjust',
        } : p));
        clearCachePrefix(`/master-plan/${blockId}`);
      } else {
        setActionError(toSafeErrorMessage(res.error || 'Failed to flag plot for adjustment.'));
      }
    } catch {
      setActionError('An error occurred while updating plot adjustment status.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReleaseAdjustment = async () => {
    if (!session || !selectedPlot) return;
    if (releasingFreeze || actionLoading) return;
    if (!confirm(`Are you sure you want to release the Master Plan Adjustment Freeze on Plot ${selectedPlot.plotNumber}? This will return the plot to standard society operations.`)) return;
    setReleasingFreeze(true);
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await togglePlotAdjustment(session, selectedPlot.id, false);
      if (res.ok && res.plot) {
        const updated = res.plot;
        setSelectedPlot(updated);
        // Immediately update screen without waiting for full inventory reload!
        setPlots((prev) => prev.map((p) => p.id === updated.id ? {
          ...p,
          ...updated,
          isAdjustment: false,
          adjustmentReason: undefined,
          adjustmentDate: undefined,
          adjustmentBy: undefined,
          displayStatus: 'available',
          status: 'available',
          lockReason: null,
          lockedBy: undefined,
          lockedByName: undefined,
          lockedAt: undefined,
        } : p));
        clearCachePrefix(`/master-plan/${blockId}`);
      } else {
        setActionError(toSafeErrorMessage(res.error || 'Failed to release adjustment freeze.'));
      }
    } catch {
      setActionError('An error occurred while releasing plot adjustment freeze.');
    } finally {
      setActionLoading(false);
      setReleasingFreeze(false);
    }
  };

  const handleOpenApplyDispute = (plot?: Plot) => {
    if (plot) setSelectedPlot(plot);
    setDisputeReasonInput('');
    setActionError(null);
    setIsApplyDisputeModalOpen(true);
  };

  const handleConfirmApplyDispute = async () => {
    if (!selectedPlot || !session) return;
    const reason = disputeReasonInput.trim();
    if (!reason) {
      setActionError('Dispute reason is required');
      return;
    }
    setDisputeSubmitting(true);
    setActionError(null);
    try {
      const res = await applyPlotDispute(session, selectedPlot.id, reason);
      if (!res.ok) {
        setActionError(toSafeErrorMessage(res.error || 'Failed to apply dispute'));
        return;
      }
      setIsApplyDisputeModalOpen(false);
      setPlots((prev) =>
        prev.map((p) =>
          p.id === selectedPlot.id
            ? {
                ...p,
                status: 'disputed',
                displayStatus: 'disputed',
                displayStatusReason: reason,
                isDisputed: true,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
              }
            : p
        )
      );
      setSelectedPlot((prev) =>
        prev && prev.id === selectedPlot.id
          ? {
              ...prev,
              status: 'disputed',
              displayStatus: 'disputed',
              displayStatusReason: reason,
              isDisputed: true,
              lockedBy: undefined,
              lockedByName: undefined,
              lockedAt: undefined,
              lockReason: null,
            }
          : prev
      );
      clearCachePrefix(`/master-plan/${blockId}`);
    } catch {
      setActionError('An error occurred while marking plot as disputed.');
    } finally {
      setDisputeSubmitting(false);
    }
  };

  const handleOpenResolveDispute = () => {
    setResolveDisputeNoteInput('');
    setActionError(null);
    setIsResolveDisputeModalOpen(true);
  };

  const handleConfirmResolveDispute = async () => {
    if (!selectedPlot || !session) return;
    const note = resolveDisputeNoteInput.trim();
    if (!note) {
      setActionError('Resolution note is required');
      return;
    }
    setDisputeSubmitting(true);
    setActionError(null);
    try {
      const res = await resolvePlotDispute(session, selectedPlot.id, note);
      if (!res.ok) {
        setActionError(toSafeErrorMessage(res.error || 'Failed to resolve dispute'));
        return;
      }
      const restoredStatus = (res.plot?.status || 'available') as any;
      setIsResolveDisputeModalOpen(false);
      setPlots((prev) =>
        prev.map((p) =>
          p.id === selectedPlot.id
            ? {
                ...p,
                status: restoredStatus,
                displayStatus: restoredStatus,
                displayStatusReason: null,
                isDisputed: false,
              }
            : p
        )
      );
      setSelectedPlot((prev) =>
        prev && prev.id === selectedPlot.id
          ? {
              ...prev,
              status: restoredStatus,
              displayStatus: restoredStatus,
              displayStatusReason: null,
              isDisputed: false,
            }
          : prev
      );
      clearCachePrefix(`/master-plan/${blockId}`);
    } catch {
      setActionError('An error occurred while resolving plot dispute.');
    } finally {
      setDisputeSubmitting(false);
    }
  };

  // Open Booking Flow (Requirement 1: Colour red immediately on click)
  const openBook = async (prefillReservation?: Reservation, forceQuick: boolean = false) => {
    if (!session || !selectedPlot) return;
    const targetPlotId = selectedPlot.id;
    const officerId = session.adminId || session.username || 'admin';
    const officerName = session.fullName || session.username || 'Admin';

    const isPlotReserved = selectedPlot.status === 'reserved' ||
      selectedPlot.displayStatus === 'reserved' ||
      selectedPlot.lockReason === 'reserve' ||
      Boolean(selectedPlot.reservations?.some((r) => r.status === 'active')) ||
      plotReservations.some((r) => r.status === 'active' && (!r.validUntil || new Date(r.validUntil).getTime() > Date.now())) ||
      (Number(selectedPlot.activeReservationCount || 0) > 0);

    // If plot is reserved, do not open the quick-booking popup
    if (forceQuick && isPlotReserved) {
      setActionError('Quick booking is not available while a plot is reserved.');
      return;
    }

    // 1. Optimistic paint: red immediately on click, holder = this officer
    setPlots((prev) =>
      prev.map((p) =>
        p.id === targetPlotId
          ? {
              ...p,
              lockedBy: officerId,
              lockedByName: officerName,
              lockedAt: Date.now(),
              lockReason: 'book',
            }
          : p
      )
    );
    setSelectedPlot((prev) =>
      prev && prev.id === targetPlotId
        ? {
            ...prev,
            lockedBy: officerId,
            lockedByName: officerName,
            lockedAt: Date.now(),
            lockReason: 'book',
          }
        : prev
    );

    setActionLoading(true);
    setActionError(null);

    // 2. Layer 1 Soft Lock acquisition with reason 'book'
    const lockRes = await acquireLock(session, targetPlotId, 'book');
    setActionLoading(false);

    if (!lockRes.ok) {
      let lockMsg = 'Failed to acquire booking lock. Please try again.';
      if (lockRes.error === 'PRICE_NOT_SET') {
        lockMsg = 'This plot has an official price of PKR 0 and cannot be locked or booked.';
      } else if (lockRes.error === 'LOCKED_BY_ANOTHER') {
        const holder = lockRes.lockedByName || 'Another Officer';
        const holderId = lockRes.lockedBy || 'locked';
        const holderReason = lockRes.lockReason || 'book';
        lockMsg = `Plot is currently held by ${holder}.`;
        // Remove this colour and show that officer's name & lockReason
        setPlots((prev) =>
          prev.map((p) =>
            p.id === targetPlotId
              ? {
                  ...p,
                  lockedBy: holderId,
                  lockedByName: holder,
                  lockReason: holderReason,
                }
              : p
          )
        );
        setSelectedPlot((prev) =>
          prev && prev.id === targetPlotId
            ? {
                ...prev,
                lockedBy: holderId,
                lockedByName: holder,
                lockReason: holderReason,
              }
            : prev
        );
      } else if (lockRes.error === 'PLOT_UNDER_ADJUSTMENT') {
        lockMsg = 'This plot is frozen under Town Planning boundary adjustment and cannot be booked.';
      } else if (lockRes.error === 'PLOT_ALREADY_BOOKED') {
        lockMsg = 'This plot has already been booked and allocated to a member.';
      } else if (lockRes.error === 'AMENITY_NOT_SELLABLE') {
        lockMsg = 'Amenity utility plots cannot be booked or sold.';
      } else if (lockRes.error === 'OUT_OF_SCOPE') {
        lockMsg = 'You do not have administrative authority to book plots in this sector.';
      }

      if (lockRes.error !== 'LOCKED_BY_ANOTHER') {
        // Revert optimistic paint
        setPlots((prev) =>
          prev.map((p) =>
            p.id === targetPlotId
              ? {
                  ...p,
                  lockedBy: undefined,
                  lockedByName: undefined,
                  lockedAt: undefined,
                  lockReason: null,
                }
              : p
          )
        );
        setSelectedPlot((prev) =>
          prev && prev.id === targetPlotId
            ? {
                ...prev,
                lockedBy: undefined,
                lockedByName: undefined,
                lockedAt: undefined,
                lockReason: null,
              }
            : prev
        );
      }
      setActionError(lockMsg);
      return;
    }

    // Simplified Admin Booking Flow (Change Request 07 §5)
    if (session.role === 'sub_admin' || forceQuick) {
      if (isPlotReserved && !prefillReservation) {
        setActionError('Quick booking is not available while a plot is reserved.');
        return;
      }
      const recPrice = prefillReservation ? (Number((prefillReservation as any).price || (prefillReservation as any).plotPrice || (prefillReservation as any).plot?.price) || undefined) : undefined;
      setMinimalForm({
        customerName: prefillReservation?.customerName || '',
        customerPhone: prefillReservation?.customerPhone || '',
        customerEmail: prefillReservation?.customerEmail || '',
        cnic: '',
        city: '',
        nokCnic: '',
        lockToken: lockRes.lockToken || '',
        customerId: prefillReservation?.customerId || '',
        reservationId: prefillReservation?.id || '',
        price: Number(selectedPlot.price) > 0 ? String(selectedPlot.price) : '',
        reservedPrice: recPrice,
      });
      setMinimalSelectedMember(null);
      setIsMinimalBookModalOpen(true);
      return;
    }

    const params = new URLSearchParams();
    params.set('plotId', selectedPlot.id);
    if (lockRes.lockToken) {
      params.set('lockToken', lockRes.lockToken);
    }
    params.set('returnBlock', blockId);
    if (prefillReservation) {
      params.set('reservationId', prefillReservation.id);
      params.set('customerName', prefillReservation.customerName);
      params.set('customerPhone', prefillReservation.customerPhone);
      params.set('customerEmail', prefillReservation.customerEmail || '');
      if (prefillReservation.customerId) {
        params.set('customerId', prefillReservation.customerId);
      }
    }
    router.push(`/admin/customers?${params.toString()}`);
  };

  if (outOfScope) {
    return (
      <div className="py-16 text-center max-w-lg mx-auto bg-white border border-rose-300 rounded-3xl p-8 shadow-xl">
        <ShieldAlert className="w-12 h-12 text-rose-600 mx-auto mb-4" />
        <h2 className="text-xl font-bold font-serif text-slate-900 mb-2">
          Administrative Access Denied
        </h2>
        <p className="text-xs text-slate-600 mb-6 leading-relaxed">
          Access Restricted: Sector <strong className="text-slate-900 uppercase font-mono">{block?.name || blockId}</strong> is outside your assigned administrative authority. Administrators may view and manage assigned sectors only.
        </p>
        <Link
          href="/admin/master-plan"
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs"
        >
          <ArrowLeft className="w-4 h-4 text-amber-200" />
          <span>Return to Master Plan Overview</span>
        </Link>
      </div>
    );
  }

  const canAccess = session?.role === 'super_admin' || Boolean(session?.permissions?.can_view_master_plan || (session?.permissions?.can_reserve && session?.permissions?.can_book));
  const canWrite = session?.role === 'super_admin' || Boolean(session?.permissions?.can_reserve && session?.permissions?.can_book);
  if (session && !canAccess) {
    return (
      <div className="max-w-2xl mx-auto mt-12 bg-white rounded-2xl border border-rose-200 p-8 shadow-sm text-center">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2 font-serif">Access Denied: Master Plan</h2>
        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Your administrative account does not have permission to view the society master plan. Contact administration to adjust your privileges.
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
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/80">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 mb-1">
            <Link href="/admin/master-plan" className="hover:underline flex items-center gap-1">
              <ArrowLeft className="w-3 h-3" />
              <span>Master Plan</span>
            </Link>
            <span className="text-slate-300">/</span>
            <span className="text-slate-800 font-bold">{block?.name || (blockId ? `${blockId.charAt(0).toUpperCase() + blockId.slice(1)} Block` : 'Block')}</span>
          </div>
          <h2 className="text-2xl font-bold font-serif text-slate-900 flex items-center gap-3">
            <span>
              {block?.name || (blockId?.toLowerCase() === 'abbott' ? 'Abbott Block' : (blockId ? `${blockId.charAt(0).toUpperCase() + blockId.slice(1)} Block` : 'Block'))}
            </span>
            <span suppressHydrationWarning className="text-xs font-sans font-mono bg-emerald-100 text-emerald-800 border border-emerald-300 px-3 py-0.5 rounded-full font-bold">
              {loading && plots.length === 0 ? (
                <span className="inline-block w-16 h-3 bg-emerald-200 animate-pulse rounded align-middle" />
              ) : (
                `${filteredPlots.length} Visible Plots`
              )}
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {block?.description || (blockId?.toLowerCase() === 'abbott' ? 'Premier residential enclave featuring luxury 1 Kanal & 2 Kanal executive plots.' : '')}
          </p>
        </div>

      </div>

      {/* Booking Request Submission Success Banner */}
      {submissionSuccessBanner && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <p className="font-bold text-sm">
                Booking Request for Plot {submissionSuccessBanner.plotNumber} Submitted Successfully!
              </p>
              <p className="text-xs text-emerald-800">
                Status: <strong className="font-bold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-full border border-amber-300">Pending Approval</strong> • Proposed Price: PKR {submissionSuccessBanner.price.toLocaleString()} • Applicant: {submissionSuccessBanner.customerName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/my-booking-requests"
              className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5"
            >
              <span>My Booking Requests</span>
              <ArrowLeft className="w-3.5 h-3.5 rotate-180" />
            </Link>
            <button
              type="button"
              onClick={() => setSubmissionSuccessBanner(null)}
              className="p-1 rounded-lg text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 transition cursor-pointer"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        {/* Search */}
        <div className="relative w-full sm:w-64 lg:w-72 min-w-[200px] flex-1 sm:flex-initial">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search plot number (e.g. 233, R-06)..."
            className="w-full pl-9 pr-8 py-1.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10 transition-all"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-200/60 transition-colors"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Groups & View Mode */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Status Filter */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/60 max-w-full">
            {(['all', 'available', 'pending', 'reserved', 'booked', 'allotted', 'disputed', 'adjustment'] as const).map((st) => {
              let activeColor = 'bg-slate-900 text-white shadow-xs';
              if (st === 'available') activeColor = 'bg-emerald-600 text-white shadow-xs';
              else if (st === 'pending') activeColor = 'bg-slate-700 text-white shadow-xs';
              else if (st === 'reserved') activeColor = 'bg-amber-500 text-amber-950 shadow-xs';
              else if (st === 'booked') activeColor = 'bg-red-600 text-white shadow-xs'; // Red per user request
              else if (st === 'allotted') activeColor = 'bg-slate-950 text-white shadow-xs';
              else if (st === 'disputed') activeColor = 'bg-red-600 text-white shadow-xs';
              else if (st === 'adjustment') activeColor = 'bg-blue-600 text-white shadow-xs'; // Blue per adjustment freeze specification

              return (
                <button
                  key={st}
                  id={`status-filter-${st}`}
                  onClick={() => setStatusFilter(st)}
                  className={`h-7 px-2.5 sm:px-3 rounded-lg text-xs font-bold capitalize whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1 ${
                    statusFilter === st
                      ? activeColor
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                  }`}
                >
                  {st === 'pending' && <Clock className="w-3 h-3 text-white" />}
                  {st === 'disputed' && <AlertTriangle className="w-3 h-3 text-white" />}
                  {st === 'adjustment' && <span className="w-2 h-2 rounded-full bg-blue-200 inline-block" />}
                  <span>{st}</span>
                </button>
              );
            })}
          </div>

          {/* Category Filter - Custom Dropdown List */}
          <div className="relative shrink-0" ref={categoryDropdownRef}>
            <button
              type="button"
              id="category-filter-dropdown"
              onClick={() => setIsCategoryOpen((prev) => !prev)}
              className={`h-9 px-3 rounded-xl border text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shadow-2xs ${
                categoryFilter === 'residential'
                  ? 'bg-blue-50 border-blue-300 text-blue-900 ring-2 ring-blue-500/10'
                  : categoryFilter === 'commercial'
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-900 ring-2 ring-indigo-500/10'
                  : categoryFilter === 'farm_house'
                  ? 'bg-amber-50 border-amber-300 text-amber-900 ring-2 ring-amber-500/10'
                  : categoryFilter === 'amenity'
                  ? 'bg-purple-50 border-purple-300 text-purple-900 ring-2 ring-purple-500/10'
                  : 'bg-slate-100/90 border-slate-200/80 text-slate-700 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
              aria-expanded={isCategoryOpen}
              aria-haspopup="listbox"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  categoryFilter === 'residential'
                    ? 'bg-blue-600'
                    : categoryFilter === 'commercial'
                    ? 'bg-indigo-600'
                    : categoryFilter === 'farm_house'
                    ? 'bg-amber-600'
                    : categoryFilter === 'amenity'
                    ? 'bg-purple-600'
                    : 'bg-slate-400'
                }`}
              />
              <span className="whitespace-nowrap">
                {categoryFilter === 'all'
                  ? 'Category: All'
                  : categoryFilter === 'residential'
                  ? 'Residential'
                  : categoryFilter === 'commercial'
                  ? 'Commercial'
                  : categoryFilter === 'farm_house'
                  ? 'Farm House'
                  : 'Public Amenity'}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  isCategoryOpen ? 'rotate-180 text-slate-700' : 'text-slate-400'
                }`}
              />
            </button>

            {/* Dropdown Menu List */}
            {isCategoryOpen && (
              <div
                role="listbox"
                id="category-options-list"
                className="absolute left-0 sm:right-0 sm:left-auto mt-1.5 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl py-1.5 z-40 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="px-3 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 mb-1">
                  Plot Categories
                </div>
                {CATEGORY_OPTIONS.map((opt) => {
                  const isSelected = categoryFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      id={`cat-option-${opt.id}`}
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setCategoryFilter(opt.id);
                        setIsCategoryOpen(false);
                      }}
                      className={`w-full px-3 py-2 text-xs font-medium flex items-center justify-between transition-colors cursor-pointer text-left ${
                        isSelected
                          ? 'bg-slate-100 text-slate-900 font-bold'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${opt.dot}`} />
                        <span>{opt.label}</span>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Traced Map / Card Grid Toggle (if block has traced map) */}
          {hasTraced && (
            <div className="flex items-center gap-0.5 bg-slate-100/90 p-1 rounded-xl border border-slate-200/60 shrink-0">
              <button
                onClick={() => setViewMode('map')}
                className={`flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  viewMode === 'map'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Traced Map</span>
              </button>
              <button
                onClick={() => setViewMode('grid')}
                className={`flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Card Grid</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Traced Map OR Plot Grid */}
      {hasTraced && viewMode === 'map' ? (
        <InteractiveBlockMap
          blockId={blockId}
          plots={plots}
          selectedPlot={selectedPlot}
          onSelectPlot={handleSelectPlot}
          searchFilter={search}
          statusFilter={statusFilter}
          categoryFilter={categoryFilter}
          focusPlotId={dismissedFocusPlotRef.current === focusPlotId ? null : focusPlotId}
        />
      ) : loading && plots.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="bg-white border-2 border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-2.5 animate-pulse">
              <div className="flex justify-between items-center">
                <div className="h-4 w-12 bg-slate-200 rounded" />
                <div className="h-3 w-8 bg-slate-200 rounded" />
              </div>
              <div className="h-3 w-20 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
        {filteredPlots.map((plot) => {
          const visualStatus = plot.displayStatus || plot.status;
          const isDisputed = Boolean(
            visualStatus === 'disputed' || plot.isDisputed || (plot.activeReservationCount && plot.activeReservationCount > 1)
          );
          const isAdjustment = Boolean(plot.isAdjustment);
          const isLocked = Boolean(plot.lockedBy);
          const isAmenity = plot.category === 'amenity';
          const isReserved = visualStatus === 'reserved';
          const isBooked = visualStatus === 'booked';
          const isAllotted = visualStatus === 'allotted';
          const isAvailable = visualStatus === 'available' && !isAmenity && !isAdjustment;
          const isHighlighted = highlightedPlotId === plot.id;

          const reservingNames = (plot.reservingUsers && plot.reservingUsers.length > 0)
            ? plot.reservingUsers.map((u: any) => u.adminName.split(' ')[0])
            : plot.reservingByName
            ? [plot.reservingByName.split(' ')[0]]
            : [];
          const lockReason = plot.lockReason;
          const isPending = Boolean(lockReason === 'booking_request_pending' || visualStatus === 'pending' || plot.status === 'pending');

          let cardStyle = 'bg-white border-2 border-slate-200 text-slate-800';
          let statusBadge = 'bg-slate-100 text-slate-700 border-slate-200';

          if (isDisputed) {
            cardStyle = 'bg-rose-50/90 border-2 border-red-600 text-red-950 shadow-xs animate-pulse hover:border-red-700';
            statusBadge = 'bg-red-600 text-white border-red-700 font-bold';
          } else if (visualStatus === 'allotted') {
            cardStyle = 'bg-black border-2 border-slate-900 text-white shadow-xs hover:border-black';
            statusBadge = 'bg-zinc-900 text-white border-zinc-700 font-bold';
          } else if (isPending) {
            cardStyle = 'bg-slate-100/90 border-2 border-slate-400 border-dashed text-slate-800 shadow-xs hover:border-slate-500';
            statusBadge = 'bg-slate-700 text-white border-slate-800 font-bold';
          } else if (lockReason === 'book' || visualStatus === 'booked') {
            cardStyle = 'bg-rose-50/95 border-2 border-rose-500 text-rose-950 shadow-xs';
            statusBadge = 'bg-rose-600 text-white border-rose-700 font-bold';
          } else if (lockReason === 'reserve' && visualStatus !== 'reserved') {
            cardStyle = 'bg-amber-50/90 border-2 border-amber-400 text-amber-950 shadow-xs animate-pulse hover:bg-amber-100/90 hover:border-amber-500';
            statusBadge = 'bg-amber-500 text-amber-950 border-amber-600 font-bold';
          } else if (visualStatus === 'reserved') {
            cardStyle = 'bg-amber-50/90 border-2 border-amber-400 text-amber-950 hover:bg-amber-100/90 hover:border-amber-500';
            statusBadge = 'bg-amber-500 text-amber-950 border-amber-600 font-bold';
          } else if (lockReason === 'adjust' || isAdjustment) {
            cardStyle = 'bg-blue-50/90 border-2 border-blue-500 text-blue-950 shadow-xs hover:bg-blue-100/90 hover:border-blue-600';
            statusBadge = 'bg-blue-600 text-white border-blue-700 font-bold';
          } else if (isLocked) {
            cardStyle = 'bg-rose-50/95 border-2 border-rose-500 text-rose-950 shadow-xs';
            statusBadge = 'bg-rose-600 text-white border-rose-700 font-bold';
          } else if (isAmenity) {
            cardStyle = 'bg-slate-100/90 border-2 border-slate-300 text-slate-800 hover:bg-slate-200/90 hover:border-slate-400';
            statusBadge = 'bg-slate-700 text-white border-slate-800 font-bold';
          } else if (isAvailable) {
            cardStyle = 'bg-emerald-50/90 border-2 border-emerald-400 text-emerald-950 hover:bg-emerald-100/90 hover:border-emerald-500';
            statusBadge = 'bg-emerald-600 text-white border-emerald-700 font-bold';
          }

          if (isHighlighted) {
            cardStyle += ' ring-4 ring-yellow-400 ring-offset-2';
          }

          const catBadge = CATEGORY_COLORS[plot.category] || 'bg-slate-100 text-slate-700';

          return (
            <button
              key={plot.id}
              id={`plot-card-${plot.id}`}
              data-plot-id={plot.id}
              data-plot-number={plot.plotNumber}
              data-disputed={isDisputed ? 'true' : 'false'}
              onClick={() => handleSelectPlot(plot)}
              className={`p-3.5 rounded-2xl text-left transition-all hover:scale-[1.02] cursor-pointer relative group flex flex-col justify-between min-h-[120px] shadow-xs hover:shadow-md ${cardStyle}`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="font-mono font-bold text-sm">
                    {plot.plotNumber}
                  </span>
                  <span className={`text-[9px] uppercase font-mono px-1.5 py-0.5 rounded-md border ${statusBadge}`}>
                    {isDisputed
                      ? (plot.activeReservationCount && plot.activeReservationCount > 1 ? `Disputed (${plot.activeReservationCount})` : 'Disputed')
                      : lockReason === 'adjust' || isAdjustment
                      ? 'adjustment'
                      : isPending
                      ? 'Pending'
                      : lockReason === 'book'
                      ? 'Book'
                      : lockReason === 'reserve'
                      ? (visualStatus === 'reserved' ? 'Reserved' : 'Reserve')
                      : isLocked
                      ? `Held by: ${plot.lockedByName || 'Admin'}`
                      : isAmenity
                      ? 'Amenity'
                      : visualStatus === 'allotted'
                      ? 'Allotted'
                      : visualStatus === 'booked'
                      ? 'Booked'
                      : visualStatus === 'reserved'
                      ? 'Reserved'
                      : 'Available'}
                  </span>
                </div>

                <div className={`text-[11px] font-semibold truncate mt-0.5 ${visualStatus === 'allotted' ? 'text-slate-200' : ''}`}>
                  {isAmenity ? plot.amenityName : plot.size}
                </div>

                {isDisputed && (
                  <div className="mt-1 text-[9px] font-bold text-fuchsia-900 bg-fuchsia-100/90 border border-fuchsia-300 rounded px-1.5 py-0.5 inline-block">
                    ⚠️ {plot.displayStatusReason || (plot.activeReservationCount && plot.activeReservationCount > 1 ? `${plot.activeReservationCount} competing claims — needs resolution` : 'Plot is disputed')}
                  </div>
                )}

                {isAdjustment && (
                  <div className="mt-1 text-[9px] font-bold text-blue-900 bg-blue-100/90 border border-blue-300 rounded px-1.5 py-0.5 inline-block lowercase">
                    adjustment
                  </div>
                )}

                {/* Category Pill */}
                <div className="mt-1">
                  <span className={`text-[8px] uppercase font-mono font-bold px-1.5 py-0.2 rounded border ${catBadge}`}>
                    {plot.category.replace('_', ' ')}
                  </span>
                </div>

                {/* Super Admin Quick Adjust Plot Action on Card */}
                {session?.role === 'super_admin' && (plot.category === 'residential' || plot.category === 'commercial') && visualStatus !== 'allotted' && visualStatus !== 'booked' && !isBooked && plot.status !== 'booked' && !isReserved && plot.status !== 'reserved' && plot.lockReason !== 'reserve' && !isAdjustment && (
                  <button
                    type="button"
                    onClick={(e) => handleOpenAdjustPlot(plot, e)}
                    title={`Adjust Plot ${plot.plotNumber}`}
                    className="mt-1.5 w-full py-1 px-2 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-[10px] font-bold rounded-lg transition flex items-center justify-center gap-1 shadow-2xs cursor-pointer"
                  >
                    <AlertTriangle className="w-3 h-3 text-blue-600 shrink-0" />
                    <span>Adjust Plot</span>
                  </button>
                )}
              </div>

              <div className="mt-2 pt-1.5 border-t border-black/5 flex items-center justify-between text-[10px]">
                <span className="font-mono font-bold">
                  {isAmenity ? 'Public Amenity' : (plot.price > 0 ? `PKR ${(plot.price / 100000).toFixed(1)}M` : 'Price not set')}
                </span>
                {isPending ? (
                  <span className="text-slate-700 font-mono text-[9px] font-bold flex items-center gap-0.5">
                    <Clock className="w-2.5 h-2.5 text-slate-500" />
                    <span>Pending ({plot.lockedByName || 'Admin'})</span>
                  </span>
                ) : isLocked ? (
                  <span className="text-rose-700 font-mono text-[9px] font-bold flex items-center gap-0.5">
                    <Lock className="w-2.5 h-2.5" />
                    <span>{plot.lockedByName || 'Admin'}</span>
                  </span>
                ) : isAdjustment ? (
                  <span className="text-blue-600 font-mono text-[9px] font-bold lowercase">
                    adjustment
                  </span>
                ) : isReserved ? (
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                ) : isAvailable ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ) : null}
              </div>
            </button>
          );
        })}
        </div>
      )}

      {/* Plot Detail Modal / Action Drawer */}
      {selectedPlot && (
        <div 
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-2 sm:p-4 md:py-6 overflow-hidden cursor-pointer"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseDrawer();
          }}
        >
          <div 
            className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 cursor-default flex flex-col max-h-[90vh] sm:max-h-[86vh] my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-3.5 py-2.5 sm:px-5 sm:py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/90 shrink-0">
              <div className="min-w-0 pr-2">
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                  <span className="text-[10px] sm:text-xs font-mono uppercase font-bold text-emerald-800 truncate">
                    Sector: {block?.name || 'Loading...'}
                  </span>
                  <span className="text-slate-300">•</span>
                  <span className={`text-[10px] font-mono uppercase font-bold px-1.5 py-0.5 rounded border ${CATEGORY_COLORS[selectedPlot.category]}`}>
                    {selectedPlot.category.replace('_', ' ')}
                  </span>
                  {selectedPlot.isAdjustment && (
                    <span className="text-[10px] bg-blue-600 text-white font-mono font-bold px-1.5 py-0.5 rounded uppercase">
                      Adjustment
                    </span>
                  )}
                  {(selectedPlot.displayStatus || selectedPlot.status) === 'allotted' && (
                    <span className="text-[10px] bg-black text-white font-mono font-bold px-1.5 py-0.5 rounded uppercase border border-slate-700">
                      Allotted
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-serif font-bold text-slate-900 mt-0.5">
                  Plot {selectedPlot.plotNumber}
                </h3>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  data-testid="close-drawer-btn"
                  aria-label="Close plot details"
                  onClick={handleCloseDrawer}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-3 sm:p-4 space-y-2.5 text-xs text-slate-700 overflow-y-auto flex-1 min-h-0">
              {actionError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-start gap-2 shadow-2xs">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{actionError}</span>
                </div>
              )}

              {/* Status Banner */}
              {selectedPlot.isAdjustment ? (
                <div className="p-3 bg-blue-50/90 border border-blue-300 rounded-xl text-blue-950 space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-blue-900">
                      <AlertTriangle className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>Town Planning Adjustment Freeze</span>
                    </div>
                    <span className="text-[9px] bg-blue-600 text-white font-mono font-bold px-2 py-0.5 rounded uppercase">
                      Freeze Active
                    </span>
                  </div>
                  <p className="text-[11px] text-blue-800 leading-snug">
                    Plot operations frozen for boundary re-survey or recalculation. New reservations and bookings prohibited.
                  </p>
                  {selectedPlot.adjustmentReason && (
                    <div className="text-[11px] bg-white/90 border border-blue-200 rounded-lg p-2 font-medium">
                      <strong className="text-blue-950">Reason:</strong> {selectedPlot.adjustmentReason}
                    </div>
                  )}
                  {selectedPlot.adjustmentBy && (
                    <div className="text-[10px] text-blue-600 font-mono">
                      Flagged by: {selectedPlot.adjustmentBy} {selectedPlot.adjustmentDate ? `• ${new Date(selectedPlot.adjustmentDate).toLocaleDateString()}` : ''}
                    </div>
                  )}
                </div>
              ) : (selectedPlot.lockReason === 'booking_request_pending' || selectedPlot.status === 'pending') ? (
                <div className="p-3 bg-slate-100 border border-slate-300 rounded-xl text-slate-800 space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-slate-900">
                      <Clock className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span>Booking Request Pending Approval</span>
                    </div>
                    <span className="text-[9px] bg-slate-700 text-white font-mono font-bold px-2 py-0.5 rounded uppercase">
                      Pending
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    A booking request has been submitted and is awaiting approval.
                  </p>
                  <div className="text-[10px] text-slate-500 font-mono">
                    Requested by: <strong>{selectedPlot.lockedByName || 'Sub Admin'}</strong>
                  </div>
                </div>
              ) : selectedPlot.lockedBy ? (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2 text-rose-900 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold text-xs truncate">Active Booking Lock (10m)</div>
                      <div className="text-[10px] text-rose-700 truncate">
                        Held by: <strong>{selectedPlot.lockedByName}</strong>
                      </div>
                    </div>
                  </div>
                  {session?.role === 'super_admin' && (
                    <button
                      disabled={actionLoading}
                      onClick={async () => {
                        if (!session || actionLoading) return;
                        setActionLoading(true);
                        try {
                          await releaseLock(session, selectedPlot.id);
                          setSelectedPlot((prev) => prev ? { ...prev, lockedBy: undefined, lockedByName: undefined, lockedAt: undefined } : null);
                          setPlots((prev) => prev.map((p) => p.id === selectedPlot.id ? { ...p, lockedBy: undefined, lockedByName: undefined, lockedAt: undefined } : p));
                          clearCachePrefix(`/master-plan/${blockId}`);
                          enqueueLane2(() => loadPlots(session, true), `block-${blockId}`, 'master-plan');
                        } finally {
                          setActionLoading(false);
                        }
                      }}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-[10px] rounded-lg shadow-xs shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Force Release
                    </button>
                  )}
                </div>
              ) : ((selectedPlot.reservingUsers && selectedPlot.reservingUsers.length > 0) || selectedPlot.reservingByName) && selectedPlot.status !== 'reserved' && selectedPlot.status !== 'booked' && selectedPlot.status !== 'allotted' ? (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2 text-amber-900 min-w-0">
                    <BookmarkCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold text-xs truncate">Reserve Form In Progress</div>
                      <div className="text-[10px] text-amber-800 truncate">
                        Being reserved by:{' '}
                        <strong>
                          {selectedPlot.reservingUsers && selectedPlot.reservingUsers.length > 0
                            ? selectedPlot.reservingUsers.map((u: any) => u.adminName.split(' ')[0]).join(', ')
                            : (selectedPlot.reservingByName?.split(' ')[0] || 'Admin')}
                        </strong>
                      </div>
                    </div>
                  </div>
                  <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded-full border border-amber-300 shrink-0">
                    Non-blocking
                  </span>
                </div>
              ) : selectedPlot.category === 'amenity' ? (
                <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl text-purple-950 shadow-2xs">
                  <div className="font-bold text-xs text-purple-900">
                    Non-Sellable Society Amenity: {selectedPlot.amenityName}
                  </div>
                  <p className="text-[11px] mt-0.5 text-purple-800 leading-snug">
                    This property is reserved for public utility and cannot be booked or reserved.
                  </p>
                </div>
              ) : null}

              {/* Customer Account Suspended Alert Banner (Part A) */}
              {selectedPlot.isCustomerSuspended && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 space-y-1 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-amber-900">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Customer Account Suspended</span>
                    </div>
                    <span className="text-[9px] bg-amber-200 text-amber-900 font-mono font-bold px-1.5 py-0.5 rounded uppercase border border-amber-300">
                      suspended
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-800 leading-snug font-medium">
                    {selectedPlot.customerSuspensionReason || 'Associated member account is currently suspended. Plot lifecycle status is preserved.'}
                  </p>
                </div>
              )}

              {/* Genuine Legal Dispute Warning Banner in Drawer (Part B) */}
              {Boolean((selectedPlot.displayStatus || selectedPlot.status) === 'disputed' || selectedPlot.isDisputed) && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-rose-950 space-y-1 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-rose-900">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>Genuinely Disputed Plot</span>
                    </div>
                    <span className="text-[9px] bg-rose-600 text-white font-mono font-bold px-1.5 py-0.5 rounded uppercase">
                      disputed
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-800 leading-snug font-medium">
                    {selectedPlot.displayStatusReason || selectedPlot.disputeDetails?.reason || 'Plot is currently under genuine legal dispute.'}
                  </p>
                  {selectedPlot.disputeDetails?.changedBy && (
                    <div className="text-[10px] text-rose-700/80 font-mono pt-1 border-t border-rose-200 flex items-center justify-between">
                      <span>Applied by: {selectedPlot.disputeDetails.changedBy}</span>
                      {selectedPlot.disputeDetails.changedAt && (
                        <span>{new Date(selectedPlot.disputeDetails.changedAt).toLocaleDateString()}</span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Competing Reservation Conflict Banner (Section 3.3 / 4.2) */}
              {!selectedPlot.isDisputed && (selectedPlot.displayStatus || selectedPlot.status) !== 'disputed' && ((selectedPlot.activeReservationCount ?? 0) > 1) && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 space-y-1 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-amber-900">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Reservation Conflict</span>
                    </div>
                    <span className="text-[9px] bg-amber-600 text-white font-mono font-bold px-1.5 py-0.5 rounded uppercase">
                      conflict
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-800 leading-snug font-medium">
                    {selectedPlot.activeReservationCount} competing reservations exist for this plot — administrative conflict resolution required.
                  </p>
                </div>
              )}

              {/* Plot Specs (Compact & Adaptable Responsive Grid) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-50/90 p-2.5 sm:p-3 rounded-xl border border-slate-200">
                <div className="bg-white/90 p-2.5 rounded-lg border border-slate-100 flex flex-col justify-center shadow-2xs">
                  <span className="text-[10px] uppercase font-mono text-slate-400 font-bold tracking-wider">Plot Size</span>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">{selectedPlot.size}</div>
                </div>

                <div className="bg-white/90 p-2.5 rounded-lg border border-slate-100 flex flex-col justify-center shadow-2xs sm:col-span-1">
                  <span className="text-[10px] uppercase font-mono text-slate-400 font-bold tracking-wider">Official Price</span>
                  {isEditingPrice ? (
                    <div className="mt-1 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-mono font-bold text-slate-500">PKR</span>
                        <input
                          type="number"
                          min={1}
                          step="any"
                          value={newPriceInput}
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => setNewPriceInput(e.target.value)}
                          placeholder="Enter price"
                          className="w-full px-2 py-1 text-xs font-mono font-bold bg-white border border-emerald-400 rounded-md focus:outline-hidden"
                          autoFocus
                        />
                      </div>
                      <input
                        type="text"
                        value={newPriceReason}
                        onChange={(e) => setNewPriceReason(e.target.value)}
                        placeholder="Reason for change (optional)"
                        className="w-full px-2 py-1 text-[11px] bg-white border border-slate-300 rounded-md focus:outline-hidden"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleSavePrice}
                          disabled={priceSaving}
                          className="min-w-[55px] justify-center px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold rounded cursor-pointer inline-flex items-center gap-1"
                        >
                          {priceSaving ? (
                            <>
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                              <span>Saving…</span>
                            </>
                          ) : (
                            'Save'
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingPrice(false);
                            setNewPriceReason('');
                          }}
                          className="px-2 py-0.5 text-slate-500 hover:text-slate-800 text-[10px] font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-1.5 mt-0.5 flex-wrap">
                      <span className={`text-sm font-bold font-mono tracking-tight whitespace-nowrap ${
                        selectedPlot.category === 'amenity' || Number(selectedPlot.price) <= 0
                          ? 'text-slate-500'
                          : 'text-emerald-800'
                      }`}>
                        {selectedPlot.category === 'amenity'
                          ? 'Amenity'
                          : Number(selectedPlot.price) > 0
                          ? `PKR ${Number(selectedPlot.price).toLocaleString()}`
                          : 'Price not set'}
                      </span>
                      {selectedPlot.category !== 'amenity' && selectedPlot.status !== 'allotted' && session?.role === 'super_admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewPriceInput(Number(selectedPlot.price) > 0 ? String(selectedPlot.price) : '');
                            setNewPriceReason('');
                            setIsEditingPrice(true);
                          }}
                          className="text-[10px] font-semibold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-200 transition-colors cursor-pointer shrink-0"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className={`p-2.5 rounded-lg border flex flex-col justify-center shadow-2xs ${
                  (selectedPlot.displayStatus || selectedPlot.status) === 'allotted'
                    ? 'bg-black border-slate-900 text-white'
                    : 'bg-white/90 border-slate-100 text-slate-900'
                }`}>
                  <span className={`text-[10px] uppercase font-mono font-bold tracking-wider ${
                    (selectedPlot.displayStatus || selectedPlot.status) === 'allotted' ? 'text-slate-400' : 'text-slate-400'
                  }`}>Status</span>
                  <div className={`text-sm font-bold capitalize truncate mt-0.5 ${
                    (selectedPlot.displayStatus || selectedPlot.status) === 'allotted' ? 'text-white' : 'text-slate-900'
                  }`}>
                    {selectedPlot.displayStatus || selectedPlot.status}
                  </div>
                </div>
              </div>

              {/* Latest Approved Price Adjustment History */}
              {selectedPlot.lastPriceChange && (
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/90 text-xs space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-amber-900">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Price Adjustment History</span>
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {new Date(selectedPlot.lastPriceChange.timestamp).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}{' '}
                      {new Date(selectedPlot.lastPriceChange.timestamp).toLocaleTimeString('en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-white/90 p-2.5 rounded-lg border border-amber-100 shadow-2xs">
                    <div>
                      <span className="text-[9px] text-slate-400 block font-sans uppercase font-bold tracking-wider">
                        Previous Price
                      </span>
                      <span className="text-slate-600 font-semibold">
                        PKR {Number(selectedPlot.lastPriceChange.previousPrice).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 block font-sans uppercase font-bold tracking-wider">
                        Approved Price
                      </span>
                      <span className="text-emerald-800 font-bold">
                        PKR {Number(selectedPlot.lastPriceChange.newPrice).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  {selectedPlot.lastPriceChange.reason && (
                    <div className="text-[11px] text-slate-700 leading-snug pt-0.5 border-t border-amber-200/60">
                      <span className="font-semibold text-slate-900">Adjustment Reason:</span>{' '}
                      {selectedPlot.lastPriceChange.reason}
                    </div>
                  )}
                  {selectedPlot.lastPriceChange.changedBy && (
                    <div className="text-[10px] text-slate-500 flex items-center justify-between pt-0.5">
                      <span>Approved by: <strong className="text-slate-700 font-medium">{selectedPlot.lastPriceChange.changedBy}</strong></span>
                      {selectedPlot.lastPriceChange.bookingRequestId && (
                        <span className="font-mono">Req #{selectedPlot.lastPriceChange.bookingRequestId.slice(-6)}</span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Active Reservations Details (Only when active and hold not expired; hidden on booked and allotted plots) */}
              {(() => {
                if (selectedPlot.status === 'booked' || selectedPlot.status === 'allotted') return null;
                const activeList = plotReservations.filter((r) => r.status === 'active' && r.validUntil && new Date(r.validUntil).getTime() > Date.now());
                const displayedList = selectedPlot.status === 'reserved' ? activeList.slice(0, 1) : activeList;
                if (displayedList.length === 0) {
                  if (selectedPlot.status === 'reserved' && isLoadingPlotDetails) {
                    return (
                      <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl flex items-center justify-center gap-2 text-xs text-amber-800 shadow-2xs">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                        <span>Loading reservation details...</span>
                      </div>
                    );
                  }
                  return null;
                }

                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                        <BookmarkCheck className="w-3.5 h-3.5 text-amber-600" />
                        Active Reservation{displayedList.length > 1 ? `s (${displayedList.length})` : ''}
                      </span>
                      {displayedList.length > 1 && (
                        <span className="text-[10px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded-full border border-rose-300">
                          Dispute Race Conflict
                        </span>
                      )}
                    </div>

                    {displayedList.map((res, idx) => (
                    <div
                      key={res.id}
                      className="bg-amber-50/90 border border-amber-200 p-2.5 sm:p-3 rounded-xl space-y-2 shadow-2xs hover:bg-amber-50 transition-all"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 text-xs">
                              {idx + 1}. {res.customerName}
                            </span>
                            <span className="text-[11px] font-mono text-slate-700 bg-white/90 px-1.5 py-0.5 rounded border border-amber-200">
                              Token: <strong className="text-slate-900 font-bold">PKR {res.tokenFee.toLocaleString()}</strong>
                            </span>
                            {res.customerPhone && (
                              <span className="text-[11px] text-slate-600 font-mono">
                                📞 {res.customerPhone}
                              </span>
                            )}
                          </div>

                          {res.validUntil && (() => {
                            const hold = formatRemainingHoldTime(res.validUntil);
                            return (
                              <div className="text-[10px] text-slate-500 font-mono mt-1 flex items-center gap-1.5 flex-wrap">
                                <span>Hold: <strong className="text-slate-800">{new Date(res.validUntil).toLocaleDateString()}</strong></span>
                                <span>•</span>
                                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                                  hold.isExpired
                                    ? 'bg-rose-100 text-rose-800 border-rose-300'
                                    : hold.isUrgent
                                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}>
                                  <Clock className="w-2.5 h-2.5" />
                                  <span>{hold.text}</span>
                                </span>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Convert / Release Actions */}
                        <div className="shrink-0 flex items-center gap-1.5 self-end sm:self-center">
                          {session?.permissions.can_reserve && (
                            <button
                              type="button"
                              onClick={() => handleReleaseReservation(res)}
                              disabled={actionLoading || releasingReservationId === res.id}
                              className={`min-w-[85px] justify-center inline-flex items-center gap-1 px-2.5 py-1.5 font-bold text-xs rounded-lg border transition-all cursor-pointer shadow-2xs whitespace-nowrap disabled:opacity-50 ${
                                res.reservedByAdminId === session.adminId || session.role === 'super_admin'
                                  ? 'bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border-slate-200 hover:border-rose-300'
                                  : 'bg-slate-50 text-slate-400 border-slate-200'
                              }`}
                              title={
                                res.reservedByAdminId === session.adminId
                                  ? 'Release your reservation back to society inventory'
                                  : session.role === 'super_admin'
                                  ? `Override: Release ${res.reservedByAdminName}'s reservation`
                                  : `Only reserving admin (${res.reservedByAdminName}) can release`
                              }
                            >
                              {releasingReservationId === res.id ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin text-rose-600" />
                                  <span>Releasing…</span>
                                </>
                              ) : res.reservedByAdminId !== session.adminId && session.role !== 'super_admin' ? (
                                <>
                                  <Lock className="w-3 h-3 text-slate-400" />
                                  <span>Release</span>
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="w-3 h-3 text-slate-400 hover:text-rose-600" />
                                  <span>Release</span>
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openBook(res, true)}
                            disabled={actionLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C5A059] hover:bg-[#B58F47] active:bg-[#A37E36] text-[#0F2D1F] font-bold text-xs rounded-xl transition-all cursor-pointer shadow-xs whitespace-nowrap disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[#C5A059]/50"
                            title="Request booking approval for this reserved plot using Quick Booking"
                          >
                            <Send className="w-3.5 h-3.5 text-[#0F2D1F]" />
                            <span>Request Booking</span>
                          </button>
                        </div>
                      </div>

                      {res.resolutionNote && (
                        <div className="text-[10px] text-amber-900 bg-white/90 px-2 py-1 rounded-md border border-amber-200 leading-snug break-words">
                          <span className="font-semibold">Note:</span> {res.resolutionNote}
                        </div>
                      )}
                    </div>
                    ))}
                  </div>
                );
              })()}

              {/* Allocated Member Card for Booked or Allotted Plot */}
              {(selectedPlot.status === 'booked' || selectedPlot.status === 'allotted') && (() => {
                const booking = selectedPlotBooking;
                const bookedCustomer = selectedPlotOwner;
                const isAllotted = selectedPlot.status === 'allotted';
                
                if (isLoadingPlotDetails) {
                  return (
                    <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/80 flex items-center justify-center gap-2 text-xs text-slate-500 shadow-2xs">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                      <span>Loading member details...</span>
                    </div>
                  );
                }

                if (bookedCustomer?.registrationStatus === 'minimal') {
                  return (
                    <div className="bg-amber-50/80 border border-amber-300 rounded-xl p-3 space-y-2 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-amber-950 uppercase tracking-wider flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-amber-600" />
                          {isAllotted ? 'Allotted (Pending Formalities)' : 'Booked (Pending Formalities)'}
                        </span>
                        <span className="text-[10px] bg-amber-200 text-amber-950 font-bold px-2 py-0.5 rounded-full font-mono border border-amber-400">
                          Needs Registration
                        </span>
                      </div>

                      <div className="bg-white/90 border border-amber-200/80 rounded-lg p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">{bookedCustomer.fullName}</span>
                          <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-300 shrink-0">
                            MEMBERSHIP PENDING
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                          {bookedCustomer.phone && <span>📞 {bookedCustomer.phone}</span>}
                          <span>🪪 CNIC: <strong className="text-slate-800 font-mono">{bookedCustomer.cnic || 'Pending'}</strong></span>
                          <span>📍 City: <strong className="text-slate-800">{bookedCustomer.city || bookedCustomer.mailingAddress || '—'}</strong></span>
                        </div>

                        {booking && (
                          <div className="text-[11px] text-amber-900/80 font-mono pt-1 border-t border-amber-100 flex items-center justify-between">
                            <span>Booked: {new Date(booking.bookingDate).toLocaleDateString()}</span>
                          </div>
                        )}
                      </div>

                      {session?.role === 'super_admin' && (
                        <Link
                          href={`/admin/customers?completeCustomer=${bookedCustomer.id}&plotId=${selectedPlot.id}&plotNumber=${encodeURIComponent(selectedPlot.plotNumber || '')}&block=${encodeURIComponent(selectedPlot.blockId || '')}&size=${encodeURIComponent(selectedPlot.size || '')}&price=${encodeURIComponent(selectedPlot.price ? String(selectedPlot.price) : '')}&name=${encodeURIComponent(bookedCustomer.fullName || '')}&cnic=${encodeURIComponent(bookedCustomer.cnic || '')}&phone=${encodeURIComponent(bookedCustomer.phone || '')}`}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg shadow-xs transition-colors"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Complete Member Registration</span>
                        </Link>
                      )}
                    </div>
                  );
                }

                return (
                  <div className={`border rounded-xl p-3 space-y-2 shadow-2xs ${
                    isAllotted
                      ? 'bg-slate-50 border-slate-200'
                      : 'bg-rose-50/80 border-rose-200'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                        isAllotted ? 'text-slate-900' : 'text-rose-900'
                      }`}>
                        <User className={`w-3.5 h-3.5 ${isAllotted ? 'text-slate-700' : 'text-rose-600'}`} />
                        Allocated Society Member
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full font-mono ${
                        isAllotted
                          ? 'bg-slate-900 text-white'
                          : 'bg-rose-200 text-rose-900'
                      }`}>
                        {isAllotted ? 'Allotted' : 'Booked'}
                      </span>
                    </div>

                    {bookedCustomer ? (
                      <div className="bg-white/90 border border-slate-200/80 rounded-lg p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">{bookedCustomer.fullName}</span>
                          <span className={`text-xs font-mono font-bold bg-white px-2 py-0.5 rounded border shrink-0 ${
                            isAllotted ? 'text-slate-800 border-slate-300' : 'text-rose-700 border-rose-200'
                          }`}>
                            {bookedCustomer.membershipNo}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                          {bookedCustomer.phone && <span>📞 {bookedCustomer.phone}</span>}
                          {bookedCustomer.email && <span>✉️ {bookedCustomer.email}</span>}
                          {bookedCustomer.cnic && (
                            <span>🪪 CNIC: <strong className="text-slate-800 font-mono">{bookedCustomer.cnic}</strong></span>
                          )}
                          {(bookedCustomer.city || bookedCustomer.mailingAddress) && (
                            <span>📍 City: <strong className="text-slate-800">{bookedCustomer.city || bookedCustomer.mailingAddress}</strong></span>
                          )}
                        </div>
                        {booking && (
                          <div className={`text-[11px] text-slate-500 font-mono pt-1 border-t ${
                            isAllotted ? 'border-slate-200' : 'border-rose-200/60'
                          } flex items-center justify-between`}>
                            <span>Booked on: {new Date(booking.bookingDate).toLocaleDateString()}</span>
                            {Boolean(booking.installmentPlan || (booking as any).payments?.length > 0 || booking.paymentType === 'one_time' || bookedCustomer.registrationStatus === 'complete') && (
                              <span className="capitalize font-semibold">
                                Plan: {booking.paymentType === 'one_time' ? 'Full Payment' : 'Installment'}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 italic">
                        {actionError ? 'Unable to load member details.' : 'Member details linked to active booking record.'}
                      </div>
                    )}
                  </div>
                );
              })()}

            </div>

            {/* Modal Fixed / Pinned Action Footer */}
            {(() => {
              if (selectedPlot.isAdjustment) {
                return (
                  <div className="p-3 sm:px-5 sm:py-3.5 border-t border-slate-200 bg-slate-50 shrink-0 flex flex-col gap-2 shadow-xs">
                    <div className="flex flex-col sm:flex-row items-center gap-2">
                      <div className="flex-1 py-2 px-3 bg-blue-50 border border-blue-200 rounded-xl text-center text-xs font-bold text-blue-900 flex items-center justify-center gap-1.5 w-full">
                        <Lock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Operations Locked Under Town Planning Freeze</span>
                      </div>
                      {session?.role === 'super_admin' && selectedPlot.status !== 'allotted' && (
                        <button
                          type="button"
                          onClick={handleReleaseAdjustment}
                          disabled={actionLoading || releasingFreeze}
                          className="w-full sm:w-auto min-w-[130px] justify-center py-2 px-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl transition-all cursor-pointer text-center shadow-xs flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                        >
                          {releasingFreeze ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Releasing…</span>
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Release Freeze</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              if (selectedPlot.status === 'disputed' || selectedPlot.displayStatus === 'disputed' || selectedPlot.isDisputed) {
                return (
                  <div className="p-3 sm:px-5 sm:py-3.5 border-t border-slate-200 bg-slate-50 shrink-0 flex flex-col gap-2 shadow-xs">
                    <div className="flex flex-col sm:flex-row items-center gap-2">
                      <div className="flex-1 py-2 px-3 bg-rose-50 border border-rose-200 rounded-xl text-center text-xs font-bold text-rose-900 flex items-center justify-center gap-1.5 w-full">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        <span>Operations Frozen Under Legal Dispute</span>
                      </div>
                      {session?.role === 'super_admin' && (
                        <button
                          type="button"
                          onClick={handleOpenResolveDispute}
                          disabled={actionLoading || disputeSubmitting}
                          className="w-full sm:w-auto min-w-[140px] justify-center py-2 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all cursor-pointer text-center shadow-xs flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Resolve Dispute</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              const isPlotReserved = selectedPlot.status === 'reserved' ||
                selectedPlot.displayStatus === 'reserved' ||
                selectedPlot.lockReason === 'reserve' ||
                Boolean(selectedPlot.reservingByName || (selectedPlot.reservingUsers && selectedPlot.reservingUsers.length > 0)) ||
                Boolean(selectedPlot.lockedBy && selectedPlot.lockReason === 'reserve') ||
                Boolean(selectedPlot.reservations?.some((r) => r.status === 'active')) ||
                plotReservations.some((r) => r.status === 'active' && (!r.validUntil || new Date(r.validUntil).getTime() > Date.now())) ||
                (Number(selectedPlot.activeReservationCount || 0) > 0);

              // If a plot is being reserved, reserved, booked, allotted, or amenity, or user does not have write access: do not show the bottom booking buttons.
              if (isPlotReserved || selectedPlot.status !== 'available' || selectedPlot.category === 'amenity' || !canWrite) {
                return null;
              }

              const isPendingBooking =
                selectedPlot.lockReason === 'booking_request_pending' ||
                (selectedPlot.status as string) === 'pending' ||
                (selectedPlot as any).displayStatus === 'pending' ||
                Boolean((selectedPlot as any).hasPendingBookingRequest);

              return (
                <div className="p-3 sm:px-5 sm:py-3.5 border-t border-slate-200 bg-slate-50 shrink-0 flex flex-col gap-2 shadow-xs">
                  <div className="grid grid-cols-2 gap-2">
                    {isPendingBooking ? (
                      <div className="col-span-2 p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs flex items-center gap-2.5">
                        <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                        <div>
                          <div className="font-bold">Booking Request Pending</div>
                          <div className="text-[11px] text-amber-800">
                            A booking request is currently pending administrative approval for this plot. Further booking and reservation actions are locked.
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Reserve Button: Available plots only */}
                        <button
                          type="button"
                          onClick={openReserve}
                          disabled={actionLoading || Boolean(selectedPlot.lockedBy && selectedPlot.lockedBy !== session?.adminId)}
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-3 bg-amber-50 hover:bg-amber-100/90 active:bg-amber-200/80 border border-amber-300 hover:border-amber-400 text-amber-950 font-semibold text-xs sm:text-sm rounded-xl transition-all cursor-pointer text-center shadow-xs disabled:opacity-50"
                        >
                          <BookmarkCheck className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Reserve Plot (Token)</span>
                        </button>

                        {/* Quick Booking Button: Available plots only */}
                        <button
                          type="button"
                          onClick={() => openBook(undefined, true)}
                          disabled={actionLoading || Boolean(selectedPlot.lockedBy && selectedPlot.lockedBy !== session?.adminId)}
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-semibold text-xs sm:text-sm rounded-xl shadow-xs hover:shadow-md transition-all cursor-pointer text-center disabled:opacity-50"
                        >
                          <Lock className="w-4 h-4 text-emerald-200 shrink-0" />
                          <span>Quick Booking</span>
                        </button>

                        {/* Full Registration Button: Super Admin only - Available plots only */}
                        {session?.role === 'super_admin' && (
                          <button
                            type="button"
                            onClick={() => openBook(undefined, false)}
                            disabled={actionLoading || Boolean(selectedPlot.lockedBy && selectedPlot.lockedBy !== session?.adminId)}
                            className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 bg-slate-200/80 hover:bg-slate-200 active:bg-slate-300 text-slate-800 font-semibold text-xs sm:text-sm rounded-xl border border-slate-300 hover:border-slate-400 shadow-2xs transition-all cursor-pointer text-center disabled:opacity-50 ${
                              selectedPlot.category !== 'residential' && selectedPlot.category !== 'commercial' ? 'col-span-2' : ''
                            }`}
                          >
                            <User className="w-4 h-4 text-slate-600 shrink-0" />
                            <span>Full Registration</span>
                          </button>
                        )}
                      </>
                    )}

                    {/* Super Admin Master Plan Adjustment Button: Available plots only */}
                    {session?.role === 'super_admin' && (selectedPlot.category === 'residential' || selectedPlot.category === 'commercial') && (
                      <button
                        type="button"
                        onClick={() => handleOpenAdjustPlot(selectedPlot)}
                        disabled={actionLoading}
                        className="inline-flex items-center justify-center gap-2 py-2.5 px-3 bg-white hover:bg-blue-50/80 active:bg-blue-100 border border-slate-300 hover:border-blue-300 text-slate-700 hover:text-blue-900 font-semibold text-xs sm:text-sm rounded-xl transition-all cursor-pointer text-center shadow-2xs"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Adjust Plot</span>
                      </button>
                    )}


                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Reserve Plot Modal */}
      {isReserveModalOpen && selectedPlot && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 cursor-pointer" onClick={(e) => { if (e.target === e.currentTarget) closeReserveModal(); }}>
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden max-h-[100dvh] flex flex-col">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between shrink-0">
              <h3 className="font-serif font-bold text-base text-slate-900 flex items-center gap-2">
                <BookmarkCheck className="w-4 h-4 text-amber-600" />
                <span>Reserve Plot {selectedPlot.plotNumber}</span>
              </h3>
              <button
                onClick={closeReserveModal}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReserveSubmit} className="p-6 space-y-3.5 text-xs overflow-y-auto">
              <div>
                <label className="block text-slate-700 mb-1 font-semibold">
                  Customer Full Name <span className="text-rose-500">*</span>
                </label>
                <LiveMemberPicker
                  value={reserveForm.customerName}
                  onChange={(val) => setReserveForm((prev) => ({ ...prev, customerName: val }))}
                  selectedMember={reserveSelectedMember}
                  onSelectMember={(member) => {
                    setReserveSelectedMember(member);
                    if (member) {
                      setReserveForm((prev) => ({
                        ...prev,
                        customerName: member.fullName,
                        customerPhone: member.phone || prev.customerPhone,
                        customerEmail: member.email || prev.customerEmail,
                        customerId: member.id,
                      }));
                    } else {
                      setReserveForm((prev) => ({ ...prev, customerId: '' }));
                    }
                  }}
                  placeholder="e.g. Khurram Shehzad (type name, CNIC, phone or membership #)"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold">Phone Number <span className="text-rose-500">*</span></label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={reserveForm.customerPhone}
                    onChange={(e) => setReserveForm({ ...reserveForm, customerPhone: formatPhone(e.target.value) })}
                    placeholder="0300-1234567"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white text-xs font-mono"
                  />
                  <span className="text-[10px] text-slate-400 block mt-0.5">Cannot exceed 11 digits</span>
                </div>
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold">City</label>
                  <input
                    type="text"
                    value={reserveForm.customerCity}
                    onChange={(e) => setReserveForm({ ...reserveForm, customerCity: e.target.value })}
                    placeholder="e.g. Abbottabad, Islamabad"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 mb-1 font-semibold">Email Address</label>
                <input
                  type="email"
                  value={reserveForm.customerEmail}
                  onChange={(e) => setReserveForm({ ...reserveForm, customerEmail: e.target.value })}
                  placeholder="customer@example.com (optional)"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white"
                />
              </div>

              {/* Admin-Adjustable Token Fee (Min Rs 5,000) & Fixed 72-Hour Duration */}
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-amber-800 font-bold">
                      Token Fee (PKR) • Min Rs 5,000
                    </label>
                    <span className="text-[10px] text-amber-800 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                      Min Rs 5,000
                    </span>
                  </div>
                  <input
                    type="number"
                    min={5000}
                    step="500"
                    required
                    value={reserveForm.tokenFee}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => setReserveForm({ ...reserveForm, tokenFee: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-amber-50/80 border border-amber-300 rounded-xl text-amber-950 font-mono font-bold focus:bg-white"
                  />
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-slate-800">Fixed Hold Duration</div>
                    <div className="text-[10px] text-slate-500">72 hours (3 calendar days) standard reservation window</div>
                  </div>
                  <span className="text-xs font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-1 rounded-lg">
                    72 Hours
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-slate-700 mb-1 font-semibold">Reservation Notes / Counter Priority</label>
                <textarea
                  rows={2}
                  value={reserveForm.note}
                  onChange={(e) => setReserveForm({ ...reserveForm, note: e.target.value })}
                  placeholder="Record counter slip reference, priority justification, or dispute context..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 resize-none focus:bg-white"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeReserveModal}
                  className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading || Boolean(selectedPlot.lockedBy && selectedPlot.lockedBy !== (session?.adminId || session?.username))}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer min-w-[145px] flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {actionLoading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                      <span>Reserving…</span>
                    </>
                  ) : (
                    <span>Confirm Reservation</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}



      {/* Town Planning / Boundary Re-survey Freeze Modal (Super Admin Only) */}
      {isAdjustmentModalOpen && selectedPlot && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 cursor-pointer" onClick={(e) => { if (e.target === e.currentTarget) closeAdjustmentModal(); }}>
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden max-h-[100dvh] flex flex-col">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between shrink-0">
              <h3 className="font-serif font-bold text-base text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-blue-600" />
                <span>Town Planning Adjustment Freeze</span>
              </h3>
              <button
                onClick={closeAdjustmentModal}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">

            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              Flagging Plot <strong className="text-slate-900 font-mono">{selectedPlot.plotNumber}</strong> will immediately lock this plot under a Town Planning / Boundary Re-survey Freeze. All reservations, bookings, and customer allocations will be frozen until released by Administration.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleApplyAdjustment();
              }}
              className="space-y-3.5 text-xs"
            >
              <div>
                <label className="block text-slate-700 mb-1 font-semibold">
                  Freeze / Adjustment Reason <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={adjustmentReasonInput}
                  onChange={(e) => setAdjustmentReasonInput(e.target.value)}
                  placeholder="e.g. Boundary realignment following road expansion or survey audit..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
                />
              </div>

              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900">
                ℹ️ <strong>Authority:</strong> Only authorized administrators can toggle this freeze. Other officers will see this plot marked in vibrant blue and will be prohibited from creating tokens or bookings.
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeAdjustmentModal}
                  className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading || !adjustmentReasonInput.trim() || Boolean(selectedPlot.lockedBy && selectedPlot.lockedBy !== (session?.adminId || session?.username))}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50 min-w-[140px] flex items-center justify-center gap-1.5"
                >
                  {actionLoading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                      <span>Freezing…</span>
                    </>
                  ) : (
                    <span>Confirm Freeze</span>
                  )}
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Super Admin Genuine Legal Dispute Modal (Part B) */}
      {isApplyDisputeModalOpen && selectedPlot && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 cursor-pointer" onClick={(e) => { if (e.target === e.currentTarget && !disputeSubmitting) setIsApplyDisputeModalOpen(false); }}>
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden max-h-[100dvh] flex flex-col cursor-default" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 bg-rose-50 border-b border-rose-200/80 flex items-center justify-between shrink-0">
              <h3 className="font-serif font-bold text-base text-rose-950 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span>Mark Plot {selectedPlot.plotNumber} as Disputed</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsApplyDisputeModalOpen(false)}
                disabled={disputeSubmitting}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Applying a genuine legal dispute to Plot <strong className="text-slate-900 font-mono">{selectedPlot.plotNumber}</strong> will immediately freeze all operations (tokens, bookings, transfers) and render it with a red-and-white striped dispute pattern on the map. Its current lifecycle status (<strong className="font-mono text-slate-900">{selectedPlot.status}</strong>) will be preserved in audit history so it can be safely restored when the dispute is resolved.
              </p>

              {actionError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleConfirmApplyDispute();
                }}
                className="space-y-3.5 text-xs"
              >
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold">
                    Legal Dispute Reason <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={disputeReasonInput}
                    onChange={(e) => setDisputeReasonInput(e.target.value)}
                    placeholder="e.g. Court stay order pending, official title dispute, boundary contest..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:border-rose-600 focus:ring-2 focus:ring-rose-600/10"
                  />
                </div>

                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900">
                  ℹ️ <strong>Authority:</strong> Only authorized administrators can apply or resolve legal disputes. Customer accounts, installment schedules, and payment ledgers remain completely intact.
                </div>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsApplyDisputeModalOpen(false)}
                    disabled={disputeSubmitting}
                    className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={disputeSubmitting || !disputeReasonInput.trim()}
                    className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50 min-w-[140px] flex items-center justify-center gap-1.5"
                  >
                    {disputeSubmitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Applying…</span>
                      </>
                    ) : (
                      <span>Confirm Dispute</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Super Admin Resolve Legal Dispute Modal (Part B) */}
      {isResolveDisputeModalOpen && selectedPlot && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 cursor-pointer" onClick={(e) => { if (e.target === e.currentTarget && !disputeSubmitting) setIsResolveDisputeModalOpen(false); }}>
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden max-h-[100dvh] flex flex-col cursor-default" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 bg-emerald-50 border-b border-emerald-200/80 flex items-center justify-between shrink-0">
              <h3 className="font-serif font-bold text-base text-emerald-950 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Resolve Dispute on Plot {selectedPlot.plotNumber}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsResolveDisputeModalOpen(false)}
                disabled={disputeSubmitting}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Resolving the legal dispute on Plot <strong className="text-slate-900 font-mono">{selectedPlot.plotNumber}</strong> will restore the plot to its previous lifecycle status recorded prior to the dispute.
              </p>

              {actionError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleConfirmResolveDispute();
                }}
                className="space-y-3.5 text-xs"
              >
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold">
                    Resolution Note <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={resolveDisputeNoteInput}
                    onChange={(e) => setResolveDisputeNoteInput(e.target.value)}
                    placeholder="e.g. Legal counsel confirmed court stay vacated, title cleared, boundary verified..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10"
                  />
                </div>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsResolveDisputeModalOpen(false)}
                    disabled={disputeSubmitting}
                    className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={disputeSubmitting || !resolveDisputeNoteInput.trim()}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50 min-w-[140px] flex items-center justify-center gap-1.5"
                  >
                    {disputeSubmitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Resolving…</span>
                      </>
                    ) : (
                      <span>Confirm Resolution</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Unified Admin Quick Booking Modal */}
      {isMinimalBookModalOpen && selectedPlot && session && (
        <QuickBookingModal
          isOpen={isMinimalBookModalOpen}
          onClose={closeMinimalBookModal}
          plot={{
            id: selectedPlot.id,
            plotNumber: selectedPlot.plotNumber,
            size: selectedPlot.size,
            price: Number(selectedPlot.price) || 0,
            blockId,
            sectorName: block?.name,
          }}
          session={session}
          lockToken={minimalForm.lockToken}
          reservationId={minimalForm.reservationId}
          reservedPrice={minimalForm.reservedPrice}
          initialData={{
            customerName: minimalForm.customerName,
            customerPhone: minimalForm.customerPhone,
            customerEmail: minimalForm.customerEmail,
            customerId: minimalForm.customerId,
          }}
          onSuccess={(result) => {
            setIsMinimalBookModalOpen(false);
            if (result.type === 'booking') {
              setPlots((prev) =>
                prev.map((p) =>
                  p.id === selectedPlot.id
                    ? {
                        ...p,
                        status: 'booked',
                        displayStatus: 'booked',
                        lockedBy: undefined,
                        lockedByName: undefined,
                        lockedAt: undefined,
                        lockReason: null,
                      }
                    : p
                )
              );
              if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
                try {
                  const bc = new BroadcastChannel('prime-view-sync');
                  bc.postMessage({
                    type: 'PLOT_BOOKED',
                    plotId: selectedPlot.id,
                    status: 'booked',
                  });
                  bc.close();
                } catch {}
              }
            } else {
              setSubmissionSuccessBanner({
                plotNumber: selectedPlot.plotNumber,
                customerName: result.customerName,
                requestId: result.requestId,
                price: result.price,
              });
              setPlots((prev) =>
                prev.map((p) =>
                  p.id === selectedPlot.id
                    ? {
                        ...p,
                        status: 'pending' as any,
                        displayStatus: 'pending' as any,
                        lockedBy: session.adminId || session.username,
                        lockedByName: session.fullName,
                        lockedAt: Date.now(),
                        lockReason: 'booking_request_pending',
                      }
                    : p
                )
              );
              if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
                try {
                  const bc = new BroadcastChannel('prime-view-sync');
                  bc.postMessage({
                    type: 'PLOT_LOCKED',
                    plotId: selectedPlot.id,
                    lockedBy: session.adminId || session.username,
                    lockedByName: session.fullName,
                    lockedAt: Date.now(),
                    lockReason: 'booking_request_pending',
                    status: 'pending',
                  });
                  bc.close();
                } catch {}
              }
            }
            activeSelectedPlotIdRef.current = null;
            setSelectedPlot(null);
            clearCachePrefix(`/master-plan/${blockId}`);
          }}
        />
      )}
    </div>
  );
}

export default function BlockPlotsPage() {
  return (
    <Suspense fallback={null}>
      <BlockPlotsContent />
    </Suspense>
  );
}

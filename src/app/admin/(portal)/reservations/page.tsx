'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookmarkCheck,
  AlertTriangle,
  Search,
  CheckCircle2,
  History,
  Edit3,
  ArrowRight,
  X,
  Building2,
  RotateCcw,
  MapPin,
  Lock,
  Clock,
  Loader2,
  Send,
} from 'lucide-react';
import { QuickBookingModal } from '@/components/admin/booking/QuickBookingModal';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import { getReservations, updateReservationNote, confirmReservation, releaseReservation, ReservationWithConflict } from '@/lib/dal/reservations';
import { bookPlot } from '@/lib/dal/adminPlots';
import { AdminSession, Reservation } from '@/lib/mock/types';
import { formatRemainingHoldTime } from '@/lib/utils/reservationHold';

import { getBlockDisplayName } from '@/lib/map/regionData';
import { AdminTableSkeleton } from '@/components/ui/skeleton';
import { getCache, setCache, reconcileItems, clearCachePrefix } from '@/lib/dal/apiCache';
import { AdminTableShell } from '@/components/admin/table/AdminTableShell';
import { runLane1, runLane2, enqueueLane2 } from '@/lib/requestLanes';
import { syncQueryToUrl, readUrlParam } from '@/lib/hooks/useInstantTableFilter';

const PAGE_SIZE = 10;

const SECTOR_THEMES: Record<string, { badge: string; border: string; accent: string }> = {
  abbott: { badge: 'bg-emerald-100 text-emerald-900 border-emerald-300', border: 'border-emerald-200', accent: 'text-emerald-800' },
  royal: { badge: 'bg-amber-100 text-amber-900 border-amber-300', border: 'border-amber-200', accent: 'text-amber-800' },
  overseas: { badge: 'bg-sky-100 text-sky-900 border-sky-300', border: 'border-sky-200', accent: 'text-sky-800' },
  elite: { badge: 'bg-purple-100 text-purple-900 border-purple-300', border: 'border-purple-200', accent: 'text-purple-800' },
  commercial: { badge: 'bg-indigo-100 text-indigo-900 border-indigo-300', border: 'border-indigo-200', accent: 'text-indigo-800' },
  'npf-phase-1': { badge: 'bg-teal-100 text-teal-900 border-teal-300', border: 'border-teal-200', accent: 'text-teal-800' },
  'npf-phase-2': { badge: 'bg-cyan-100 text-cyan-900 border-cyan-300', border: 'border-cyan-200', accent: 'text-cyan-800' },
};

export default function ReservationsPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState<boolean>(false);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [reservations, setReservations] = useState<ReservationWithConflict[]>([]);
  const [activeTab, setActiveTab] = useState<'active' | 'expired' | 'history'>(() => readUrlParam('tab', 'active') as any);
  const [search, setSearch] = useState<string>(() => readUrlParam('search', ''));
  const [searchInput, setSearchInput] = useState<string>(() => readUrlParam('search', ''));
  const [blockFilter, setBlockFilter] = useState<string>(() => readUrlParam('block', 'all'));
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(() => readUrlParam('page', 1));
  const [totalRecords, setTotalRecords] = useState<number>(0);

  // Edit Note Modal State
  const [editingRes, setEditingRes] = useState<Reservation | null>(null);
  const [noteText, setNoteText] = useState<string>('');
  const [savingNote, setSavingNote] = useState<boolean>(false);
  const [actingResId, setActingResId] = useState<string | null>(null);
  const [requestBookingModalRes, setRequestBookingModalRes] = useState<ReservationWithConflict | null>(null);

  const reqIdRef = React.useRef(0);
  const filterAbortRef = React.useRef<AbortController | null>(null);
  const debounceTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  const pageRef = React.useRef(page);
  const searchRef = React.useRef(search);
  const blockRef = React.useRef(blockFilter);
  const tabRef = React.useRef(activeTab);
  const requestBookingModalResRef = React.useRef(requestBookingModalRes);
  const editingResRef = React.useRef(editingRes);

  useEffect(() => { pageRef.current = page; }, [page]);
  useEffect(() => { searchRef.current = search; }, [search]);
  useEffect(() => { blockRef.current = blockFilter; }, [blockFilter]);
  useEffect(() => { tabRef.current = activeTab; }, [activeTab]);
  useEffect(() => { requestBookingModalResRef.current = requestBookingModalRes; }, [requestBookingModalRes]);
  useEffect(() => { editingResRef.current = editingRes; }, [editingRes]);

  const isFirstSearchEffectRef = React.useRef(true);

  const loadData = useCallback(async (
    s: AdminSession,
    p = pageRef.current,
    srch = searchRef.current,
    block = blockRef.current,
    tab = tabRef.current,
    isBackground = false,
    signalParam?: AbortSignal
  ) => {
    const adminId = s.adminId || s.username || 'admin';
    const cacheKey = `/reservations:${adminId}:page=${p}:size=${PAGE_SIZE}:search=${srch || ''}:block=${block}:status=${tab}`;

    const currentReq = ++reqIdRef.current;

    const cached = getCache<{ reservations: ReservationWithConflict[], total: number }>(cacheKey, true);
    if (cached && cached.reservations && cached.reservations.length > 0) {
      setReservations(cached.reservations);
      setTotalRecords(cached.total);
      setLoading(false);
    } else if (!isBackground) {
      setLoading(true);
    }

    const fetcher = async (signal?: AbortSignal) => {
      return await getReservations(s, {
        search: srch,
        blockId: block === 'all' ? undefined : block,
        status: tab,
        page: p,
        pageSize: PAGE_SIZE,
      }, signalParam || signal);
    };

    try {
      let res: any;
      if (isBackground) {
        res = await runLane2({
          screen: 'reservations',
          key: cacheKey,
          isRefresh: true,
          fn: fetcher,
        });
      } else {
        res = await runLane1({
          screen: 'reservations',
          key: cacheKey,
          fn: fetcher,
        });
      }

      if (!res || currentReq !== reqIdRef.current || tab !== tabRef.current) return;
      if (res.error === 'REQUEST_ABORTED' || signalParam?.aborted) return;

      if (res.ok) {
        if (!res.reservations || res.reservations.length === 0) {
          setReservations([]);
        } else {
          setReservations((prev) => reconcileItems(prev, res.reservations, (r) => r.id));
        }
        setTotalRecords(res.total);
        setCache(cacheKey, { reservations: res.reservations || [], total: res.total || 0 });

        // Prefetch next page into cache if next page exists using Lane 2
        const totalPages = Math.ceil((res.total || 0) / PAGE_SIZE);
        if (p < totalPages) {
          const nextP = p + 1;
          const nextKey = `/reservations:${adminId}:page=${nextP}:size=${PAGE_SIZE}:search=${srch || ''}:block=${block}:status=${tab}`;
          if (!getCache(nextKey, false)) {
            enqueueLane2(
              async (signal) => {
                const nextRes = await getReservations(s, {
                  search: srch,
                  blockId: block === 'all' ? undefined : block,
                  status: tab,
                  page: nextP,
                  pageSize: PAGE_SIZE,
                }, signal);
                if (nextRes.ok) {
                  setCache(nextKey, { reservations: nextRes.reservations || [], total: nextRes.total || 0 });
                }
                return nextRes;
              },
              nextKey,
              'reservations'
            );
          }
        }
      }
    } catch (err: any) {
      if (err?.message === 'REQUEST_SUPERSEDED') return;
      if (currentReq !== reqIdRef.current) return;
      console.error('request failed');
    } finally {
      if (currentReq === reqIdRef.current && !isBackground) {
        setHasLoadedOnce(true);
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (isFirstSearchEffectRef.current) {
      isFirstSearchEffectRef.current = false;
      return;
    }
    const trimmed = searchInput.trim();
    const isSingleNonDigit = trimmed.length === 1 && !/^\d$/.test(trimmed);
    if (isSingleNonDigit) return; // 2-character minimum unless single digit
    const t = setTimeout(() => {
      if (trimmed === searchRef.current) return;
      setSearch(trimmed);
      setPage(1);
      if (session) {
        if (filterAbortRef.current) filterAbortRef.current.abort();
        filterAbortRef.current = new AbortController();
        loadData(session, 1, trimmed, blockRef.current, tabRef.current, false, filterAbortRef.current.signal);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput, session, loadData]);

  useEffect(() => {
    syncQueryToUrl({
      search,
      block: blockFilter,
      tab: activeTab,
      page,
    });
  }, [search, blockFilter, activeTab, page]);

  const handleTabChange = (newTab: 'active' | 'expired' | 'history') => {
    if (newTab === activeTab) return;
    setActiveTab(newTab);
    tabRef.current = newTab;
    setPage(1);
    const s = session || getActiveAdminSession();
    if (s) {
      const adminId = s.adminId || s.username || 'admin';
      const cacheKey = `/reservations:${adminId}:page=1:size=${PAGE_SIZE}:search=${search || ''}:block=${blockFilter}:status=${newTab}`;
      const cached = getCache<{ reservations: ReservationWithConflict[], total: number }>(cacheKey, true);
      if (cached && cached.reservations && cached.reservations.length > 0) {
        setReservations(cached.reservations);
        setTotalRecords(cached.total);
        setLoading(false);
      } else {
        setLoading(true);
      }
      loadData(s, 1, search, blockFilter, newTab, false);
    }
  };

  const handleBlockFilterChange = (newBlock: string) => {
    if (newBlock === blockFilter) return;
    setBlockFilter(newBlock);
    blockRef.current = newBlock;
    setPage(1);
    const s = session || getActiveAdminSession();
    if (s) {
      const adminId = s.adminId || s.username || 'admin';
      const cacheKey = `/reservations:${adminId}:page=1:size=${PAGE_SIZE}:search=${search || ''}:block=${newBlock}:status=${activeTab}`;
      const cached = getCache<{ reservations: ReservationWithConflict[], total: number }>(cacheKey, true);
      if (cached && cached.reservations && cached.reservations.length > 0) {
        setReservations(cached.reservations);
        setTotalRecords(cached.total);
        setLoading(false);
      } else {
        setLoading(true);
      }
      loadData(s, 1, search, newBlock, activeTab, false);
    }
  };

  useEffect(() => {
    setMounted(true);
    const s = getActiveAdminSession();
    if (s) {
      setSession(s);
      const canAccessBox1 = s.role === 'super_admin' || Boolean(s.permissions?.can_reserve || (s.permissions?.can_book && s.permissions?.can_view_master_plan));
      if (canAccessBox1) {
        loadData(s, pageRef.current, searchRef.current, blockRef.current, tabRef.current, false);
      } else {
        setLoading(false);
      }
    }
  }, [loadData]);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    if (session) {
      loadData(session, newPage, search, blockFilter, activeTab, false);
    }
  };

  // Cross-tab real-time sync via BroadcastChannel and window focus
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel('prime-view-sync');
        channel.onmessage = (event) => {
          const type = event?.data?.type;
          if (
            type === 'PLOT_RESERVED' ||
            type === 'PLOT_BOOKED' ||
            type === 'RESERVATION_CANCELLED' ||
            type === 'RESERVATION_UPDATED' ||
            type === 'SYNC'
          ) {
            clearCachePrefix('/reservations');
            const s = session || getActiveAdminSession();
            if (s) {
              loadData(s, pageRef.current, searchRef.current, blockRef.current, tabRef.current, true);
            }
          }
        };
      } catch {
        // BroadcastChannel unavailable
      }
    }

    const handleFocus = () => {
      // Do not refresh or trigger parent state updates if user is actively interacting with an open modal
      if (requestBookingModalResRef.current || editingResRef.current) {
        return;
      }
      const s = session || getActiveAdminSession();
      if (s) {
        loadData(s, pageRef.current, searchRef.current, blockRef.current, tabRef.current, true);
      }
    };

    window.addEventListener('focus', handleFocus);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleFocus();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (channel) channel.close();
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [session, loadData]);

  // Auto-refresh via 60s polling using Lane 2
  useEffect(() => {
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const s = getActiveAdminSession();
      if (s && searchRef.current === '' && blockRef.current === 'all' && tabRef.current === 'active') {
        loadData(s, pageRef.current, searchRef.current, blockRef.current, tabRef.current, true);
      }
    }, 60000);

    return () => clearInterval(intervalId);
  }, [loadData]);

  const handleConfirmBooking = (r: Reservation) => {
    if (r.status === 'expired' || new Date(r.validUntil) <= new Date()) {
      alert('This reservation has expired and cannot be moved to booked.');
      return;
    }
    const params = new URLSearchParams();
    params.set('plotId', r.plotId);
    params.set('reservationId', r.id);
    params.set('customerName', r.customerName);
    params.set('customerPhone', r.customerPhone);
    if (r.customerEmail) {
      params.set('customerEmail', r.customerEmail);
    }
    params.set('returnBlock', r.blockId);
    router.push(`/admin/customers?${params.toString()}`);
  };

  const handleOpenRequestBooking = (r: ReservationWithConflict) => {
    if (r.status === 'expired' || new Date(r.validUntil) <= new Date()) {
      alert('This reservation has expired and cannot be moved to booking.');
      return;
    }
    const targetBlockId = typeof r.blockId === 'string' && r.blockId.trim() ? r.blockId : 'abbott';
    const params = new URLSearchParams();
    params.set('focusPlot', r.plotId);
    params.set('requestBooking', 'true');
    params.set('reservationId', r.id);
    if (r.customerName) params.set('customerName', r.customerName);
    if (r.customerPhone) params.set('customerPhone', r.customerPhone);
    if (r.customerEmail) params.set('customerEmail', r.customerEmail);
    if (r.customerId) params.set('customerId', r.customerId);
    const recordedPrice = r.plot?.price || (r as any).plotPrice || (r as any).price || 0;
    if (recordedPrice > 0) params.set('reservedPrice', String(recordedPrice));
    router.push(`/admin/master-plan/${targetBlockId}?${params.toString()}`);
  };

  const handleReleaseReservation = async (r: Reservation) => {
    if (!session) return;
    const isOwner = r.reservedByAdminId === session.adminId;
    const isSuperAdmin = session.role === 'super_admin';

    const confirmMsg = !isOwner && isSuperAdmin
      ? `ADMIN OVERRIDE:\n\nAre you sure you want to release the reservation for ${r.customerName} on Plot ${r.plotNumber}?\n\nThis reservation was created by ${r.reservedByAdminName}. Your override will be recorded in the official audit ledger.`
      : `Are you sure you want to release the reservation for ${r.customerName} on Plot ${r.plotNumber}?\n\nThis will revoke the active token reservation and return the plot to Available inventory.`;

    if (!confirm(confirmMsg)) {
      return;
    }

    setActingResId(r.id);
    try {
      const res = await runLane1({
        screen: 'reservations',
        isSave: true,
        fn: async () => releaseReservation(session, r.id, isOwner ? 'Released by reserving admin' : 'Released by Super Admin override'),
      });
      if (res.ok) {
        setReservations((prev) => prev.map((item) => item.id === r.id ? { ...item, status: 'cancelled' } : item));
        clearCachePrefix('/reservations:');
        clearCachePrefix('/reservations');
        enqueueLane2(
          () => loadData(session, page, search, blockFilter, activeTab, true),
          'reservations-sync',
          'reservations'
        );
      } else {
        if (res.error === 'NOT_RESERVATION_OWNER') {
          alert(`Access Denied: Only the original reserving officer (${r.reservedByAdminName}) can release this reservation.`);
        } else {
          const errorMsg = res.error === 'RESERVATION_NOT_FOUND'
            ? 'Reservation record not found or already released.'
            : 'Failed to release reservation. Please try again.';
          alert(errorMsg);
        }
      }
    } finally {
      setActingResId(null);
    }
  };

  const handleOpenEditNote = (res: Reservation) => {
    setEditingRes(res);
    setNoteText(res.resolutionNote || '');
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !editingRes) return;
    setSavingNote(true);
    try {
      const res = await runLane1({
        screen: 'reservations',
        isSave: true,
        fn: async () => updateReservationNote(session, editingRes.id, noteText),
      });
      if (res.ok) {
        setEditingRes(null);
        await loadData(session, page, search, blockFilter, activeTab, false);
      }
    } catch {
      console.error('request failed');
    } finally {
      setSavingNote(false);
    }
  };

  if (!session) {
    return null;
  }

  // Permission Guard - Box 1: Reserve, Book, Sort Reservations, and Master Plan
  const canAccess = session.role === 'super_admin' || Boolean(session.permissions?.can_reserve || (session.permissions?.can_book && session.permissions?.can_view_master_plan));
  if (!canAccess) {
    return (
      <div className="max-w-2xl mx-auto mt-12 bg-white rounded-2xl border border-rose-200 p-8 shadow-sm text-center">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2 font-serif">Access Denied: Sort Reservations</h2>
        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Your administrative account does not have permission to view or manage token reservations. Contact administration to adjust your privileges.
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

  const activeReservations = reservations.filter((r) => r.status === 'active' && new Date(r.validUntil) > new Date());
  const expiredReservations = reservations.filter((r) => r.status === 'expired' || (r.status === 'active' && new Date(r.validUntil) <= new Date()));
  const historyReservations = reservations.filter((r) => r.status !== 'active' && r.status !== 'expired');
  const displayedReservations = activeTab === 'active'
    ? activeReservations
    : activeTab === 'expired'
      ? (reservations.length > 0 ? reservations : expiredReservations)
      : (reservations.length > 0 ? reservations : historyReservations);

  const duplicateConflicts = activeReservations.filter((r) => r.hasDuplicateConflict);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header Banner - Light Warm Amber-Gold Theme */}
      <div className="bg-gradient-to-r from-amber-50/90 via-orange-50/40 to-white border-2 border-amber-200/90 rounded-3xl p-6 sm:p-7 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 text-slate-900">
        <div>
          <div className="flex items-center gap-2 mb-1.5">

          </div>
          <h2 className="text-2xl sm:text-3xl font-bold font-serif tracking-tight text-slate-900">
            Token Allocation
          </h2>

        </div>

        {/* Tab Controls */}
        <div className="flex items-center gap-1.5 bg-slate-100/90 p-1.5 rounded-2xl border border-slate-200">
          <button
            id="tab-reservations-active"
            type="button"
            onClick={() => handleTabChange('active')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'active'
              ? 'bg-amber-500 text-amber-950 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <span>Active Reservations</span>
          </button>

          <button
            id="tab-reservations-expired"
            type="button"
            onClick={() => handleTabChange('expired')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'expired'
              ? 'bg-rose-700 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Expired Reservations</span>
          </button>

          <button
            id="tab-reservations-history"
            type="button"
            onClick={() => handleTabChange('history')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'history'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Resolved History</span>
          </button>
        </div>
      </div>

      {/* Duplicate Race Condition Warning Banner */}
      {duplicateConflicts.length > 0 && activeTab === 'active' && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-5 shadow-sm flex items-start gap-4 animate-in fade-in">
          <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h4 className="font-serif font-bold text-sm text-amber-950">
              Active Duplicate Reservation Race Condition ({duplicateConflicts.length} Conflicting Claims)
            </h4>
            <p className="text-xs text-amber-900/90 mt-1 leading-relaxed">
              Multiple administrators have submitted token deposits on the same plot (e.g. <strong className="text-amber-950 font-bold">Plot R-08</strong> in Royal Block has 2 active claims: Hamid Raza and Zubair Qureshi).
              Select a preferred reservation to commit the official booking; doing so will automatically supersede conflicting deposits into the resolved history ledger.
            </p>
          </div>
        </div>
      )}

      {/* Search and Filters */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shadow-sm">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const trimmed = searchInput.trim();
                setSearch(trimmed);
                setPage(1);
                if (session) {
                  if (filterAbortRef.current) filterAbortRef.current.abort();
                  filterAbortRef.current = new AbortController();
                  loadData(session, 1, trimmed, blockFilter, activeTab, false, filterAbortRef.current.signal);
                }
              }
            }}
            placeholder="Search by customer name, phone, plot number, or admin..."
            className="w-full pl-10 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-emerald-600"
          />
        </div>

        {/* Block Scope Filter */}
        <select
          value={blockFilter}
          onChange={(e) => handleBlockFilterChange(e.target.value)}
          className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:bg-white"
        >
          <option value="all">All Accessible Blocks</option>
          {mounted && session && (session.role === 'super_admin' ? (
            <>
              <option value="abbott">Abbott Block</option>
              <option value="royal">Royal Block</option>
              <option value="overseas">Overseas Block</option>
              <option value="elite">Elite Block</option>
              <option value="commercial">Commercial Block</option>
              <option value="npf-phase-1">NPF Phase 1</option>
              <option value="npf-phase-2">NPF Phase 2</option>
            </>
          ) : (
            session?.assignedBlocks?.map((b) => (
              <option key={b} value={b}>
                {getBlockDisplayName(b)}
              </option>
            ))
          ))}
        </select>
      </div>

      {/* Reservations Table / Cards - Crisp White List */}
      <AdminTableShell page={page} pageSize={PAGE_SIZE} total={totalRecords} onPageChange={handlePageChange} isTable={false}>
        {loading && !hasLoadedOnce && displayedReservations.length === 0 ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-5 animate-pulse flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-5 w-48 bg-slate-200 rounded" />
                  <div className="h-3 w-64 bg-slate-100 rounded" />
                </div>
                <div className="flex gap-2">
                  <div className="h-8 w-20 bg-slate-200 rounded-xl" />
                  <div className="h-8 w-20 bg-slate-200 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        ) : displayedReservations.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <Building2 className="w-10 h-10 mx-auto text-slate-300 mb-3" />
            <div className="font-serif text-base text-slate-800 font-bold">No Reservations Found</div>
            <p className="text-xs text-slate-500 mt-1">
              No reservation records match the current filter or search criteria.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {displayedReservations.map((r) => {
              const isConflict = r.hasDuplicateConflict;
              const sectorTheme = SECTOR_THEMES[r.blockId] || { badge: 'bg-slate-100 text-slate-800 border-slate-300', accent: 'text-slate-800' };

              return (
                <div
                  key={r.id}
                  className={`p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors w-full max-w-full overflow-hidden ${isConflict
                    ? 'bg-amber-50/50 hover:bg-amber-50/80 border-l-4 border-l-amber-500'
                    : 'hover:bg-slate-50/80'
                    }`}
                >
                  {/* Left Specs */}
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/master-plan/${r.blockId}?focusPlot=${r.plotId}`}
                        className="font-bold text-sm text-slate-900 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 border border-slate-200 px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1.5 group shadow-2xs"
                        title="View and focus plot on Master Plan map"
                      >
                        <span className="font-mono">{r.plotNumber}</span>
                        {r.plot ? (
                          <span className="text-xs text-slate-600 font-medium group-hover:text-emerald-700">
                            {' — '}{r.plot.size}, {r.plot.category.charAt(0).toUpperCase() + r.plot.category.slice(1)}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 font-normal">
                            {' — '}Details Pending
                          </span>
                        )}
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-600 transition-transform group-hover:translate-x-0.5 ml-0.5" />
                      </Link>
                      <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-md border ${sectorTheme.badge}`}>
                        {getBlockDisplayName(r.blockId)}
                      </span>
                      {isConflict && (
                        <span className="text-[10px] bg-rose-100 text-rose-800 border border-rose-300 px-2 py-0.5 rounded-full font-bold">
                          Race Claim ({r.conflictCount} Claims)
                        </span>
                      )}
                      <span
                        className={`text-[9px] uppercase font-mono font-bold px-2.5 py-0.5 rounded-full border ${r.status === 'active'
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : r.status === 'confirmed'
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                            : r.status === 'cancelled'
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : r.status === 'superseded'
                                ? 'bg-orange-100 text-orange-900 border-orange-300'
                                : r.status === 'expired'
                                  ? 'bg-slate-100 text-slate-700 border-slate-300'
                                  : 'bg-slate-100 text-slate-700 border-slate-300'
                          }`}
                      >
                        {r.status === 'cancelled' ? 'Released' : r.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-800">
                      <span className="font-bold text-slate-900 text-sm">{r.customerName}</span>
                      <span className="text-slate-600 font-medium">{r.customerPhone}</span>
                      <span className="text-slate-400 font-medium">{r.customerEmail}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 text-[11px] text-slate-500">
                      <span>
                        Token Deposit:{' '}
                        <strong className="text-emerald-800 font-mono font-bold">
                          PKR {r.tokenFee.toLocaleString()}
                        </strong>
                      </span>
                      <span>•</span>
                      <span>
                        Valid Until:{' '}
                        <strong className="text-slate-900 font-mono">
                          {new Date(r.validUntil).toLocaleDateString()}
                        </strong>
                      </span>
                      {r.status === 'active' && (() => {
                        const hold = formatRemainingHoldTime(r.validUntil);
                        return (
                          <>
                            <span>•</span>
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${hold.isExpired
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : hold.isUrgent
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              }`}>
                              <Clock className="w-3 h-3" />
                              <span>{hold.text}</span>
                            </span>
                          </>
                        );
                      })()}
                      <span>•</span>
                      <span>Reserved By: <strong className="text-slate-700">{r.reservedByAdminName}</strong></span>
                    </div>

                    {/* Note / Dispute Context */}
                    {r.resolutionNote && (
                      <div className="text-[11px] text-amber-900 bg-amber-50/80 border border-amber-200 p-2 rounded-xl block w-full max-w-full break-words whitespace-pre-wrap mt-1">
                        <strong className="text-amber-800">Dispute/Status Note:</strong>{' '}
                        {r.resolutionNote}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleOpenEditNote(r)}
                      className="p-2 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-900 rounded-xl border border-slate-200 transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                      title="Edit dispute / resolution note"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                      <span>Note</span>
                    </button>

                    {r.status === 'active' && new Date(r.validUntil) > new Date() && (
                      session?.role === 'super_admin' ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenRequestBooking(r)}
                            disabled={actingResId === r.id}
                            className="px-3 py-2 bg-[#C5A059] hover:bg-[#B58F47] active:bg-[#A37E36] text-[#0F2D1F] font-bold text-xs rounded-xl shadow-xs hover:shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#C5A059]/50 focus:ring-offset-1"
                            title="Open quick booking / booking request modal for this reserved plot"
                          >
                            <Send className="w-3.5 h-3.5 text-[#0F2D1F]" />
                            <span>Request Booking</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmBooking(r)}
                            disabled={actingResId === r.id}
                            className="px-3 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                            title="Move this reservation to full registration on Customers page"
                          >
                            {actingResId === r.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-purple-200" />
                            )}
                            <span>Full Registration</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenRequestBooking(r)}
                          disabled={actingResId === r.id}
                          className="px-3 py-2 bg-[#C5A059] hover:bg-[#B58F47] active:bg-[#A37E36] text-[#0F2D1F] font-bold text-xs rounded-xl shadow-xs hover:shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#C5A059]/50 focus:ring-offset-1"
                          title="Request booking approval from administrator for this reserved plot"
                        >
                          <Send className="w-3.5 h-3.5 text-[#0F2D1F]" />
                          <span>Request Booking</span>
                        </button>
                      )
                    )}

                    {(r.status === 'active' || r.status === 'expired') && (session.role === 'super_admin' || Boolean(session.permissions?.can_reserve)) && (
                      <button
                        onClick={() => handleReleaseReservation(r)}
                        disabled={actingResId === r.id}
                        className={`px-3 py-2 font-bold text-xs rounded-xl border transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs ${actingResId === r.id
                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                          : r.reservedByAdminId === session.adminId || session.role === 'super_admin'
                            ? 'bg-white hover:bg-rose-50 active:bg-rose-100 text-slate-700 hover:text-rose-700 border-slate-200 hover:border-rose-300'
                            : 'bg-slate-50 text-slate-400 border-slate-200'
                          }`}
                        title={
                          r.reservedByAdminId === session.adminId
                            ? 'Release your reservation back to society inventory'
                            : session.role === 'super_admin'
                              ? `Override: Release ${r.reservedByAdminName}'s reservation`
                              : `Only reserving admin (${r.reservedByAdminName}) can release`
                        }
                      >
                        {actingResId === r.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : r.reservedByAdminId !== session.adminId && session.role !== 'super_admin' ? (
                          <Lock className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5 text-slate-400 hover:text-rose-600" />
                        )}
                        <span>Release</span>
                      </button>
                    )}

                    {r.status === 'active' && (
                      <Link
                        href={`/admin/master-plan/${r.blockId}?focusPlot=${r.plotId}`}
                        className={`px-3.5 py-2 font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer ${isConflict
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        title="View and focus plot on Master Plan map"
                      >
                        <MapPin className="w-3.5 h-3.5 text-white" />
                        <span>{isConflict ? 'View Dispute on Map' : 'View on Map'}</span>
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AdminTableShell>

      {/* Edit Note Modal - Crisp Light Styling */}
      {editingRes && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between shrink-0">
              <h3 className="font-serif font-bold text-base text-slate-900 flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-emerald-700" />
                <span>Update Dispute / Resolution Note</span>
              </h3>
              <button
                onClick={() => setEditingRes(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNote} className="p-6 space-y-4 text-xs overflow-y-auto">
              <div>
                <span className="text-slate-500 font-medium">Target Plot:</span>{' '}
                <strong className="text-slate-900 font-bold">
                  {editingRes.plotNumber} ({getBlockDisplayName(editingRes.blockId)})
                </strong>
              </div>

              <div>
                <label className="block text-slate-700 mb-1 font-semibold">
                  Dispute Context & Resolution Justification
                </label>
                <textarea
                  rows={4}
                  required
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Detail priority justification, counter deposit verification, or executive clearance..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 resize-none focus:bg-white focus:border-emerald-600"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingRes(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingNote}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition-colors cursor-pointer"
                >
                  {savingNote ? 'Saving...' : 'Save Resolution Note'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {requestBookingModalRes && (session || getActiveAdminSession()) && (
        <QuickBookingModal
          isOpen={Boolean(requestBookingModalRes)}
          onClose={() => setRequestBookingModalRes(null)}
          plot={{
            id: requestBookingModalRes.plotId || (requestBookingModalRes as any).plot_id || requestBookingModalRes.plot?.id || '',
            plotNumber: requestBookingModalRes.plotNumber || requestBookingModalRes.plot?.plotNumber || '',
            size: requestBookingModalRes.plot?.size || (requestBookingModalRes as any).plotSize || '1 Kanal',
            price: Number(requestBookingModalRes.plot?.price) || (requestBookingModalRes as any).plotPrice || (requestBookingModalRes as any).price || 0,
            blockId: typeof requestBookingModalRes.blockId === 'string' ? requestBookingModalRes.blockId : undefined,
            sectorName: getBlockDisplayName(typeof requestBookingModalRes.blockId === 'string' ? requestBookingModalRes.blockId : ''),
          }}
          session={session || getActiveAdminSession()!}
          reservationId={requestBookingModalRes.id}
          reservedPrice={Number(requestBookingModalRes.plot?.price) || (requestBookingModalRes as any).plotPrice || (requestBookingModalRes as any).price || 0}
          initialData={{
            customerName: requestBookingModalRes.customerName,
            customerPhone: requestBookingModalRes.customerPhone,
            customerEmail: requestBookingModalRes.customerEmail,
          }}
          onSuccess={(result) => {
            alert(`Booking request for Plot ${requestBookingModalRes.plotNumber} submitted successfully! It has been routed to the administrator for review and approval.`);
            setRequestBookingModalRes(null);
            const curSession = session || getActiveAdminSession();
            if (curSession) {
              clearCachePrefix(`/reservations:${curSession.adminId || curSession.username || 'admin'}`);
              loadData(curSession, pageRef.current, searchRef.current, blockRef.current, tabRef.current, true);
            }
          }}
        />
      )}
    </div>
  );
}

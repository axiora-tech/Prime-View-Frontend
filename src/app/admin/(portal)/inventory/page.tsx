'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { siteConfig } from '@/data/site';
import { SOCIETY_CONTACT } from '@/lib/constants/societyContact';
import {
  Building2,
  Map,
  RefreshCw,
  CheckCircle2,
  Clock,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  History,
  Calendar,
  Search,
  X,
  Printer
} from 'lucide-react';
import {
  getLiveInventoryStats,
  getInventoryHistory,
  InventoryStats,
  InventoryTotals
} from '@/lib/dal/inventory';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import { getCache, setCache } from '@/lib/dal/apiCache';
import { runLane1, runLane2, enqueueLane2 } from '@/lib/requestLanes';
import { AdminSession } from '@/lib/mock/types';
import { AdminTableShell } from '@/components/admin/table/AdminTableShell';

function RollingCounter({
  value,
  loading,
  hasLoaded,
}: {
  value: number;
  loading: boolean;
  hasLoaded: boolean;
}) {
  const [displayValue, setDisplayValue] = useState<number>(value);
  const displayValueRef = React.useRef<number>(value);
  const isFirstLoadRef = React.useRef<boolean>(true);

  useEffect(() => {
    if (!hasLoaded) return;

    if (isFirstLoadRef.current) {
      isFirstLoadRef.current = false;
      displayValueRef.current = value;
      setDisplayValue(value);
      return;
    }

    const startValue = displayValueRef.current;
    const endValue = value;
    if (startValue === endValue) return;

    const duration = 600;
    const startTime = performance.now();
    let animationFrameId: number;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startValue + (endValue - startValue) * ease);
      displayValueRef.current = current;
      setDisplayValue(current);

      if (progress < 1) {
        animationFrameId = requestAnimationFrame(step);
      } else {
        displayValueRef.current = endValue;
        setDisplayValue(endValue);
      }
    };

    animationFrameId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [value, hasLoaded]);

  if (!hasLoaded && loading) {
    return <span className="inline-block h-8 w-24 bg-slate-200/60 animate-pulse rounded-lg align-middle" />;
  }

  return <span>{displayValue.toLocaleString()}</span>;
}

const PAGE_SIZE = 10;

export default function InventoryOverviewPage() {
  const router = useRouter();

  const [mounted, setMounted] = useState<boolean>(false);
  const [session, setSession] = useState<AdminSession | null>(null);

  // Live Inventory State
  const [livePage, setLivePage] = useState<number>(1);
  const [loadingLive, setLoadingLive] = useState<boolean>(true);
  const [hasLoadedLiveOnce, setHasLoadedLiveOnce] = useState<boolean>(false);
  const [liveStats, setLiveStats] = useState<InventoryStats[]>([]);
  const [liveTotals, setLiveTotals] = useState<InventoryTotals | null>(null);
  const [totalRecords, setTotalRecords] = useState<number>(0);
  const [liveError, setLiveError] = useState<string>('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // History View State (separate section)
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [appliedFrom, setAppliedFrom] = useState<string>('');
  const [appliedTo, setAppliedTo] = useState<string>('');
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [historyStats, setHistoryStats] = useState<InventoryStats[]>([]);
  const [historyTotals, setHistoryTotals] = useState<InventoryTotals | null>(null);
  const [historyError, setHistoryError] = useState<string>('');
  const [historyHasQueried, setHistoryHasQueried] = useState<boolean>(false);

  const reqIdRef = React.useRef(0);
  const livePageRef = React.useRef(livePage);
  useEffect(() => { livePageRef.current = livePage; }, [livePage]);

  useEffect(() => {
    setMounted(true);
    const s = getActiveAdminSession();
    if (s) {
      setSession(s);
      const adminId = s.adminId || s.username || 'admin';
      const saved = sessionStorage.getItem(`pv_inv_page_${adminId}`);
      const p = Number(saved);
      const targetPage = !isNaN(p) && p > 0 ? p : 1;
      setLivePage(targetPage);
      const cacheKey = `/inventory:${adminId}:page=${targetPage}:size=${PAGE_SIZE}`;
      const cached = getCache<{ stats: InventoryStats[], totals: InventoryTotals | null, total: number }>(cacheKey, true);
      if (cached) {
        setLiveStats(cached.stats);
        setLiveTotals(cached.totals || null);
        setTotalRecords(cached.total || 0);
        setHasLoadedLiveOnce(true);
        setLoadingLive(false);
        setLastUpdated(new Date());
      }
    }
  }, []);

  const isSuper = session?.role === 'super_admin';
  const canAccess = isSuper || Boolean(session?.permissions?.can_view_inventory);

  // 1. Live Stats Loader: queries directly from Plot table at moment of request
  const loadLive = useCallback(async (p = livePageRef.current, isBackground = false) => {
    const adminId = session?.adminId || session?.username || 'admin';
    const cacheKey = `/inventory:${adminId}:page=${p}:size=${PAGE_SIZE}`;

    const cached = getCache<{ stats: InventoryStats[], totals: InventoryTotals | null, total: number }>(cacheKey, true);
    if (cached) {
      setLiveStats(cached.stats);
      setLiveTotals(cached.totals);
      setTotalRecords(cached.total);
      setLoadingLive(false);
    } else if (!isBackground) {
      // Do not wipe current liveStats to empty while loading
      setLoadingLive(true);
    }

    const currentReq = ++reqIdRef.current;
    if (!isBackground) {
      setLiveError('');
    }

    const fetcher = async (signal?: AbortSignal) => {
      const data = await getLiveInventoryStats(undefined, session?.token, p, PAGE_SIZE, signal);
      return data;
    };

    try {
      let data: { stats: InventoryStats[], totals?: InventoryTotals, total?: number };
      if (isBackground) {
        data = await runLane2({
          screen: 'inventory',
          key: cacheKey,
          isRefresh: true,
          fn: fetcher,
        });
      } else {
        data = await runLane1({
          screen: 'inventory',
          key: cacheKey,
          fn: fetcher,
        });
      }

      if (!data || currentReq !== reqIdRef.current) return;
      if ((data as any)?.error === 'REQUEST_ABORTED') return;

      setLiveStats(data.stats);
      setLiveTotals(data.totals || null);
      setTotalRecords(data.total || 0);
      setLastUpdated(new Date());
      setCache(cacheKey, { stats: data.stats, totals: data.totals || null, total: data.total || 0 });
      setHasLoadedLiveOnce(true);

      // Prefetch next page into cache if next page exists using Lane 2
      const totalPages = Math.ceil((data.total || 0) / PAGE_SIZE);
      if (p < totalPages && canAccess) {
        const nextP = p + 1;
        const nextKey = `/inventory:${adminId}:page=${nextP}:size=${PAGE_SIZE}`;
        if (!getCache(nextKey, false)) {
          enqueueLane2(
            async (signal) => {
              const nextData = await getLiveInventoryStats(undefined, session?.token, nextP, PAGE_SIZE, signal);
              setCache(nextKey, { stats: nextData.stats, totals: nextData.totals || null, total: nextData.total || 0 });
              return nextData;
            },
            nextKey,
            'inventory'
          );
        }
      }
    } catch (err: any) {
      if (err?.message === 'REQUEST_SUPERSEDED') return;
      if (currentReq !== reqIdRef.current) return;
      if (!isBackground) {
        setLiveError('Failed to fetch live inventory counts. Please try again.');
      }
    } finally {
      if (currentReq === reqIdRef.current && !isBackground) {
        setLoadingLive(false);
      }
    }
  }, [session, canAccess]);

  // 2. History Loader: counts status transitions between the two dates
  const loadHistory = useCallback(async (from: string, to: string) => {
    if (!from || !to) return;
    setLoadingHistory(true);
    setHistoryStats([]);
    setHistoryTotals(null);
    setHistoryError('');
    try {
      const data = await runLane1({
        screen: 'inventory-history',
        fn: async (signal) => {
          return await getInventoryHistory(from, to, undefined, session?.token, 1, 100, signal);
        },
      });
      setHistoryStats(data.stats);
      setHistoryTotals(data.totals || null);
      setHistoryHasQueried(true);
    } catch (err: any) {
      if (err?.message === 'REQUEST_SUPERSEDED') return;
      setHistoryError('Failed to query inventory history for the selected date range.');
    } finally {
      setLoadingHistory(false);
    }
  }, [session?.token]);

  // Initial load when session is ready
  useEffect(() => {
    if (session && canAccess) {
      loadLive(livePageRef.current, false);
    }
  }, [session, canAccess, loadLive]);

  // 3. Tab return & 60-second polling interval while page is open (Lane 2)
  useEffect(() => {
    if (!session || !canAccess) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadLive(livePageRef.current, true);
      }
    };

    const handleFocus = () => {
      loadLive(livePageRef.current, true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    // Refresh every 60 seconds while open (only when tab is visible)
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      loadLive(livePageRef.current, true);
    }, 60000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      clearInterval(intervalId);
    };
  }, [session, canAccess, loadLive]);

  // Refresh button handler (loads immediately)
  const handleRefreshClick = () => {
    loadLive(livePage);
    if (appliedFrom && appliedTo) {
      loadHistory(appliedFrom, appliedTo);
    }
  };

  // History form submit
  const handleApplyHistory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromDate || !toDate) {
      setHistoryError('Please select both From and To dates.');
      return;
    }
    if (new Date(toDate) < new Date(fromDate)) {
      setHistoryError('To date cannot be before From date.');
      return;
    }
    setAppliedFrom(fromDate);
    setAppliedTo(toDate);
    loadHistory(fromDate, toDate);
  };

  const handleClearHistory = () => {
    setFromDate('');
    setToDate('');
    setAppliedFrom('');
    setAppliedTo('');
    setHistoryStats([]);
    setHistoryTotals(null);
    setHistoryError('');
    setHistoryHasQueried(false);
  };

  const [printMode, setPrintMode] = useState<'status' | 'history'>('status');
  const [allBlocksForPrint, setAllBlocksForPrint] = useState<InventoryStats[] | null>(null);

  const handlePrintStatus = async () => {
    setPrintMode('status');
    if (totalRecords > liveStats.length) {
      try {
        const fullData = await getLiveInventoryStats(undefined, session?.token, 1, 100);
        if (fullData && fullData.stats && fullData.stats.length > 0) {
          setAllBlocksForPrint(fullData.stats);
        }
      } catch (e) {
        console.error('Failed to prefetch full blocks for print', e);
      }
    }
    setTimeout(() => {
      window.print();
    }, 50);
  };

  const handlePrintHistory = () => {
    if (!historyHasQueried) return;
    setPrintMode('history');
    setTimeout(() => {
      window.print();
    }, 50);
  };

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintMode('status');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const handlePageChange = (newPage: number) => {
    setLivePage(newPage);
    const adminId = session?.adminId || session?.username || 'admin';
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(`pv_inv_page_${adminId}`, String(newPage));
    }
    loadLive(newPage, false);
  };

  if (session && !canAccess) {
    return (
      <div className="max-w-2xl mx-auto mt-12 bg-white rounded-3xl border border-rose-200 p-8 shadow-sm text-center">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2 font-serif">Access Denied: Inventory Overview</h2>
        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Your administrative account does not have permission to view inventory status. Contact administration to adjust your privileges.
        </p>
        <button
          onClick={() => router.push('/admin/dashboard')}
          className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-slate-100 text-xs font-bold rounded-xl transition shadow-xs cursor-pointer"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  // Use totals from backend (covers ALL accessible blocks of this admin)
  // Fall back to summing current liveStats if totals object is empty
  const totalAvailable = liveTotals?.available ?? liveStats.reduce((sum, s) => sum + s.available, 0);
  const totalReserved = liveTotals?.reserved ?? liveStats.reduce((sum, s) => sum + s.reserved, 0);
  const totalBooked = liveTotals?.booked ?? liveStats.reduce((sum, s) => sum + s.booked, 0);
  const totalAllotted = liveTotals?.allotted ?? liveStats.reduce((sum, s) => sum + s.allotted, 0);
  const totalDisputed = liveTotals?.disputedTotal ?? liveStats.reduce((sum, s) => sum + s.disputedTotal, 0);
  const totalSellable = liveTotals?.total ?? (totalAvailable + totalReserved + totalBooked + totalAllotted);
  const blocksToPrint = allBlocksForPrint || liveStats;

  return (
    <>
      {/* Real 12mm print margins to ensure no table cells or headings are cut off at page edges */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @media print {
          @page {
            size: A4 portrait !important;
            margin: 12mm !important;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            overflow: visible !important;
            height: auto !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          aside, nav, header, [role="navigation"], .print\\:hidden {
            display: none !important;
          }
          main {
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
            background: #ffffff !important;
          }
          table {
            border-collapse: collapse !important;
            width: 100% !important;
          }
          thead {
            display: table-header-group !important;
          }
          tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}} />

      {/* ============================================================ */}
      {/* PRINT-ONLY SECTION: LIVE INVENTORY REPORT                     */}
      {/* ============================================================ */}
      <div className={`hidden ${printMode === 'status' ? 'print:block' : ''} print:w-full print:text-black print:px-0.5 print:mb-6`}>
        {/* Printed header, top of page 1 */}
        <div className="flex items-center justify-between border-b-2 border-black pb-4 mb-6">
          <div className="flex items-center gap-4 flex-1 min-w-0 pr-4">
            <img
              src={siteConfig.logoPath}
              alt="Prime View Logo"
              className="h-[56px] w-auto object-contain shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-xl font-bold font-serif text-black tracking-tight leading-tight">
                {SOCIETY_CONTACT.name.toUpperCase()}
              </h1>
              <div className="text-[10px] text-slate-700">
                Head Office: {SOCIETY_CONTACT.headOffice} • Site Office: {SOCIETY_CONTACT.siteOffice} • Contact: {SOCIETY_CONTACT.phones}
              </div>
              <p className="text-xs font-bold text-black uppercase tracking-wider mt-0.5">
                INVENTORY STATUS REPORT
              </p>
            </div>
          </div>
          <div className="text-right shrink-0 whitespace-nowrap pl-4">
            <div className="text-xs font-mono font-bold text-black whitespace-nowrap">
              Status: <span className="font-bold">Live Inventory</span>
            </div>
            <div className="text-[11px] text-black font-mono whitespace-nowrap mt-0.5">
              Printed: {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </div>
          </div>
        </div>

        {/* Table 1 — Society inventory */}
        <div className="mb-6">
          <table className="w-full border-collapse border border-black text-xs text-black">
            <thead>
              <tr className="bg-slate-100 border-b border-black text-left font-bold">
                <th className="border border-black py-2 px-3 text-left">Status</th>
                <th className="border border-black py-2 px-3 text-right">Plots</th>
                <th className="border border-black py-2 px-3 text-left">Note</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black py-2 px-3 font-semibold">Available</td>
                <td className="border border-black py-2 px-3 text-right font-mono font-semibold">{totalAvailable.toLocaleString()}</td>
                <td className="border border-black py-2 px-3">Ready to book</td>
              </tr>
              <tr>
                <td className="border border-black py-2 px-3 font-semibold">Reserved</td>
                <td className="border border-black py-2 px-3 text-right font-mono font-semibold">{totalReserved.toLocaleString()}</td>
                <td className="border border-black py-2 px-3">Held for 24 hours</td>
              </tr>
              <tr>
                <td className="border border-black py-2 px-3 font-semibold">Booked</td>
                <td className="border border-black py-2 px-3 text-right font-mono font-semibold">{totalBooked.toLocaleString()}</td>
                <td className="border border-black py-2 px-3">Installment plan active</td>
              </tr>
              <tr>
                <td className="border border-black py-2 px-3 font-semibold">Allotted</td>
                <td className="border border-black py-2 px-3 text-right font-mono font-semibold">{totalAllotted.toLocaleString()}</td>
                <td className="border border-black py-2 px-3">Paid in full (one-time)</td>
              </tr>
              <tr className="font-bold bg-slate-100">
                <td className="border border-black py-2 px-3">Total</td>
                <td className="border border-black py-2 px-3 text-right font-mono">{(totalAvailable + totalReserved + totalBooked + totalAllotted).toLocaleString()}</td>
                <td className="border border-black py-2 px-3"></td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Table 2 — Block inventory */}
        <div>
          <table className="w-full border-collapse border border-black text-xs text-black">
            <thead className="print:table-header-group">
              <tr className="bg-slate-100 border-b border-black font-bold">
                <th className="border border-black py-2 px-3 text-left">Block</th>
                <th className="border border-black py-2 px-3 text-right">Available</th>
                <th className="border border-black py-2 px-3 text-right">Reserved</th>
                <th className="border border-black py-2 px-3 text-right">Booked</th>
                <th className="border border-black py-2 px-3 text-right">Allotted</th>
                <th className="border border-black py-2 px-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {blocksToPrint.map((s) => (
                <tr key={s.blockId} className="print:break-inside-avoid">
                  <td className="border border-black py-2 px-3 font-semibold">{s.blockName}</td>
                  <td className="border border-black py-2 px-3 text-right font-mono">{s.available.toLocaleString()}</td>
                  <td className="border border-black py-2 px-3 text-right font-mono">{s.reserved.toLocaleString()}</td>
                  <td className="border border-black py-2 px-3 text-right font-mono">{s.booked.toLocaleString()}</td>
                  <td className="border border-black py-2 px-3 text-right font-mono">{s.allotted.toLocaleString()}</td>
                  <td className="border border-black py-2 px-3 text-right font-mono font-bold">
                    {(s.available + s.reserved + s.booked + s.allotted).toLocaleString()}
                  </td>
                </tr>
              ))}
              {/* Grand Total row - inside tbody so it prints once at the bottom of the last page */}
              <tr className="font-bold bg-slate-100 print:break-inside-avoid">
                <td className="border border-black py-2 px-3">Total</td>
                <td className="border border-black py-2 px-3 text-right font-mono">{totalAvailable.toLocaleString()}</td>
                <td className="border border-black py-2 px-3 text-right font-mono">{totalReserved.toLocaleString()}</td>
                <td className="border border-black py-2 px-3 text-right font-mono">{totalBooked.toLocaleString()}</td>
                <td className="border border-black py-2 px-3 text-right font-mono">{totalAllotted.toLocaleString()}</td>
                <td className="border border-black py-2 px-3 text-right font-mono">{totalSellable.toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="max-w-7xl mx-auto space-y-6 -mt-3 md:-mt-5 lg:-mt-6 print:mt-0 print:space-y-4 print:p-0">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2 font-serif">
              <Building2 className="w-6 h-6 text-emerald-700" />
              Inventory Status
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono bg-emerald-50 text-emerald-800 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Plot Status
            </span>
          </div>

        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end print:hidden flex-wrap">
          {lastUpdated && (
            <span className="text-[11px] text-slate-400 font-mono hidden md:inline">
              Updated: {lastUpdated.toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            onClick={handlePrintStatus}
            disabled={loadingLive}
            className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl transition-colors flex items-center justify-center gap-1.5 shadow-xs cursor-pointer min-h-[42px] font-bold text-xs"
            title="Print Inventory Status"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Inventory Status</span>
          </button>
        </div>
      </div>

      {liveError && (
        <div className={`bg-red-50 border border-red-200 text-red-800 p-4 rounded-2xl flex items-center gap-3 shadow-xs ${printMode === 'history' ? 'print:hidden' : ''}`}>
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
          <p className="text-xs font-medium">{liveError}</p>
        </div>
      )}

      {/* ============================================================ */}
      {/* 2. LIVE SECTION: MAIN AGGREGATE CARDS                         */}
      {/* ============================================================ */}
      <section className="space-y-4 print:hidden">
        <div className="flex items-center justify-between">

          {mounted && session?.role === 'sub_admin' && (
            <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200 font-medium">
              Scoped to assigned blocks
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Available - Mint */}
          <div className="bg-gradient-to-br from-green-500/10 to-green-900/10 border border-green-500/20 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-green-500/20 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-green-700" />
              </div>
              <h3 className="text-green-800 font-bold text-sm">Available</h3>
            </div>
            <div className="text-3xl font-bold text-green-700 min-h-[36px] flex items-center">
              <RollingCounter value={totalAvailable} loading={loadingLive} hasLoaded={hasLoadedLiveOnce} />
            </div>
            <p className="text-xs text-green-700/80 mt-2 font-medium">Ready to book</p>
          </div>

          {/* Reserved - Amber */}
          <div className="bg-gradient-to-br from-amber-500/10 to-amber-900/10 border border-amber-500/20 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center">
                <Clock className="w-5 h-5 text-amber-700" />
              </div>
              <h3 className="text-amber-800 font-bold text-sm">Reserved</h3>
            </div>
            <div className="text-3xl font-bold text-amber-700 min-h-[36px] flex items-center">
              <RollingCounter value={totalReserved} loading={loadingLive} hasLoaded={hasLoadedLiveOnce} />
            </div>
            <p className="text-xs text-amber-700/80 mt-2 font-medium">Held for 24 hours</p>
          </div>

          {/* Booked - Blue */}
          <div className="bg-gradient-to-br from-blue-500/10 to-blue-900/10 border border-blue-500/20 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-blue-700" />
              </div>
              <h3 className="text-blue-800 font-bold text-sm">Booked</h3>
            </div>
            <div className="text-3xl font-bold text-blue-700 min-h-[36px] flex items-center">
              <RollingCounter value={totalBooked} loading={loadingLive} hasLoaded={hasLoadedLiveOnce} />
            </div>
            <p className="text-xs text-blue-700/80 mt-2 font-medium">Installment plan active</p>
          </div>

          {/* Allotted - Black */}
          <div className="bg-gradient-to-br from-slate-900/5 to-slate-900/15 border border-slate-900/20 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-slate-900/10 flex items-center justify-center">
                <Map className="w-5 h-5 text-slate-900" />
              </div>
              <h3 className="text-slate-900 font-bold text-sm">Allotted</h3>
            </div>
            <div className="text-3xl font-bold text-slate-900 min-h-[36px] flex items-center">
              <RollingCounter value={totalAllotted} loading={loadingLive} hasLoaded={hasLoadedLiveOnce} />
            </div>
            <p className="text-xs text-slate-700 mt-2 font-medium">Paid in full (One-time)</p>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* 3. LIVE SECTION: LIVE BLOCK TABLE                             */}
      {/* ============================================================ */}
      <section className="space-y-3 print:hidden">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 font-mono">
          Current Block Inventory Breakdown
        </h2>

        {/* Mobile Stacked Cards (< 768px) */}
        <div className="md:hidden space-y-3">
          {loadingLive && liveStats.length === 0 ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 animate-pulse">
                <div className="h-5 w-32 bg-slate-200 rounded-md" />
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div className="h-4 bg-slate-200 rounded" />
                  <div className="h-4 bg-slate-200 rounded" />
                  <div className="h-4 bg-slate-200 rounded" />
                  <div className="h-4 bg-slate-200 rounded" />
                </div>
              </div>
            ))
          ) : liveStats.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-slate-400 font-medium">
              No blocks accessible
            </div>
          ) : (
            liveStats.map((s) => (
              <div key={s.blockId} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center border border-slate-200">
                      <Map className="w-4 h-4 text-slate-600" />
                    </div>
                    <span className="text-slate-900 font-bold text-sm">{s.blockName}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Total (4 Core)</span>
                    <span className="text-slate-900 font-bold text-sm">
                      {(s.available + s.reserved + s.booked + s.allotted).toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-emerald-50/60 border border-emerald-100 p-2.5 rounded-xl flex items-center justify-between">
                    <span className="text-emerald-800 font-medium">Available:</span>
                    <span className="text-emerald-700 font-bold">{s.available.toLocaleString()}</span>
                  </div>
                  <div className="bg-amber-50/60 border border-amber-100 p-2.5 rounded-xl flex items-center justify-between">
                    <span className="text-amber-800 font-medium">Reserved:</span>
                    <span className="text-amber-700 font-bold">{s.reserved.toLocaleString()}</span>
                  </div>
                  <div className="bg-blue-50/60 border border-blue-100 p-2.5 rounded-xl flex items-center justify-between">
                    <span className="text-blue-800 font-medium">Booked:</span>
                    <span className="text-blue-700 font-bold">{s.booked.toLocaleString()}</span>
                  </div>
                  <div className="bg-slate-100 border border-slate-200 p-2.5 rounded-xl flex items-center justify-between">
                    <span className="text-slate-800 font-medium">Allotted:</span>
                    <span className="text-slate-900 font-bold">{s.allotted.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Main Stats Table (Desktop >= 768px) */}
        <div className="hidden md:block">
          <AdminTableShell
            page={livePage}
            pageSize={PAGE_SIZE}
            total={totalRecords}
            onPageChange={handlePageChange}
            isTable={false}
          >
            <table className="w-full text-left bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase tracking-wider font-bold">
                <tr>
                  <th className="py-4 px-6">Block</th>
                  <th className="py-4 px-6 text-green-800">Available</th>
                  <th className="py-4 px-6 text-amber-800">Reserved</th>
                  <th className="py-4 px-6 text-blue-800">Booked</th>
                  <th className="py-4 px-6 text-slate-900">Allotted</th>
                  <th className="py-4 px-6 text-slate-700">Total (4 Core)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loadingLive && liveStats.length === 0 ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="py-4 px-6"><div className="h-4 w-32 bg-slate-200/80 rounded-md" /></td>
                      <td className="py-4 px-6"><div className="h-4 w-12 bg-slate-200/80 rounded-md" /></td>
                      <td className="py-4 px-6"><div className="h-4 w-12 bg-slate-200/80 rounded-md" /></td>
                      <td className="py-4 px-6"><div className="h-4 w-12 bg-slate-200/80 rounded-md" /></td>
                      <td className="py-4 px-6"><div className="h-4 w-12 bg-slate-200/80 rounded-md" /></td>
                      <td className="py-4 px-6"><div className="h-4 w-16 bg-slate-200/80 rounded-md" /></td>
                    </tr>
                  ))
                ) : liveStats.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400 font-medium">No blocks available</td>
                  </tr>
                ) : (
                  liveStats.map((s) => (
                    <tr key={s.blockId} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center border border-slate-200">
                            <Map className="w-4 h-4 text-slate-600" />
                          </div>
                          <span className="text-slate-800 font-semibold">{s.blockName}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-green-700 font-semibold">{s.available.toLocaleString()}</td>
                      <td className="py-4 px-6 text-amber-700 font-semibold">{s.reserved.toLocaleString()}</td>
                      <td className="py-4 px-6 text-blue-700 font-semibold">{s.booked.toLocaleString()}</td>
                      <td className="py-4 px-6 text-slate-900 font-bold">{s.allotted.toLocaleString()}</td>
                      <td className="py-4 px-6 text-slate-900 font-bold">
                        {(s.available + s.reserved + s.booked + s.allotted).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {liveStats.length > 0 && (
                <tfoot className="bg-slate-50/80 border-t border-slate-200 text-sm">
                  <tr>
                    <td className="py-4 px-6 text-slate-900 font-bold">Total</td>
                    <td className="py-4 px-6 text-green-700 font-bold">{totalAvailable.toLocaleString()}</td>
                    <td className="py-4 px-6 text-amber-700 font-bold">{totalReserved.toLocaleString()}</td>
                    <td className="py-4 px-6 text-blue-700 font-bold">{totalBooked.toLocaleString()}</td>
                    <td className="py-4 px-6 text-slate-900 font-bold">{totalAllotted.toLocaleString()}</td>
                    <td className="py-4 px-6 text-slate-900 font-bold">{totalSellable.toLocaleString()}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </AdminTableShell>
        </div>

        {totalDisputed > 0 && (
          <div className="text-xs text-slate-500 mt-2 italic px-2">
            * + {totalDisputed} disputed plot(s) not included in the four core counts.
          </div>
        )}
      </section>

      {/* ============================================================ */}
      {/* 4. HISTORY SECTION: SEPARATE FROM & TO STATUS TRANSITIONS    */}
      {/* ============================================================ */}
      <section className={`border-t border-slate-200 pt-8 space-y-6 print:border-none print:pt-0 ${printMode !== 'history' ? 'print:hidden' : ''}`}>
        {/* Print Letterhead for History Report */}
        {historyHasQueried && (
          <div className="hidden print:block border-b-2 border-slate-900 pb-4 mb-4">
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0 pr-4">
                <h1 className="text-xl font-bold font-serif text-slate-900 tracking-tight">{SOCIETY_CONTACT.name.toUpperCase()}</h1>
                <div className="text-[10px] text-slate-600">
                  Head Office: {SOCIETY_CONTACT.headOffice} • Site Office: {SOCIETY_CONTACT.siteOffice} • Contact: {SOCIETY_CONTACT.phones}
                </div>
                <p className="text-xs text-slate-600 font-semibold uppercase tracking-wider mt-0.5">Inventory Status Transition Report</p>
              </div>
              <div className="flex items-center gap-4 shrink-0 pl-4">
                <div className="text-right shrink-0 whitespace-nowrap">
                  <div className="text-xs font-mono font-bold text-slate-900 whitespace-nowrap">
                    Date Range: <span className="text-indigo-900 font-bold whitespace-nowrap">{appliedFrom}</span> to <span className="text-indigo-900 font-bold whitespace-nowrap">{appliedTo}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono whitespace-nowrap mt-0.5">
                    Printed: {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </div>
                </div>
                <Image
                  src={siteConfig.logoPath}
                  alt="Prime View"
                  width={48}
                  height={48}
                  className="object-contain shrink-0"
                  unoptimized
                />
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 print:hidden">
          <div>
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-indigo-700" />
              <h2 className="text-xl font-bold text-slate-900 font-serif">History</h2>
            </div>
            <p className="text-slate-500 text-xs sm:text-sm mt-0.5">
              Inspect historical plot status transitions between two selected dates. Does not alter live inventory.
            </p>
          </div>

          {/* Date Range Picker Form */}
          <form onSubmit={handleApplyHistory} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-1.5 shadow-2xs">
              <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400 font-mono font-bold uppercase text-[10px]">From</span>
                <input
                  type="date"
                  required
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="bg-transparent border-none text-slate-800 text-xs font-medium focus:outline-hidden p-0 w-32 cursor-pointer"
                />
              </div>
              <span className="text-slate-400 font-mono font-bold lowercase text-xs px-1">to</span>
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400 font-mono font-bold uppercase text-[10px]">To</span>
                <input
                  type="date"
                  required
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="bg-transparent border-none text-slate-800 text-xs font-medium focus:outline-hidden p-0 w-32 cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={loadingHistory || !fromDate || !toDate}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl transition-colors font-bold text-xs shadow-xs cursor-pointer flex items-center justify-center gap-1.5 min-h-[38px]"
              >
                <Search className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
                <span>Query History</span>
              </button>

              <button
                type="button"
                onClick={handlePrintHistory}
                disabled={loadingHistory || !historyHasQueried}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl transition-colors font-bold text-xs shadow-xs cursor-pointer flex items-center justify-center gap-1.5 min-h-[38px] print:hidden"
                title="Print History Report"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>

              {historyHasQueried && (
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer border border-slate-200 min-h-[38px] min-w-[38px] flex items-center justify-center"
                  title="Clear Date Filter"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>
        </div>

        {historyError && (
          <div className="bg-red-50 border border-red-200 text-red-800 p-3.5 rounded-xl flex items-center gap-2 text-xs font-medium print:hidden">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{historyError}</span>
          </div>
        )}

        {/* History Results View */}
        {historyHasQueried ? (
          <div className="space-y-4 animate-in fade-in duration-200 print:space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-600 print:hidden">
              <span className="font-medium">
                Showing status changes from <strong className="text-slate-900">{appliedFrom}</strong> to <strong className="text-slate-900">{appliedTo}</strong>
              </span>
              {historyTotals && (
                <span className="font-mono text-indigo-700 font-bold bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                  {historyTotals.total.toLocaleString()} Total Transitions
                </span>
              )}
            </div>

            {/* History Transition Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 print:grid-cols-3">
              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 shadow-2xs print:bg-white print:border-slate-300">
                <div className="flex items-center gap-2 mb-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-700" />
                  <span className="text-xs font-bold text-blue-900 uppercase tracking-wider font-mono">Booked</span>
                </div>
                <div className="text-2xl font-bold text-blue-700">
                  {loadingHistory ? '...' : (historyTotals?.booked ?? 0).toLocaleString()}
                </div>
                <p className="text-[11px] text-blue-800/80 mt-1">Plots booked during period</p>
              </div>

              <div className="bg-purple-50/70 border border-purple-200 rounded-xl p-4 shadow-2xs print:bg-white print:border-slate-300">
                <div className="flex items-center gap-2 mb-1.5">
                  <Map className="w-4 h-4 text-purple-700" />
                  <span className="text-xs font-bold text-purple-900 uppercase tracking-wider font-mono">Allotted</span>
                </div>
                <div className="text-2xl font-bold text-purple-700">
                  {loadingHistory ? '...' : (historyTotals?.allotted ?? 0).toLocaleString()}
                </div>
                <p className="text-[11px] text-purple-800/80 mt-1">Plots allotted / fully paid</p>
              </div>

              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 shadow-2xs print:bg-white print:border-slate-300">
                <div className="flex items-center gap-2 mb-1.5">
                  <Clock className="w-4 h-4 text-amber-700" />
                  <span className="text-xs font-bold text-amber-900 uppercase tracking-wider font-mono">Reserved</span>
                </div>
                <div className="text-2xl font-bold text-amber-700">
                  {loadingHistory ? '...' : (historyTotals?.reserved ?? 0).toLocaleString()}
                </div>
                <p className="text-[11px] text-amber-800/80 mt-1">Holds placed during period</p>
              </div>
            </div>

            {/* History Table */}
            <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden print:border print:border-slate-300 print:shadow-none print:rounded-none">
              <div className="px-5 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider font-mono">
                  Block History Breakdown ({appliedFrom} → {appliedTo})
                </span>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/60 border-b border-slate-200 text-slate-600 text-xs uppercase tracking-wider font-bold">
                  <tr>
                    <th className="py-3 px-5">Block</th>
                    <th className="py-3 px-5 text-blue-800">Booked</th>
                    <th className="py-3 px-5 text-purple-800">Allotted</th>
                    <th className="py-3 px-5 text-amber-800">Reserved</th>
                    <th className="py-3 px-5 text-slate-700">Total Period Activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingHistory ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="animate-pulse">
                        <td className="py-3 px-5"><div className="h-4 w-28 bg-slate-200/80 rounded" /></td>
                        <td className="py-3 px-5"><div className="h-4 w-12 bg-slate-200/80 rounded" /></td>
                        <td className="py-3 px-5"><div className="h-4 w-12 bg-slate-200/80 rounded" /></td>
                        <td className="py-3 px-5"><div className="h-4 w-12 bg-slate-200/80 rounded" /></td>
                        <td className="py-3 px-5"><div className="h-4 w-16 bg-slate-200/80 rounded" /></td>
                      </tr>
                    ))
                  ) : historyStats.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400 font-medium text-xs">
                        No status transitions recorded in this timeframe
                      </td>
                    </tr>
                  ) : (
                    historyStats.map((h) => (
                      <tr key={h.blockId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-5 font-semibold text-slate-800">{h.blockName}</td>
                        <td className="py-3 px-5 text-blue-700 font-semibold">{h.booked.toLocaleString()}</td>
                        <td className="py-3 px-5 text-purple-700 font-semibold">{h.allotted.toLocaleString()}</td>
                        <td className="py-3 px-5 text-amber-700 font-semibold">{h.reserved.toLocaleString()}</td>
                        <td className="py-3 px-5 font-bold text-slate-900">
                          {(h.booked + h.allotted + h.reserved).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {historyStats.length > 0 && historyTotals && (
                  <tfoot className="bg-slate-50/80 border-t border-slate-200 font-bold text-sm">
                    <tr>
                      <td className="py-3 px-5 text-slate-900">Period Total</td>
                      <td className="py-3 px-5 text-blue-700">{historyTotals.booked.toLocaleString()}</td>
                      <td className="py-3 px-5 text-purple-700">{historyTotals.allotted.toLocaleString()}</td>
                      <td className="py-3 px-5 text-amber-700">{historyTotals.reserved.toLocaleString()}</td>
                      <td className="py-3 px-5 text-slate-900">
                        {(historyTotals.booked + historyTotals.allotted + historyTotals.reserved).toLocaleString()}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-6 text-center text-slate-500 space-y-1">
            <History className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <div className="text-xs font-bold text-slate-700">Historical Range Mode</div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Select a From and To date above and click &quot;Query History&quot; to review status transition activity across that timeframe.
            </p>
          </div>
        )}
      </section>
    </div>
    </>
  );
}

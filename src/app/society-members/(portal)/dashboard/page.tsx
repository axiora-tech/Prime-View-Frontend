'use client';
import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { MemberHeader } from '@/components/member-portal/MemberHeader';
import { StatCard } from '@/components/member-portal/StatCard';
import { PlotCard } from '@/components/member-portal/PlotCard';
import { useMemberStore } from '@/lib/store/useMemberStore';
import {
  Home,
  Wallet,
  CheckCircle,
  Calendar,
  ArrowRight,
  CreditCard,
  History,
  AlertCircle,
  AlertTriangle,
  HelpCircle,
  Bell,
  FileCheck,
  Upload,
  XCircle,
  Clock,
} from 'lucide-react';
import { MemberDashboardSkeleton } from '@/components/ui/skeleton';
import { buildWhatsAppLink } from '@/lib/utils/whatsapp';
import { ReceiptSubmission } from '@/lib/mock/types';
import { getCustomerReceipts, getCachedMemberReceipts } from '@/lib/dal/receipts';
import { runLane1, runLane2 } from '@/lib/requestLanes';
import {
  getNextOutstandingObligation,
  resolveObligationDisplay,
  isObligationActionable,
  isPastDueDate,
} from '@/lib/utils/obligationSelector';

export default function MemberDashboardPage() {
  const { profile, plots, schedules, fetchDashboardData, isLoading, openTermsModal, fetchError } = useMemberStore();
  const [receipts, setReceipts] = useState<ReceiptSubmission[]>(() => getCachedMemberReceipts() || []);

  const loadReceipts = useCallback(async (isBackground = false) => {
    if (profile?.id) {
      try {
        const runner = isBackground
          ? (fn: (signal?: AbortSignal) => Promise<any>) => runLane2({ screen: 'member-dashboard-receipts', isRefresh: true, fn })
          : (fn: (signal?: AbortSignal) => Promise<any>) => runLane1({ screen: 'member-dashboard-receipts', fn });
        const data = await runner(async (signal) => getCustomerReceipts(profile.id, signal));
        if (Array.isArray(data)) {
          setReceipts(data);
        }
      } catch {
        // non-blocking
      }
    }
  }, [profile?.id]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  useEffect(() => {
    if (profile?.id) {
      loadReceipts();
    }
  }, [loadReceipts, profile?.id]);

  // Real-time 60-second background refresh via Lane 2 (only while tab is visible)
  useEffect(() => {
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      fetchDashboardData(true);
      loadReceipts(true);
    }, 60000);
    return () => clearInterval(intervalId);
  }, [fetchDashboardData, loadReceipts]);

  // A declined or cancelled receipt that has not been paid again still shows, with its reason.
  // The member dashboard hides an old declined or cancelled receipt only after a newer verified receipt covers the same bill.
  const declinedReceipts = receipts.filter((r) => {
    if (r.status !== 'rejected' && r.status !== 'cancelled') return false;

    // A declined slip is hidden once a newer verified receipt specifically replaced / covered it
    const isCoveredByVerifiedReplacement = receipts.some(
      (other) => other.status === 'verified' && other.replacesReceiptId === r.id
    );
    if (isCoveredByVerifiedReplacement) {
      return false;
    }

    return true;
  });

  // Aggregate stats strictly for display cards: Total Value, Total Paid, and Remaining ignore held plots
  const isHeldPlot = (p: any) => p.hasPaymentPlan === false || p.billsCount === 0;
  const payablePlots = plots.filter((p) => !isHeldPlot(p));
  const totalProperties = plots.length;
  const totalInvestment = payablePlots.reduce(
    (sum, p) => sum + (p.paymentSummary?.totalAmount || 0),
    0
  );
  const totalPaid = payablePlots.reduce(
    (sum, p) => sum + (p.paymentSummary?.paidAmount || 0),
    0
  );
  const totalRemaining = Math.max(0, totalInvestment - totalPaid);

  // Compute upcoming/overdue payments count and nearest due date using canonical obligation selector
  let upcomingCount = 0;
  let hasOverdue = false;
  let nearestDueDate: string | undefined = undefined;

  for (const plot of payablePlots) {
    const sched = schedules.find((s) => s.plotId === plot.id);
    if (sched && sched.schedule && sched.schedule.length > 0) {
      const nextBill = getNextOutstandingObligation(sched);
      if (nextBill) {
        const nextRes = resolveObligationDisplay(nextBill, sched.schedule);
        if (nextRes.isOverdue) hasOverdue = true;
        if (nextRes.cleanDueDate) {
          if (!nearestDueDate || nextRes.cleanDueDate < nearestDueDate) {
            nearestDueDate = nextRes.cleanDueDate;
          }
        }
      }
      const pendingCount = sched.schedule.filter(isObligationActionable).length;
      upcomingCount += pendingCount;
      if (sched.schedule.some((item) => item.status === 'overdue' || (isObligationActionable(item) && isPastDueDate(item.dueDate)))) {
        hasOverdue = true;
      }
    } else if (plot.paymentSummary.installmentProgress) {
      const prog = plot.paymentSummary.installmentProgress;
      if (prog.hasOverdue) hasOverdue = true;
      if (prog.nextDueDate) {
        upcomingCount += Math.max(0, prog.totalCount - prog.paidCount);
        const cleanDue = String(prog.nextDueDate).split('T')[0];
        if (!nearestDueDate || cleanDue < nearestDueDate) {
          nearestDueDate = cleanDue;
        }
      }
    }
  }

  const formatPKR = (amount: number) =>
    new Intl.NumberFormat('en-PK', {
      style: 'currency',
      currency: 'PKR',
      maximumFractionDigits: 0,
    }).format(amount);

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      <MemberHeader
        title="Member Dashboard"
        subtitle={profile?.fullName ? `Welcome back, ${profile.fullName}` : 'Welcome back'}
      />

      <main className="px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+5.5rem)] sm:p-6 md:p-8 max-w-7xl w-full mx-auto space-y-3 sm:space-y-8">
        {/* Welcome Hero Banner */}
        <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-7 border border-black/[0.08] shadow-[0_4px_24px_rgba(0,0,0,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="space-y-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#43612B]">
              Member Overview
            </span>
            <h2 className="font-display font-bold text-xl sm:text-3xl text-[#151914] tracking-tight">
              Welcome, {profile?.fullName ? (
                profile.fullName
              ) : (
                <span className="inline-block w-40 h-7 bg-slate-200 animate-pulse rounded align-middle" />
              )}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[#EAF0E7] text-[#43612B] border border-[#43612B]/20 flex items-center gap-1.5 shadow-xs">
              <CheckCircle className="w-4 h-4 text-[#43612B]" />
              <span>Allotted File Holder</span>
            </span>

            <button
              type="button"
              onClick={openTermsModal}
              title="Click to view and review society bylaws and terms agreement"
              className="px-3 py-1 rounded-full text-xs font-semibold bg-white hover:bg-slate-50 text-[#151914] border border-black/10 flex items-center gap-1.5 shadow-2xs hover:shadow-xs transition-all cursor-pointer"
            >
              <FileCheck className="w-4 h-4 text-[#43612B]" />
              <span>{profile?.termsAccepted ? 'Review Terms Agreement' : 'Sign Terms Agreement'}</span>
            </button>
          </div>
        </div>

        {/* ── Account Suspension Banner ── */}
        {profile?.accountStatus === 'suspended' && (
          <div className="rounded-2xl p-4 sm:p-5 border bg-rose-50 border-rose-200 text-rose-950 flex items-start gap-3.5 shadow-xs">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1.5 flex-1 min-w-0">
              <p className="font-bold text-sm text-rose-950">Portal Account Suspended</p>
              <p className="text-rose-800 text-xs leading-relaxed">
                Your portal access is currently suspended by society administration.
              </p>
              {profile.suspensionReason && (
                <div className="mt-2 pt-2 border-t border-rose-200/60">
                  <span className="text-[10px] font-mono font-bold text-rose-700 uppercase tracking-wider block">
                    Suspension Reason:
                  </span>
                  <p className="text-xs sm:text-sm font-semibold text-rose-950 mt-0.5">
                    &ldquo;{profile.suspensionReason}&rdquo;
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Active Strike Warning Banner ── */}
        {(profile?.strikeCount || 0) > 0 && (
          <div className="rounded-2xl p-3.5 sm:p-5 border bg-amber-50/95 border-amber-300 text-amber-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-200 text-amber-900 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-600 text-white font-mono">
                    Compliance Warning • {profile?.strikeCount} {profile?.strikeCount === 1 ? 'Active Strike' : 'Active Strikes'}
                  </span>
                </div>
                <p className="text-xs text-amber-900 leading-relaxed">
                  You have <strong>{profile?.strikeCount} administrative compliance {profile?.strikeCount === 1 ? 'strike' : 'strikes'}</strong> on your member record. Please resolve overdue installments or check recent receipt submissions to maintain full portal access.
                </p>
              </div>
            </div>
            <Link
              href="/society-members/strikes"
              className="w-full sm:w-auto min-h-[44px] justify-center shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-colors whitespace-nowrap"
            >
              <span>View Strike Record</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {/* ── Declined Receipts Red Notice ── */}
        {declinedReceipts.map((r) => {
          const matchedPlot = plots?.find((p) => p.id === r.plotId || p.plotNumber === r.plotNumber);
          const blockTitle = r.blockName || (matchedPlot as any)?.blockName || matchedPlot?.blockId || '';
          const plotLabel = `Plot ${r.plotNumber || matchedPlot?.plotNumber || '—'}${blockTitle ? ` (${blockTitle})` : ''}`;
          const isDeclinedBiannual =
            (r as any).feeType === 'plot_biannual' ||
            String((r as any).feeType || '').toLowerCase().includes('biannual') ||
            String((r as any).feeTitle || '').toLowerCase().includes('bi-annual') ||
            String((r as any).feeTitle || '').toLowerCase().includes('biannual');
          const installmentLabel =
            (r as any).paymentKind === 'balloon'
              ? 'Balloon Payment'
              : isDeclinedBiannual
                ? `Bi-Annual #${r.installmentNumber ?? 1}`
                : r.paymentType === 'installment'
                  ? `Installment #${r.installmentNumber ?? 1}`
                  : 'Full Payment';
          const amountLabel = formatPKR(r.amount);

          return (
            <div
              key={r.id}
              className="rounded-2xl p-3.5 sm:p-5 border bg-rose-50/95 border-rose-300 text-rose-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-rose-100 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
                  <XCircle className="w-5 h-5 text-rose-600" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-rose-700 text-white font-mono">
                      {r.status === 'cancelled' ? 'Receipt Cancelled' : 'Receipt Declined'}
                    </span>
                    <span className="text-xs font-bold text-rose-950">
                      {plotLabel}
                    </span>
                    <span className="text-xs text-rose-300">&bull;</span>
                    <span className="text-xs font-semibold text-rose-900">
                      {installmentLabel}
                    </span>
                    <span className="text-xs text-rose-300">&bull;</span>
                    <span className="text-xs font-bold text-rose-900">
                      {amountLabel}
                    </span>
                  </div>
                  <p className="text-xs text-rose-900 leading-relaxed">
                    <strong>Reason:</strong> &ldquo;{r.rejectionReason || (r.status === 'cancelled' ? (r as any).cancellationReason || 'Receipt was cancelled by society administration.' : 'Deposit could not be verified by committee.')}&rdquo;
                  </p>
                </div>
              </div>

              {receipts.some((other) => other.status === 'pending' && other.replacesReceiptId === r.id) ? (
                <span className="w-full sm:w-auto min-h-[44px] justify-center shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-xs whitespace-nowrap">
                  <Clock className="w-3.5 h-3.5 text-amber-700" />
                  <span>Replacement Under Review</span>
                </span>
              ) : (
                <Link
                  href={`/society-members/payments/receipts?reupload=${r.id}`}
                  className="w-full sm:w-auto min-h-[44px] justify-center shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-rose-700 hover:bg-rose-800 text-white shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Re-upload Receipt</span>
                </Link>
              )}
            </div>
          );
        })}

        {/* ── KPI Stat Cards (2 by 2 on mobile, 4 in row on lg) ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          <StatCard
            title="Total Properties"
            value={isLoading && totalProperties === 0 ? <span className="inline-block w-14 h-6 bg-slate-200 animate-pulse rounded" /> : `${totalProperties} ${totalProperties === 1 ? 'Plot' : 'Plots'}`}
            subtitle={totalProperties > 0 ? 'Active files' : 'No properties yet'}
            icon={Home}
            badge={{
              text: totalProperties > 0 ? 'Verified' : 'Pending',
              variant: totalProperties > 0 ? 'success' : 'neutral',
            }}
          />

          <StatCard
            title="Total Value"
            value={isLoading && totalInvestment === 0 ? <span className="inline-block w-24 h-6 bg-slate-200 animate-pulse rounded" /> : formatPKR(totalInvestment)}
            subtitle="Combined value"
            icon={Wallet}
          />

          <StatCard
            title="Total Paid"
            value={isLoading && totalPaid === 0 ? <span className="inline-block w-24 h-6 bg-slate-200 animate-pulse rounded" /> : formatPKR(totalPaid)}
            subtitle={`${totalInvestment > 0 ? Math.round((totalPaid / totalInvestment) * 100) : 0}% settled`}
            icon={CheckCircle}
            badge={{
              text: 'Settled',
              variant: 'success',
            }}
          />

          <StatCard
            title="Upcoming Due"
            value={isLoading && !nearestDueDate ? <span className="inline-block w-20 h-6 bg-slate-200 animate-pulse rounded" /> : nearestDueDate ? nearestDueDate.split('T')[0] : 'None'}
            subtitle={
              hasOverdue
                ? 'Action Required'
                : upcomingCount > 0
                  ? `${upcomingCount} pending`
                  : 'All up to date'
            }
            icon={Calendar}
            badge={{
              text: hasOverdue ? 'Overdue' : upcomingCount > 0 ? 'Pending' : 'Clear',
              variant: hasOverdue ? 'danger' : upcomingCount > 0 ? 'warning' : 'success',
            }}
            className="bg-amber-50 border-amber-300"
            valueClassName="text-amber-800"
          />
        </div>

        {/* ── Quick Access Links (1 per row, 12px padding, 8px gap) ── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4">
          <Link
            href="/society-members/properties"
            className="bg-white p-3 sm:p-5 rounded-2xl border border-black/[0.08] hover:border-[#43612B] hover:shadow-md transition-all group flex items-center justify-between min-h-[44px]"
          >
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#FAF9F5] group-hover:bg-[#EAF0E7] text-[#43612B] flex items-center justify-center transition-colors shrink-0">
                <Home className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div>
                <h4 className="font-bold text-xs sm:text-sm text-[#151914]">My Properties</h4>
                <p className="text-[11px] text-[#6B7462]">Inspect file allotments &amp; details</p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#6B7462] group-hover:text-[#43612B] group-hover:translate-x-1 transition-all shrink-0" />
          </Link>

          <Link
            href="/society-members/payments"
            className="bg-white p-3 sm:p-5 rounded-2xl border border-black/[0.08] hover:border-[#43612B] hover:shadow-md transition-all group flex items-center justify-between min-h-[44px]"
          >
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#FAF9F5] group-hover:bg-[#EAF0E7] text-[#43612B] flex items-center justify-center transition-colors shrink-0">
                <CreditCard className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div>
                <h4 className="font-bold text-xs sm:text-sm text-[#151914]">Payments &amp; Ledger</h4>
                <p className="text-[11px] text-[#6B7462]">Independent plot schedules</p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#6B7462] group-hover:text-[#43612B] group-hover:translate-x-1 transition-all shrink-0" />
          </Link>

          <Link
            href="/society-members/payments/history"
            className="bg-white p-3 sm:p-5 rounded-2xl border border-black/[0.08] hover:border-[#43612B] hover:shadow-md transition-all group flex items-center justify-between min-h-[44px]"
          >
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#FAF9F5] group-hover:bg-[#EAF0E7] text-[#43612B] flex items-center justify-center transition-colors shrink-0">
                <History className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div>
                <h4 className="font-bold text-xs sm:text-sm text-[#151914]">Payment History</h4>
                <p className="text-[11px] text-[#6B7462]">Past transactions &amp; status</p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#6B7462] group-hover:text-[#43612B] group-hover:translate-x-1 transition-all shrink-0" />
          </Link>
        </div>

        {/* ── Non-blocking Refresh Banner (keeps existing plots visible) ── */}
        {fetchError && plots.length > 0 && (
          <div className="rounded-2xl px-4 py-3 border bg-amber-50 border-amber-200 text-amber-900 flex items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-2 text-xs">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchDashboardData()}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* ── Properties Section (Directly under links, no extra blank section) ── */}
        <div className="space-y-3 sm:space-y-4 pt-0 sm:pt-2">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-base sm:text-lg text-[#151914]">
              Your Property Portfolio
            </h3>
            {plots.length > 0 && (
              <Link
                href="/society-members/properties"
                className="text-xs font-bold text-[#43612B] hover:underline"
              >
                View All Details &rarr;
              </Link>
            )}
          </div>

          {isLoading && plots.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-5">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-4 sm:p-6 shadow-xs space-y-4 sm:space-y-5 animate-pulse">
                  <div className="flex items-center justify-between">
                    <div className="h-5 w-36 bg-slate-200/80 rounded-md" />
                    <div className="h-6 w-20 bg-slate-200/80 rounded-full" />
                  </div>
                  <div className="h-3 w-full bg-slate-200/80 rounded-full" />
                  <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                    <div className="h-8 bg-slate-200/80 rounded-lg" />
                    <div className="h-8 bg-slate-200/80 rounded-lg" />
                  </div>
                  <div className="h-10 w-full bg-slate-200/80 rounded-xl" />
                </div>
              ))}
            </div>
          ) : fetchError && plots.length === 0 ? (
            /* Network / server error on first load — show retry, not empty state */
            <div className="bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-6 sm:p-12 text-center space-y-3 sm:space-y-4 shadow-xs">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-red-50 text-red-400 flex items-center justify-center mx-auto">
                <XCircle className="w-7 h-7 sm:w-8 sm:h-8" />
              </div>
              <div className="max-w-md mx-auto space-y-1 sm:space-y-1.5">
                <h4 className="font-display font-bold text-base sm:text-lg text-[#151914]">
                  Could Not Load Properties
                </h4>
                <p className="text-xs text-[#6B7462] leading-relaxed">
                  {fetchError}
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => fetchDashboardData()}
                  className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#43612B] hover:bg-[#365222] text-white font-bold text-xs tracking-wide transition-colors"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : plots.length === 0 ? (
            /* Friendly Empty State for Zero Plots */
            <div className="bg-white rounded-2xl sm:rounded-3xl border border-black/[0.08] p-6 sm:p-12 text-center space-y-3 sm:space-y-4 shadow-xs">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#FAF9F5] border border-black/[0.06] text-[#6B7462] flex items-center justify-center mx-auto">
                <Home className="w-7 h-7 sm:w-8 sm:h-8 opacity-40" />
              </div>
              <div className="max-w-md mx-auto space-y-1 sm:space-y-1.5">
                <h4 className="font-display font-bold text-base sm:text-lg text-[#151914]">
                  No Properties Linked Yet
                </h4>
                <p className="text-xs text-[#6B7462] leading-relaxed">
                  No property files are currently associated with your member credentials.
                  If you recently booked a plot, file allotment is usually completed within 1-2 business days.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-3">
                <a
                  href={buildWhatsAppLink({ pageName: 'Member Dashboard', context: 'Member File Allotment Support' })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#43612B] hover:bg-[#365222] text-white font-bold text-xs tracking-wide transition-colors"
                >
                  Contact Admin Desk
                </a>
                <Link
                  href="/society-members"
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#FAF9F5] hover:bg-black/5 text-[#151914] font-semibold text-xs border border-black/[0.08] transition-colors"
                >
                  View Society Bylaws
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-6">
              {plots.map((plot) => (
                <PlotCard key={plot.id} plot={plot} />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

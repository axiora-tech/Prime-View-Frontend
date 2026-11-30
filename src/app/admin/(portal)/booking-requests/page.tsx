'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Inbox,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Info,
  Search,
  Filter,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  FileText,
  User,
  Phone,
  ShieldCheck,
  RotateCcw,
  Loader2,
  Eye,
  CreditCard,
  Receipt,
} from 'lucide-react';
import { AdminSession } from '@/lib/mock/types';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import {
  BookingRequestItem,
  getAllBookingRequests,
  approveBookingRequest,
  rejectBookingRequest,
} from '@/lib/dal/booking-requests';
import { getSignedStorageUrl } from '@/lib/dal/receipts';
import { formatCnic } from '@/lib/utils/cnic';
import { formatPhone } from '@/lib/utils/phone';
import { syncQueryToUrl, readUrlParam } from '@/lib/hooks/useInstantTableFilter';

export default function SuperAdminBookingRequestsPage() {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [requests, setRequests] = useState<BookingRequestItem[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<string>(() => readUrlParam('status', 'pending'));
  const [page, setPage] = useState<number>(() => readUrlParam('page', 1));
  const [pageSize] = useState<number>(15);
  const [total, setTotal] = useState<number>(0);
  const [pendingCount, setPendingCount] = useState<number>(0);

  const reqSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const statusFilterRef = useRef<string>(statusFilter);
  const pageRef = useRef<number>(page);

  useEffect(() => { statusFilterRef.current = statusFilter; }, [statusFilter]);
  useEffect(() => { pageRef.current = page; }, [page]);

  // Reject modal state
  const [rejectingRequest, setRejectingRequest] = useState<BookingRequestItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  // Approval modal state (F-21 Combined Super Admin Approval)
  const [approvingRequest, setApprovingRequest] = useState<BookingRequestItem | null>(null);
  const [approvalError, setApprovalError] = useState<string | null>(null);

  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Receipt preview modal state
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);

  const handleViewReceipt = async (req: BookingRequestItem) => {
    if (!req.receiptFileUrl) return;
    setLoadingReceiptId(req.id);
    try {
      let key = req.receiptFileUrl.trim();
      if (key.startsWith('http://') || key.startsWith('https://')) {
        try {
          const parsed = new URL(key);
          const parts = parsed.pathname.split('/');
          const idx = parts.findIndex((p) => p === 'receipts');
          if (idx !== -1) {
            key = parts.slice(idx + 1).join('/');
          }
        } catch {}
      }
      const res = await getSignedStorageUrl('receipts', key);
      if (res.ok && res.viewUrl) {
        setPreviewReceiptUrl(res.viewUrl);
      } else {
        setBannerMessage({ type: 'error', text: res.error || 'Unable to load receipt image from storage.' });
      }
    } catch {
      setBannerMessage({ type: 'error', text: 'Failed to retrieve signed receipt document URL.' });
    } finally {
      setLoadingReceiptId(null);
    }
  };

  useEffect(() => {
    const s = getActiveAdminSession();
    setSession(s);
  }, []);

  const fetchRequests = useCallback(async (customStatus?: string, customPage?: number) => {
    if (!session) return;
    if (session.role !== 'super_admin') {
      setLoading(false);
      return;
    }
    const targetStatus = customStatus !== undefined ? customStatus : statusFilterRef.current;
    const targetPage = customPage !== undefined ? customPage : pageRef.current;

    // Abort previous in-flight request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;
    const reqId = ++reqSeqRef.current;

    setLoading(true);
    try {
      const res = await getAllBookingRequests(session, {
        status: targetStatus === 'all' ? undefined : targetStatus,
        page: targetPage,
        pageSize,
      }, signal);

      if (reqId !== reqSeqRef.current || signal.aborted) return;
      if (res.error === 'REQUEST_ABORTED') return;

      if (res.ok) {
        setRequests(res.requests);
        setTotal(res.total);
        if (res.pendingCount !== undefined) {
          setPendingCount(res.pendingCount);
        }
      } else {
        setBannerMessage({ type: 'error', text: res.message || 'Failed to load booking requests.' });
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal.aborted) return;
      if (reqId !== reqSeqRef.current) return;
      setBannerMessage({ type: 'error', text: 'Error connecting to the server.' });
    } finally {
      if (reqId === reqSeqRef.current) {
        setHasLoadedOnce(true);
        setLoading(false);
      }
    }
  }, [session, pageSize]);

  useEffect(() => {
    if (session) {
      fetchRequests();
    }
  }, [session, fetchRequests]);

  // Live synchronization via BroadcastChannel
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('prime-view-sync');
      channel.onmessage = (event) => {
        const type = event?.data?.type;
        if (
          type === 'BOOKING_REQUEST_CREATED' ||
          type === 'BOOKING_REQUEST_APPROVED' ||
          type === 'BOOKING_REQUEST_REJECTED' ||
          type === 'BOOKING_REQUEST_CANCELLED' ||
          type === 'PLOT_BOOKED' ||
          type === 'PLOT_UNLOCKED' ||
          type === 'SYNC'
        ) {
          fetchRequests();
        }
      };
    } catch {}

    return () => {
      if (channel) channel.close();
    };
  }, [fetchRequests]);

  useEffect(() => {
    syncQueryToUrl({
      status: statusFilter,
      page,
    });
  }, [statusFilter, page]);

  const handleStatusChange = (st: string) => {
    if (loading && statusFilter === st) return;
    statusFilterRef.current = st;
    pageRef.current = 1;
    setStatusFilter(st);
    setPage(1);
    // Keep previous rows visible while loading (no blank table)
    fetchRequests(st, 1);
  };

  const handleOpenApproveModal = (req: BookingRequestItem) => {
    setApprovingRequest(req);
    setApprovalError(null);
  };

  const handleConfirmApprove = async () => {
    if (!session || !approvingRequest) return;
    setActionLoadingId(approvingRequest.id);
    setApprovalError(null);
    try {
      const res = await approveBookingRequest(session, approvingRequest.id);
      if (res.ok) {
        if (res.alreadyApproved) {
          setBannerMessage({
            type: 'info',
            text: `This request was already approved. Displaying existing booking (${res.bookingId || 'Confirmed'}).`,
          });
        } else {
          setBannerMessage({
            type: 'success',
            text: `Booking request for Plot ${approvingRequest.plotNumber} approved! Booking record created.`,
          });
        }
        setApprovingRequest(null);
        await fetchRequests();
      } else {
        // F-22: Atomic Plot Concurrency & Conflict Handling
        // On HTTP 409 Conflict (e.g. PLOT_ALREADY_BOOKED), display clear banner, close modal, and refresh background requests
        if (res.status === 409 || res.error === 'PLOT_ALREADY_BOOKED' || res.message?.includes('already booked')) {
          setBannerMessage({
            type: 'error',
            text: `Plot ${approvingRequest.plotNumber} is already booked or unavailable. Competing request remains pending.`,
          });
          setApprovingRequest(null);
          await fetchRequests();
        } else {
          setApprovalError(res.message || 'Approval failed.');
        }
      }
    } catch {
      setApprovalError('Network error approving request.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !rejectingRequest) return;
    if (!rejectionReason.trim()) {
      setRejectError('Please enter a rejection reason.');
      return;
    }

    setActionLoadingId(rejectingRequest.id);
    setRejectError(null);
    try {
      const res = await rejectBookingRequest(session, rejectingRequest.id, rejectionReason.trim());
      if (res.ok) {
        setBannerMessage({
          type: 'success',
          text: `Booking request for Plot ${rejectingRequest.plotNumber} rejected.`,
        });
        setRejectingRequest(null);
        setRejectionReason('');
        await fetchRequests();
      } else {
        setRejectError(res.message || 'Rejection failed.');
      }
    } catch {
      setRejectError('Network error rejecting request.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Helper: check if request is waiting > 48 hours
  const isOlderThan48Hours = (createdAt: string): boolean => {
    const diffMs = Date.now() - new Date(createdAt).getTime();
    return diffMs > 48 * 60 * 60 * 1000;
  };

  const totalPages = Math.ceil(total / pageSize) || 1;

  const canApprove =
    session?.role === 'super_admin' ||
    Boolean(session?.permissions?.can_approve_booking_requests) ||
    Boolean(session?.permissions?.can_book && session?.role !== 'sub_admin');

  if (session && !canApprove) {
    return (
      <div className="max-w-2xl mx-auto mt-12 bg-white rounded-2xl border border-rose-200 p-8 shadow-xs text-center">
        <h2 className="text-xl font-bold text-slate-900 mb-2 font-serif">Access Restricted</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Booking request approvals are restricted to authorized administrators. Staff can track their own submissions under My Requests.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header (Screen Only) */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs print:hidden">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Inbox className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 font-serif">Booking Requests</h1>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                  {pendingCount} Pending
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Review, approve, or reject plot bookings submitted by society officers.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Status Filter Tabs */}
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-bold gap-1 overflow-x-auto">
            {(['pending', 'all', 'approved', 'rejected', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                id={`booking-filter-${st}`}
                type="button"
                disabled={loading && statusFilter === st}
                onClick={() => handleStatusChange(st)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg capitalize transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {loading && statusFilter === st && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
                )}
                <span>{st}</span>
                {st === 'pending' && pendingCount > 0 ? ` (${pendingCount})` : ''}
              </button>
            ))}
          </div>
        </div>
      </div>

      {bannerMessage && (
        <div
          className={`p-4 rounded-xl text-xs font-medium flex items-center justify-between border print:hidden ${
            bannerMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : bannerMessage.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : bannerMessage.type === 'info' ? (
              <Info className="w-4 h-4 text-blue-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{bannerMessage.text}</span>
          </div>
          <button
            onClick={() => setBannerMessage(null)}
            className="text-slate-400 hover:text-slate-700 p-1 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Requests Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden" aria-busy={loading}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-3.5 px-4 min-w-[170px]">Plot</th>
                <th className="py-3.5 px-4 min-w-[180px]">Applicant</th>
                <th className="py-3.5 px-4 min-w-[180px]">Requested Price &amp; Reference</th>
                <th className="py-3.5 px-4 min-w-[140px]">Submitted By</th>
                <th className="py-3.5 px-4 min-w-[120px]">Submitted</th>
                <th className="py-3.5 px-4 min-w-[110px]">Status</th>
                <th className="py-3.5 px-4 text-right min-w-[120px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 print:divide-slate-300">
              {loading && !hasLoadedOnce && requests.length === 0 ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3 px-4"><div className="h-4 w-24 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-28 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-24 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-20 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-20 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-5 w-16 bg-slate-200 rounded-full" /></td>
                    <td className="py-3 px-4 text-right"><div className="h-7 w-16 bg-slate-200 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-xs text-slate-500 print:border print:border-slate-300">
                    <Inbox className="w-10 h-10 text-slate-300 mx-auto mb-2.5 print:hidden" />
                    <p className="font-semibold text-slate-700">No booking requests found</p>
                    <p className="text-slate-400 mt-1">There are currently no requests matching this filter.</p>
                  </td>
                </tr>
              ) : (
                requests.map((req) => {
                  const hasBaseline = req.officialPriceAtSubmission !== undefined && req.officialPriceAtSubmission !== null;
                  const officialBase = hasBaseline ? Number(req.officialPriceAtSubmission) : null;
                  const hasPriceChange = hasBaseline && officialBase !== req.price;
                  const isPending = req.status === 'pending';
                  const waitingOverdue = isPending && isOlderThan48Hours(req.createdAt);

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/60 transition print:break-inside-avoid">
                      {/* Plot info */}
                      <td className="py-3 px-4 print:py-2.5 print:px-3 print:border print:border-slate-300">
                        <div className="font-mono font-bold text-slate-900 text-sm whitespace-nowrap">
                          Plot {req.plotNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1 font-mono whitespace-nowrap">
                          <span className="whitespace-nowrap">{req.blockName || 'Sector'}</span>
                          <span>•</span>
                          <span className="whitespace-nowrap">{req.plotSize || 'N/A'}</span>
                        </div>
                      </td>

                      {/* Applicant */}
                      <td className="py-3 px-4 print:py-2.5 print:px-3 print:border print:border-slate-300">
                        <div className="font-bold text-slate-900">{req.customerName}</div>
                        <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1 whitespace-nowrap">
                          <Phone className="w-2.5 h-2.5 text-slate-400 shrink-0 print:hidden" />
                          <span>{formatPhone(req.customerPhone)}</span>
                        </div>
                        {req.customerCnic && (
                          <div className="text-[10px] text-slate-500 font-mono whitespace-nowrap">
                            CNIC: {formatCnic(req.customerCnic)}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-400">{req.customerCity}</div>
                      </td>

                      {/* Requested Price & Reference (Point 2: Price Changed Indicator) */}
                      <td className="py-3 px-4 print:py-2.5 print:px-3 print:border print:border-slate-300">
                        <div className="font-mono font-bold text-slate-900 text-xs whitespace-nowrap">
                          PKR {req.price.toLocaleString()}
                        </div>
                        {hasPriceChange && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono bg-amber-50 text-amber-800 border border-amber-300 print:bg-white">
                            <TrendingUp className="w-2.5 h-2.5 shrink-0 print:hidden" />
                            <span>
                              Price changed: Rs {officialBase?.toLocaleString()} → Rs {req.price.toLocaleString()}
                            </span>
                          </div>
                        )}
                        {!hasBaseline && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono bg-slate-100 text-slate-700 border border-slate-300 print:bg-white" title="Historical baseline was not recorded at submission">
                            <AlertTriangle className="w-2.5 h-2.5 text-slate-500 shrink-0 print:hidden" />
                            <span>Unrecorded Baseline</span>
                          </div>
                        )}
                        {req.priceChangeReason && (
                          <div className="mt-1 text-[10px] text-amber-900 bg-amber-50/70 border border-amber-200/80 px-1.5 py-0.5 rounded font-medium truncate max-w-[200px]" title={req.priceChangeReason}>
                            Reason: {req.priceChangeReason}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                          <FileText className="w-2.5 h-2.5 text-slate-400 shrink-0 print:hidden" />
                          <span className="truncate max-w-[160px] print:max-w-none print:whitespace-normal" title={req.paymentReference}>
                            {req.paymentReference || 'N/A'}
                          </span>
                        </div>
                        {/* Payment Method & Initial Payment Type */}
                        {(req.paymentMethod || req.initialPaymentType) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px]">
                            {req.paymentMethod && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium border border-slate-200">
                                <CreditCard className="w-2.5 h-2.5 text-slate-400 shrink-0 print:hidden" />
                                <span>{req.paymentMethod}</span>
                              </span>
                            )}
                            {req.initialPaymentType && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-medium border border-blue-200">
                                {req.initialPaymentType}
                              </span>
                            )}
                          </div>
                        )}
                        {/* Receipt Attachment / View Action */}
                        {req.receiptFileUrl && (
                          <div className="mt-1.5">
                            <button
                              type="button"
                              disabled={loadingReceiptId === req.id}
                              onClick={() => handleViewReceipt(req)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition cursor-pointer print:hidden"
                              title="Securely view attached payment receipt"
                            >
                              {loadingReceiptId === req.id ? (
                                <>
                                  <Loader2 className="w-2.5 h-2.5 text-emerald-600 animate-spin shrink-0" />
                                  <span>Loading...</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                  <span>View Receipt</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </td>

                      {/* Sub-Admin */}
                      <td className="py-3 px-4 print:py-2.5 print:px-3 print:border print:border-slate-300">
                        <div className="font-semibold text-slate-800 flex items-center gap-1 whitespace-nowrap">
                          <User className="w-3 h-3 text-slate-400 shrink-0 print:hidden" />
                          <span>{req.requestedByAdminName || 'Administrator'}</span>
                        </div>
                      </td>

                      {/* Submitted & Waiting tag */}
                      <td className="py-3 px-4 print:py-2.5 print:px-3 print:border print:border-slate-300">
                        <div className="text-slate-700 font-mono text-[11px] whitespace-nowrap">
                          {new Date(req.createdAt).toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="text-[10px] text-slate-400 whitespace-nowrap">
                          {new Date(req.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        {waitingOverdue && (
                          <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-300 animate-pulse print:animate-none">
                            <Clock className="w-2.5 h-2.5 text-rose-600 shrink-0 print:hidden" />
                            <span>Waiting 2+ days</span>
                          </span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4 print:py-2.5 print:px-3 print:border print:border-slate-300">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            req.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : req.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : req.status === 'rejected'
                              ? 'bg-rose-50 text-rose-800 border-rose-300'
                              : 'bg-slate-100 text-slate-700 border-slate-300'
                          }`}
                        >
                          {req.status}
                        </span>
                        {req.status === 'rejected' && req.rejectionReason && (
                          <div className="text-[10px] text-rose-700 mt-1 max-w-[160px] truncate print:max-w-none print:whitespace-normal" title={req.rejectionReason}>
                            Reason: {req.rejectionReason}
                          </div>
                        )}
                        {req.decidedByAdminName && (
                          <div className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
                            By: {req.decidedByAdminName}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right print:hidden">
                        {isPending ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={actionLoadingId === req.id}
                              onClick={() => handleOpenApproveModal(req)}
                              className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs shadow-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="Review and approve booking request"
                            >
                              <Check className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              disabled={actionLoadingId === req.id}
                              onClick={() => {
                                setRejectingRequest(req);
                                setRejectionReason('');
                                setRejectError(null);
                              }}
                              className="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 rounded-lg font-bold text-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="Reject booking request"
                            >
                              <X className="w-3 h-3" />
                              <span>Reject</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">No action</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {total > pageSize && (
          <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 print:hidden">
            <div>
              Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, total)} of {total} requests
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => {
                  const next = Math.max(1, page - 1);
                  pageRef.current = next;
                  setPage(next);
                  fetchRequests(statusFilterRef.current, next);
                }}
                aria-label="Previous page"
                className="p-1.5 rounded-lg border border-slate-900 bg-slate-900 text-white disabled:bg-slate-700 disabled:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-black transition shadow-xs cursor-pointer flex items-center justify-center"
              >
                <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
              </button>
              <span className="font-semibold text-slate-800">
                Page {page} of {totalPages}
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => {
                  const next = Math.min(totalPages, page + 1);
                  pageRef.current = next;
                  setPage(next);
                  fetchRequests(statusFilterRef.current, next);
                }}
                aria-label="Next page"
                className="p-1.5 rounded-lg border border-slate-900 bg-slate-900 text-white disabled:bg-slate-700 disabled:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-black transition shadow-xs cursor-pointer flex items-center justify-center"
              >
                <ChevronRight className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Combined Super Admin Approval Modal (F-21) */}
      {approvingRequest && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-serif font-bold text-base text-slate-900 flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>Confirm Booking Approval: Plot {approvingRequest.plotNumber}</span>
              </h3>
              <button
                type="button"
                onClick={() => setApprovingRequest(null)}
                disabled={actionLoadingId === approvingRequest.id}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {approvalError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{approvalError}</span>
                </div>
              )}

              {/* Plot & Applicant Snapshot */}
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Applicant</span>
                  <span className="font-bold text-slate-800">{approvingRequest.customerName}</span>
                  <span className="text-[11px] text-slate-500 block font-mono">{formatPhone(approvingRequest.customerPhone)}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Submitted By</span>
                  <span className="font-bold text-slate-800">{approvingRequest.requestedByAdminName || 'Society Officer'}</span>
                  <span className="text-[11px] text-slate-500 block">
                    {new Date(approvingRequest.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                </div>
              </div>

              {/* Price Details */}
              {(() => {
                const hasBaseline = approvingRequest.officialPriceAtSubmission !== undefined && approvingRequest.officialPriceAtSubmission !== null;
                const officialBase = hasBaseline ? Number(approvingRequest.officialPriceAtSubmission) : null;
                const isDifferent = hasBaseline && officialBase !== approvingRequest.price;
                const diff = hasBaseline ? approvingRequest.price - officialBase! : 0;
                const pct = hasBaseline && officialBase! > 0 ? ((Math.abs(diff) / officialBase!) * 100).toFixed(1) : '0';

                return (
                  <div className="space-y-3">
                    <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Official Society Price at Submission:</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {hasBaseline ? `PKR ${officialBase!.toLocaleString()}` : 'Unrecorded / Legacy Baseline'}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-900 font-bold">
                        <span>Proposed Booking Price:</span>
                        <span className="font-mono font-bold text-emerald-800">
                          PKR {approvingRequest.price.toLocaleString()}
                        </span>
                      </div>

                      {hasBaseline && isDifferent && (
                        <div className={`flex justify-between font-bold text-[11px] pt-1.5 border-t border-slate-100 ${diff < 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                          <span>Price Adjustment:</span>
                          <span className="font-mono">
                            {diff < 0 ? `- PKR ${Math.abs(diff).toLocaleString()}` : `+ PKR ${diff.toLocaleString()}`} ({pct}% {diff < 0 ? 'reduction' : 'increase'})
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Justification reason if provided */}
                    {approvingRequest.priceChangeReason && (
                      <div className="p-3 bg-amber-50/60 border border-amber-200/80 rounded-2xl text-xs space-y-1">
                        <span className="text-[10px] uppercase font-bold text-amber-800 block">Officer Justification:</span>
                        <p className="text-amber-900 italic font-medium">"{approvingRequest.priceChangeReason}"</p>
                      </div>
                    )}

                    {/* Unverifiable Baseline Warning */}
                    {!hasBaseline ? (
                      <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-2xl text-xs text-rose-900 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Unverifiable Historical Baseline</p>
                          <p className="text-[11px] mt-0.5 text-rose-800 leading-relaxed">
                            Historical submission price was not recorded for this legacy request. Per security policy, approval is blocked to prevent approving against an unverifiable baseline. Please review with the applicant and resubmit or reject.
                          </p>
                        </div>
                      </div>
                    ) : isDifferent ? (
                      <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl text-xs text-amber-900 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Combined Approval Notice (F-21)</p>
                          <p className="text-[11px] mt-0.5 text-amber-800 leading-relaxed">
                            Approving this request will atomically <strong>create the official customer booking</strong> AND <strong>update the society master inventory plot price</strong> to PKR {approvingRequest.price.toLocaleString()}.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-900 flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Price matches authoritative inventory. Approving will create the official booking.</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setApprovingRequest(null)}
                  disabled={actionLoadingId === approvingRequest.id}
                  className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 cursor-pointer transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApprove}
                  disabled={actionLoadingId === approvingRequest.id || approvingRequest.officialPriceAtSubmission === null || approvingRequest.officialPriceAtSubmission === undefined}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {actionLoadingId === approvingRequest.id ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Approving...</span>
                    </>
                  ) : approvingRequest.officialPriceAtSubmission === null || approvingRequest.officialPriceAtSubmission === undefined ? (
                    <span>Cannot Approve (Unverified Baseline)</span>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm Combined Approval</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectingRequest && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-serif font-bold text-base text-slate-900 flex items-center gap-2">
                <XCircle className="w-4 h-4 text-rose-600" />
                <span>Reject Booking Request: Plot {rejectingRequest.plotNumber}</span>
              </h3>
              <button
                onClick={() => setRejectingRequest(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReject} className="p-5 space-y-4">
              {rejectError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{rejectError}</span>
                </div>
              )}

              <p className="text-xs text-slate-600">
                Rejecting this request will release the lock on Plot <strong>{rejectingRequest.plotNumber}</strong> and return it to the available inventory (or restore active reservation).
              </p>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Reason for Rejection <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="e.g. Invalid downpayment reference, price mismatch, or applicant unreachable..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-rose-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRejectingRequest(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId === rejectingRequest.id}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {actionLoadingId === rejectingRequest.id ? (
                    <span>Rejecting...</span>
                  ) : (
                    <>
                      <X className="w-3.5 h-3.5" />
                      <span>Confirm Rejection</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Preview Modal */}
      {previewReceiptUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setPreviewReceiptUrl(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-slate-800 text-sm">Payment Receipt Preview</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceiptUrl(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Close receipt preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-100/60 flex items-center justify-center min-h-[300px]">
              {previewReceiptUrl.toLowerCase().includes('.pdf') || previewReceiptUrl.startsWith('data:application/pdf') ? (
                <iframe
                  src={previewReceiptUrl}
                  title="Payment Receipt PDF"
                  className="w-full h-[70vh] rounded-xl border border-slate-200 bg-white shadow-xs"
                />
              ) : (
                <img
                  src={previewReceiptUrl}
                  alt="Payment Receipt"
                  className="max-h-[70vh] w-auto max-w-full object-contain rounded-xl shadow-xs border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

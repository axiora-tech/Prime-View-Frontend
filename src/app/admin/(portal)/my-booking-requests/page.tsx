'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Send,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  X,
  ChevronLeft,
  ChevronRight,
  FileText,
  Phone,
  Trash2,
  Loader2,
} from 'lucide-react';
import { AdminSession } from '@/lib/mock/types';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import {
  BookingRequestItem,
  getMyBookingRequests,
  cancelBookingRequest,
} from '@/lib/dal/booking-requests';
import { formatCnic } from '@/lib/utils/cnic';

export default function MyBookingRequestsPage() {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [requests, setRequests] = useState<BookingRequestItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<string>('pending');
  const [page, setPage] = useState<number>(1);
  const [pageSize] = useState<number>(15);
  const [total, setTotal] = useState<number>(0);
  const [pendingCount, setPendingCount] = useState<number>(0);

  const reqSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const statusFilterRef = useRef<string>(statusFilter);
  const pageRef = useRef<number>(page);

  useEffect(() => { statusFilterRef.current = statusFilter; }, [statusFilter]);
  useEffect(() => { pageRef.current = page; }, [page]);

  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const s = getActiveAdminSession();
    setSession(s);
  }, []);

  const fetchRequests = useCallback(async (customStatus?: string, customPage?: number) => {
    if (!session) return;
    const targetStatus = customStatus !== undefined ? customStatus : statusFilterRef.current;
    const targetPage = customPage !== undefined ? customPage : pageRef.current;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;
    const reqId = ++reqSeqRef.current;

    setLoading(true);
    try {
      const res = await getMyBookingRequests(session, {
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
        setBannerMessage({ type: 'error', text: res.message || 'Failed to load your requests.' });
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal.aborted) return;
      if (reqId !== reqSeqRef.current) return;
      setBannerMessage({ type: 'error', text: 'Error connecting to the server.' });
    } finally {
      if (reqId === reqSeqRef.current) {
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

  const handleStatusChange = (st: string) => {
    if (loading && statusFilter === st) return;
    statusFilterRef.current = st;
    pageRef.current = 1;
    setStatusFilter(st);
    setPage(1);
    fetchRequests(st, 1);
  };

  const handleCancel = async (req: BookingRequestItem) => {
    if (!session) return;
    if (!window.confirm(`Are you sure you want to cancel the booking request for Plot ${req.plotNumber}? This will release the hold on the plot.`)) {
      return;
    }

    setActionLoadingId(req.id);
    setBannerMessage(null);
    try {
      const res = await cancelBookingRequest(session, req.id);
      if (res.ok) {
        setBannerMessage({
          type: 'success',
          text: `Booking request for Plot ${req.plotNumber} cancelled successfully. Hold released.`,
        });
        await fetchRequests();
      } else {
        setBannerMessage({ type: 'error', text: res.message || 'Failed to cancel request.' });
      }
    } catch {
      setBannerMessage({ type: 'error', text: 'Network error cancelling request.' });
    } finally {
      setActionLoadingId(null);
    }
  };

  const totalPages = Math.ceil(total / pageSize) || 1;

  const hasBookingAccess = session?.role === 'super_admin' || Boolean(
    session?.permissions?.can_reserve && session?.permissions?.can_book
  );

  if (session && !hasBookingAccess) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl border border-rose-200 shadow-sm max-w-lg mx-auto mt-12">
        <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto mb-3">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 font-serif">403 — Access Forbidden</h2>
        <p className="text-xs text-slate-600 mt-2">
          You do not have Booking permission to view My Booking Requests. Please contact an Administrator if you need access.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Send className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 font-serif">My Booking Requests</h1>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                  {pendingCount} Pending
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Track status of plot booking requests submitted for approval.
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-bold gap-1 overflow-x-auto">
          {(['pending', 'all', 'approved', 'rejected', 'cancelled'] as const).map((st) => (
            <button
              key={st}
              id={`my-booking-filter-${st}`}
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

      {bannerMessage && (
        <div
          className={`p-4 rounded-xl text-xs font-medium flex items-center justify-between border ${
            bannerMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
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

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden" aria-busy={loading}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-3.5 px-4 min-w-[140px]">Plot</th>
                <th className="py-3.5 px-4 min-w-[180px]">Applicant</th>
                <th className="py-3.5 px-4 min-w-[180px]">Requested Price &amp; Reference</th>
                <th className="py-3.5 px-4 min-w-[120px]">Submitted Date</th>
                <th className="py-3.5 px-4 min-w-[110px]">Status</th>
                <th className="py-3.5 px-4 text-right min-w-[100px]">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && requests.length === 0 ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3 px-4"><div className="h-4 w-24 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-28 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-24 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-20 bg-slate-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-5 w-16 bg-slate-200 rounded-full" /></td>
                    <td className="py-3 px-4 text-right"><div className="h-7 w-16 bg-slate-200 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-xs text-slate-500">
                    <Send className="w-10 h-10 text-slate-300 mx-auto mb-2.5" />
                    <p className="font-semibold text-slate-700">No requests found</p>
                    <p className="text-slate-400 mt-1">You have no booking requests matching this status filter.</p>
                  </td>
                </tr>
              ) : (
                requests.map((req) => {
                  const isPending = req.status === 'pending';

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/60 transition">
                      {/* Plot */}
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-slate-900 text-sm">
                          Plot {req.plotNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {req.blockName} • {req.plotSize || 'N/A'}
                        </div>
                      </td>

                      {/* Applicant */}
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{req.customerName}</div>
                        <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                          <Phone className="w-2.5 h-2.5 text-slate-400" />
                          <span>{req.customerPhone}</span>
                        </div>
                        {req.customerCnic && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            CNIC: {formatCnic(req.customerCnic)}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-400">{req.customerCity}</div>
                      </td>

                      {/* Price & Ref */}
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-slate-900 text-xs">
                          PKR {req.price.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                          <FileText className="w-2.5 h-2.5 text-slate-400" />
                          <span className="truncate max-w-[160px]" title={req.paymentReference}>
                            {req.paymentReference}
                          </span>
                        </div>
                      </td>

                      {/* Date */}
                      <td className="py-3 px-4">
                        <div className="text-slate-700 font-mono text-[11px]">
                          {new Date(req.createdAt).toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(req.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4">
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
                          <div className="text-[10px] text-rose-700 mt-1 max-w-[180px] truncate" title={req.rejectionReason}>
                            Reason: {req.rejectionReason}
                          </div>
                        )}
                        {req.status === 'approved' && req.bookingId && (
                          <div className="text-[10px] text-emerald-700 font-mono mt-0.5">
                            Booked ({req.bookingId.slice(0, 10)}...)
                          </div>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 text-right">
                        {isPending ? (
                          <button
                            type="button"
                            disabled={actionLoadingId === req.id}
                            onClick={() => handleCancel(req)}
                            className="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 rounded-lg font-bold text-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50 ml-auto"
                            title="Cancel booking request and release plot hold"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Cancel</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
              </tbody>
            </table>
          </div>

        {/* Pagination */}
        {total > pageSize && (
          <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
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
    </div>
  );
}

'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileCheck,
  ShieldCheck,
  ShieldAlert,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  Search,
  Filter,
  Eye,
  Check,
  X,
  Building2,
  CreditCard,
  Printer,
  ExternalLink,
  Receipt,
  FileText,
  Lock,
  Loader2,
  PlusCircle,
} from 'lucide-react';
import { AdminSession, ReceiptSubmission, ReceiptStatus } from '@/lib/mock/types';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import Link from 'next/link';
import {
  getAdminReceipts,
  verifyReceipt,
  rejectReceipt,
  getReceiptFileUrl,
  getManualReceipts,
  cancelManualReceipt,
  ManualReceiptRecord,
} from '@/lib/dal/receipts';
import { AdminTableSkeleton } from '@/components/ui/skeleton';
import { getCache, setCache, reconcileItems, clearCachePrefix } from '@/lib/dal/apiCache';
import { AdminTableShell } from '@/components/admin/table/AdminTableShell';
import { runLane1, runLane2, enqueueLane2 } from '@/lib/requestLanes';
import { AdminActionToast } from '@/components/admin/AdminActionToast';
import { toSafeErrorMessage } from '@/lib/safeError';
import { RecordManualPaymentModal } from '@/components/admin/RecordManualPaymentModal';

const PAGE_SIZE = 10;

import {
  OfficialA4PaymentSlip,
  buildSlipDataFromSubmission,
  stripRoleFromOfficerName,
} from '@/components/receipts/OfficialA4PaymentSlip';

export default function AdminReceiptsPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState<boolean>(false);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [receipts, setReceipts] = useState<ReceiptSubmission[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<'all' | ReceiptStatus | 'manual'>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Manual receipts state
  const [manualReceipts, setManualReceipts] = useState<ManualReceiptRecord[]>([]);
  const [activeManualSlip, setActiveManualSlip] = useState<ManualReceiptRecord | null>(null);
  const [cancelModalManualReceipt, setCancelModalManualReceipt] = useState<ManualReceiptRecord | null>(null);
  const [cancelManualReason, setCancelManualReason] = useState<string>('');
  const [isCancellingManual, setIsCancellingManual] = useState<boolean>(false);
  const [cancelManualError, setCancelManualError] = useState<string | null>(null);

  // Modals
  const [isManualPaymentOpen, setIsManualPaymentOpen] = useState(false);
  const [activeSlip, setActiveSlip] = useState<ReceiptSubmission | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptSubmission | null>(null);
  const [cardSlipErrors, setCardSlipErrors] = useState<Record<string, string>>({});
  const [rejectModalReceipt, setRejectModalReceipt] = useState<ReceiptSubmission | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [assignStrike, setAssignStrike] = useState(false);
  const [strikeReason, setStrikeReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [loadingPhotoReceiptId, setLoadingPhotoReceiptId] = useState<string | null>(null);
  const [bottomNotice, setBottomNotice] = useState<{
    id: string;
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Drift modal state
  const [driftReceipt, setDriftReceipt] = useState<ReceiptSubmission | null>(null);
  const [driftNewPreview, setDriftNewPreview] = useState<any>(null);

  // Action in-progress states
  const [approvingReceiptId, setApprovingReceiptId] = useState<string | null>(null);
  const [approvedSuccessId, setApprovedSuccessId] = useState<string | null>(null);
  const [decliningReceiptId, setDecliningReceiptId] = useState<string | null>(null);
  const [rejectModalError, setRejectModalError] = useState<string | null>(null);

  const reqIdRef = React.useRef(0);
  const [searchInput, setSearchInput] = useState('');

  const pageRef = React.useRef(page);
  const statusRef = React.useRef(statusFilter);
  const searchRef = React.useRef(searchQuery);
  useEffect(() => { pageRef.current = page; }, [page]);
  useEffect(() => { statusRef.current = statusFilter; }, [statusFilter]);
  useEffect(() => { searchRef.current = searchQuery; }, [searchQuery]);

  // Bottom notice auto-clear
  useEffect(() => {
    if (bottomNotice && bottomNotice.type === 'success') {
      const t = setTimeout(() => {
        setBottomNotice((curr) => (curr?.type === 'success' ? null : curr));
      }, 5000);
      return () => clearTimeout(t);
    }
  }, [bottomNotice]);

  // Escape key listener to close Bank Slip image modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewImage) {
        setPreviewImage(null);
        setPreviewReceipt(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewImage]);

  const loadData = useCallback(
    async (
      currentSession: AdminSession,
      p = 1,
      st: 'all' | ReceiptStatus | 'manual' = 'pending',
      search = '',
      isBackground = false
    ) => {
      const isSuper = currentSession.role === 'super_admin';
      const hasAuth = Boolean(currentSession.permissions?.can_verify_receipts);

      if (!isSuper && !hasAuth) {
        setLoading(false);
        return;
      }

      if (st === 'manual') {
        const currentReq = ++reqIdRef.current;
        if (!isBackground) setLoading(true);
        try {
          const res = await getManualReceipts(currentSession, {
            page: p,
            pageSize: PAGE_SIZE,
            search,
            status: 'all',
          });
          if (currentReq !== reqIdRef.current || statusRef.current !== 'manual') return;
          if (res.ok && res.data) {
            setManualReceipts(res.data.receipts || []);
            setTotalCount(res.data.total || 0);
          } else {
            setManualReceipts([]);
            setTotalCount(0);
          }
        } catch {
          if (currentReq === reqIdRef.current) {
            setManualReceipts([]);
            setTotalCount(0);
          }
        } finally {
          if (currentReq === reqIdRef.current && !isBackground) {
            setHasLoadedOnce(true);
            setLoading(false);
          }
        }
        return;
      }

      const adminId = currentSession.adminId || 'admin';
      const cacheKey = `/receipts:${adminId}:page=${p}:size=${PAGE_SIZE}:status=${st}:search=${search || ''}`;

      if (!isBackground) {
        const cached = getCache<{ receipts: ReceiptSubmission[], totalCount: number }>(cacheKey, true);
        if (cached) {
          setReceipts(cached.receipts);
          setTotalCount(cached.totalCount);
          setLoading(false);
        } else {
          setLoading(true);
        }
      }

      const currentReq = ++reqIdRef.current;
      const fetcher = async (signal?: AbortSignal) => {
        return await getAdminReceipts(currentSession, st, p, PAGE_SIZE, search, signal);
      };

      try {
        let res: any;
        if (isBackground) {
          res = await runLane2({
            screen: 'receipts',
            key: cacheKey,
            isRefresh: true,
            fn: fetcher,
          });
        } else {
          res = await runLane1({
            screen: 'receipts',
            key: cacheKey,
            fn: fetcher,
          });
        }

        if (!res || currentReq !== reqIdRef.current || st !== statusRef.current) return;
        if (res.error === 'REQUEST_ABORTED') return;

        if (res.ok) {
          setReceipts(res.receipts || []);
          setTotalCount(res.totalCount || 0);
          setCache(cacheKey, { receipts: res.receipts || [], totalCount: res.totalCount || 0 });

          // Prefetch next page into cache if next page exists using Lane 2
          const totalPages = Math.ceil((res.totalCount || 0) / PAGE_SIZE);
          if (p < totalPages && (isSuper || hasAuth)) {
            const nextP = p + 1;
            const nextKey = `/receipts:${adminId}:page=${nextP}:size=${PAGE_SIZE}:status=${st}:search=${search || ''}`;
            if (!getCache(nextKey, false)) {
              enqueueLane2(
                async (signal) => {
                  const nextRes = await getAdminReceipts(currentSession, st, nextP, PAGE_SIZE, search, signal);
                  if (nextRes.ok) {
                    setCache(nextKey, { receipts: nextRes.receipts || [], totalCount: nextRes.totalCount || 0 });
                  }
                  return nextRes;
                },
                nextKey,
                'receipts'
              );
            }
          }
        }
      } catch (err: any) {
        if (err?.message === 'REQUEST_SUPERSEDED') return;
        if (currentReq !== reqIdRef.current) return;
      } finally {
        if (currentReq === reqIdRef.current && !isBackground) {
          setHasLoadedOnce(true);
          setLoading(false);
        }
      }
    },
    []
  );

  const handleStatusFilterChange = (newStatus: 'all' | ReceiptStatus | 'manual') => {
    if (newStatus === statusFilter) return;
    setStatusFilter(newStatus);
    statusRef.current = newStatus;
    setPage(1);
    const s = session || getActiveAdminSession();
    if (s) {
      if (newStatus === 'manual') {
        setReceipts([]);
        setLoading(true);
        loadData(s, 1, 'manual', searchInput, false);
        return;
      }
      const adminId = s.adminId || 'admin';
      const cacheKey = `/receipts:${adminId}:page=1:size=${PAGE_SIZE}:status=${newStatus}:search=${searchInput || ''}`;
      const cached = getCache<{ receipts: ReceiptSubmission[], totalCount: number }>(cacheKey, true);
      if (cached) {
        setReceipts(cached.receipts);
        setTotalCount(cached.totalCount);
        setLoading(false);
      } else {
        setReceipts([]);
        setLoading(true);
      }
      loadData(s, 1, newStatus, searchInput, false);
    }
  };

  const handleConfirmCancelManual = async () => {
    if (!cancelModalManualReceipt || !session || !cancelManualReason.trim()) return;
    setIsCancellingManual(true);
    setCancelManualError(null);
    try {
      const idempotencyKey =
        typeof window !== 'undefined' && window.crypto?.randomUUID
          ? window.crypto.randomUUID()
          : `cancel-${Date.now()}`;
      const res = await cancelManualReceipt(
        session,
        cancelModalManualReceipt.id,
        cancelManualReason.trim(),
        idempotencyKey
      );
      if (!res.ok || !res.receipt) {
        setCancelManualError(res.message || res.error || 'Failed to cancel receipt.');
        return;
      }
      setManualReceipts((prev) =>
        prev.map((r) => (r.id === res.receipt!.id ? res.receipt! : r))
      );
      setBottomNotice({
        id: `cancel-${res.receipt.id}`,
        type: 'success',
        message: `Manual receipt #${res.receipt.slipNumber} cancelled successfully.`,
      });
      setCancelModalManualReceipt(null);
      setCancelManualReason('');
    } catch (err: any) {
      setCancelManualError(err.message || 'Failed to cancel receipt.');
    } finally {
      setIsCancellingManual(false);
    }
  };

  // Search input debounce (fires once per search change)
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== searchRef.current) {
        setSearchQuery(searchInput);
        setPage(1);
        if (session) {
          loadData(session, 1, statusRef.current, searchInput, false);
        }
      }
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, session, loadData]);

  useEffect(() => {
    setMounted(true);
    const cur = getActiveAdminSession();
    if (!cur) {
      router.push('/admin/login');
      return;
    }
    setSession(cur);
    loadData(cur, 1, 'pending', '', false);

    // Auto-refresh via polling using Lane 2
    const intervalId = setInterval(() => {
      const latestSession = getActiveAdminSession();
      if (latestSession && searchRef.current === '' && statusRef.current === 'pending') {
        loadData(latestSession, pageRef.current, statusRef.current, '', true);
      }
    }, 30000);

    return () => clearInterval(intervalId);
  }, [router, loadData]);

  // Real-time synchronization via BroadcastChannel: add single saved row or remove moved rows without full reload
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const channel = new BroadcastChannel('prime-view-sync');

    channel.onmessage = (event) => {
      const data = event.data;
      if (!data) return;

      if (data.type === 'RECEIPT_SUBMITTED' && data.receipt) {
        // Real-time: member upload appears on admin pending only after saved in DB (add that single saved row without reloading all)
        if (statusRef.current === 'pending' || statusRef.current === 'all') {
          setReceipts((prev) => {
            if (prev.some((r) => r.id === data.receipt.id)) return prev;
            return [data.receipt, ...prev];
          });
          setTotalCount((prev) => prev + 1);
        }
      } else if (data.type === 'RECEIPT_VERIFIED' && data.receiptId) {
        if (statusRef.current === 'pending') {
          setReceipts((prev) => prev.filter((r) => r.id !== data.receiptId));
          setTotalCount((prev) => Math.max(0, prev - 1));
        } else if (statusRef.current === 'verified' && data.receipt) {
          setReceipts((prev) => {
            if (prev.some((r) => r.id === data.receipt.id)) {
              return prev.map((r) => (r.id === data.receipt.id ? { ...r, ...data.receipt } : r));
            }
            return [data.receipt, ...prev];
          });
          setTotalCount((prev) => prev + 1);
        }
      } else if (data.type === 'RECEIPT_CANCELLED' && data.receiptId) {
        if (statusRef.current === 'pending' || statusRef.current === 'verified') {
          setReceipts((prev) => prev.filter((r) => r.id !== data.receiptId));
          setTotalCount((prev) => Math.max(0, prev - 1));
        } else if (statusRef.current === 'cancelled' && data.receipt) {
          setReceipts((prev) => {
            if (prev.some((r) => r.id === data.receipt.id)) {
              return prev.map((r) => (r.id === data.receipt.id ? { ...r, ...data.receipt } : r));
            }
            return [data.receipt, ...prev];
          });
          setTotalCount((prev) => prev + 1);
        }
      } else if (data.type === 'RECEIPT_REJECTED' && data.receiptId) {
        if (statusRef.current === 'pending') {
          setReceipts((prev) => prev.filter((r) => r.id !== data.receiptId));
          setTotalCount((prev) => Math.max(0, prev - 1));
        } else if (statusRef.current === 'rejected' && data.receipt) {
          setReceipts((prev) => {
            if (prev.some((r) => r.id === data.receipt.id)) {
              return prev.map((r) => (r.id === data.receipt.id ? { ...r, ...data.receipt } : r));
            }
            return [data.receipt, ...prev];
          });
          setTotalCount((prev) => prev + 1);
        }
      }
    };

    return () => {
      channel.close();
    };
  }, []);

  // Flash feedback auto-clear
  useEffect(() => {
    if (feedback) {
      const t = setTimeout(() => setFeedback(null), 4500);
      return () => clearTimeout(t);
    }
  }, [feedback]);

  const handleViewSlipImage = async (receiptId: string) => {
    const target = receipts.find((r) => r.id === receiptId) || null;
    setPreviewReceipt(target);
    setLoadingPhotoReceiptId(receiptId);
    setCardSlipErrors((prev) => {
      const next = { ...prev };
      delete next[receiptId];
      return next;
    });
    try {
      const res = await runLane1({
        screen: 'receipt-slip',
        fn: async (signal) => getReceiptFileUrl(receiptId, signal),
      });
      if (res.ok && res.fileUrl) {
        setPreviewImage(res.fileUrl);
      } else {
        const errorMsg = toSafeErrorMessage(res.error || 'Bank slip file is missing or inaccessible from storage.');
        setCardSlipErrors((prev) => ({ ...prev, [receiptId]: errorMsg }));
        setBottomNotice({
          id: receiptId,
          type: 'error',
          message: errorMsg,
        });
      }
    } catch (err: any) {
      if (err?.message !== 'REQUEST_SUPERSEDED') {
        const errorMsg = err?.message || 'Storage link failed or bank slip is inaccessible.';
        setCardSlipErrors((prev) => ({ ...prev, [receiptId]: errorMsg }));
        setBottomNotice({
          id: receiptId,
          type: 'error',
          message: errorMsg,
        });
      }
    } finally {
      setLoadingPhotoReceiptId(null);
    }
  };

  // Map of active idempotency keys per receipt verification action
  const idempotencyKeysRef = React.useRef<Map<string, string>>(new Map());

  const handleVerify = async (receiptId: string, confirmPreviewDrift = false) => {
    if (!session || approvingReceiptId || decliningReceiptId) return;
    setApprovingReceiptId(receiptId);

    // Reuse existing key if retrying this approval click; otherwise generate a new UUID once per click
    let idempotencyKey = idempotencyKeysRef.current.get(receiptId);
    if (!idempotencyKey) {
      idempotencyKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `idemp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      idempotencyKeysRef.current.set(receiptId, idempotencyKey);
    }

    try {
      const res = await runLane1({
        screen: 'receipts',
        isSave: true,
        fn: async () => verifyReceipt(session, receiptId, undefined, confirmPreviewDrift, idempotencyKey),
      });
      if (res.ok && res.receipt) {
        idempotencyKeysRef.current.delete(receiptId);
        setApprovedSuccessId(receiptId);
        const slipNumber = res.receipt.slip?.slipNumber || (res.receipt as any).slipNumber || 'PV-SLIP';
        setBottomNotice({
          id: receiptId,
          type: 'success',
          message: `Official Slip #${slipNumber} was generated successfully!`,
        });

        // Remove from pending immediately upon server response without full reload
        if (statusRef.current === 'pending') {
          setReceipts((prev) => prev.filter((r) => r.id !== receiptId));
          setTotalCount((prev) => Math.max(0, prev - 1));
        } else if (statusRef.current === 'verified' || statusRef.current === 'all') {
          setReceipts((prev) =>
            prev.map((r) => (r.id === receiptId ? { ...r, ...res.receipt, status: 'verified' as const } : r))
          );
        } else {
          setReceipts((prev) => prev.filter((r) => r.id !== receiptId));
          setTotalCount((prev) => Math.max(0, prev - 1));
        }

        clearCachePrefix('/receipts:');
        setDriftReceipt(null);
        setDriftNewPreview(null);
        setActiveSlip(res.receipt);
      } else {
        if (res.error === 'PREVIEW_DRIFT') {
          setBottomNotice(null);
          const rec = receipts.find((r) => r.id === receiptId);
          if (rec) {
            setDriftReceipt(rec);
            setDriftNewPreview(res.newPreview);
          }
        } else {
          const errMessage = toSafeErrorMessage(res.message || res.error || 'Failed to verify receipt.');
          setBottomNotice({
            id: receiptId,
            type: 'error',
            message: errMessage,
          });
        }
      }
    } catch (err: any) {
      if (err?.message !== 'REQUEST_SUPERSEDED') {
        setBottomNotice({
          id: receiptId,
          type: 'error',
          message: err?.message || 'An unexpected error occurred during verification.',
        });
      }
    } finally {
      setApprovingReceiptId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !rejectModalReceipt || approvingReceiptId || decliningReceiptId) return;

    const trimmedReason = rejectionReason.trim();
    if (!trimmedReason) {
      setRejectModalError('Please specify the reason for declining.');
      return;
    }

    const targetId = rejectModalReceipt.id;
    const memberName = rejectModalReceipt.customerName || (rejectModalReceipt as any).customer?.fullName || 'Member';
    const plotNumber = rejectModalReceipt.plotNumber || (rejectModalReceipt as any).plot?.plotNumber || '';

    setDecliningReceiptId(targetId);
    setRejectModalError(null);

    try {
      const res = await runLane1({
        screen: 'receipts',
        isSave: true,
        fn: async () => rejectReceipt(session, targetId, {
          reason: trimmedReason,
          assignStrike,
          strikeReason: strikeReason.trim() || trimmedReason,
        }),
      });

      if (res.ok) {
        const strikeMsg = res.strikeAssigned ? ' A compliance strike was assigned to the member.' : '';
        const successMsg = `Receipt for ${memberName}${plotNumber ? ` and Plot ${plotNumber}` : ''} was declined.${strikeMsg}`;

        // Show one notice and update card immediately from server's answer
        setBottomNotice({
          id: targetId,
          type: 'success',
          message: successMsg,
        });

        // The card leaves Pending Verification immediately upon server response without full reload
        if (statusRef.current === 'pending') {
          setReceipts((prev) => prev.filter((r) => r.id !== targetId));
          setTotalCount((prev) => Math.max(0, prev - 1));
        } else if (statusRef.current === 'rejected' || statusRef.current === 'all') {
          setReceipts((prev) =>
            prev.map((r) =>
              r.id === targetId
                ? {
                  ...r,
                  status: 'rejected' as const,
                  rejectionReason: trimmedReason,
                  customerStrikeCount: res.strikeAssigned
                    ? ((r as any).customerStrikeCount ?? (r as any).customer?.strikeCount ?? 0) + 1
                    : ((r as any).customerStrikeCount ?? (r as any).customer?.strikeCount ?? 0),
                }
                : r
            )
          );
        } else {
          setReceipts((prev) => prev.filter((r) => r.id !== targetId));
          setTotalCount((prev) => Math.max(0, prev - 1));
        }

        clearCachePrefix('/receipts:');

        // Close decline modal window
        setRejectModalReceipt(null);
        setRejectionReason('');
        setAssignStrike(false);
        setStrikeReason('');
        setRejectModalError(null);
      } else {
        const errMsg = toSafeErrorMessage(res.message || res.error || 'Failed to decline receipt.');
        setRejectModalError(errMsg);
        setBottomNotice({
          id: targetId,
          type: 'error',
          message: errMsg,
        });
      }
    } catch (err: any) {
      if (err?.message !== 'REQUEST_SUPERSEDED') {
        const errMsg = toSafeErrorMessage(err?.message || 'Something went wrong. Please try again.');
        setRejectModalError(errMsg);
        setBottomNotice({
          id: targetId,
          type: 'error',
          message: errMsg,
        });
      }
    } finally {
      setDecliningReceiptId(null);
    }
  };

  const formatPKR = (amount: number) =>
    new Intl.NumberFormat('en-PK', {
      style: 'currency',
      currency: 'PKR',
      maximumFractionDigits: 0,
    }).format(amount);

  if (!mounted || !session) {
    return null;
  }

  // Authorization Guard (Receipt Verification Authority)
  const isSuper = session?.role === 'super_admin';
  const hasAuth = Boolean(session?.permissions?.can_verify_receipts);

  if (!isSuper && !hasAuth) {
    return (
      <div className="max-w-2xl mx-auto mt-12 bg-white rounded-2xl border border-rose-200 p-8 shadow-sm text-center">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2 font-serif">
          Access Restricted: Receipt Verification Authority Required
        </h2>
        <p className="text-sm text-slate-600 mb-6 leading-relaxed">
          Your administrative profile does not have the <strong>Receipt Verification Authority</strong>. You cannot review customer deposit slips or generate official society slips.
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

  // Filter receipts is now handled by the server
  const filteredReceipts = receipts;

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    if (session) {
      loadData(session, newPage, statusFilter);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Action Toast Feedback Popup */}
      <AdminActionToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Header section */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-700">
            <FileCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 font-serif tracking-tight flex items-center gap-2">
              <span>Receipt Verification Desk</span>
            </h1>
            <p className="text-xs text-slate-500">
              Verify customer bank deposit slips, sync ledgers to Paid, and generate two-part official A4 slips.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Receipt Verification Authority: Active</span>
          </span>

          {(isSuper || hasAuth) && (
            <Link
              href="/admin/manual-receipts"
              id="issue-manual-receipt-btn"
              className="px-4 py-2 bg-[#2D4F37] hover:bg-[#233f2c] text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center gap-2 cursor-pointer shrink-0"
            >
              <FileText className="w-4 h-4 text-emerald-300" />
              <span>Issue manual receipt</span>
            </Link>
          )}

          <button
            type="button"
            id="record-manual-payment-btn"
            onClick={() => setIsManualPaymentOpen(true)}
            className="px-4 py-2 bg-[#43612B] hover:bg-[#365222] text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center gap-2 cursor-pointer shrink-0"
          >
            <PlusCircle className="w-4 h-4 text-[#D4AF37]" />
            <span>Record manual payment</span>
          </button>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0">
          <button
            id="receipt-filter-pending"
            type="button"
            onClick={() => handleStatusFilterChange('pending')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${statusFilter === 'pending'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Pending Review</span>
          </button>

          <button
            id="receipt-filter-verified"
            type="button"
            onClick={() => handleStatusFilterChange('verified')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${statusFilter === 'verified'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Verified &amp; Issued</span>
          </button>

          <button
            id="receipt-filter-rejected"
            type="button"
            onClick={() => handleStatusFilterChange('rejected')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${statusFilter === 'rejected'
                ? 'bg-rose-700 text-white shadow-xs'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
          >
            <XCircle className="w-3.5 h-3.5" />
            <span>Declined</span>
          </button>

          <button
            id="receipt-filter-all"
            type="button"
            onClick={() => handleStatusFilterChange('all')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${statusFilter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
          >
            <span>All Submissions</span>
          </button>

          <button
            id="receipt-filter-manual"
            type="button"
            onClick={() => handleStatusFilterChange('manual')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${statusFilter === 'manual'
                ? 'bg-[#2D4F37] text-white shadow-xs'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Manual receipts</span>
          </button>
        </div>

        {/* Search */}
        <div className="relative w-full md:w-72 lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search member, plot, slip #..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:border-teal-600"
          />
        </div>
      </div>

      {/* Receipts List */}
      <AdminTableShell page={page} pageSize={PAGE_SIZE} total={totalCount} onPageChange={handlePageChange} isTable={false} loading={loading}>
        <div className="space-y-4">
          {loading && (statusFilter === 'manual' ? manualReceipts.length === 0 : filteredReceipts.length === 0) ? (
            <div className="space-y-4">
              {[...Array(5)].map((_, i) => (
                <div
                  key={i}
                  className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs animate-pulse space-y-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-5 w-36 bg-slate-200 rounded" />
                    <div className="h-4 w-20 bg-slate-100 rounded" />
                    <div className="h-4 w-28 bg-slate-100 rounded" />
                  </div>
                  <div className="h-4 w-64 bg-slate-100 rounded" />
                  <div className="h-4 w-48 bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : statusFilter === 'manual' ? (
            manualReceipts.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center shadow-xs">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                  <FileText className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">No manual receipts found</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto mb-4">
                  No standalone manual receipts have been issued matching your criteria.
                </p>
                {(isSuper || hasAuth) && (
                  <Link
                    href="/admin/manual-receipts"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#2D4F37] hover:bg-[#233f2c] text-white rounded-xl text-xs font-bold transition shadow-xs"
                  >
                    <PlusCircle className="w-4 h-4 text-emerald-300" />
                    <span>Issue First Manual Receipt</span>
                  </Link>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                        <th className="py-3 px-4">Receipt No.</th>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Member Name</th>
                        <th className="py-3 px-4">Amount</th>
                        <th className="py-3 px-4">Payment Mode</th>
                        <th className="py-3 px-4">Issued By</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {manualReceipts.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                            <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                              {item.slipNumber}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap font-mono">
                            {item.receiptDate}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">{item.memberName}</div>
                            {item.cnic && (
                              <div className="text-[10px] text-slate-500 font-mono">CNIC: {item.cnic}</div>
                            )}
                            {item.membershipNumber && (
                              <div className="text-[10px] text-slate-500 font-mono">M#: {item.membershipNumber}</div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-bold text-emerald-800 whitespace-nowrap font-serif text-sm">
                            {formatPKR(item.amount)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-semibold text-slate-800">{item.paymentMode}</span>
                            {item.bankName && (
                              <div className="text-[10px] text-slate-500 truncate max-w-[120px]">{item.bankName}</div>
                            )}
                            {item.transactionReference && (
                              <div className="text-[10px] text-slate-400 font-mono truncate max-w-[120px]">{item.transactionReference}</div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                            {stripRoleFromOfficerName(item.issuedByName)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {item.status === 'issued' ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Issued</span>
                              </span>
                            ) : (
                              <span
                                className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-200 inline-flex items-center gap-1"
                                title={item.cancelReason ? `Reason: ${item.cancelReason}` : undefined}
                              >
                                <XCircle className="w-3 h-3 text-rose-600" />
                                <span>Cancelled</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setActiveManualSlip(item)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center gap-1 transition cursor-pointer"
                                title="View Receipt"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveManualSlip(item)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center gap-1 transition cursor-pointer"
                                title="Print Receipt"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Print</span>
                              </button>
                              {item.status === 'issued' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCancelModalManualReceipt(item);
                                    setCancelManualReason('');
                                    setCancelManualError(null);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs flex items-center gap-1 transition cursor-pointer"
                                  title="Cancel Receipt with Reason"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Cancel</span>
                                </button>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-400 italic px-2">
                                  Cancelled
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          ) : filteredReceipts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center space-y-3 shadow-xs">
              <Receipt className="w-12 h-12 text-slate-300 mx-auto" />
              <h3 className="font-serif font-bold text-base text-slate-800">
                No Receipts in this Queue
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                There are currently no customer payment receipt submissions matching your selected filter.
              </p>
            </div>
          ) : (
            filteredReceipts.map((sub) => (
              <div
                key={sub.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs hover:border-teal-600/30 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6 overflow-hidden"
              >
                {/* Left Details */}
                <div className="space-y-3 flex-1">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-serif font-bold text-base text-slate-900">
                      {sub.customerName}
                    </span>
                    <span className="font-mono text-xs text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded">
                      {sub.membershipNo}
                    </span>
                    <span className="text-xs text-slate-400">&bull;</span>
                    <span className="font-bold text-xs text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                      Plot {sub.plotNumber} ({sub.blockName})
                    </span>
                    <span className="text-xs text-slate-400">&bull;</span>
                    <span className="text-xs font-semibold text-slate-700">
                      {(sub as any).feeType === 'plot_biannual'
                        ? `Biannual #${sub.installmentNumber}`
                        : sub.paymentType === 'installment'
                          ? `Installment #${sub.installmentNumber}`
                          : 'Full Payment Settlement'}
                    </span>
                    {sub.paymentType === 'one_time' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-900 border border-purple-200">
                        Record Only &bull; Settled
                      </span>
                    )}
                    {(sub as any).paymentKind === 'balloon' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-900 border border-indigo-200 shadow-sm">
                        Balloon Payment
                      </span>
                    )}

                    {/* Status chip */}
                    {sub.replacesReceiptId ? (
                      sub.status === 'verified' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Reuploaded &amp; Verified</span>
                        </span>
                      ) : sub.status === 'rejected' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-200 flex items-center gap-1">
                          <XCircle className="w-3 h-3 text-rose-600" />
                          <span>Reuploaded &amp; Declined</span>
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>Reuploaded &amp; Pending</span>
                        </span>
                      )
                    ) : sub.status === 'verified' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        <span>Verified</span>
                      </span>
                    ) : sub.status === 'cancelled' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300 flex items-center gap-1">
                        <XCircle className="w-3 h-3 text-slate-500" />
                        <span>Cancelled</span>
                      </span>
                    ) : sub.status === 'rejected' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-200 flex items-center gap-1">
                        <XCircle className="w-3 h-3 text-rose-600" />
                        <span>Declined</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span>Pending</span>
                      </span>
                    )}

                    {/* Member Strike System Badge */}
                    {(() => {
                      const strikeCount = (sub as any).customer?.strikeCount ?? sub.customerStrikeCount ?? 0;
                      const accountStatus = (sub as any).customer?.accountStatus || 'active';
                      return (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border flex items-center gap-1 ${strikeCount >= 3
                              ? 'bg-rose-100 text-rose-900 border-rose-300 animate-pulse'
                              : strikeCount > 0
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          title={`${strikeCount} of 3 maximum compliance strikes assigned`}
                        >
                          <AlertTriangle className="w-3 h-3" />
                          <span>{strikeCount}/3 Strikes</span>
                          {accountStatus === 'suspended' && (
                            <span className="text-rose-700 font-extrabold ml-1">(Suspended)</span>
                          )}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Financial details row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Deposited Amount
                      </span>
                      <span className="font-serif font-bold text-sm text-emerald-800">
                        {formatPKR(sub.amount)}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Depository Bank
                      </span>
                      <span className="font-semibold text-slate-800 truncate block">
                        {sub.depositoryBank || sub.bankName || 'Meezan Bank Ltd'}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Bank Ref / Challan
                      </span>
                      <span className="font-mono font-bold text-slate-800">{sub.transactionRef}</span>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Deposit Date
                      </span>
                      <span className="text-slate-700">{sub.paymentDate ? String(sub.paymentDate).split('T')[0] : '—'}</span>
                    </div>
                  </div>

                  {/* Prior Compliance Strikes History Snippet */}
                  {(() => {
                    const strikes = (sub as any).customer?.strikeHistory || sub.customerStrikeHistory || [];
                    if (strikes.length === 0) return null;
                    return (
                      <div className="bg-amber-50/70 border border-amber-200/80 p-2.5 rounded-xl text-xs space-y-1">
                        <div className="font-bold text-amber-900 flex items-center gap-1.5 text-[11px]">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                          <span>Prior Compliance Strikes ({strikes.length}/3):</span>
                        </div>
                        <div className="text-[10px] text-amber-800 space-y-0.5 pl-5">
                          {strikes.slice(-2).map((st: any, i: number) => (
                            <div key={i} className="flex items-center gap-2">
                              <span className="font-mono text-slate-500">[{st.assignedAt.split('T')[0]}]</span>
                              <span className="font-semibold text-slate-900">{st.reason}</span>
                              <span className="text-slate-500 font-mono">(Admin: {st.assignedBy})</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Verification metadata or rejection reason */}
                  {sub.status === 'verified' && sub.slip && (
                    <div className="flex items-center gap-3 text-xs text-slate-600 flex-wrap bg-emerald-50/50 border border-emerald-100 px-3 py-2 rounded-xl">
                      <span className="font-mono font-bold text-emerald-900">
                        Slip #{sub.slip.slipNumber}
                      </span>
                      <span>&bull;</span>
                      <span>Security Hash: <code className="text-[10px]">{sub.slip.securityHash}</code></span>
                      <span>&bull;</span>
                      <span>Verified by: <strong>{sub.verifiedByAdminName}</strong></span>
                    </div>
                  )}

                  {sub.status === 'rejected' && sub.rejectionReason && (
                    <div className="text-xs text-rose-800 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                      <strong>Rejection Reason:</strong> {sub.rejectionReason}
                    </div>
                  )}

                  {cardSlipErrors[sub.id] && (
                    <div className="text-xs text-rose-800 bg-rose-50 p-2.5 rounded-xl border border-rose-200 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Bank Slip Notice:</strong> {cardSlipErrors[sub.id]}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Action buttons */}
                <div className="flex flex-col sm:flex-row lg:flex-col items-stretch lg:items-end gap-2 w-full lg:w-auto shrink-0">
                  {/* View attached slip thumbnail */}
                  {(sub.hasPhoto !== false || Boolean(sub.receiptFileUrl)) && (
                    <button
                      type="button"
                      disabled={loadingPhotoReceiptId === sub.id}
                      onClick={() => handleViewSlipImage(sub.id)}
                      className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px] min-w-[175px]"
                    >
                      {loadingPhotoReceiptId === sub.id ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 text-slate-500 animate-spin shrink-0" />
                          <span>Opening slip…</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>View Bank Slip Image</span>
                        </>
                      )}
                    </button>
                  )}

                  {sub.status === 'pending' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        disabled={
                          approvingReceiptId === sub.id ||
                          decliningReceiptId === sub.id ||
                          approvedSuccessId === sub.id ||
                          Boolean(approvingReceiptId) ||
                          Boolean(decliningReceiptId)
                        }
                        onClick={() => handleVerify(sub.id)}
                        className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-75 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer min-h-[44px] min-w-[110px]"
                      >
                        {approvingReceiptId === sub.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span>Saving…</span>
                          </>
                        ) : approvedSuccessId === sub.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                            <span>Success!</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>Approve</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={
                          approvingReceiptId === sub.id ||
                          decliningReceiptId === sub.id ||
                          Boolean(approvingReceiptId) ||
                          Boolean(decliningReceiptId)
                        }
                        onClick={() => {
                          if (approvingReceiptId || decliningReceiptId) return;
                          setRejectModalReceipt(sub);
                          setRejectionReason('');
                          setAssignStrike(false);
                          setStrikeReason('');
                          setRejectModalError(null);
                        }}
                        className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 disabled:opacity-75 disabled:cursor-not-allowed text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer min-h-[44px] min-w-[95px]"
                      >
                        {decliningReceiptId === sub.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 text-rose-600 animate-spin shrink-0" />
                            <span>Declining…</span>
                          </>
                        ) : (
                          <>
                            <X className="w-3.5 h-3.5 shrink-0" />
                            <span>Decline</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {sub.status === 'verified' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => setActiveSlip(sub)}
                        className="px-4 py-2 bg-[#10251E] hover:bg-[#18392C] text-white rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-2 cursor-pointer min-h-[44px]"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>View / Print A4 Slip</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </AdminTableShell>

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* DECLINE RECEIPT MODAL WINDOW                                   */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {rejectModalReceipt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden my-auto animate-scale-in flex flex-col">
            <div className="px-6 py-4 bg-rose-50/80 border-b border-rose-100 flex items-start justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base sm:text-lg text-[#151914]">
                    Decline Deposit Receipt
                  </h3>
                  <p className="text-xs text-[#6B7462]">
                    {rejectModalReceipt.customerName || (rejectModalReceipt as any).customer?.fullName || 'Member'} • Plot {rejectModalReceipt.plotNumber || (rejectModalReceipt as any).plot?.plotNumber}
                    {rejectModalReceipt.installmentNumber
                      ? (rejectModalReceipt as any).feeType === 'plot_biannual'
                        ? ` • Biannual #${rejectModalReceipt.installmentNumber}`
                        : ` • Inst. #${rejectModalReceipt.installmentNumber}`
                      : ''}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (decliningReceiptId) return;
                  setRejectModalReceipt(null);
                  setRejectionReason('');
                  setAssignStrike(false);
                  setStrikeReason('');
                  setRejectModalError(null);
                }}
                disabled={decliningReceiptId === rejectModalReceipt.id}
                className="p-1.5 rounded-lg hover:bg-rose-100/60 text-[#6B7462] hover:text-[#151914] cursor-pointer disabled:opacity-40 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">

              {rejectModalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{rejectModalError}</span>
                </div>
              )}

              <form onSubmit={handleRejectSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
                    Reason for Declining <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={rejectionReason}
                    onChange={(e) => {
                      setRejectionReason(e.target.value);
                      if (rejectModalError) setRejectModalError(null);
                    }}
                    placeholder="Specify the reason why this deposit receipt is being declined (e.g. unverified transaction reference, deposit not found on bank statement)..."
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-black/10 rounded-xl focus:ring-2 focus:ring-rose-500 bg-white text-[#151914] resize-none"
                    required
                    disabled={decliningReceiptId === rejectModalReceipt.id}
                  />
                </div>

                {/* Optional Strike */}
                <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignStrike}
                      onChange={(e) => setAssignStrike(e.target.checked)}
                      disabled={decliningReceiptId === rejectModalReceipt.id}
                      className="w-4 h-4 text-amber-700 rounded border-amber-300 focus:ring-amber-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-amber-950">
                      Assign a compliance strike to member
                    </span>
                  </label>
                  <p className="text-[11px] text-amber-800/90 pl-6 leading-tight">
                    Adds 1 strike to the member's account. Three strikes lead to suspension.
                  </p>

                  {assignStrike && (
                    <div className="pl-6 pt-1 space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
                        Strike Note (Optional)
                      </label>
                      <input
                        type="text"
                        value={strikeReason}
                        onChange={(e) => setStrikeReason(e.target.value)}
                        disabled={decliningReceiptId === rejectModalReceipt.id}
                        placeholder="Defaults to decline reason if left blank"
                        className="w-full px-3 py-1.5 text-xs border border-amber-300 rounded-lg bg-white text-slate-900 focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-black/[0.06] flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRejectModalReceipt(null);
                      setRejectionReason('');
                      setAssignStrike(false);
                      setStrikeReason('');
                      setRejectModalError(null);
                    }}
                    disabled={decliningReceiptId === rejectModalReceipt.id}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-black/5 disabled:opacity-40 cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={!rejectionReason.trim() || decliningReceiptId === rejectModalReceipt.id}
                    className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs tracking-wide flex items-center justify-center gap-2 shadow-xs cursor-pointer transition-all min-w-[140px]"
                  >
                    {decliningReceiptId === rejectModalReceipt.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>Declining…</span>
                      </>
                    ) : (
                      <>
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>Confirm Decline</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}


      {/* ══════════════════════════════════════════════════════════════ */}
      {/* BANK DEPOSIT SLIP DOCUMENT VIEWER MODAL (Photo or PDF)        */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bank-slip-modal-title"
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => {
            setPreviewImage(null);
            setPreviewReceipt(null);
          }}
        >
          <div
            className="relative w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-5 h-5 text-emerald-700 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 id="bank-slip-modal-title" className="text-sm font-bold text-slate-800 font-serif truncate">
                      Bank Deposit Slip Document
                    </h3>
                    {previewReceipt?.replacesReceiptId ? (
                      previewReceipt.status === 'verified' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Reuploaded &amp; Verified</span>
                        </span>
                      ) : previewReceipt.status === 'rejected' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-200 flex items-center gap-1">
                          <XCircle className="w-3 h-3 text-rose-600" />
                          <span>Reuploaded &amp; Declined</span>
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>Reuploaded &amp; Pending</span>
                        </span>
                      )
                    ) : previewReceipt?.status === 'verified' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        <span>Verified</span>
                      </span>
                    ) : previewReceipt?.status === 'cancelled' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300 flex items-center gap-1">
                        <XCircle className="w-3 h-3 text-slate-500" />
                        <span>Cancelled</span>
                      </span>
                    ) : previewReceipt?.status === 'rejected' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-200 flex items-center gap-1">
                        <XCircle className="w-3 h-3 text-rose-600" />
                        <span>Declined</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span>Pending</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {previewReceipt?.customerName ? `${previewReceipt.customerName} • ` : ''}Plot {previewReceipt?.plotNumber || ''} • Ref: {previewReceipt?.transactionRef || ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewImage}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-xl text-slate-600 hover:text-slate-900 bg-slate-200/50 hover:bg-slate-200 transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                  title="Open in new tab"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Open in Tab</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewImage(null);
                    setPreviewReceipt(null);
                  }}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                  aria-label="Close bank slip modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-100/60 flex items-center justify-center min-h-[300px]">
              {previewImage.toLowerCase().includes('.pdf') || previewImage.startsWith('data:application/pdf') ? (
                <iframe
                  src={previewImage}
                  title="Bank Deposit Slip PDF"
                  className="w-full h-[75vh] rounded-xl border border-slate-200 bg-white shadow-xs"
                />
              ) : (
                <img
                  src={previewImage}
                  alt="Bank Deposit Slip"
                  className="max-h-[75vh] w-auto max-w-full object-contain rounded-xl shadow-xs border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* RECORD MANUAL PAYMENT MODAL (Admin Counter Desk)              */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {isManualPaymentOpen && (
        <RecordManualPaymentModal
          isOpen={isManualPaymentOpen}
          session={session}
          onClose={() => setIsManualPaymentOpen(false)}
          onSuccess={(verifiedReceipt) => {
            const slipNo = verifiedReceipt?.slip?.slipNumber || verifiedReceipt?.slipNumber || 'PV-SLIP';
            setBottomNotice({
              id: verifiedReceipt.id || `manual-${Date.now()}`,
              type: 'success',
              message: `Official Slip #${slipNo} was recorded and verified successfully!`,
            });
            clearCachePrefix('/receipts:');
            if (session) {
              loadData(session, 1, statusFilter);
            }
            setActiveSlip(verifiedReceipt);
          }}
        />
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* OFFICIAL A4 VERIFIED PAYMENT SLIP MODAL (Both Parts)          */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeSlip && (
        <OfficialA4PaymentSlip
          slip={buildSlipDataFromSubmission(activeSlip, {
            customerName: activeSlip.customerName || (activeSlip as any).customer?.fullName,
            membershipNo: activeSlip.membershipNo || (activeSlip as any).customer?.membershipNo,
            fatherOrHusbandName: activeSlip.fatherOrHusbandName || (activeSlip as any).customer?.fatherOrHusbandName,
            cnic: activeSlip.customerCnic || (activeSlip as any).customer?.cnic,
            plotNumber: activeSlip.plotNumber,
            blockName: activeSlip.blockName,
            plotSize: activeSlip.plotSize || (activeSlip as any).plot?.size,
            plotCategory: activeSlip.plotCategory || (activeSlip as any).plot?.category,
          })}
          submission={activeSlip}
          viewMode="full"
          onClose={() => setActiveSlip(null)}
        />
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* OFFICIAL A4 VERIFIED PAYMENT SLIP MODAL (Manual Receipt)      */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {activeManualSlip && (
        <OfficialA4PaymentSlip
          slip={{
            slipNumber: activeManualSlip.slipNumber,
            securityHash: activeManualSlip.securityHash,
            qrPayload: activeManualSlip.qrTarget,
            customerName: activeManualSlip.memberName,
            fatherOrHusbandName: activeManualSlip.fatherOrHusbandName || '',
            cnic: activeManualSlip.cnic || '',
            membershipNo: activeManualSlip.membershipNumber || '',
            bookingFileNo: activeManualSlip.bookingOrFileNumber || '',
            blockName: activeManualSlip.blockName || '',
            plotNumber: activeManualSlip.plotNumber || '',
            plotSize: activeManualSlip.plotSize || '',
            plotCategory: (activeManualSlip.plotType as any) || 'Residential',
            onAccountOf: activeManualSlip.onAccountOf,

            isInstallmentCategory: activeManualSlip.paymentCategory === 'Installment',
            isBookingCategory: activeManualSlip.paymentCategory === 'Booking',
            isDownPaymentCategory: activeManualSlip.paymentCategory === 'Down Payment',
            isFullSettlementCategory: activeManualSlip.paymentCategory === 'Full settlement',
            isTransferFeeCategory: activeManualSlip.paymentCategory === 'Transfer Fee',
            isOtherCategory: activeManualSlip.paymentCategory === 'Other',
            otherCategoryLabel: activeManualSlip.otherCategoryLabel || '',

            isFullPaymentPlan: activeManualSlip.membershipPlan === 'Full Payment',
            isInstallmentsPlan: activeManualSlip.membershipPlan === 'Installments',

            isCash: activeManualSlip.paymentMode === 'Cash',
            isBank: activeManualSlip.paymentMode === 'Bank',
            isCheque: activeManualSlip.paymentMode === 'Cheque',
            bankName: activeManualSlip.bankName || '',
            transactionRef: activeManualSlip.transactionReference || '',
            depositDate: activeManualSlip.depositDate || '',

            verifiedDate: activeManualSlip.receiptDate,
            verifiedBy: stripRoleFromOfficerName(activeManualSlip.issuedByName),
            amount: activeManualSlip.amount,
            amountInWords: activeManualSlip.amountInWords,

            dueDayText: 'before 01st day of each month',
            receiptType: 'manual',
            isPreview: false,
          }}
          submission={{
            slipNumber: activeManualSlip.slipNumber,
            securityHash: activeManualSlip.securityHash,
            receiptType: 'manual',
          } as any}
          viewMode="full"
          onClose={() => setActiveManualSlip(null)}
          dueDayText="before 01st day of each month"
          isOtherCategory={activeManualSlip.paymentCategory === 'Other'}
          otherCategoryLabel={activeManualSlip.otherCategoryLabel || undefined}
          receiptType="manual"
        />
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* CANCEL MANUAL RECEIPT MODAL                                   */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {cancelModalManualReceipt && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5 text-rose-700">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-bold text-sm">Cancel Manual Receipt</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCancelModalManualReceipt(null);
                  setCancelManualReason('');
                  setCancelManualError(null);
                }}
                disabled={isCancellingManual}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Slip Number:</span>
                <span className="font-mono font-bold text-slate-900">{cancelModalManualReceipt.slipNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Member:</span>
                <span className="font-bold text-slate-800">{cancelModalManualReceipt.memberName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Amount:</span>
                <span className="font-bold text-emerald-800">{formatPKR(cancelModalManualReceipt.amount)}</span>
              </div>
            </div>

            {cancelManualError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl">
                {cancelManualError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cancellation Reason <span className="text-rose-600">*</span>
              </label>
              <textarea
                value={cancelManualReason}
                onChange={(e) => setCancelManualReason(e.target.value)}
                placeholder="State the reason for cancelling this official receipt..."
                rows={3}
                disabled={isCancellingManual}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-hidden focus:border-rose-500 bg-white text-slate-900 resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setCancelModalManualReceipt(null);
                  setCancelManualReason('');
                  setCancelManualError(null);
                }}
                disabled={isCancellingManual}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Keep Receipt
              </button>
              <button
                type="button"
                disabled={!cancelManualReason.trim() || isCancellingManual}
                onClick={handleConfirmCancelManual}
                className="px-5 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                {isCancellingManual ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Cancelling…</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Confirm Cancellation</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════ */}
      {/* FIXED BOTTOM-RIGHT NOTICE (Phone Readable)                    */}
      {/* ══════════════════════════════════════════════════════════════ */}
      {bottomNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[60] max-w-sm sm:max-w-md w-[calc(100vw-2rem)] p-4 rounded-2xl shadow-2xl border transition-all duration-300 pointer-events-auto backdrop-blur-md flex items-start gap-3 ${bottomNotice.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-500/80 text-emerald-100 shadow-emerald-950/50'
              : 'bg-rose-950/95 border-rose-500/80 text-rose-100 shadow-rose-950/50'
            }`}
        >
          {bottomNotice.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold tracking-tight">
              {bottomNotice.type === 'success' ? 'Receipt Action Complete' : 'Verification Issue'}
            </p>
            <p className="text-[11px] leading-relaxed mt-0.5 opacity-90 break-words">
              {bottomNotice.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBottomNotice(null)}
            className="text-white/60 hover:text-white p-1 rounded-lg shrink-0 cursor-pointer transition-colors"
            aria-label="Dismiss notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

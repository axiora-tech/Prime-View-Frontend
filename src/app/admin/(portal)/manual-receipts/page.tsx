'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  FileText,
  PlusCircle,
  Search,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Eye,
  Ban,
  RotateCcw,
  Loader2,
  Lock,
  RefreshCw,
  Building2,
  CreditCard,
  User,
  DollarSign,
  Calendar,
  Send,
  X,
  ShieldAlert,
} from 'lucide-react';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import { AdminSession } from '@/lib/mock/types';
import {
  createManualReceipt,
  getManualReceipts,
  cancelManualReceipt,
  CreateManualReceiptInput,
  ManualReceiptRecord,
} from '@/lib/dal/receipts';
import {
  OfficialA4PaymentSlip,
  OfficialReceiptCopy,
  SlipRenderModel,
  formatAmountInWords,
  stripRoleFromOfficerName,
} from '@/components/receipts/OfficialA4PaymentSlip';

function getPktDateString(): string {
  // PKT is UTC+5
  const pktDate = new Date(Date.now() + 5 * 3600 * 1000);
  return pktDate.toISOString().split('T')[0];
}

function buildSlipModel(record: ManualReceiptRecord): SlipRenderModel {
  return {
    slipNumber: record.slipNumber,
    securityHash: record.securityHash,
    qrPayload: record.qrTarget,
    customerName: record.memberName,
    fatherOrHusbandName: record.fatherOrHusbandName || '',
    cnic: record.cnic || '',
    membershipNo: record.membershipNumber || '',
    bookingFileNo: record.bookingOrFileNumber || '',
    blockName: record.blockName || '',
    plotNumber: record.plotNumber || '',
    plotSize: record.plotSize || '',
    plotCategory: (record.plotType as any) || 'Residential',
    onAccountOf: record.onAccountOf,

    isInstallmentCategory: record.paymentCategory === 'Installment',
    isBookingCategory: record.paymentCategory === 'Booking',
    isDownPaymentCategory: record.paymentCategory === 'Down Payment',
    isFullSettlementCategory: record.paymentCategory === 'Full settlement',
    isTransferFeeCategory: record.paymentCategory === 'Transfer Fee',
    isOtherCategory: record.paymentCategory === 'Other',
    otherCategoryLabel: record.otherCategoryLabel || '',

    isFullPaymentPlan: record.membershipPlan === 'Full Payment',
    isInstallmentsPlan: record.membershipPlan === 'Installments',

    isCash: record.paymentMode === 'Cash',
    isBank: record.paymentMode === 'Bank',
    isCheque: record.paymentMode === 'Cheque',
    bankName: record.bankName || '',
    transactionRef: record.transactionReference || '',
    depositDate: record.depositDate || '',

    verifiedDate: record.receiptDate,
    verifiedBy: stripRoleFromOfficerName(record.issuedByName),
    amount: record.amount,
    amountInWords: record.amountInWords,

    dueDayText: 'before 01st day of each month',
    receiptType: 'manual',
    isPreview: false,
  };
}

export default function ManualReceiptsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Active view: 'queue' (Ledger table & filters) or 'issue' (Form + Live A4 Preview)
  const initialTab = searchParams.get('tab') === 'issue' ? 'issue' : 'queue';
  const [activeTab, setActiveTab] = useState<'queue' | 'issue'>(initialTab);

  // ─────────────────────────────────────────────────────────────
  // QUEUE & FILTER STATE
  // ─────────────────────────────────────────────────────────────
  const [receipts, setReceipts] = useState<ManualReceiptRecord[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'issued' | 'cancelled'>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 15;

  // View Modal state (A4 Slip Modal)
  const [viewingRecord, setViewingRecord] = useState<ManualReceiptRecord | null>(null);

  // Cancellation Modal state
  const [cancellingRecord, setCancellingRecord] = useState<ManualReceiptRecord | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [cancelSubmitting, setCancelSubmitting] = useState<boolean>(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelIdempotencyRef = useRef<string>('');

  // ─────────────────────────────────────────────────────────────
  // ISSUANCE FORM STATE
  // ─────────────────────────────────────────────────────────────
  const [receiptDate, setReceiptDate] = useState<string>(getPktDateString());
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'Bank' | 'Cheque'>('Cash');
  const [bankName, setBankName] = useState<string>('');
  const [transactionReference, setTransactionReference] = useState<string>('');
  const [depositDate, setDepositDate] = useState<string>('');

  // Member Details
  const [memberName, setMemberName] = useState<string>('');
  const [fatherOrHusbandName, setFatherOrHusbandName] = useState<string>('');
  const [cnic, setCnic] = useState<string>('');
  const [membershipNumber, setMembershipNumber] = useState<string>('');

  // Property Details
  const [bookingOrFileNumber, setBookingOrFileNumber] = useState<string>('');
  const [plotNumber, setPlotNumber] = useState<string>('');
  const [blockName, setBlockName] = useState<string>('');
  const [plotSize, setPlotSize] = useState<string>('');
  const [plotType, setPlotType] = useState<'Residential' | 'Commercial'>('Residential');

  // Categories
  const [paymentCategory, setPaymentCategory] = useState<string>('Installment');
  const [otherCategoryLabel, setOtherCategoryLabel] = useState<string>('');
  const [membershipPlan, setMembershipPlan] = useState<'Full Payment' | 'Installments'>('Installments');

  // On Account Of & Amount
  const [onAccountOf, setOnAccountOf] = useState<string>('Monthly installment #1');
  const [amount, setAmount] = useState<string>('71130');

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [issuedReceipt, setIssuedReceipt] = useState<ManualReceiptRecord | null>(null);
  const [showIssuedModal, setShowIssuedModal] = useState<boolean>(false);

  // Idempotency Key Ref for form creation
  const createIdempotencyRef = useRef<string>('');
  if (!createIdempotencyRef.current && typeof window !== 'undefined' && window.crypto?.randomUUID) {
    createIdempotencyRef.current = window.crypto.randomUUID();
  }

  // Mobile Sub-Tab for Form vs Preview
  const [mobileTab, setMobileTab] = useState<'form' | 'preview'>('form');

  // ─────────────────────────────────────────────────────────────
  // AUTH CHECK
  // ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const s = getActiveAdminSession();
    if (!s) {
      router.push('/admin/login');
      return;
    }
    setSession(s);
    setAuthChecked(true);
  }, [router]);

  const isSuper = session?.role === 'super_admin';
  const hasAuthority =
    isSuper ||
    Boolean(
      session?.permissions?.can_issue_manual_receipts ||
      session?.permissions?.can_verify_receipts
    );

  // ─────────────────────────────────────────────────────────────
  // FETCH MANUAL RECEIPTS LIST
  // ─────────────────────────────────────────────────────────────
  const fetchReceiptsList = useCallback(async () => {
    if (!session || !hasAuthority) return;
    setLoadingList(true);
    setListError(null);

    try {
      const res = await getManualReceipts(session, {
        page: currentPage,
        pageSize,
        search: searchTerm.trim() || undefined,
        status: statusFilter,
      });

      if (res.ok && res.data) {
        setReceipts(res.data.receipts || []);
        setTotalCount(res.data.total || 0);
      } else {
        setListError(res.message || 'Failed to load manual receipts.');
      }
    } catch (err: any) {
      setListError(err?.message || 'Network error fetching manual receipts.');
    } finally {
      setLoadingList(false);
    }
  }, [session, hasAuthority, currentPage, pageSize, searchTerm, statusFilter]);

  useEffect(() => {
    if (authChecked && hasAuthority) {
      fetchReceiptsList();
    }
  }, [authChecked, hasAuthority, fetchReceiptsList]);

  // ─────────────────────────────────────────────────────────────
  // LIVE A4 PREVIEW COMPUTATIONS
  // ─────────────────────────────────────────────────────────────
  const numericAmount = useMemo(() => {
    const parsed = parseInt(amount, 10);
    return isNaN(parsed) || parsed < 0 ? 0 : parsed;
  }, [amount]);

  const calculatedAmountInWords = useMemo(() => {
    return formatAmountInWords(numericAmount);
  }, [numericAmount]);

  const maxDate = getPktDateString();

  const previewModel: SlipRenderModel = useMemo(() => {
    const isCash = paymentMode === 'Cash';
    const isBank = paymentMode === 'Bank';
    const isCheque = paymentMode === 'Cheque';

    return {
      slipNumber: 'PREVIEW-ONLY',
      securityHash: 'PV-SEC-PREVIEW-ONLY',
      qrPayload: '',
      customerName: memberName.trim(),
      fatherOrHusbandName: fatherOrHusbandName.trim(),
      cnic: cnic.trim(),
      membershipNo: membershipNumber.trim(),
      bookingFileNo: bookingOrFileNumber.trim(),
      blockName: blockName.trim(),
      plotNumber: plotNumber.trim(),
      plotSize: plotSize.trim(),
      plotCategory: plotType,
      onAccountOf: onAccountOf.trim(),

      isInstallmentCategory: paymentCategory === 'Installment',
      isBookingCategory: paymentCategory === 'Booking',
      isDownPaymentCategory: paymentCategory === 'Down Payment',
      isFullSettlementCategory: paymentCategory === 'Full settlement',
      isTransferFeeCategory: paymentCategory === 'Transfer Fee',
      isOtherCategory: paymentCategory === 'Other',
      otherCategoryLabel: otherCategoryLabel.trim(),

      isFullPaymentPlan: membershipPlan === 'Full Payment',
      isInstallmentsPlan: membershipPlan === 'Installments',

      isCash,
      isBank,
      isCheque,
      bankName: bankName.trim(),
      transactionRef: transactionReference.trim(),
      depositDate: isCash ? '' : depositDate,

      verifiedDate: receiptDate,
      verifiedBy: stripRoleFromOfficerName(session?.fullName || 'Cashier'),
      amount: numericAmount,
      amountInWords: calculatedAmountInWords,

      dueDayText: 'before 01st day of each month',
      receiptType: 'manual',
      isPreview: true,
    };
  }, [
    paymentMode,
    memberName,
    fatherOrHusbandName,
    cnic,
    membershipNumber,
    bookingOrFileNumber,
    blockName,
    plotNumber,
    plotSize,
    plotType,
    onAccountOf,
    paymentCategory,
    otherCategoryLabel,
    membershipPlan,
    bankName,
    transactionReference,
    depositDate,
    receiptDate,
    session?.fullName,
    numericAmount,
    calculatedAmountInWords,
  ]);

  // Model for Issued Receipt Modal
  const issuedSlipModel: SlipRenderModel | null = useMemo(() => {
    if (!issuedReceipt) return null;
    return buildSlipModel(issuedReceipt);
  }, [issuedReceipt]);

  // ─────────────────────────────────────────────────────────────
  // FORM RESET & SUBMISSION HANDLERS
  // ─────────────────────────────────────────────────────────────
  const resetForm = () => {
    setReceiptDate(getPktDateString());
    setPaymentMode('Cash');
    setBankName('');
    setTransactionReference('');
    setDepositDate('');
    setMemberName('');
    setFatherOrHusbandName('');
    setCnic('');
    setMembershipNumber('');
    setBookingOrFileNumber('');
    setPlotNumber('');
    setBlockName('');
    setPlotSize('');
    setPlotType('Residential');
    setPaymentCategory('Installment');
    setOtherCategoryLabel('');
    setMembershipPlan('Installments');
    setOnAccountOf('Monthly installment #1');
    setAmount('71130');
    setFormError(null);
    if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
      createIdempotencyRef.current = window.crypto.randomUUID();
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!session || !hasAuthority) {
      setFormError('You do not have permission to issue receipts.');
      return;
    }

    if (receiptDate > maxDate) {
      setFormError('Receipt date cannot be in the future (PKT).');
      return;
    }

    if (!paymentMode) {
      setFormError('Payment mode is required.');
      return;
    }

    if ((paymentMode === 'Bank' || paymentMode === 'Cheque') && !bankName.trim()) {
      setFormError('Bank name is required for Bank or Cheque payments.');
      return;
    }

    if (!memberName.trim()) {
      setFormError('Member name is required.');
      return;
    }

    if (!onAccountOf.trim()) {
      setFormError('On account of field is required.');
      return;
    }

    if (numericAmount <= 0) {
      setFormError('Amount must be a whole rupee value greater than 0.');
      return;
    }

    if (paymentCategory === 'Other' && !otherCategoryLabel.trim()) {
      setFormError('Please specify the custom category label.');
      return;
    }

    setIsSubmitting(true);

    const payload: CreateManualReceiptInput = {
      receiptDate,
      paymentMode,
      bankName: bankName.trim() || undefined,
      transactionReference: transactionReference.trim() || undefined,
      depositDate: paymentMode !== 'Cash' ? depositDate || undefined : undefined,
      memberName: memberName.trim(),
      fatherOrHusbandName: fatherOrHusbandName.trim() || undefined,
      cnic: cnic.trim() || undefined,
      membershipNumber: membershipNumber.trim() || undefined,
      bookingOrFileNumber: bookingOrFileNumber.trim() || undefined,
      plotNumber: plotNumber.trim() || undefined,
      blockName: blockName.trim() || undefined,
      plotSize: plotSize.trim() || undefined,
      plotType: plotType || undefined,
      paymentCategory,
      otherCategoryLabel: paymentCategory === 'Other' ? otherCategoryLabel.trim() : undefined,
      membershipPlan,
      onAccountOf: onAccountOf.trim(),
      amount: numericAmount,
    };

    try {
      const res = await createManualReceipt(
        session,
        payload,
        createIdempotencyRef.current || 'manual-receipt-key'
      );

      if (res.ok && res.receipt) {
        setIssuedReceipt(res.receipt);
        setShowIssuedModal(true);
        if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
          createIdempotencyRef.current = window.crypto.randomUUID();
        }
        // Refresh ledger queue in background
        fetchReceiptsList();
      } else {
        setFormError(res.message || 'Failed to issue manual receipt.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'Network error occurred while issuing manual receipt.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // CANCELLATION HANDLERS
  // ─────────────────────────────────────────────────────────────
  const openCancelModal = (record: ManualReceiptRecord) => {
    setCancellingRecord(record);
    setCancelReason('');
    setCancelError(null);
    if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
      cancelIdempotencyRef.current = window.crypto.randomUUID();
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingRecord || !session || !hasAuthority) return;

    if (!cancelReason.trim()) {
      setCancelError('Please provide a reason for cancelling this receipt.');
      return;
    }

    setCancelSubmitting(true);
    setCancelError(null);

    try {
      const res = await cancelManualReceipt(
        session,
        cancellingRecord.id,
        cancelReason.trim(),
        cancelIdempotencyRef.current || 'cancel-key'
      );

      if (res.ok && res.receipt) {
        // Update item in local list
        setReceipts((prev) =>
          prev.map((item) => (item.id === res.receipt?.id ? res.receipt : item))
        );
        setCancellingRecord(null);
      } else {
        setCancelError(res.message || 'Failed to cancel receipt.');
      }
    } catch (err: any) {
      setCancelError(err?.message || 'Network error cancelling receipt.');
    } finally {
      setCancelSubmitting(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // STATS COUNTERS
  // ─────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const totalIssuedCount = receipts.filter((r) => r.status === 'issued').length;
    const totalCancelledCount = receipts.filter((r) => r.status === 'cancelled').length;
    const totalAmount = receipts
      .filter((r) => r.status === 'issued')
      .reduce((sum, r) => sum + r.amount, 0);

    return { totalIssuedCount, totalCancelledCount, totalAmount };
  }, [receipts]);

  // If not authenticated yet
  if (!authChecked) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex items-center gap-3 text-slate-500 font-medium">
          <Loader2 className="w-5 h-5 animate-spin text-[#2D4F37]" />
          <span>Verifying credentials...</span>
        </div>
      </div>
    );
  }

  // Unauthorized view
  if (!hasAuthority) {
    return (
      <div className="max-w-xl mx-auto mt-16 p-8 bg-white border border-rose-200 rounded-3xl shadow-sm text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 flex items-center justify-center text-rose-600 mb-4">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">Access Restricted</h2>
        <p className="text-sm text-slate-600 mb-6">
          You do not have the <strong>Manual Receipts Authority</strong> module permission. Please contact your Super Administrator to grant you access.
        </p>
        <Link
          href="/admin/dashboard"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      {/* ─────────────────────────────────────────────────────────────
          PAGE HEADER WITH TOP-LEVEL TAB SWITCHER & ACTIONS
         ───────────────────────────────────────────────────────────── */}
      <div className="bg-white border-2 border-slate-200/90 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-teal-50 text-teal-700">
              <FileText className="w-5 h-5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Manual Receipts Desk
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800 border border-teal-200">
              Standalone Ledger
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Issue and manage member-independent official payment receipts with cryptographic security hashes and QR verification.
          </p>
        </div>

        {/* View Switcher / Action Bar */}
        <div className="flex items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'queue'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <span>Receipts Queue & Ledger</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/20 text-inherit">
              {totalCount}
            </span>
          </button>

          <button
            id="issue-manual-receipt-btn"
            type="button"
            onClick={() => setActiveTab('issue')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'issue'
                ? 'bg-[#2D4F37] text-white shadow-md'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100'
            }`}
          >
            <PlusCircle className="w-4 h-4" />
            <span>Issue Manual Receipt</span>
          </button>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          TAB 1: RECEIPTS QUEUE & LEDGER WITH REAL-TIME FILTERS
         ───────────────────────────────────────────────────────────── */}
      {activeTab === 'queue' && (
        <div className="space-y-6">
          {/* Quick Metrics Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                Total Manual Receipts
              </span>
              <span className="text-2xl font-black text-slate-900 mt-1 block">
                {totalCount}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <span className="text-[11px] font-semibold text-emerald-600 uppercase tracking-wider block">
                Active / Issued
              </span>
              <span className="text-2xl font-black text-emerald-700 mt-1 block">
                {stats.totalIssuedCount}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <span className="text-[11px] font-semibold text-rose-600 uppercase tracking-wider block">
                Cancelled Slips
              </span>
              <span className="text-2xl font-black text-rose-700 mt-1 block">
                {stats.totalCancelledCount}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                Active Collected Volume
              </span>
              <span className="text-2xl font-black text-slate-900 mt-1 block font-mono">
                PKR {stats.totalAmount.toLocaleString()}
              </span>
            </div>
          </div>

          {/* Search, Filter Bar & Refresh */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {/* Search Input */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                id="manual-receipt-search-input"
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search slip #, member name, CNIC, or reference..."
                className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-hidden focus:border-[#2D4F37] transition text-slate-800"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setCurrentPage(1);
                  }}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Tabs & Refresh Button */}
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                <button
                  id="manual-filter-all"
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                    statusFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All
                </button>
                <button
                  id="manual-filter-issued"
                  type="button"
                  onClick={() => {
                    setStatusFilter('issued');
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                    statusFilter === 'issued'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Issued
                </button>
                <button
                  id="manual-filter-cancelled"
                  type="button"
                  onClick={() => {
                    setStatusFilter('cancelled');
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                    statusFilter === 'cancelled'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cancelled
                </button>
              </div>

              <button
                type="button"
                onClick={fetchReceiptsList}
                disabled={loadingList}
                title="Refresh ledger"
                className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 transition"
              >
                <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Ledger Table */}
          <div className="bg-white border border-slate-200/90 rounded-3xl shadow-xs overflow-hidden">
            {listError && (
              <div className="p-4 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{listError}</span>
              </div>
            )}

            {loadingList ? (
              <div className="p-12 text-center text-slate-500 flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-[#2D4F37]" />
                <span className="text-xs font-medium">Loading manual receipts ledger...</span>
              </div>
            ) : receipts.length === 0 ? (
              <div className="p-12 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                  <FileText className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-800 mb-1">No Manual Receipts Found</h3>
                <p className="text-xs text-slate-500 mb-4 max-w-sm mx-auto">
                  {searchTerm || statusFilter !== 'all'
                    ? 'No records matched your search filters. Try clearing search keywords.'
                    : 'No manual receipts have been issued yet. Click below to issue the first official receipt.'}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('issue')}
                  className="px-4 py-2 rounded-xl bg-[#2D4F37] hover:bg-[#233f2c] text-white text-xs font-bold transition shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Issue New Receipt</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      <th className="py-3 px-4">Receipt Number</th>
                      <th className="py-3 px-4">Issue Date</th>
                      <th className="py-3 px-4">Member Details</th>
                      <th className="py-3 px-4">Property / Purpose</th>
                      <th className="py-3 px-4">Mode & Amount</th>
                      <th className="py-3 px-4">Issued By</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {receipts.map((r) => {
                      const isCancelled = r.status === 'cancelled';
                      return (
                        <tr
                          key={r.id}
                          className={`hover:bg-slate-50/80 transition ${
                            isCancelled ? 'bg-rose-50/20 opacity-80' : ''
                          }`}
                        >
                          {/* Receipt Number */}
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                            <span className="bg-slate-100 px-2 py-1 rounded text-slate-800 border border-slate-200">
                              {r.slipNumber}
                            </span>
                          </td>

                          {/* Issue Date */}
                          <td className="py-3.5 px-4 whitespace-nowrap text-slate-600">
                            {r.receiptDate}
                          </td>

                          {/* Member Details */}
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">{r.memberName}</div>
                            {r.cnic && (
                              <div className="text-[11px] text-slate-500 font-mono">
                                CNIC: {r.cnic}
                              </div>
                            )}
                            {r.membershipNumber && (
                              <div className="text-[10px] text-teal-700 font-medium">
                                Mem #: {r.membershipNumber}
                              </div>
                            )}
                          </td>

                          {/* Property / Purpose */}
                          <td className="py-3.5 px-4 max-w-xs">
                            <div className="font-medium text-slate-800 truncate" title={r.onAccountOf}>
                              {r.onAccountOf}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {r.plotNumber && `Plot ${r.plotNumber}`}
                              {r.blockName && ` (${r.blockName})`}
                              {r.bookingOrFileNumber && ` • File ${r.bookingOrFileNumber}`}
                            </div>
                          </td>

                          {/* Mode & Amount */}
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-black text-slate-900 font-mono">
                              PKR {r.amount.toLocaleString()}
                            </div>
                            <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mt-0.5">
                              {r.paymentMode}
                            </span>
                          </td>

                          {/* Issued By */}
                          <td className="py-3.5 px-4 whitespace-nowrap text-slate-600 font-medium">
                            {stripRoleFromOfficerName(r.issuedByName)}
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {isCancelled ? (
                              <span
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200"
                                title={r.cancelReason ? `Cancelled: ${r.cancelReason}` : 'Cancelled'}
                              >
                                <Ban className="w-3 h-3 text-rose-600" />
                                <span>Cancelled</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Issued</span>
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {/* View / Print Official Slip */}
                              <button
                                id={`view-manual-receipt-${r.id}`}
                                type="button"
                                onClick={() => setViewingRecord(r)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold transition flex items-center gap-1"
                                title="View & Print Official Slip"
                              >
                                <Eye className="w-3.5 h-3.5 text-slate-500" />
                                <span>View</span>
                              </button>

                              {/* Cancel Receipt Button */}
                              {!isCancelled && (
                                <button
                                  id={`cancel-manual-receipt-${r.id}`}
                                  type="button"
                                  onClick={() => openCancelModal(r)}
                                  className="px-2.5 py-1 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold transition flex items-center gap-1"
                                  title="Cancel this receipt"
                                >
                                  <Ban className="w-3.5 h-3.5 text-rose-500" />
                                  <span>Cancel</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Controls */}
            {totalCount > pageSize && (
              <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-4 text-xs">
                <span className="text-slate-500 font-medium">
                  Showing {(currentPage - 1) * pageSize + 1} -{' '}
                  {Math.min(currentPage * pageSize, totalCount)} of {totalCount} records
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1 || loadingList}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-slate-700 transition"
                  >
                    Previous
                  </button>
                  <span className="px-2 text-slate-600 font-mono font-bold">
                    Page {currentPage} of {Math.ceil(totalCount / pageSize)}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage * pageSize >= totalCount || loadingList}
                    onClick={() => setCurrentPage((p) => p + 1)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-slate-700 transition"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          TAB 2: ISSUE MANUAL RECEIPT (FORM + LIVE REAL-TIME A4 PREVIEW)
         ───────────────────────────────────────────────────────────── */}
      {activeTab === 'issue' && (
        <div className="space-y-4">
          {/* Back to Queue Bar */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 transition"
            >
              <span>&larr; Back to Manual Receipts Queue</span>
            </button>

            {/* Mobile Tab Switcher */}
            <div className="flex lg:hidden bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setMobileTab('form')}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
                  mobileTab === 'form' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                Form Inputs
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('preview')}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
                  mobileTab === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                Live A4 Preview
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Form */}
            <div className={`lg:col-span-6 xl:col-span-6 space-y-4 ${mobileTab === 'preview' ? 'hidden lg:block' : ''}`}>
              <form onSubmit={handleCreateSubmit} className="space-y-4">
                {formError && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Section 1: Payment Channel & Date */}
                <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-2">
                    <Calendar className="w-4 h-4 text-teal-600" />
                    <span>Payment Channel & Date</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Receipt Date (PKT) <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="date"
                        max={maxDate}
                        value={receiptDate}
                        onChange={(e) => setReceiptDate(e.target.value)}
                        required
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Payment Mode <span className="text-rose-600">*</span>
                      </label>
                      <select
                        value={paymentMode}
                        onChange={(e) => setPaymentMode(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                      >
                        <option value="Cash">Cash</option>
                        <option value="Bank">Bank Deposit / Transfer</option>
                        <option value="Cheque">Cheque</option>
                      </select>
                    </div>
                  </div>

                  {paymentMode !== 'Cash' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Bank Name <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="e.g. Meezan Bank"
                          required
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Ref / Cheque #
                        </label>
                        <input
                          type="text"
                          value={transactionReference}
                          onChange={(e) => setTransactionReference(e.target.value)}
                          placeholder="e.g. TXN-998822"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Deposit Date
                        </label>
                        <input
                          type="date"
                          max={maxDate}
                          value={depositDate}
                          onChange={(e) => setDepositDate(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 2: Member Details */}
                <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-2">
                    <User className="w-4 h-4 text-teal-600" />
                    <span>Member Identity</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Member Name <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        placeholder="Full name as on CNIC"
                        required
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Father / Husband Name
                      </label>
                      <input
                        type="text"
                        value={fatherOrHusbandName}
                        onChange={(e) => setFatherOrHusbandName(e.target.value)}
                        placeholder="S/O, D/O, W/O"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        CNIC Number
                      </label>
                      <input
                        type="text"
                        value={cnic}
                        onChange={(e) => setCnic(e.target.value)}
                        placeholder="e.g. 37405-1234567-1"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Membership Number
                      </label>
                      <input
                        type="text"
                        value={membershipNumber}
                        onChange={(e) => setMembershipNumber(e.target.value)}
                        placeholder="e.g. PV-M-1024"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Property Details */}
                <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-2">
                    <Building2 className="w-4 h-4 text-teal-600" />
                    <span>Plot & Property Reference</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Booking / File No
                      </label>
                      <input
                        type="text"
                        value={bookingOrFileNumber}
                        onChange={(e) => setBookingOrFileNumber(e.target.value)}
                        placeholder="e.g. BK-2024-001"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Plot Number
                      </label>
                      <input
                        type="text"
                        value={plotNumber}
                        onChange={(e) => setPlotNumber(e.target.value)}
                        placeholder="e.g. 142"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Block Name
                      </label>
                      <input
                        type="text"
                        value={blockName}
                        onChange={(e) => setBlockName(e.target.value)}
                        placeholder="e.g. Abbott Block"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Plot Size
                      </label>
                      <input
                        type="text"
                        value={plotSize}
                        onChange={(e) => setPlotSize(e.target.value)}
                        placeholder="e.g. 5 Marla / 1 Kanal"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Plot Type
                      </label>
                      <select
                        value={plotType}
                        onChange={(e) => setPlotType(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                      >
                        <option value="Residential">Residential</option>
                        <option value="Commercial">Commercial</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Membership Plan
                      </label>
                      <select
                        value={membershipPlan}
                        onChange={(e) => setMembershipPlan(e.target.value as any)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                      >
                        <option value="Installments">Installments</option>
                        <option value="Full Payment">Full Payment</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 4: Category, On Account Of & Amount */}
                <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-2">
                    <DollarSign className="w-4 h-4 text-teal-600" />
                    <span>Payment Accounting & Amount</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Payment Category <span className="text-rose-600">*</span>
                      </label>
                      <select
                        value={paymentCategory}
                        onChange={(e) => setPaymentCategory(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                      >
                        <option value="Installment">Installment</option>
                        <option value="Booking">Booking</option>
                        <option value="Down Payment">Down Payment</option>
                        <option value="Full settlement">Full Settlement</option>
                        <option value="Transfer Fee">Transfer Fee</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    {paymentCategory === 'Other' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Custom Category Label <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={otherCategoryLabel}
                          onChange={(e) => setOtherCategoryLabel(e.target.value)}
                          placeholder="e.g. Surcharge / Possession Fee"
                          required
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      On Account Of <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={onAccountOf}
                      onChange={(e) => setOnAccountOf(e.target.value)}
                      placeholder="e.g. Monthly installment #1"
                      required
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Amount Received in PKR <span className="text-rose-600">*</span>
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">PKR</span>
                        <input
                          type="number"
                          min={1}
                          max={500000000}
                          step={1}
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          required
                          className="w-full pl-12 pr-3 py-2 text-xs font-mono font-bold rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 mt-1 block">Whole rupees only, greater than 0.</span>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Amount in Words (Auto-generated)
                      </label>
                      <div className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 font-serif italic min-h-[38px] flex items-center">
                        {calculatedAmountInWords}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions Bar */}
                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={resetForm}
                    disabled={isSubmitting}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting || numericAmount <= 0}
                    className="px-6 py-2.5 rounded-xl bg-[#2D4F37] hover:bg-[#233f2c] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold tracking-wide transition shadow-md flex items-center gap-2 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Issuing Receipt…</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Issue Verified Manual Receipt</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>

            {/* Right Column: Live A4 Preview */}
            <div className={`lg:col-span-6 xl:col-span-6 ${mobileTab === 'form' ? 'hidden lg:block' : ''}`}>
              <div className="sticky top-20 space-y-3">
                {/* Live Preview Header Notice */}
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
                    <span className="text-xs font-bold text-amber-900 tracking-wide">
                      LIVE A4 PREVIEW &bull; UNISSUED DRAFT
                    </span>
                  </div>
                  <span className="text-[10px] text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded font-mono font-bold">
                    No Real QR / Hash Until Issued
                  </span>
                </div>

                {/* Simulated A4 Container scaled to fit cleanly */}
                <div className="bg-slate-200/90 p-2 sm:p-4 rounded-2xl border border-slate-300 shadow-inner overflow-hidden flex justify-center">
                  <div className="w-full max-w-[540px] transform origin-top scale-[0.9] sm:scale-[0.95] xl:scale-100 transition-transform">
                    <OfficialReceiptCopy
                      slip={previewModel}
                      copyBadgeTitle="PREVIEW COPY"
                      isReadOnly={true}
                      dueDayText="before 01st day of each month"
                      isOtherCategory={previewModel.isOtherCategory}
                      otherCategoryLabel={previewModel.otherCategoryLabel}
                      receiptType="manual"
                      isPreview={true}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 1: VIEW OFFICIAL A4 PAYMENT SLIP (ALL COPIES & PRINT)
         ───────────────────────────────────────────────────────────── */}
      {viewingRecord && (
        <OfficialA4PaymentSlip
          slip={buildSlipModel(viewingRecord)}
          viewMode="full"
          onClose={() => setViewingRecord(null)}
          isReadOnly={false}
          dueDayText="before 01st day of each month"
          isOtherCategory={viewingRecord.paymentCategory === 'Other'}
          otherCategoryLabel={viewingRecord.otherCategoryLabel || undefined}
          receiptType="manual"
          isPreview={false}
        />
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 2: ISSUED SLIP CELEBRATION & PRINT MODAL
         ───────────────────────────────────────────────────────────── */}
      {showIssuedModal && issuedSlipModel && issuedReceipt && (
        <OfficialA4PaymentSlip
          slip={issuedSlipModel}
          viewMode="full"
          onClose={() => {
            setShowIssuedModal(false);
            setActiveTab('queue');
          }}
          isReadOnly={false}
          dueDayText="before 01st day of each month"
          isOtherCategory={issuedSlipModel.isOtherCategory}
          otherCategoryLabel={issuedSlipModel.otherCategoryLabel}
          receiptType="manual"
          isPreview={false}
        />
      )}

      {/* ─────────────────────────────────────────────────────────────
          MODAL 3: CANCELLATION REASON CONFIRMATION MODAL
         ───────────────────────────────────────────────────────────── */}
      {cancellingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <span className="p-2.5 rounded-2xl bg-rose-50">
                <ShieldAlert className="w-6 h-6" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900">Cancel Manual Receipt</h3>
                <span className="text-xs font-mono text-slate-500">{cancellingRecord.slipNumber}</span>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              Cancelling this receipt will permanently mark it as <strong>Cancelled</strong>. The public verification page will display an invalid status badge for this receipt.
            </p>

            {cancelError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {cancelError}
              </div>
            )}

            <form onSubmit={handleConfirmCancel} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Cancellation Reason <span className="text-rose-600">*</span>
                </label>
                <textarea
                  id="manual-cancel-reason-input"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Specify reason for cancelling this manual receipt..."
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-rose-600 bg-white text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCancellingRecord(null)}
                  disabled={cancelSubmitting}
                  className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 transition"
                >
                  Keep Active
                </button>
                <button
                  id="confirm-cancel-manual-btn"
                  type="submit"
                  disabled={cancelSubmitting || !cancelReason.trim()}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  {cancelSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Cancelling...</span>
                    </>
                  ) : (
                    <>
                      <Ban className="w-3.5 h-3.5" />
                      <span>Confirm Cancellation</span>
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

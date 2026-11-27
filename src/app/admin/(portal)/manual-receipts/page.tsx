'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Printer,
  RotateCcw,
  Loader2,
  Lock,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  PlusCircle,
  X,
  Ban,
  ShieldCheck,
  ShieldAlert,
  Info,
  Calendar,
  CreditCard,
  FileText,
  Building2,
  User,
  Home,
  Coins,
  Receipt,
  Sparkles,
  Hash,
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
  formatAmountInWords,
  useSlipQrCode,
  formatSlipCnic,
  buildCleanVerifyCaption,
} from '@/components/receipts/OfficialA4PaymentSlip';
import { formatDateDDMMYYYY } from '@/lib/utils/dateFormatter';
import { SOCIETY_CONTACT } from '@/lib/constants/societyContact';

function getPktDateString(): string {
  const pktDate = new Date(Date.now() + 5 * 3600 * 1000);
  return pktDate.toISOString().split('T')[0];
}

export default function ManualReceiptsPage() {
  const router = useRouter();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // ─────────────────────────────────────────────────────────────
  // FILTER STATE: ONLY ALL, ISSUED, CANCELLED
  // ─────────────────────────────────────────────────────────────
  const [statusFilter, setStatusFilter] = useState<'new' | 'issued' | 'cancelled'>('new');
  const [issuedList, setIssuedList] = useState<ManualReceiptRecord[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [queueSearch, setQueueSearch] = useState<string>('');
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);

  // Filtered list of receipts to display as cards
  const filteredReceipts = useMemo(() => {
    if (statusFilter === 'new') return [];
    const q = queueSearch.trim().toLowerCase();
    return issuedList.filter((r) => {
      if (r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.slipNumber?.toLowerCase().includes(q) ||
        r.memberName?.toLowerCase().includes(q) ||
        r.cnic?.toLowerCase().includes(q) ||
        r.transactionReference?.toLowerCase().includes(q) ||
        r.membershipNumber?.toLowerCase().includes(q) ||
        r.plotNumber?.toLowerCase().includes(q) ||
        r.blockName?.toLowerCase().includes(q)
      );
    });
  }, [issuedList, statusFilter, queueSearch]);

  // Is a filter currently active (card queue mode)
  const isFilterActive = statusFilter === 'issued' || statusFilter === 'cancelled';

  // Active record to populate in the print template when printing
  const activeRecord = useMemo(() => {
    if (selectedReceiptId) {
      const match = issuedList.find((r) => r.id === selectedReceiptId);
      if (match) return match;
    }
    return null;
  }, [issuedList, selectedReceiptId]);

  const handlePrintCardSlip = (receipt: ManualReceiptRecord) => {
    setSelectedReceiptId(receipt.id);
    setTimeout(() => {
      if (typeof window !== 'undefined') {
        window.print();
      }
    }, 150);
  };

  // ─────────────────────────────────────────────────────────────
  // EDITABLE SLIP FORM STATE (CLEAN EMPTY INITIAL VALUES)
  // ─────────────────────────────────────────────────────────────
  const [receiptNumberMode, setReceiptNumberMode] = useState<'CUSTOM' | 'AUTO'>('CUSTOM');
  const [customSlipNumber, setCustomSlipNumber] = useState<string>('');
  const [receiptDate, setReceiptDate] = useState<string>(getPktDateString());
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'Bank' | 'Cheque'>('Bank');
  const [bankName, setBankName] = useState<string>('');
  const [transactionReference, setTransactionReference] = useState<string>('');
  const [depositDate, setDepositDate] = useState<string>(getPktDateString());

  // Member Identity
  const [memberName, setMemberName] = useState<string>('');
  const [fatherOrHusbandName, setFatherOrHusbandName] = useState<string>('');
  const [cnic, setCnic] = useState<string>('');
  const [membershipNumber, setMembershipNumber] = useState<string>('');

  // 13-Digit (5-7-1) CNIC input handler
  const handleCnicChange = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 13);
    let formatted = digits;
    if (digits.length > 12) {
      formatted = `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
    } else if (digits.length > 5) {
      formatted = `${digits.slice(0, 5)}-${digits.slice(5)}`;
    }
    setCnic(formatted);
  };

  // Property Details
  const [plotNumber, setPlotNumber] = useState<string>('');
  const [blockName, setBlockName] = useState<string>('');
  const [plotSize, setPlotSize] = useState<string>('');
  const [plotType, setPlotType] = useState<string>('Residential');

  // Categories
  const [paymentCategory, setPaymentCategory] = useState<string>('Installment');
  const [otherCategoryLabel, setOtherCategoryLabel] = useState<string>('');
  const [membershipPlan, setMembershipPlan] = useState<string>('Installment');

  // On Account Of & Amount
  const [onAccountOf, setOnAccountOf] = useState<string>('Installment');
  const userHasEditedRef = useRef<boolean>(false);
  const [amount, setAmount] = useState<string>('');

  const handlePaymentCategoryChange = (cat: string) => {
    setPaymentCategory(cat);
    if (!userHasEditedRef.current) {
      if (cat === 'Installment') {
        setOnAccountOf('Installment');
      } else if (cat === 'Other') {
        setOnAccountOf(otherCategoryLabel.trim());
      } else if (cat === 'Down Payment') {
        setOnAccountOf('Down Payment');
      }
    }
  };

  // Submitting & Feedback
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Cancellation Modal
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [cancelSubmitting, setCancelSubmitting] = useState<boolean>(false);
  const [cancelError, setCancelError] = useState<string | null>(null);


  // Idempotency Key Ref
  const idempotencyKeyRef = useRef<string>('');
  if (!idempotencyKeyRef.current && typeof window !== 'undefined' && window.crypto?.randomUUID) {
    idempotencyKeyRef.current = window.crypto.randomUUID();
  }

  // ─────────────────────────────────────────────────────────────
  // AUTHENTICATION & ACCESS CONTROL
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

  const listReqSeqRef = React.useRef(0);

  // ─────────────────────────────────────────────────────────────
  // FETCH MANUAL RECEIPTS FOR FILTER
  // ─────────────────────────────────────────────────────────────
  const loadReceipts = useCallback(async () => {
    if (!session || !hasAuthority) return;
    const reqId = ++listReqSeqRef.current;
    setLoadingList(true);
    setListError(null);
    try {
      const collected: ManualReceiptRecord[] = [];
      let page = 1;
      let totalPages = 1;
      const MAX_PAGES = 20;

      do {
        const res = await getManualReceipts(session, {
          page,
          pageSize: 100,
          status: 'all',
        });
        if (reqId !== listReqSeqRef.current) return;
        if (!res.ok || !res.data) {
          setListError(res.message || 'Unable to load manual receipts.');
          return;
        }
        const batch = res.data.receipts || [];
        collected.push(...batch);
        totalPages = Math.min(MAX_PAGES, Math.max(1, res.data.totalPages || 1));
        page += 1;
      } while (page <= totalPages);

      if (reqId === listReqSeqRef.current) {
        setIssuedList(collected);
      }
    } catch (err: any) {
      if (reqId === listReqSeqRef.current) {
        setListError(err?.message || 'Unable to load manual receipts.');
      }
    } finally {
      if (reqId === listReqSeqRef.current) {
        setLoadingList(false);
      }
    }
  }, [session, hasAuthority]);

  useEffect(() => {
    if (authChecked && hasAuthority) {
      loadReceipts();
    }
  }, [authChecked, hasAuthority, loadReceipts]);

  // Counts for pills
  const counts = useMemo(() => {
    const issued = issuedList.filter((r) => r.status === 'issued').length;
    const cancelled = issuedList.filter((r) => r.status === 'cancelled').length;
    return { issued, cancelled };
  }, [issuedList]);

  // ─────────────────────────────────────────────────────────────
  // NUMERIC AMOUNT & AMOUNT IN WORDS
  // ─────────────────────────────────────────────────────────────
  const numericAmount = useMemo(() => {
    if (activeRecord) return activeRecord.amount;
    const parsed = parseInt(amount, 10);
    return isNaN(parsed) || parsed < 0 ? 0 : parsed;
  }, [amount, activeRecord]);

  const calculatedAmountInWords = useMemo(() => {
    if (activeRecord) return activeRecord.amountInWords;
    return formatAmountInWords(numericAmount);
  }, [numericAmount, activeRecord]);

  const maxDate = getPktDateString();

  // QR Code for active/issued slip
  const activeQrUri = useSlipQrCode(activeRecord?.qrTarget || '');

  // ─────────────────────────────────────────────────────────────
  // FORM RESET & "NEW SLIP" ACTION
  // ─────────────────────────────────────────────────────────────
  const handleStartNewSlip = () => {
    setStatusFilter('new');
    setSelectedReceiptId(null);
    setReceiptNumberMode('CUSTOM');
    setCustomSlipNumber('');
    setReceiptDate(getPktDateString());
    setPaymentMode('Bank');
    setBankName('');
    setTransactionReference('');
    setDepositDate(getPktDateString());
    setMemberName('');
    setFatherOrHusbandName('');
    setCnic('');
    setMembershipNumber('');
    setPlotNumber('');
    setBlockName('');
    setPlotSize('');
    setPlotType('Residential');
    setPaymentCategory('Installment');
    setOtherCategoryLabel('');
    setMembershipPlan('Installment');
    setOnAccountOf('Installment');
    userHasEditedRef.current = false;
    setAmount('');
    setFormError(null);
    setSuccessToast(null);
    if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
      idempotencyKeyRef.current = window.crypto.randomUUID();
    }
  };

  // ─────────────────────────────────────────────────────────────
  // SUBMIT & PRINT ACTION
  // ─────────────────────────────────────────────────────────────
  const handleIssueAndPrint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);
    setSuccessToast(null);

    if (!session || !hasAuthority) {
      setFormError('You do not have permission to issue receipts.');
      return;
    }

    if (receiptDate > maxDate) {
      setFormError('Receipt date cannot be in the future (PKT).');
      return;
    }

    if (!memberName.trim()) {
      setFormError('Please enter the Member Name.');
      return;
    }

    const cnicDigits = cnic.replace(/\D/g, '');
    if (!cnic.trim()) {
      setFormError('Please enter the CNIC No.');
      return;
    }
    if (cnicDigits.length !== 13) {
      setFormError('CNIC No. must be exactly 13 digits (5-7-1 rule: XXXXX-XXXXXXX-X).');
      return;
    }

    if ((paymentMode === 'Bank' || paymentMode === 'Cheque') && !bankName.trim()) {
      setFormError('Please specify the Bank Name for Bank/Cheque payment.');
      return;
    }

    if (!onAccountOf.trim()) {
      setFormError('Please specify the "On account of" field.');
      return;
    }

    if (numericAmount <= 0) {
      setFormError('Amount must be a whole rupee value greater than 0.');
      return;
    }

    if (paymentCategory === 'Other' && !otherCategoryLabel.trim()) {
      setFormError('Please specify the custom category label for "Other".');
      return;
    }

    if (receiptNumberMode === 'CUSTOM') {
      const cleanCustom = customSlipNumber.trim();
      if (!cleanCustom) {
        setFormError('Please enter a custom receipt number, or choose "Generate Automatically".');
        return;
      }
      if (cleanCustom.length > 60) {
        setFormError('Custom receipt number cannot exceed 60 characters.');
        return;
      }
      const VALID_SLIP_REGEX = /^[A-Za-z0-9\-_./# ]+$/;
      if (!VALID_SLIP_REGEX.test(cleanCustom)) {
        setFormError('Receipt number contains invalid characters. Only letters, numbers, hyphens, underscores, slashes, hashes, dots, and spaces are allowed.');
        return;
      }
    }

    setIsSubmitting(true);

    const payload: CreateManualReceiptInput = {
      receiptNumberMode,
      slipNumber: receiptNumberMode === 'CUSTOM' ? customSlipNumber.trim() : undefined,
      receiptDate,
      paymentMode,
      bankName: bankName.trim() || undefined,
      transactionReference: transactionReference.trim() || undefined,
      depositDate: paymentMode !== 'Cash' ? depositDate || undefined : undefined,
      memberName: memberName.trim(),
      fatherOrHusbandName: fatherOrHusbandName.trim() || undefined,
      cnic: cnic.trim() || undefined,
      membershipNumber: membershipNumber.trim() || undefined,
      plotNumber: plotNumber.trim() || undefined,
      blockName: blockName.trim() || undefined,
      plotSize: plotSize.trim() || undefined,
      plotType,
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
        idempotencyKeyRef.current || 'manual-issue-key'
      );

      if (res.ok && res.receipt) {
        const newReceipt = res.receipt;
        // 1. Add to filter list
        setIssuedList((prev) => [newReceipt, ...prev.filter((r) => r.id !== newReceipt.id)]);
        // 2. Select it
        setSelectedReceiptId(newReceipt.id);
        // 3. Reset idempotency key for next issuance
        if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
          idempotencyKeyRef.current = window.crypto.randomUUID();
        }
        setSuccessToast(`Official Receipt ${newReceipt.slipNumber} successfully issued! Opening print preview...`);
        // 4. Trigger direct print dialog on the single Live A4 receipt
        if (typeof window !== 'undefined') {
          setTimeout(() => {
            window.print();
          }, 350);
        }
      } else {
        setFormError(res.message || 'Failed to issue manual receipt.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'Network error occurred while issuing receipt.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // CANCELLATION HANDLER
  // ─────────────────────────────────────────────────────────────
  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord || !session || !hasAuthority) return;

    if (!cancelReason.trim()) {
      setCancelError('Please specify the cancellation reason.');
      return;
    }

    setCancelSubmitting(true);
    setCancelError(null);

    try {
      const res = await cancelManualReceipt(
        session,
        activeRecord.id,
        cancelReason.trim(),
        window.crypto?.randomUUID ? window.crypto.randomUUID() : 'cancel-token'
      );

      if (res.ok && res.receipt) {
        setIssuedList((prev) =>
          prev.map((item) => (item.id === res.receipt?.id ? res.receipt : item))
        );
        setShowCancelModal(false);
        setSuccessToast(`Receipt ${activeRecord.slipNumber} marked as CANCELLED.`);
      } else {
        setCancelError(res.message || 'Failed to cancel receipt.');
      }
    } catch (err: any) {
      setCancelError(err?.message || 'Error occurred while cancelling receipt.');
    } finally {
      setCancelSubmitting(false);
    }
  };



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

  if (!hasAuthority) {
    return (
      <div className="max-w-xl mx-auto mt-16 p-8 bg-white border border-rose-200 rounded-3xl shadow-sm text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 flex items-center justify-center text-rose-600 mb-4">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">Access Restricted</h2>
        <p className="text-sm text-slate-600 mb-6">
          You do not have the <strong>Manual Receipts Authority</strong> module permission. Please contact your Administrator.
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

  const isViewingIssued = Boolean(activeRecord);

  return (
    <div className="space-y-4 pb-20 max-w-5xl mx-auto w-full min-w-0">
      {/* ─────────────────────────────────────────────────────────────
          CLEAN FILTER BAR: ONLY ALL, ISSUED, CANCELLED + ACTIONS
         ───────────────────────────────────────────────────────────── */}
      <div className="bg-white border-2 border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden">
        {/* Left: ONLY Issued & Cancelled Filter Tabs + New Slip */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto min-w-0">
          <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs max-w-full">
            <button
              id="manual-filter-issued"
              type="button"
              onClick={() => {
                setStatusFilter('issued');
                setSelectedReceiptId(null);
              }}
              className={`px-3 sm:px-3.5 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${statusFilter === 'issued'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <span>Issued</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${statusFilter === 'issued' ? 'bg-emerald-700 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
              >
                {counts.issued}
              </span>
            </button>
            <button
              id="manual-filter-cancelled"
              type="button"
              onClick={() => {
                setStatusFilter('cancelled');
                setSelectedReceiptId(null);
              }}
              className={`px-3 sm:px-3.5 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${statusFilter === 'cancelled'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <span>Cancelled</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${statusFilter === 'cancelled' ? 'bg-rose-700 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
              >
                {counts.cancelled}
              </span>
            </button>
          </div>

          {/* New Blank Slip Button */}
          <button
            type="button"
            onClick={handleStartNewSlip}
            className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${statusFilter === 'new'
                ? 'bg-[#1C3829] text-white border-[#1C3829] shadow-xs'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
          >
            <PlusCircle className="w-3.5 h-3.5 shrink-0" />
            <span>+ New Slip</span>
          </button>
        </div>

        {/* Right: Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 w-full md:w-auto shrink-0">
          {isFilterActive ? (
            <div className="text-xs text-slate-500 font-semibold px-2 py-1">
              Showing {filteredReceipts.length} {statusFilter} {filteredReceipts.length === 1 ? 'slip' : 'slips'}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={handleStartNewSlip}
                disabled={isSubmitting}
                className="flex-1 sm:flex-initial justify-center px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-600 text-xs font-bold transition flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Reset</span>
              </button>

              <button
                id="issue-print-manual-receipt-btn"
                form="editable-a4-slip-form"
                type="submit"
                disabled={isSubmitting || numericAmount <= 0}
                className="flex-1 sm:flex-initial justify-center px-4 sm:px-5 py-2 rounded-xl bg-[#2D4F37] hover:bg-[#233f2c] disabled:opacity-50 text-white text-xs font-bold transition shadow-md flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Issuing &amp; Printing…</span>
                  </>
                ) : (
                  <>
                    <Printer className="w-4 h-4 shrink-0" />
                    <span>Issue &amp; Print Receipt</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>


      {/* Feedback Alerts */}
      {formError && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2 print:hidden">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {successToast && (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessToast(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          CARDS QUEUE: SHOWN WHEN ISSUED OR CANCELLED FILTER IS ACTIVE
          Matches the exact design from Receipts Verification Card!
         ───────────────────────────────────────────────────────────── */}
      {isFilterActive && (
        <div className="space-y-4 print:hidden">
          {/* Queue Search Bar */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="manual-receipts-queue-search"
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="Search by Slip No. (e.g. PC115...), Member Name, CNIC, Bank Ref, Membership No., or Plot..."
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
              {queueSearch && (
                <button
                  type="button"
                  onClick={() => setQueueSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={loadReceipts}
              disabled={loadingList}
              className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            >
              {loadingList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              <span>Refresh</span>
            </button>
          </div>

          {listError ? (
            <div className="bg-rose-50 rounded-2xl border border-rose-200 p-6 text-center space-y-3 shadow-xs">
              <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
              <h3 className="font-serif font-bold text-sm text-rose-900">
                Could not load manual receipts
              </h3>
              <p className="text-xs text-rose-700 max-w-md mx-auto">{listError}</p>
              <button
                type="button"
                onClick={loadReceipts}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : loadingList && issuedList.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-2 shadow-xs">
              <Loader2 className="w-7 h-7 animate-spin text-emerald-700 mx-auto" />
              <p className="text-xs font-medium text-slate-500">Loading manual receipts...</p>
            </div>
          ) : filteredReceipts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center space-y-3 shadow-xs">
              <Receipt className="w-12 h-12 text-slate-300 mx-auto" />
              <h3 className="font-serif font-bold text-base text-slate-800">
                {queueSearch.trim()
                  ? `No ${statusFilter === 'issued' ? 'Issued' : 'Cancelled'} Receipts Match "${queueSearch.trim()}"`
                  : `No ${statusFilter === 'issued' ? 'Issued' : 'Cancelled'} Receipts in this Queue`}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {queueSearch.trim()
                  ? 'Try clearing your search or switching between Issued and Cancelled.'
                  : `There are currently no manual receipts matching the selected ${statusFilter} filter.`}
              </p>
              {queueSearch.trim() ? (
                <button
                  type="button"
                  onClick={() => setQueueSearch('')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold hover:bg-slate-900 transition cursor-pointer mt-2"
                >
                  <X className="w-4 h-4" />
                  <span>Clear Search</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartNewSlip}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1C3829] text-white text-xs font-bold hover:bg-[#233f2c] transition cursor-pointer mt-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>+ Issue New Slip</span>
                </button>
              )}
            </div>
          ) : (
            filteredReceipts.map((r) => (
              <div
                key={r.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs hover:border-teal-600/30 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6 overflow-hidden"
              >
                {/* Left Details */}
                <div className="space-y-3 flex-1 min-w-0">
                  {/* Top row: Member Name, Membership No, Plot, Category, Plot Type, Status */}
                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap min-w-0">
                    <span className="font-serif font-bold text-base text-slate-900 break-words max-w-full">
                      {r.memberName}
                    </span>
                    {r.membershipNumber && (
                      <span className="font-mono text-xs text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded break-all max-w-full">
                        {r.membershipNumber}
                      </span>
                    )}
                    <span className="text-xs text-slate-400">&bull;</span>
                    <span className="font-bold text-xs text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded break-words max-w-full">
                      Plot {r.plotNumber || '—'} ({r.blockName || 'Elite Block'})
                    </span>
                    <span className="text-xs text-slate-400">&bull;</span>
                    <span className="text-xs font-semibold text-slate-700 break-words">
                      {r.onAccountOf || r.paymentCategory}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-200">
                      {r.plotType || 'Residential'}
                    </span>
                    {r.status === 'issued' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        <span>Verified</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-200 flex items-center gap-1">
                        <XCircle className="w-3 h-3 text-rose-600" />
                        <span>Cancelled</span>
                      </span>
                    )}

                    {/* Member details from receipt */}
                    {r.fatherOrHusbandName && (
                      <span className="text-xs text-slate-500 font-medium break-words">
                        S/O {r.fatherOrHusbandName}
                      </span>
                    )}
                    {r.cnic && (
                      <span className="font-mono text-[11px] text-slate-600 bg-slate-100/80 px-2 py-0.5 rounded border border-slate-200 break-all max-w-full">
                        CNIC: {formatSlipCnic(r.cnic)}
                      </span>
                    )}
                  </div>

                  {/* Financial details row - exact 4 columns from screenshot */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        DEPOSITED AMOUNT
                      </span>
                      <span className="font-serif font-bold text-sm text-emerald-800 break-words">
                        Rs {r.amount.toLocaleString()}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        DEPOSITORY BANK
                      </span>
                      <span className="font-semibold text-slate-800 truncate block" title={r.bankName || (r.paymentMode === 'Cash' ? 'Cash Payment' : 'Meezan Bank Limited')}>
                        {r.bankName || (r.paymentMode === 'Cash' ? 'Cash Payment' : 'Meezan Bank Limited')}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        BANK REF / CHALLAN
                      </span>
                      <span className="font-mono font-bold text-slate-800 truncate block" title={r.transactionReference || '—'}>
                        {r.transactionReference || '—'}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        DEPOSIT DATE
                      </span>
                      <span className="text-slate-700">
                        {formatDateDDMMYYYY(r.depositDate || r.receiptDate)}
                      </span>
                    </div>
                  </div>

                  {/* Bottom mint-green strip */}
                  <div className="flex items-center gap-x-3 gap-y-1 text-xs text-slate-600 flex-wrap bg-emerald-50/50 border border-emerald-100 px-3 py-2 rounded-xl min-w-0">
                    <span className="font-mono font-bold text-emerald-900 break-all">
                      Slip #{r.slipNumber}
                    </span>
                    <span>&bull;</span>
                    <span className="break-all">
                      Security Hash: <code className="text-[10px] font-mono break-all">{r.securityHash}</code>
                    </span>
                    <span>&bull;</span>
                    <span className="break-words">
                      Verified by: <strong>{r.issuedByName || 'Chief Executive Officer'}</strong>
                    </span>
                  </div>

                  {/* Cancellation Reason if cancelled */}
                  {r.status === 'cancelled' && (
                    <div className="text-xs text-rose-800 bg-rose-50 p-2.5 rounded-xl border border-rose-200 break-words">
                      <strong>Cancellation Reason:</strong> {r.cancelReason || 'Cancelled by admin'}
                      {r.cancelledAt && ` (${formatDateDDMMYYYY(r.cancelledAt)})`}
                    </div>
                  )}
                </div>

                {/* Right Action buttons: ONLY Print button (no View Bank Slip Image button!) */}
                <div className="flex flex-col sm:flex-row lg:flex-col items-stretch lg:items-end gap-2 w-full lg:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePrintCardSlip(r)}
                    className="w-full sm:w-auto lg:min-w-[170px] px-4 py-2 bg-[#10251E] hover:bg-[#18392C] text-white rounded-xl text-xs font-bold shadow-xs flex items-center justify-center gap-2 cursor-pointer min-h-[44px]"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    <span>View / Print A4 Slip</span>
                  </button>

                  {r.status === 'issued' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedReceiptId(r.id);
                        setCancelReason('');
                        setCancelError(null);
                        setShowCancelModal(true);
                      }}
                      className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer min-h-[36px]"
                    >
                      <Ban className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>Cancel Slip</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MAIN HERO: EXACT REPLICA OF OFFICIAL A4 PAYMENT SLIP (IMAGE 1)
          Hidden on screen when a filter is active; visible when creating a new slip.
          Always printed cleanly when window.print() is called via print:flex!
         ───────────────────────────────────────────────────────────── */}
      <form
        id="editable-a4-slip-form"
        onSubmit={handleIssueAndPrint}
        className={`${isFilterActive ? 'hidden print:flex' : 'flex'
          } w-full min-w-0 bg-slate-200/90 p-2 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-300 shadow-inner justify-center print:bg-transparent print:p-0 print:border-none print:shadow-none print:m-0`}
      >
        {/* A4 Sheet Container */}
        <div
          id="pv-manual-live-slip-sheet"
          className="relative bg-white w-full max-w-[794px] min-w-0 p-2.5 sm:p-7 shadow-xl rounded-md transition-all select-text print:max-w-none print:w-full print:p-0 print:shadow-none print:border-none"
          style={{
            border: '2px solid #1C3829',
            boxSizing: 'border-box',
          }}
        >
          {/* Status Watermark for Cancelled */}
          {activeRecord?.status === 'cancelled' && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
              <span className="text-rose-500/15 font-black text-5xl sm:text-8xl transform -rotate-25 tracking-widest uppercase border-8 border-rose-500/20 px-6 sm:px-8 py-3 sm:py-4 rounded-3xl">
                CANCELLED
              </span>
            </div>
          )}

          <div
            className="w-full min-w-0 h-full flex flex-col justify-between p-2.5 sm:p-3 print:p-3"
            style={{
              border: '2px solid #1C3829',
              borderRadius: '8px',
              boxSizing: 'border-box',
            }}
          >
            {/* ═════════════════════════════════════════════════════════ */}
            {/* HEADER: Exactly as in Picture (Logos, Title, Badges)      */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="relative shrink-0">
              <div className="flex flex-wrap sm:flex-nowrap print:flex-nowrap items-start justify-between gap-2">
                {/* Left Logo: Circular laurel emblem */}
                <div className="order-1 w-16 sm:w-24 print:w-24 shrink-0 flex items-center justify-center pt-0.5">
                  <img
                    src="/new%20assests/updated%20Logo/prime-view-main-brand-logo.png"
                    alt="Prime View Official Brand Mark"
                    className="h-14 sm:h-[74px] print:h-[74px] w-auto object-contain block"
                    onError={(e) => {
                      e.currentTarget.src = '/invoice/prime-view-main-brand-logo.png';
                    }}
                  />
                </div>

                {/* Center: EXACT TEXT FROM PICTURE
                    PRIME VIEW COOPERATIVE
                    HOUSING SOCIETY
                    Head Office: House No. CB-946/2, Near Silk Plaza, Supply, Abbottabad
                    Site Office: Rajoiya Road, Near Bypass Havelian, Abbottabad • Phones: 0333 01 111 12 | +92 312 9980707 */}
                <div className="order-3 sm:order-2 print:order-2 w-full sm:w-auto sm:grow print:w-auto print:grow min-w-0 text-center px-1">
                  <h1 className="font-serif font-black text-base sm:text-2xl print:text-2xl tracking-[0.06em] sm:tracking-[0.12em] print:tracking-[0.12em] text-[#1c3829] leading-tight break-words">
                    PRIME VIEW COOPERATIVE
                  </h1>
                  <h2 className="font-serif font-black text-xs sm:text-lg print:text-lg tracking-[0.1em] sm:tracking-[0.16em] print:tracking-[0.16em] text-[#1c3829] leading-tight">
                    HOUSING SOCIETY
                  </h2>
                  <div className="text-[9.5px] font-semibold text-[#2d5a3f] mt-1 space-y-0.5 leading-normal break-words">
                    <div><strong>Head Office:</strong> {SOCIETY_CONTACT.headOffice}</div>
                    <div><strong>Site Office:</strong> {SOCIETY_CONTACT.siteOffice}</div>
                    <div><strong>Phones:</strong> {SOCIETY_CONTACT.phones}</div>
                  </div>

                  {/* Decorative bronze mountain icon line */}
                  <div className="flex items-center justify-center gap-2 mt-1 w-32 sm:w-48 print:w-48 mx-auto">
                    <div className="h-[1px] bg-amber-700/50 grow" />
                    <svg
                      className="w-5 h-3 text-amber-700/80 shrink-0"
                      viewBox="0 0 24 14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M2 12 L7 4 L11 9 L15 2 L22 12" />
                    </svg>
                    <div className="h-[1px] bg-amber-700/50 grow" />
                  </div>
                </div>

                {/* Right Logo: KPK Cooperative Department + Badge */}
                <div className="order-2 sm:order-3 print:order-3 w-24 sm:w-28 print:w-28 shrink-0 flex flex-col items-center pt-0.5">
                  <img
                    src="/new%20assests/updated%20Logo/cooperative-department-kpk-logo.png"
                    alt="Co-operative Department KPK"
                    className="h-12 sm:h-[68px] print:h-[68px] w-auto object-contain block"
                    onError={(e) => {
                      e.currentTarget.src = '/invoice/cooperative-department-kpk-logo.png';
                    }}
                  />
                  <div className="mt-1 px-2.5 py-0.5 rounded-full border border-slate-400 text-center bg-[#f1f5f1] shadow-2xs w-full max-w-[125px]">
                    <div className="text-[8px] font-black tracking-wider leading-tight text-[#1c3829] uppercase">
                      MEMBER COPY
                    </div>
                    <div className="text-[6.5px] font-bold text-slate-600 tracking-tight leading-tight uppercase">
                      (OFFICIAL VERIFIED RECEIPT)
                    </div>
                  </div>
                </div>
              </div>

              {/* Title: PAYMENT RECEIPT pill with side divider lines */}
              <div className="flex items-center justify-center gap-2 sm:gap-3 my-2">
                <div className="h-[1.5px] bg-gradient-to-r from-transparent via-amber-700/40 to-amber-700/70 w-8 sm:w-24 print:w-24" />
                <div
                  className="rounded-full px-4 sm:px-5 py-0.5 border border-[#1a3826]/30 shadow-2xs"
                  style={{ backgroundColor: '#e9f1e8' }}
                >
                  <span className="font-serif font-black text-xs sm:text-base print:text-base tracking-[0.12em] sm:tracking-[0.2em] print:tracking-[0.2em] text-[#1a3826] whitespace-nowrap">
                    PAYMENT RECEIPT
                  </span>
                </div>
                <div className="h-[1.5px] bg-gradient-to-l from-transparent via-amber-700/40 to-amber-700/70 w-8 sm:w-24 print:w-24" />
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 1. RECEIPT DETAILS: Green Rounded Header                  */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1.5">
              <div
                className="rounded-md px-2 py-0.5 flex items-center gap-2 mb-1.5 border border-[#c6d7c4]"
                style={{ backgroundColor: '#e6eee5' }}
              >
                <div className="w-4 h-4 rounded-xs flex items-center justify-center text-white shrink-0 p-0.5 bg-[#1c3829]">
                  <Receipt className="w-2.5 h-2.5" />
                </div>
                <span className="font-bold text-[10.5px] tracking-[0.16em] uppercase text-[#1c3829]">
                  RECEIPT DETAILS
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-[1.35fr_1fr] print:grid-cols-[1.35fr_1fr] gap-2.5 sm:gap-3 px-1 items-start">
                {/* Receipt No */}
                <div className="flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <Receipt className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="text-[11px] font-semibold text-slate-700 shrink-0">Receipt No.</span>
                    </div>

                    {!isViewingIssued && (
                      <div className="print:hidden inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setReceiptNumberMode('CUSTOM')}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all ${
                            receiptNumberMode === 'CUSTOM'
                              ? 'bg-[#1c3829] text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Hash className="w-2.5 h-2.5" />
                          Custom
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptNumberMode('AUTO')}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all ${
                            receiptNumberMode === 'AUTO'
                              ? 'bg-[#1c3829] text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          Auto
                        </button>
                      </div>
                    )}
                  </div>

                  {isViewingIssued ? (
                    <div className="border border-slate-400 rounded-md bg-white px-2.5 py-1 font-mono font-bold text-[12px] text-slate-900 tracking-normal truncate shadow-2xs">
                      {activeRecord?.slipNumber}
                    </div>
                  ) : receiptNumberMode === 'CUSTOM' ? (
                    <div className="space-y-1">
                      <div className="hidden print:block border border-slate-400 rounded-md bg-white px-2.5 py-1 font-mono font-bold text-[12px] text-slate-900">
                        {customSlipNumber.trim() || '[Custom Number Pending]'}
                      </div>
                      <input
                        type="text"
                        value={customSlipNumber}
                        onChange={(e) => setCustomSlipNumber(e.target.value)}
                        placeholder="e.g. 1025, REC-786, 2026-00145"
                        maxLength={60}
                        className="print:hidden w-full border border-slate-400 rounded-md bg-white px-2.5 py-1 font-mono font-bold text-[12px] text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-hidden focus:border-[#1c3829] focus:ring-1 focus:ring-[#1c3829] shadow-2xs"
                      />
                      <p className="print:hidden text-[9.5px] text-slate-500 font-sans leading-tight">
                        Preserves exact casing and leading zeros (e.g. 00145). Checked globally across all receipts.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="border border-slate-300 rounded-md bg-slate-50 px-2.5 py-1 font-mono italic text-[11px] sm:text-[12px] text-slate-500 shadow-2xs select-none">
                        [Auto-generated upon issuance &bull; PV-SLIP-YYYY-XXXXXXXXXX]
                      </div>
                      <p className="print:hidden text-[9.5px] text-slate-500 font-sans leading-tight">
                        Guaranteed unique official slip number assigned by backend upon issuance.
                      </p>
                    </div>
                  )}
                </div>

                {/* Receipt Date */}
                <div className="flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="text-[11px] font-semibold text-slate-700 shrink-0">Receipt Date</span>
                  </div>
                  {isViewingIssued ? (
                    <div className="border border-slate-400 rounded-md bg-white px-2.5 py-1 font-mono font-bold text-[11.5px] text-slate-900 tracking-wider shadow-2xs">
                      {formatDateDDMMYYYY(activeRecord?.receiptDate)}
                    </div>
                  ) : (
                    <>
                      <div className="hidden print:block border border-slate-400 rounded-md bg-white px-2.5 py-1 font-mono font-bold text-[11.5px] text-slate-900 tracking-wider shadow-2xs">
                        {formatDateDDMMYYYY(receiptDate)}
                      </div>
                      <input
                        type="date"
                        max={maxDate}
                        value={receiptDate}
                        onChange={(e) => setReceiptDate(e.target.value)}
                        required
                        className="print:hidden w-full border border-slate-400 rounded-md bg-white px-2 py-1 font-mono font-bold text-[11px] sm:text-[12px] text-slate-900 focus:outline-hidden focus:border-[#1c3829] focus:ring-1 focus:ring-[#1c3829] shadow-2xs"
                      />
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 2. PAYMENT RECEIVED IN: Green Rounded Header              */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1.5">
              <div
                className="rounded-md px-2 py-0.5 flex items-center gap-2 mb-1.5 border border-[#c6d7c4]"
                style={{ backgroundColor: '#e6eee5' }}
              >
                <div className="w-4 h-4 rounded-xs flex items-center justify-center text-white shrink-0 p-0.5 bg-[#1c3829]">
                  <CreditCard className="w-2.5 h-2.5" />
                </div>
                <span className="font-bold text-[10.5px] tracking-[0.16em] uppercase text-[#1c3829]">
                  PAYMENT RECEIVED IN
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 print:grid-cols-12 gap-3 px-1 items-start md:items-center print:items-center">
                {/* Left checkboxes: Cash, Bank, Cheque */}
                <div className="md:col-span-5 print:col-span-5 flex flex-wrap items-center justify-between gap-2 md:pr-3 print:pr-3 pb-2 md:pb-0 print:pb-0 border-b md:border-b-0 md:border-r print:border-b-0 print:border-r border-slate-200">
                  {(['Cash', 'Bank', 'Cheque'] as const).map((mode) => {
                    const isChecked = isViewingIssued
                      ? activeRecord?.paymentMode === mode
                      : paymentMode === mode;
                    return (
                      <label
                        key={mode}
                        className={`flex items-center gap-1.5 text-[11px] select-none ${isViewingIssued ? 'cursor-default' : 'cursor-pointer'
                          }`}
                      >
                        <div
                          className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${isChecked
                              ? 'bg-[#1f4a30] text-white border border-[#1f4a30]'
                              : 'bg-white border border-slate-500'
                            }`}
                        >
                          {isChecked ? '✔' : ''}
                        </div>
                        <input
                          type="radio"
                          name="paymentMode"
                          value={mode}
                          checked={isChecked}
                          disabled={isViewingIssued}
                          onChange={() => setPaymentMode(mode)}
                          className="sr-only"
                        />
                        <span className={isChecked ? 'font-bold text-slate-900' : 'text-slate-800 font-medium'}>
                          {mode}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Right stacked lines: Bank Name, Transaction Ref, Deposit Date */}
                <div className="md:col-span-7 print:col-span-7 flex items-start gap-2 md:pl-1 print:pl-1 min-w-0 w-full">
                  <Building2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                  <div className="grow min-w-0 space-y-1.5 sm:space-y-1">
                    {/* Bank Name */}
                    <div className="flex flex-col sm:flex-row sm:items-baseline print:flex-row print:items-baseline min-h-[22px] text-[11px] leading-tight gap-0.5 sm:gap-0">
                      <span className="shrink-0 text-slate-800 font-medium sm:w-[160px] print:w-[160px]">Bank Name</span>
                      <span className="hidden sm:inline print:inline shrink-0 text-slate-500 font-normal px-1">:</span>
                      <div className="grow min-w-0 w-full sm:w-auto border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900 break-words">{activeRecord?.bankName || '—'}</span>
                        ) : (
                          <input
                            type="text"
                            value={bankName}
                            onChange={(e) => setBankName(e.target.value)}
                            placeholder="Bank Name"
                            className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                          />
                        )}
                      </div>
                    </div>

                    {/* Transaction / Reference No */}
                    <div className="flex flex-col sm:flex-row sm:items-baseline print:flex-row print:items-baseline min-h-[22px] text-[11px] leading-tight gap-0.5 sm:gap-0">
                      <span className="shrink-0 text-slate-800 font-medium sm:w-[160px] print:w-[160px]">Transaction / Reference No.</span>
                      <span className="hidden sm:inline print:inline shrink-0 text-slate-500 font-normal px-1">:</span>
                      <div className="grow min-w-0 w-full sm:w-auto border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900 font-mono break-all">{activeRecord?.transactionReference || '—'}</span>
                        ) : (
                          <input
                            type="text"
                            value={transactionReference}
                            onChange={(e) => setTransactionReference(e.target.value)}
                            placeholder="Reference No."
                            className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 font-mono focus:outline-hidden text-[11px]"
                          />
                        )}
                      </div>
                    </div>

                    {/* Deposit Date */}
                    <div className="flex flex-col sm:flex-row sm:items-baseline print:flex-row print:items-baseline min-h-[22px] text-[11px] leading-tight gap-0.5 sm:gap-0">
                      <span className="shrink-0 text-slate-800 font-medium sm:w-[160px] print:w-[160px]">Deposit Date</span>
                      <span className="hidden sm:inline print:inline shrink-0 text-slate-500 font-normal px-1">:</span>
                      <div className="grow min-w-0 w-full sm:w-auto border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900">{formatDateDDMMYYYY(activeRecord?.depositDate)}</span>
                        ) : (
                          <>
                            <span className="hidden print:inline font-bold text-slate-900">{formatDateDDMMYYYY(depositDate)}</span>
                            <input
                              type="date"
                              max={maxDate}
                              value={depositDate}
                              onChange={(e) => setDepositDate(e.target.value)}
                              className="print:hidden w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                            />
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 3. MEMBER DETAILS: Green Rounded Header                   */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1.5">
              <div
                className="rounded-md px-2 py-0.5 flex items-center gap-2 mb-1.5 border border-[#c6d7c4]"
                style={{ backgroundColor: '#e6eee5' }}
              >
                <div className="w-4 h-4 rounded-xs flex items-center justify-center text-white shrink-0 p-0.5 bg-[#1c3829]">
                  <User className="w-2.5 h-2.5" />
                </div>
                <span className="font-bold text-[10.5px] tracking-[0.16em] uppercase text-[#1c3829]">
                  MEMBER DETAILS
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-2.5 md:gap-4 print:gap-4 px-1">
                {/* Left: Name & CNIC No */}
                <div className="space-y-1.5 sm:space-y-1 min-w-0">
                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[60px]">Name</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow min-w-0 border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900 break-words">{activeRecord?.memberName}</span>
                      ) : (
                        <input
                          type="text"
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                          placeholder="Member Name"
                          required
                          className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[60px]">CNIC No.</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow min-w-0 border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900 font-mono">{formatSlipCnic(activeRecord?.cnic)}</span>
                      ) : (
                        <input
                          type="text"
                          value={cnic}
                          onChange={(e) => handleCnicChange(e.target.value)}
                          placeholder="XXXXX-XXXXXXX-X"
                          maxLength={15}
                          required
                          className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 font-mono focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Father's Name & Membership No */}
                <div className="space-y-1.5 sm:space-y-1 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-baseline print:flex-row print:items-baseline min-h-[22px] text-[11px] leading-tight gap-0.5 sm:gap-0">
                    <span className="shrink-0 text-slate-800 font-medium sm:w-[165px] print:w-[165px]">Father&apos;s / Husband&apos;s Name</span>
                    <span className="hidden sm:inline print:inline shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow min-w-0 w-full sm:w-auto border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900 break-words">{activeRecord?.fatherOrHusbandName || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={fatherOrHusbandName}
                          onChange={(e) => setFatherOrHusbandName(e.target.value)}
                          placeholder="Father's / Husband's Name"
                          className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-baseline print:flex-row print:items-baseline min-h-[22px] text-[11px] leading-tight gap-0.5 sm:gap-0">
                    <span className="shrink-0 text-slate-800 font-medium sm:w-[165px] print:w-[165px]">Membership No.</span>
                    <span className="hidden sm:inline print:inline shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow min-w-0 w-full sm:w-auto border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900 font-mono break-all">{activeRecord?.membershipNumber || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={membershipNumber}
                          onChange={(e) => setMembershipNumber(e.target.value)}
                          placeholder="Membership No."
                          className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 font-mono focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 4. PROPERTY DETAILS: Green Rounded Header                 */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1.5">
              <div
                className="rounded-md px-2 py-0.5 flex items-center gap-2 mb-1.5 border border-[#c6d7c4]"
                style={{ backgroundColor: '#e6eee5' }}
              >
                <div className="w-4 h-4 rounded-xs flex items-center justify-center text-white shrink-0 p-0.5 bg-[#1c3829]">
                  <Home className="w-2.5 h-2.5" />
                </div>
                <span className="font-bold text-[10.5px] tracking-[0.16em] uppercase text-[#1c3829]">
                  PROPERTY DETAILS
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 print:grid-cols-12 gap-2.5 md:gap-3 print:gap-3 px-1">
                {/* Left side — exactly three fields: Block Number, Plot Number, Plot Size */}
                <div className="md:col-span-6 print:col-span-6 space-y-1 min-w-0 pr-2">
                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[85px]">Block Number</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow min-w-0 border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.blockName || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={blockName}
                          onChange={(e) => setBlockName(e.target.value)}
                          placeholder="Block Number"
                          className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[85px]">Plot Number</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow min-w-0 border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.plotNumber || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={plotNumber}
                          onChange={(e) => setPlotNumber(e.target.value)}
                          placeholder="Plot Number"
                          className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[85px]">Plot Size</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow min-w-0 border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.plotSize || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={plotSize}
                          onChange={(e) => setPlotSize(e.target.value)}
                          placeholder="Plot Size"
                          className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Right side — exactly four checkboxes: Residential, Commercial, Farmhouse, Chalet with vertical dotted line */}
                <div className="md:col-span-6 print:col-span-6 border-t pt-3 md:border-t-0 md:pt-0 md:border-l print:border-t-0 print:pt-0 print:border-l border-dashed border-slate-300 md:pl-3 print:pl-3 flex flex-col justify-center min-w-0">
                  <div className="grid grid-cols-2 gap-y-2 gap-x-2">
                    {['Residential', 'Commercial', 'Farmhouse', 'Chalet'].map((typeOption) => {
                      const isChecked = isViewingIssued
                        ? (activeRecord?.plotType === typeOption || (typeOption === 'Farmhouse' && activeRecord?.plotType === 'Farm Houses'))
                        : (plotType === typeOption || (typeOption === 'Farmhouse' && plotType === 'Farm Houses'));
                      return (
                        <label
                          key={typeOption}
                          className={`flex items-center gap-1.5 text-[11px] select-none ${isViewingIssued ? 'cursor-default' : 'cursor-pointer'}`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${isChecked
                              ? 'bg-[#1f4a30] text-white border border-[#1f4a30]'
                              : 'bg-white border border-slate-500'
                            }`}
                          >
                            {isChecked ? '✔' : ''}
                          </div>
                          <input
                            type="radio"
                            name="plotType"
                            value={typeOption}
                            checked={isChecked}
                            disabled={isViewingIssued}
                            onChange={() => setPlotType(typeOption)}
                            className="sr-only"
                          />
                          <span className={isChecked ? 'font-bold text-slate-900' : 'text-slate-800 font-medium'}>
                            {typeOption}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 5. PAYMENT DETAILS: Green Rounded Header                  */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1.5">
              <div
                className="rounded-md px-2 py-0.5 flex items-center gap-2 mb-1.5 border border-[#c6d7c4]"
                style={{ backgroundColor: '#e6eee5' }}
              >
                <div className="w-4 h-4 rounded-xs flex items-center justify-center text-white shrink-0 p-0.5 bg-[#1c3829]">
                  <FileText className="w-2.5 h-2.5" />
                </div>
                <span className="font-bold text-[10.5px] tracking-[0.16em] uppercase text-[#1c3829]">
                  PAYMENT DETAILS
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 print:grid-cols-12 gap-3 px-1">
                {/* Left: Payment Category Boxes (Order: Down Payment, Full Settlement, Installment, Membership & Share Fee, Transfer Fee, Other) */}
                <div className="md:col-span-6 print:col-span-6 md:pr-2 print:pr-2 min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-800 mb-1.5">
                    PAYMENT CATEGORY
                  </div>
                  <div className="grid grid-cols-2 gap-y-1.5 gap-x-2">
                    {['Down Payment', 'Full Settlement', 'Installment', 'Membership & Share Fee', 'Transfer Fee', 'Other'].map((cat) => {
                      const isChecked = isViewingIssued
                        ? (activeRecord?.paymentCategory === cat || (cat === 'Full Settlement' && activeRecord?.paymentCategory === 'Full settlement'))
                        : paymentCategory === cat;
                      return (
                        <label
                          key={cat}
                          className={`flex items-center gap-1.5 text-[11px] select-none ${isViewingIssued ? 'cursor-default' : 'cursor-pointer'
                            }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${isChecked
                                ? 'bg-[#1f4a30] text-white border border-[#1f4a30]'
                                : 'bg-white border border-slate-500'
                              }`}
                          >
                            {isChecked ? '✔' : ''}
                          </div>
                          <input
                            type="radio"
                            name="paymentCategory"
                            value={cat}
                            checked={isChecked}
                            disabled={isViewingIssued}
                            onChange={() => handlePaymentCategoryChange(cat)}
                            className="sr-only"
                          />
                          <span className={isChecked ? 'font-bold text-slate-900' : 'text-slate-800 font-medium'}>
                            {cat}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  {paymentCategory === 'Other' && (
                    <div className="mt-2 flex items-baseline gap-1.5 text-[11px]">
                      <span className="shrink-0 text-slate-700 font-semibold">Other Specify:</span>
                      <div className="grow min-w-0 border-b border-slate-500 flex items-baseline pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900">{activeRecord?.otherCategoryLabel || '—'}</span>
                        ) : (
                          <input
                            type="text"
                            value={otherCategoryLabel}
                            onChange={(e) => {
                              const val = e.target.value;
                              setOtherCategoryLabel(val);
                              if (paymentCategory === 'Other' && !userHasEditedRef.current) {
                                setOnAccountOf(val);
                              }
                            }}
                            placeholder="Specify payment category..."
                            maxLength={40}
                            required={paymentCategory === 'Other'}
                            className="w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: Membership Plan Boxes (Full Payment, Installment, Half Year Payment) & On Account Of */}
                <div className="md:col-span-6 print:col-span-6 border-t pt-3 md:border-t-0 md:pt-0 md:border-l print:border-t-0 print:pt-0 print:border-l border-dashed border-slate-300 md:pl-3 print:pl-3 flex flex-col justify-between min-w-0">
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-800 mb-1.5">
                      MEMBERSHIP PLAN
                    </div>
                    <div className="flex flex-wrap items-center gap-4 sm:gap-6 mt-1 mb-2">
                      {['Full Payment', 'Installment', 'Half Year Payment'].map((plan) => {
                        const isChecked = isViewingIssued
                          ? (activeRecord?.membershipPlan === plan || (plan === 'Installment' && activeRecord?.membershipPlan === 'Installments'))
                          : membershipPlan === plan;
                        return (
                          <label
                            key={plan}
                            className={`flex items-center gap-1.5 text-[11px] select-none ${isViewingIssued ? 'cursor-default' : 'cursor-pointer'
                              }`}
                          >
                            <div
                              className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${isChecked
                                  ? 'bg-[#1f4a30] text-white border border-[#1f4a30]'
                                  : 'bg-white border border-slate-500'
                                }`}
                            >
                              {isChecked ? '✔' : ''}
                            </div>
                            <input
                              type="radio"
                              name="membershipPlan"
                              value={plan}
                              checked={isChecked}
                              disabled={isViewingIssued}
                              onChange={() => setMembershipPlan(plan as any)}
                              className="sr-only"
                            />
                            <span className={isChecked ? 'font-bold text-slate-900' : 'text-slate-800 font-medium'}>
                              {plan}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-1">
                    <div className="flex items-start min-h-[22px] text-[11px] leading-tight">
                      <span className="shrink-0 text-slate-800 font-medium w-[90px] pt-0.5">On Account Of</span>
                      <span className="shrink-0 text-slate-500 font-normal px-1 pt-0.5">:</span>
                      <div className="grow min-w-0 border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span
                            className={`font-bold text-slate-900 break-words leading-tight block w-full ${
                              (activeRecord?.onAccountOf?.length || 0) > 70
                                ? 'text-[9.5px] leading-[12px]'
                                : 'text-[10.5px] leading-[13.5px]'
                            }`}
                          >
                            {activeRecord?.onAccountOf}
                          </span>
                        ) : (
                          <textarea
                            rows={2}
                            value={onAccountOf}
                            onChange={(e) => {
                              userHasEditedRef.current = true;
                              setOnAccountOf(e.target.value);
                            }}
                            placeholder="On Account Of"
                            required
                            className={`w-full min-w-0 bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden resize-none p-0 m-0 overflow-hidden block break-words ${
                              onAccountOf.length > 70
                                ? 'text-[9.5px] leading-[12px]'
                                : 'text-[10.5px] leading-[13.5px]'
                            }`}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 6. AMOUNT RECEIVED & IN WORDS                             */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div
              className="shrink-0 mb-1.5 rounded-lg border border-[#cbd8cb] p-2.5 sm:p-2 flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-2.5 sm:gap-3 shadow-2xs"
              style={{ backgroundColor: '#ebf1eb' }}
            >
              {/* Amount Box: PKR 71,130/- */}
              <div className="flex items-center gap-2 shrink-0">
                <div className="w-7 h-7 rounded-full bg-[#1c3829] text-white flex items-center justify-center shrink-0">
                  <Coins className="w-3.5 h-3.5" />
                </div>
                <div className="flex flex-col">
                  <span className="text-[9.5px] font-bold text-slate-700 leading-tight">Amount</span>
                  <span className="text-[9.5px] font-bold text-slate-700 leading-tight">Received</span>
                </div>
                {isViewingIssued ? (
                  <div className="border border-slate-400 rounded-md bg-white px-3 py-1 font-mono font-black text-sm sm:text-base text-slate-900 shadow-2xs tracking-tight">
                    PKR {Number(activeRecord?.amount).toLocaleString('en-US')}/-
                  </div>
                ) : (
                  <div className="flex items-center border border-slate-400 rounded-md bg-white px-2 py-0.5 shadow-2xs">
                    <span className="font-mono font-black text-xs text-slate-700 pr-1">PKR</span>
                    <input
                      type="number"
                      min={1}
                      max={500000000}
                      step={1}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0"
                      required
                      className="w-28 sm:w-32 print:w-32 min-w-0 border-0 bg-transparent font-mono font-black text-sm sm:text-base text-slate-900 focus:outline-hidden"
                    />
                    <span className="font-mono font-black text-xs text-slate-700">/-</span>
                  </div>
                )}
              </div>

              {/* In Words */}
              <div className="grow min-w-0 border-t pt-2 sm:border-t-0 sm:pt-0 sm:border-l print:border-t-0 print:pt-0 print:border-l border-slate-300 sm:pl-3 print:pl-3 flex flex-col justify-center">
                <span className="text-[9.5px] font-bold text-slate-600 uppercase tracking-wider mb-0.5">
                  IN WORDS
                </span>
                <div className="border-b border-slate-400 pb-0.5 text-[11px] font-bold text-slate-900 leading-tight font-serif break-words">
                  {numericAmount > 0 ? calculatedAmountInWords : '—'}
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 7. LOWER 3 CARDS: Instructions, Hash, Verification QR    */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1 grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-3 px-1">
              {/* Col 1: Special Instructions */}
              <div className="sm:col-span-6 print:col-span-6 flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[10px]">
                  <Info className="w-3 h-3 text-slate-600 shrink-0" />
                  <span>SPECIAL INSTRUCTIONS</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-2 min-h-[100px] sm:h-[120px] print:h-[120px] flex flex-col justify-center text-[9px] text-slate-700 leading-relaxed shadow-2xs">
                  <ol className="list-decimal pl-3 space-y-1.5 font-medium">
                    <li>Please make sure to pay the installment before the 5th of each month.</li>
                    <li>Keep the receipt and original with your plot file, which shall be demanded at the time of dues clearance certificate.</li>
                  </ol>
                </div>
              </div>

              {/* Col 2: Security Hash Box */}
              <div className="sm:col-span-3 print:col-span-3 flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[9.5px]">
                  <Lock className="w-3 h-3 text-slate-600 shrink-0" />
                  <span>SECURITY HASH</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-2 min-h-[90px] sm:h-[120px] print:h-[120px] flex flex-col justify-center items-center text-center shadow-2xs">
                  <span className="text-[8.5px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                    DIGITAL SIGNATURE
                  </span>
                  {isViewingIssued ? (
                    <div className="border border-slate-300 rounded bg-slate-50 px-2 py-1.5 font-mono font-bold text-[10px] text-slate-900 select-all tracking-wider text-center break-all shadow-2xs w-full">
                      {activeRecord?.securityHash}
                    </div>
                  ) : (
                    <div className="border border-amber-300 rounded bg-amber-50 px-2 py-1.5 font-mono font-bold text-[9px] text-amber-800 select-none tracking-wider text-center break-all shadow-2xs w-full">
                      PV-SEC-[GENERATED-ON-ISSUE]
                    </div>
                  )}
                </div>
              </div>

              {/* Col 3: Receipt Verification QR */}
              <div className="sm:col-span-3 print:col-span-3 flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[10px]">
                  <ShieldCheck className="w-3 h-3 text-slate-600 shrink-0" />
                  <span>RECEIPT VERIFICATION</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-1.5 min-h-[120px] sm:h-[120px] print:h-[120px] flex flex-col justify-between items-center text-center shadow-2xs">
                  <div className="w-[74px] h-[74px] flex items-center justify-center overflow-hidden">
                    {isViewingIssued && activeQrUri ? (
                      <img
                        src={activeQrUri}
                        alt="Scan QR"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="w-full h-full border border-dashed border-slate-300 rounded flex flex-col items-center justify-center p-1 text-[7.5px] text-slate-400 text-center font-mono">
                        <span>QR CODE</span>
                        <span>ON ISSUE</span>
                      </div>
                    )}
                  </div>
                  <span className="text-[8px] font-bold text-slate-700 tracking-tight">Scan to Verify</span>
                  <span className="text-[6.5px] text-slate-500 font-mono tracking-tighter truncate max-w-full px-1" title={isViewingIssued && activeRecord ? buildCleanVerifyCaption(activeRecord.qrTarget, activeRecord.verificationToken, activeRecord.slipNumber) : '[Assigned on issue]'}>
                    {isViewingIssued && activeRecord
                      ? buildCleanVerifyCaption(activeRecord.qrTarget, activeRecord.verificationToken, activeRecord.slipNumber)
                      : '[Assigned on issue]'}
                  </span>
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 8. FOOTER: Exact society footer from picture              */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 pt-1 mt-1 border-t-2 border-[#1c3829] text-center select-none">
              <div className="text-[9.5px] font-black tracking-wider text-[#1c3829] uppercase break-words">
                Prime View Cooperative Housing Society Limited
              </div>
              <div className="text-[7.5px] font-semibold text-slate-600 tracking-tight mt-0.5 break-words">
                Head Office: {SOCIETY_CONTACT.headOffice} &bull; Site Office: {SOCIETY_CONTACT.siteOffice} &bull; Contact: {SOCIETY_CONTACT.phones}
              </div>
            </div>
          </div>
        </div>
      </form>



      {/* ─────────────────────────────────────────────────────────────
          MODAL: CANCELLATION REASON CONFIRMATION
         ───────────────────────────────────────────────────────────── */}
      {showCancelModal && activeRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <span className="p-2.5 rounded-2xl bg-rose-50">
                <ShieldAlert className="w-6 h-6" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900">Cancel Manual Receipt</h3>
                <span className="text-xs font-mono text-slate-500">{activeRecord.slipNumber}</span>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              This action will mark this receipt as <strong>Cancelled</strong>. The public verification page will display an invalid status.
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
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Specify reason for cancelling this receipt..."
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-rose-600 bg-white text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  disabled={cancelSubmitting}
                  className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 transition cursor-pointer"
                >
                  Keep Active
                </button>
                <button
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
      {/* ─────────────────────────────────────────────────────────────
          PRINT STYLES: DIRECT HIGH-FIDELITY PRINT OF SINGLE A4 RECEIPT
         ───────────────────────────────────────────────────────────── */}
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 210mm !important;
            height: 297mm !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * {
            visibility: hidden;
          }
          #editable-a4-slip-form,
          #editable-a4-slip-form * {
            visibility: visible;
          }
          .no-print,
          header,
          aside,
          nav,
          button,
          footer,
          #global-whatsapp-fab,
          [data-portal-sidebar],
          [data-portal-header],
          .member-sidebar,
          .admin-sidebar {
            display: none !important;
            visibility: hidden !important;
          }
          #editable-a4-slip-form {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 210mm !important;
            height: 296mm !important;
            max-height: 296mm !important;
            background: #ffffff !important;
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
            margin: 0 !important;
            display: flex !important;
            flex-direction: column !important;
            overflow: hidden !important;
          }
          #pv-manual-live-slip-sheet {
            width: 210mm !important;
            height: 296mm !important;
            max-height: 296mm !important;
            box-shadow: none !important;
            border: none !important;
            margin: 0 auto !important;
            padding: 7mm 9mm !important;
            box-sizing: border-box !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            overflow: hidden !important;
          }
          #pv-manual-live-slip-sheet > div {
            height: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
          }
          #pv-manual-live-slip-sheet input,
          #pv-manual-live-slip-sheet select {
            border: none !important;
            outline: none !important;
            background: transparent !important;
            box-shadow: none !important;
            color: #0f172a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
    </div>
  );
}

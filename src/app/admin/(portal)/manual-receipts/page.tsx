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
} from '@/components/receipts/OfficialA4PaymentSlip';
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
  const [statusFilter, setStatusFilter] = useState<'all' | 'issued' | 'cancelled'>('all');
  const [issuedList, setIssuedList] = useState<ManualReceiptRecord[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | 'new'>('new');

  // Filtered list of receipts to select from
  const filteredReceipts = useMemo(() => {
    return issuedList.filter((r) => {
      if (statusFilter === 'all') return true;
      return r.status === statusFilter;
    });
  }, [issuedList, statusFilter]);

  // Is a filter currently active
  const isFilterActive = statusFilter !== 'all' || selectedReceiptId !== 'new';

  // Currently displayed / active issued receipt (if inspecting an existing one or in filter view)
  const activeRecord = useMemo(() => {
    if (selectedReceiptId !== 'new') {
      const match = issuedList.find((r) => r.id === selectedReceiptId);
      if (match) return match;
    }
    if (statusFilter !== 'all' && filteredReceipts.length > 0) {
      return filteredReceipts[0];
    }
    return null;
  }, [issuedList, selectedReceiptId, statusFilter, filteredReceipts]);

  // ─────────────────────────────────────────────────────────────
  // EDITABLE SLIP FORM STATE (CLEAN EMPTY INITIAL VALUES)
  // ─────────────────────────────────────────────────────────────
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
  const [bookingOrFileNumber, setBookingOrFileNumber] = useState<string>('');
  const [plotNumber, setPlotNumber] = useState<string>('');
  const [blockName, setBlockName] = useState<string>('');
  const [plotSize, setPlotSize] = useState<string>('');
  const [plotType, setPlotType] = useState<'Residential' | 'Commercial' | 'Farm Houses'>('Residential');

  // Categories
  const [paymentCategory, setPaymentCategory] = useState<string>('Installment');
  const [otherCategoryLabel, setOtherCategoryLabel] = useState<string>('');
  const [membershipPlan, setMembershipPlan] = useState<'Full Payment' | 'Installments'>('Installments');

  // On Account Of & Amount
  const [onAccountOf, setOnAccountOf] = useState<string>('');
  const [amount, setAmount] = useState<string>('');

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

  // ─────────────────────────────────────────────────────────────
  // FETCH MANUAL RECEIPTS FOR FILTER
  // ─────────────────────────────────────────────────────────────
  const loadReceipts = useCallback(async () => {
    if (!session || !hasAuthority) return;
    setLoadingList(true);
    try {
      const res = await getManualReceipts(session, {
        page: 1,
        pageSize: 50,
        status: statusFilter,
      });
      if (res.ok && res.data) {
        setIssuedList(res.data.receipts || []);
      }
    } catch {
      // non-fatal
    } finally {
      setLoadingList(false);
    }
  }, [session, hasAuthority, statusFilter]);

  useEffect(() => {
    if (authChecked && hasAuthority) {
      loadReceipts();
    }
  }, [authChecked, hasAuthority, loadReceipts]);

  // Counts for pills
  const counts = useMemo(() => {
    const all = issuedList.length;
    const issued = issuedList.filter((r) => r.status === 'issued').length;
    const cancelled = issuedList.filter((r) => r.status === 'cancelled').length;
    return { all, issued, cancelled };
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
    setStatusFilter('all');
    setSelectedReceiptId('new');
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
    setBookingOrFileNumber('');
    setPlotNumber('');
    setBlockName('');
    setPlotSize('');
    setPlotType('Residential');
    setPaymentCategory('Installment');
    setOtherCategoryLabel('');
    setMembershipPlan('Installments');
    setOnAccountOf('');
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

    setIsSubmitting(true);

    const payload: CreateManualReceiptInput = {
      slipNumber: customSlipNumber.trim() || undefined,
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
          You do not have the <strong>Manual Receipts Authority</strong> module permission. Please contact your Super Administrator.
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
    <div className="space-y-4 pb-20 max-w-5xl mx-auto">
      {/* ─────────────────────────────────────────────────────────────
          CLEAN FILTER BAR: ONLY ALL, ISSUED, CANCELLED + ACTIONS
         ───────────────────────────────────────────────────────────── */}
      <div className="bg-white border-2 border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden">
        {/* Left: ONLY All, Issued, Cancelled Filter Tabs */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs">
            <button
              id="manual-filter-all"
              type="button"
              onClick={() => {
                setStatusFilter('all');
                if (issuedList.length > 0) {
                  setSelectedReceiptId(issuedList[0].id);
                }
              }}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                statusFilter === 'all' && selectedReceiptId !== 'new'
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
                const first = issuedList.find((r) => r.status === 'issued');
                if (first) setSelectedReceiptId(first.id);
              }}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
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
                const first = issuedList.find((r) => r.status === 'cancelled');
                if (first) setSelectedReceiptId(first.id);
              }}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                statusFilter === 'cancelled'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cancelled
            </button>
          </div>

          {/* New Blank Slip Button */}
          <button
            type="button"
            onClick={handleStartNewSlip}
            className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              selectedReceiptId === 'new' && statusFilter === 'all'
                ? 'bg-[#1C3829] text-white border-[#1C3829] shadow-xs'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>+ New Slip</span>
          </button>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {isViewingIssued ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') window.print();
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Official Slip</span>
              </button>

              {activeRecord?.status === 'issued' && (
                <button
                  type="button"
                  onClick={() => {
                    setCancelReason('');
                    setCancelError(null);
                    setShowCancelModal(true);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancel Slip</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleStartNewSlip}
                disabled={isSubmitting}
                className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-600 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>

              <button
                id="issue-print-manual-receipt-btn"
                form="editable-a4-slip-form"
                type="submit"
                disabled={isSubmitting || numericAmount <= 0}
                className="px-5 py-2 rounded-xl bg-[#2D4F37] hover:bg-[#233f2c] disabled:opacity-50 text-white text-xs font-bold transition shadow-md flex items-center gap-2 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Issuing &amp; Printing…</span>
                  </>
                ) : (
                  <>
                    <Printer className="w-4 h-4" />
                    <span>Issue &amp; Print Receipt</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Horizontal Chips of Receipts Matching Active Filter */}
      {isFilterActive && filteredReceipts.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs print:hidden">
          <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap">Slips:</span>
          {filteredReceipts.map((r) => {
            const isSelected = selectedReceiptId === r.id;
            const isCancelled = r.status === 'cancelled';
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedReceiptId(r.id)}
                className={`px-3 py-1 rounded-lg font-mono text-[11px] font-bold border transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? isCancelled
                      ? 'bg-rose-700 text-white border-rose-800 shadow-xs'
                      : 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                    : isCancelled
                    ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{r.slipNumber}</span>
                <span className="font-sans font-normal text-[10px] opacity-80">({r.memberName})</span>
              </button>
            );
          })}
        </div>
      )}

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
          CARD VIEW: SHOWN WHEN A FILTER IS APPLIED
         ───────────────────────────────────────────────────────────── */}
      {isFilterActive && !activeRecord && (
        <div className="bg-white border-2 border-dashed border-slate-300 rounded-3xl p-10 text-center space-y-4 print:hidden">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
            <FileText className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-bold text-slate-800 text-sm">
              No {statusFilter !== 'all' ? statusFilter : ''} Receipts Found
            </h3>
            <p className="text-xs text-slate-500">
              There are currently no manual receipts under this filter.
            </p>
          </div>
          <button
            type="button"
            onClick={handleStartNewSlip}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1C3829] text-white text-xs font-bold hover:bg-[#233f2c] transition cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ Create New Slip</span>
          </button>
        </div>
      )}

      {isFilterActive && activeRecord && (
        <div
          id="manual-receipt-detail-card"
          className="bg-white border-2 border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6 print:hidden"
        >
          {/* Card Top Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
            <div className="flex items-start sm:items-center gap-4">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                  activeRecord.status === 'cancelled'
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                <Receipt className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight font-mono">
                    {activeRecord.slipNumber}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider ${
                      activeRecord.status === 'cancelled'
                        ? 'bg-rose-100 text-rose-700 border border-rose-200'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    {activeRecord.status === 'cancelled' ? (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>CANCELLED</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>OFFICIAL ISSUED</span>
                      </>
                    )}
                  </span>
                </div>
                <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                  <span>
                    Receipt Date: <strong className="text-slate-700">{activeRecord.receiptDate}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Issued By: <strong className="text-slate-700">{activeRecord.issuedByName || 'Admin'}</strong>
                  </span>
                </p>
              </div>
            </div>

            {/* Action buttons inside card */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') window.print();
                }}
                className="px-4 py-2 rounded-xl bg-[#1C3829] hover:bg-[#233f2c] text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Official Slip</span>
              </button>

              {activeRecord.status === 'issued' && (
                <button
                  type="button"
                  onClick={() => {
                    setCancelReason('');
                    setCancelError(null);
                    setShowCancelModal(true);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancel Slip</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleStartNewSlip}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>+ New Slip</span>
              </button>
            </div>
          </div>

          {/* Cancelled Alert Banner */}
          {activeRecord.status === 'cancelled' && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-rose-900">This slip has been officially cancelled</p>
                <p>
                  Cancelled status recorded
                  {activeRecord.cancelledAt && ` on ${new Date(activeRecord.cancelledAt).toLocaleString()}`}
                </p>
                {activeRecord.cancelReason && (
                  <p className="italic bg-rose-100/60 p-2 rounded-lg border border-rose-200 mt-1">
                    &ldquo;{activeRecord.cancelReason}&rdquo;
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 4 Summary Highlight Metric Tiles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Tile 1: Amount */}
            <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 space-y-1">
              <span className="text-[11px] font-bold tracking-wider uppercase text-emerald-800">Amount Received</span>
              <div className="text-2xl font-black text-emerald-900 font-mono">
                PKR {activeRecord.amount.toLocaleString()}/-
              </div>
              <p className="text-[11px] text-emerald-700 italic truncate" title={activeRecord.amountInWords}>
                {activeRecord.amountInWords}
              </p>
            </div>

            {/* Tile 2: Payment Mode */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[11px] font-bold tracking-wider uppercase text-slate-500">Payment Received In</span>
              <div className="text-base font-black text-slate-800">
                {activeRecord.paymentMode} {activeRecord.bankName ? `• ${activeRecord.bankName}` : ''}
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {activeRecord.transactionReference
                  ? `Ref: ${activeRecord.transactionReference}`
                  : `Deposit date: ${activeRecord.depositDate}`}
              </p>
            </div>

            {/* Tile 3: Category */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[11px] font-bold tracking-wider uppercase text-slate-500">Payment Category</span>
              <div className="text-base font-black text-slate-800">
                {activeRecord.paymentCategory === 'Other' && activeRecord.otherCategoryLabel
                  ? activeRecord.otherCategoryLabel
                  : activeRecord.paymentCategory}
              </div>
              <p className="text-[11px] text-slate-500 truncate" title={activeRecord.onAccountOf}>
                On a/c: {activeRecord.onAccountOf}
              </p>
            </div>

            {/* Tile 4: Plot Details */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[11px] font-bold tracking-wider uppercase text-slate-500">Property Details</span>
              <div className="text-base font-black text-slate-800">
                {activeRecord.plotType || 'Residential'}
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {activeRecord.plotNumber ? `Plot #${activeRecord.plotNumber}` : ''}{' '}
                {activeRecord.blockName ? `(${activeRecord.blockName})` : ''}{' '}
                {activeRecord.plotSize ? `• ${activeRecord.plotSize}` : ''}
              </p>
            </div>
          </div>

          {/* Structured Detail Grid: 3 Clean Panels */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
            {/* Panel 1: Member Identity */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-3 shadow-2xs">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-xs pb-2 border-b border-slate-100">
                <User className="w-4 h-4 text-[#1C3829]" />
                <span>Member Information</span>
              </div>
              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-slate-400 text-[11px] block">Full Name</span>
                  <span className="font-bold text-slate-800">{activeRecord.memberName}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Father / Husband Name</span>
                  <span className="font-semibold text-slate-700">{activeRecord.fatherOrHusbandName || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">CNIC No. (5-7-1)</span>
                  <span className="font-mono font-bold text-slate-800">{formatSlipCnic(activeRecord.cnic)}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Membership No.</span>
                  <span className="font-mono font-bold text-slate-800">{activeRecord.membershipNumber || '—'}</span>
                </div>
              </div>
            </div>

            {/* Panel 2: Property & Allocation */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-3 shadow-2xs">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-xs pb-2 border-b border-slate-100">
                <Home className="w-4 h-4 text-[#1C3829]" />
                <span>Property &amp; Booking Details</span>
              </div>
              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-slate-400 text-[11px] block">Booking / File No.</span>
                  <span className="font-mono font-bold text-slate-800">{activeRecord.bookingOrFileNumber || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Plot No. &amp; Block</span>
                  <span className="font-bold text-slate-800">
                    {activeRecord.plotNumber ? `Plot ${activeRecord.plotNumber}` : '—'}
                    {activeRecord.blockName ? ` • ${activeRecord.blockName}` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Plot Size</span>
                  <span className="font-semibold text-slate-700">{activeRecord.plotSize || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Plot Type</span>
                  <span className="font-bold text-[#1C3829]">{activeRecord.plotType || 'Residential'}</span>
                </div>
              </div>
            </div>

            {/* Panel 3: Verification & Security */}
            <div className="p-5 rounded-2xl bg-white border border-slate-200 space-y-3 shadow-2xs">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-xs pb-2 border-b border-slate-100">
                <ShieldCheck className="w-4 h-4 text-[#1C3829]" />
                <span>Digital Verification</span>
              </div>
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-3">
                  {activeQrUri ? (
                    <img
                      src={activeQrUri}
                      alt="Verification QR"
                      className="w-16 h-16 rounded-lg border border-slate-200 p-0.5 bg-white shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                      <Receipt className="w-6 h-6" />
                    </div>
                  )}
                  <div className="space-y-1 min-w-0">
                    <span className="text-[10px] uppercase font-bold text-emerald-700">Official KPK Stamp</span>
                    <p className="text-[11px] text-slate-500 leading-tight">
                      Scan QR or click below to verify authentic society record.
                    </p>
                    <Link
                      href={`/verify-slip?id=${activeRecord.id}`}
                      target="_blank"
                      className="text-[11px] font-bold text-[#1C3829] hover:underline inline-flex items-center gap-1"
                    >
                      <span>Verify Online &rarr;</span>
                    </Link>
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Security Hash</span>
                  <span
                    className="font-mono text-[10px] text-slate-600 bg-slate-100 px-2 py-1 rounded block truncate"
                    title={activeRecord.securityHash}
                  >
                    {activeRecord.securityHash}
                  </span>
                </div>
              </div>
            </div>
          </div>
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
        className={`${
          isFilterActive ? 'hidden print:flex' : 'flex'
        } bg-slate-200/90 p-2 sm:p-5 rounded-3xl border border-slate-300 shadow-inner justify-center print:bg-transparent print:p-0 print:border-none print:shadow-none print:m-0`}
      >
        {/* A4 Sheet Container */}
        <div
          id="pv-manual-live-slip-sheet"
          className="relative bg-white w-full max-w-[794px] p-5 sm:p-7 shadow-xl rounded-md transition-all select-text print:max-w-none print:w-full print:p-0 print:shadow-none print:border-none"
          style={{
            border: '2px solid #1C3829',
            boxSizing: 'border-box',
          }}
        >
          {/* Status Watermark for Cancelled */}
          {activeRecord?.status === 'cancelled' && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
              <span className="text-rose-500/15 font-black text-7xl sm:text-8xl transform -rotate-25 tracking-widest uppercase border-8 border-rose-500/20 px-8 py-4 rounded-3xl">
                CANCELLED
              </span>
            </div>
          )}

          <div
            className="w-full h-full flex flex-col justify-between"
            style={{
              border: '2px solid #1C3829',
              borderRadius: '8px',
              padding: '12px',
              boxSizing: 'border-box',
            }}
          >
            {/* ═════════════════════════════════════════════════════════ */}
            {/* HEADER: Exactly as in Picture (Logos, Title, Badges)      */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="relative shrink-0">
              <div className="flex items-start justify-between gap-2">
                {/* Left Logo: Circular laurel emblem */}
                <div className="w-24 shrink-0 flex items-center justify-center pt-0.5">
                  <img
                    src="/new%20assests/updated%20Logo/prime-view-main-brand-logo.png"
                    alt="Prime View Official Brand Mark"
                    className="h-[74px] w-auto object-contain block"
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
                <div className="grow text-center px-1">
                  <h1 className="font-serif font-black text-2xl tracking-[0.12em] text-[#1c3829] leading-tight">
                    PRIME VIEW COOPERATIVE
                  </h1>
                  <h2 className="font-serif font-black text-lg tracking-[0.16em] text-[#1c3829] leading-tight">
                    HOUSING SOCIETY
                  </h2>
                  <div className="text-[9.5px] font-semibold text-[#2d5a3f] mt-1 space-y-0.5 leading-normal">
                    <div><strong>Head Office:</strong> {SOCIETY_CONTACT.headOffice}</div>
                    <div><strong>Site Office:</strong> {SOCIETY_CONTACT.siteOffice} &bull; <strong>Phones:</strong> {SOCIETY_CONTACT.phones}</div>
                  </div>

                  {/* Decorative bronze mountain icon line */}
                  <div className="flex items-center justify-center gap-2 mt-1 w-48 mx-auto">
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
                <div className="w-28 shrink-0 flex flex-col items-center pt-0.5">
                  <img
                    src="/new%20assests/updated%20Logo/cooperative-department-kpk-logo.png"
                    alt="Co-operative Department KPK"
                    className="h-[68px] w-auto object-contain block"
                    onError={(e) => {
                      e.currentTarget.src = '/invoice/cooperative-department-kpk-logo.png';
                    }}
                  />
                  <div className="mt-1 px-2.5 py-0.5 rounded-full border border-slate-400 text-center bg-[#f1f5f1] shadow-2xs w-full max-w-[125px]">
                    <div className="text-[8px] font-black tracking-wider leading-tight text-[#1c3829] uppercase">
                      ADMIN COPY
                    </div>
                    <div className="text-[6.5px] font-bold text-slate-600 tracking-tight leading-tight uppercase">
                      (OFFICIAL VERIFIED RECEIPT)
                    </div>
                  </div>
                </div>
              </div>

              {/* Title: PAYMENT RECEIPT pill with side divider lines */}
              <div className="flex items-center justify-center gap-3 my-2">
                <div className="h-[1.5px] bg-gradient-to-r from-transparent via-amber-700/40 to-amber-700/70 w-24" />
                <div
                  className="rounded-full px-5 py-0.5 border border-[#1a3826]/30 shadow-2xs"
                  style={{ backgroundColor: '#e9f1e8' }}
                >
                  <span className="font-serif font-black text-sm sm:text-base tracking-[0.2em] text-[#1a3826]">
                    PAYMENT RECEIPT
                  </span>
                </div>
                <div className="h-[1.5px] bg-gradient-to-l from-transparent via-amber-700/40 to-amber-700/70 w-24" />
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

              <div className="grid grid-cols-[1.25fr_1fr] gap-3 px-1">
                {/* Receipt No */}
                <div className="flex items-center gap-2">
                  <Receipt className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="text-[11px] font-semibold text-slate-700 shrink-0">Receipt No.</span>
                  {isViewingIssued ? (
                    <div className="grow min-w-0 border border-slate-400 rounded-md bg-white px-2 py-0.5 font-mono font-bold text-[11px] sm:text-[12px] text-slate-900 tracking-normal whitespace-nowrap shadow-2xs">
                      {activeRecord?.slipNumber}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={customSlipNumber}
                      onChange={(e) => setCustomSlipNumber(e.target.value)}
                      placeholder="PV-SLIP-2026-5370"
                      title="Leave blank to auto-generate or type custom receipt number"
                      className="grow min-w-0 border border-slate-400 rounded-md bg-white px-2 py-0.5 font-mono font-bold text-[11px] sm:text-[12px] text-slate-900 focus:outline-hidden focus:border-[#1c3829] focus:ring-1 focus:ring-[#1c3829] shadow-2xs"
                    />
                  )}
                </div>

                {/* Receipt Date */}
                <div className="flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="text-[11px] font-semibold text-slate-700 shrink-0">Receipt Date</span>
                  {isViewingIssued ? (
                    <div className="grow border border-slate-400 rounded-md bg-white px-2.5 py-0.5 font-mono font-bold text-[11.5px] text-slate-900 tracking-wider shadow-2xs">
                      {activeRecord?.receiptDate}
                    </div>
                  ) : (
                    <input
                      type="date"
                      max={maxDate}
                      value={receiptDate}
                      onChange={(e) => setReceiptDate(e.target.value)}
                      required
                      className="grow border border-slate-400 rounded-md bg-white px-2 py-0.5 font-mono font-bold text-[11px] sm:text-[12px] text-slate-900 focus:outline-hidden focus:border-[#1c3829] focus:ring-1 focus:ring-[#1c3829] shadow-2xs"
                    />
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

              <div className="grid grid-cols-12 gap-3 px-1 items-center">
                {/* Left checkboxes: Cash, Bank, Cheque */}
                <div className="col-span-5 flex items-center justify-between pr-3 border-r border-slate-200">
                  {(['Cash', 'Bank', 'Cheque'] as const).map((mode) => {
                    const isChecked = isViewingIssued
                      ? activeRecord?.paymentMode === mode
                      : paymentMode === mode;
                    return (
                      <label
                        key={mode}
                        className={`flex items-center gap-1.5 text-[11px] select-none ${
                          isViewingIssued ? 'cursor-default' : 'cursor-pointer'
                        }`}
                      >
                        <div
                          className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${
                            isChecked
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
                <div className="col-span-7 flex items-start gap-2 pl-1">
                  <Building2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                  <div className="grow space-y-1">
                    {/* Bank Name */}
                    <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                      <span className="shrink-0 text-slate-800 font-medium w-[160px]">Bank Name</span>
                      <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                      <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900">{activeRecord?.bankName || '—'}</span>
                        ) : (
                          <input
                            type="text"
                            value={bankName}
                            onChange={(e) => setBankName(e.target.value)}
                            placeholder="Bank Name"
                            className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                          />
                        )}
                      </div>
                    </div>

                    {/* Transaction / Reference No */}
                    <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                      <span className="shrink-0 text-slate-800 font-medium w-[160px]">Transaction / Reference No.</span>
                      <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                      <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900 font-mono">{activeRecord?.transactionReference || '—'}</span>
                        ) : (
                          <input
                            type="text"
                            value={transactionReference}
                            onChange={(e) => setTransactionReference(e.target.value)}
                            placeholder="Reference No."
                            className="w-full bg-transparent border-0 font-bold text-slate-900 font-mono focus:outline-hidden text-[11px]"
                          />
                        )}
                      </div>
                    </div>

                    {/* Deposit Date */}
                    <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                      <span className="shrink-0 text-slate-800 font-medium w-[160px]">Deposit Date</span>
                      <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                      <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900">{activeRecord?.depositDate || '—'}</span>
                        ) : (
                          <input
                            type="date"
                            max={maxDate}
                            value={depositDate}
                            onChange={(e) => setDepositDate(e.target.value)}
                            className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                          />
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

              <div className="grid grid-cols-2 gap-4 px-1">
                {/* Left: Name & CNIC No */}
                <div className="space-y-1">
                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[60px]">Name</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.memberName}</span>
                      ) : (
                        <input
                          type="text"
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                          placeholder="Member Name"
                          required
                          className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[60px]">CNIC No.</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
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
                          className="w-full bg-transparent border-0 font-bold text-slate-900 font-mono focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Father's Name & Membership No */}
                <div className="space-y-1">
                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[165px]">Father&apos;s / Husband&apos;s Name</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.fatherOrHusbandName || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={fatherOrHusbandName}
                          onChange={(e) => setFatherOrHusbandName(e.target.value)}
                          placeholder="Father's / Husband's Name"
                          className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[165px]">Membership No.</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900 font-mono">{activeRecord?.membershipNumber || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={membershipNumber}
                          onChange={(e) => setMembershipNumber(e.target.value)}
                          placeholder="Membership No."
                          className="w-full bg-transparent border-0 font-bold text-slate-900 font-mono focus:outline-hidden text-[11px]"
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

              <div className="grid grid-cols-2 gap-4 px-1">
                {/* Left: Booking / File No & Plot No */}
                <div className="space-y-1">
                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[110px]">Booking / File No.</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900 font-mono">{activeRecord?.bookingOrFileNumber || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={bookingOrFileNumber}
                          onChange={(e) => setBookingOrFileNumber(e.target.value)}
                          placeholder="File No."
                          className="w-full bg-transparent border-0 font-bold text-slate-900 font-mono focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[110px]">Plot No.</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.plotNumber || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={plotNumber}
                          onChange={(e) => setPlotNumber(e.target.value)}
                          placeholder="Plot No."
                          className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Block, Plot Size, Plot Type */}
                <div className="space-y-1">
                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[65px]">Block</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.blockName || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={blockName}
                          onChange={(e) => setBlockName(e.target.value)}
                          placeholder="Block"
                          className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[65px]">Plot Size</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.plotSize || '—'}</span>
                      ) : (
                        <input
                          type="text"
                          value={plotSize}
                          onChange={(e) => setPlotSize(e.target.value)}
                          placeholder="Plot Size"
                          className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        />
                      )}
                    </div>
                    <span className="shrink-0 text-slate-600 text-[10px] pl-1.5 self-center">Marla ()</span>
                  </div>

                  <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                    <span className="shrink-0 text-slate-800 font-medium w-[65px]">Plot Type</span>
                    <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                    <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                      {isViewingIssued ? (
                        <span className="font-bold text-slate-900">{activeRecord?.plotType || 'Residential'}</span>
                      ) : (
                        <select
                          value={plotType}
                          onChange={(e) => setPlotType(e.target.value as any)}
                          className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                        >
                          <option value="Residential">Residential</option>
                          <option value="Commercial">Commercial</option>
                          <option value="Farm Houses">Farm Houses</option>
                        </select>
                      )}
                    </div>
                    <span className="shrink-0 text-slate-600 text-[10px] pl-1.5 self-center">(Residential / Commercial / Farm Houses)</span>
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

              <div className="grid grid-cols-12 gap-3 px-1">
                {/* Left: Payment Category Boxes */}
                <div className="col-span-6 pr-2">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-800 mb-1.5">
                    PAYMENT CATEGORY
                  </div>
                  <div className="grid grid-cols-2 gap-y-1.5 gap-x-2">
                    {['Installment', 'Full settlement', 'Booking', 'Transfer Fee', 'Down Payment', 'Other'].map((cat) => {
                      const isChecked = isViewingIssued
                        ? activeRecord?.paymentCategory === cat
                        : paymentCategory === cat;
                      return (
                        <label
                          key={cat}
                          className={`flex items-center gap-1.5 text-[11px] select-none ${
                            isViewingIssued ? 'cursor-default' : 'cursor-pointer'
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${
                              isChecked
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
                            onChange={() => setPaymentCategory(cat)}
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
                      <div className="grow border-b border-slate-500 flex items-baseline pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900">{activeRecord?.otherCategoryLabel || '—'}</span>
                        ) : (
                          <input
                            type="text"
                            value={otherCategoryLabel}
                            onChange={(e) => setOtherCategoryLabel(e.target.value)}
                            placeholder="Specify payment category..."
                            maxLength={40}
                            required={paymentCategory === 'Other'}
                            className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: Membership Plan Boxes & On Account Of */}
                <div className="col-span-6 border-l border-dashed border-slate-300 pl-3 flex flex-col justify-between">
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-800 mb-1.5">
                      MEMBERSHIP PLAN
                    </div>
                    <div className="flex items-center gap-6 mt-1 mb-2">
                      {['Full Payment', 'Installments'].map((plan) => {
                        const isChecked = isViewingIssued
                          ? activeRecord?.membershipPlan === plan
                          : membershipPlan === plan;
                        return (
                          <label
                            key={plan}
                            className={`flex items-center gap-1.5 text-[11px] select-none ${
                              isViewingIssued ? 'cursor-default' : 'cursor-pointer'
                            }`}
                          >
                            <div
                              className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${
                                isChecked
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
                    <div className="flex items-baseline min-h-[22px] text-[11px] leading-tight">
                      <span className="shrink-0 text-slate-800 font-medium w-[90px]">On Account Of</span>
                      <span className="shrink-0 text-slate-500 font-normal px-1">:</span>
                      <div className="grow border-b border-slate-500 flex items-baseline px-1 pb-0.5">
                        {isViewingIssued ? (
                          <span className="font-bold text-slate-900">{activeRecord?.onAccountOf}</span>
                        ) : (
                          <input
                            type="text"
                            value={onAccountOf}
                            onChange={(e) => setOnAccountOf(e.target.value)}
                            placeholder="On Account Of"
                            required
                            className="w-full bg-transparent border-0 font-bold text-slate-900 focus:outline-hidden text-[11px]"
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
              className="shrink-0 mb-1.5 rounded-lg border border-[#cbd8cb] p-2 flex items-center justify-between gap-3 shadow-2xs"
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
                      className="w-32 border-0 bg-transparent font-mono font-black text-sm sm:text-base text-slate-900 focus:outline-hidden"
                    />
                    <span className="font-mono font-black text-xs text-slate-700">/-</span>
                  </div>
                )}
              </div>

              {/* In Words */}
              <div className="grow border-l border-slate-300 pl-3 flex flex-col justify-center">
                <span className="text-[9.5px] font-bold text-slate-600 uppercase tracking-wider mb-0.5">
                  IN WORDS
                </span>
                <div className="border-b border-slate-400 pb-0.5 text-[11px] font-bold text-slate-900 leading-tight font-serif">
                  {numericAmount > 0 ? calculatedAmountInWords : '—'}
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 7. LOWER 3 CARDS: Instructions, Hash, Verification QR    */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1 grid grid-cols-12 gap-3 px-1">
              {/* Col 1: Special Instructions */}
              <div className="col-span-6 flex flex-col">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[10px]">
                  <Info className="w-3 h-3 text-slate-600" />
                  <span>SPECIAL INSTRUCTIONS</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-2 h-[120px] flex flex-col justify-center text-[9px] text-slate-700 leading-relaxed shadow-2xs">
                  <ol className="list-decimal pl-3 space-y-1 font-medium">
                    <li>Please make sure to pay the installment before 05th day of each month.</li>
                    <li>Don&apos;t forget to receive the duly stamped receipt from the treasurer.</li>
                    <li>Keep the receipt in original with your plot file, which shall be demanded at time of dues clearance certificate.</li>
                  </ol>
                </div>
              </div>

              {/* Col 2: Security Hash Box */}
              <div className="col-span-3 flex flex-col">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[9.5px]">
                  <Lock className="w-3 h-3 text-slate-600" />
                  <span>SECURITY HASH</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-2 h-[120px] flex flex-col justify-center items-center text-center shadow-2xs">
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
              <div className="col-span-3 flex flex-col">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[10px]">
                  <ShieldCheck className="w-3 h-3 text-slate-600" />
                  <span>RECEIPT VERIFICATION</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-1.5 h-[120px] flex flex-col justify-between items-center text-center shadow-2xs">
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
                  <span className="text-[6.5px] text-slate-500 font-mono tracking-tighter truncate max-w-full px-1">
                    {activeRecord?.qrTarget || 'https://primeview.pk/verify/...'}
                  </span>
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════ */}
            {/* 8. FOOTER: Exact society footer from picture              */}
            {/* ═════════════════════════════════════════════════════════ */}
            <div className="shrink-0 pt-1 mt-1 border-t-2 border-[#1c3829] text-center select-none">
              <div className="text-[9.5px] font-black tracking-wider text-[#1c3829] uppercase">
                Prime View Cooperative Housing Society Limited
              </div>
              <div className="text-[7.5px] font-semibold text-slate-600 tracking-tight mt-0.5">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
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
            margin: 6mm;
          }
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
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
            background: transparent !important;
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            width: 100% !important;
          }
          #pv-manual-live-slip-sheet {
            width: 100% !important;
            max-width: 100% !important;
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
            box-sizing: border-box !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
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

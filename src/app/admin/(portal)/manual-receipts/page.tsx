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
  Filter,
  CheckCircle2,
  AlertTriangle,
  Send,
  PlusCircle,
  X,
  Ban,
  ShieldCheck,
  ShieldAlert,
  Info,
  Calendar,
  CreditCard,
  FileText,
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
  SlipRenderModel,
  formatAmountInWords,
  stripRoleFromOfficerName,
  useSlipQrCode,
} from '@/components/receipts/OfficialA4PaymentSlip';

function getPktDateString(): string {
  const pktDate = new Date(Date.now() + 5 * 3600 * 1000);
  return pktDate.toISOString().split('T')[0];
}

const SOCIETY_CONTACT = {
  name: 'Prime View',
  headOffice: 'Opposite GDA Trust Plaza, Supply, Abbottabad',
  siteOffice: 'Murree Road, Abbottabad',
  phones: '0992-411333, 411444, 411555',
};

export default function ManualReceiptsPage() {
  const router = useRouter();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // ─────────────────────────────────────────────────────────────
  // FILTER & RECENT RECEIPTS STATE
  // ─────────────────────────────────────────────────────────────
  const [issuedList, setIssuedList] = useState<ManualReceiptRecord[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [filterSearch, setFilterSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'issued' | 'cancelled'>('all');
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | 'new'>('new');

  // Currently displayed / active issued receipt (if inspecting an existing one)
  const activeRecord = useMemo(() => {
    if (selectedReceiptId === 'new') return null;
    return issuedList.find((r) => r.id === selectedReceiptId) || null;
  }, [issuedList, selectedReceiptId]);

  // ─────────────────────────────────────────────────────────────
  // EDITABLE SLIP FORM STATE
  // ─────────────────────────────────────────────────────────────
  const [customSlipNumber, setCustomSlipNumber] = useState<string>('');
  const [receiptDate, setReceiptDate] = useState<string>(getPktDateString());
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'Bank' | 'Cheque'>('Cash');
  const [bankName, setBankName] = useState<string>('');
  const [transactionReference, setTransactionReference] = useState<string>('');
  const [depositDate, setDepositDate] = useState<string>('');

  // Member Identity
  const [memberName, setMemberName] = useState<string>('');
  const [fatherOrHusbandName, setFatherOrHusbandName] = useState<string>('');
  const [cnic, setCnic] = useState<string>('');
  const [membershipNumber, setMembershipNumber] = useState<string>('');

  // Property Details
  const [bookingOrFileNumber, setBookingOrFileNumber] = useState<string>('');
  const [plotNumber, setPlotNumber] = useState<string>('');
  const [blockName, setBlockName] = useState<string>('Abbott Block');
  const [plotSize, setPlotSize] = useState<string>('5 Marla');
  const [plotType, setPlotType] = useState<'Residential' | 'Commercial'>('Residential');

  // Categories
  const [paymentCategory, setPaymentCategory] = useState<string>('Installment');
  const [otherCategoryLabel, setOtherCategoryLabel] = useState<string>('');
  const [membershipPlan, setMembershipPlan] = useState<'Full Payment' | 'Installments'>('Installments');

  // On Account Of & Amount
  const [onAccountOf, setOnAccountOf] = useState<string>('Monthly installment #1');
  const [amount, setAmount] = useState<string>('71130');

  // Submitting & Feedback
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Cancellation Modal
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [cancelSubmitting, setCancelSubmitting] = useState<boolean>(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Print Modal
  const [printModalRecord, setPrintModalRecord] = useState<ManualReceiptRecord | null>(null);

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
  const loadReceiptsFilter = useCallback(async () => {
    if (!session || !hasAuthority) return;
    setLoadingList(true);
    try {
      const res = await getManualReceipts(session, {
        page: 1,
        pageSize: 50,
        search: filterSearch.trim() || undefined,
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
  }, [session, hasAuthority, filterSearch, statusFilter]);

  useEffect(() => {
    if (authChecked && hasAuthority) {
      loadReceiptsFilter();
    }
  }, [authChecked, hasAuthority, loadReceiptsFilter]);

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
    setSelectedReceiptId('new');
    setCustomSlipNumber('');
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
    setBlockName('Abbott Block');
    setPlotSize('5 Marla');
    setPlotType('Residential');
    setPaymentCategory('Installment');
    setOtherCategoryLabel('');
    setMembershipPlan('Installments');
    setOnAccountOf('Monthly installment #1');
    setAmount('71130');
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
      setFormError('Please specify the custom category label.');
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
        // 1. Add to filter list at top
        setIssuedList((prev) => [newReceipt, ...prev.filter((r) => r.id !== newReceipt.id)]);
        // 2. Select it in the filter
        setSelectedReceiptId(newReceipt.id);
        // 3. Reset idempotency key for next issuance
        if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
          idempotencyKeyRef.current = window.crypto.randomUUID();
        }
        setSuccessToast(`Official Receipt ${newReceipt.slipNumber} successfully issued!`);
        // 4. Trigger print modal immediately
        setPrintModalRecord(newReceipt);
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

  // Convert active or draft to SlipRenderModel for printing
  const slipModelForPrint: SlipRenderModel | null = useMemo(() => {
    const rec = printModalRecord || activeRecord;
    if (rec) {
      return {
        slipNumber: rec.slipNumber,
        securityHash: rec.securityHash,
        qrPayload: rec.qrTarget,
        customerName: rec.memberName,
        fatherOrHusbandName: rec.fatherOrHusbandName || '',
        cnic: rec.cnic || '',
        membershipNo: rec.membershipNumber || '',
        bookingFileNo: rec.bookingOrFileNumber || '',
        blockName: rec.blockName || '',
        plotNumber: rec.plotNumber || '',
        plotSize: rec.plotSize || '',
        plotCategory: (rec.plotType as any) || 'Residential',
        onAccountOf: rec.onAccountOf,

        isInstallmentCategory: rec.paymentCategory === 'Installment',
        isBookingCategory: rec.paymentCategory === 'Booking',
        isDownPaymentCategory: rec.paymentCategory === 'Down Payment',
        isFullSettlementCategory: rec.paymentCategory === 'Full settlement',
        isTransferFeeCategory: rec.paymentCategory === 'Transfer Fee',
        isOtherCategory: rec.paymentCategory === 'Other',
        otherCategoryLabel: rec.otherCategoryLabel || undefined,

        isFullPaymentPlan: rec.membershipPlan === 'Full Payment',
        isInstallmentsPlan: rec.membershipPlan === 'Installments',

        isCash: rec.paymentMode === 'Cash',
        isBank: rec.paymentMode === 'Bank',
        isCheque: rec.paymentMode === 'Cheque',
        bankName: rec.bankName || '',
        transactionRef: rec.transactionReference || '',
        depositDate: rec.depositDate || '',

        verifiedDate: rec.receiptDate,
        verifiedBy: stripRoleFromOfficerName(rec.issuedByName),
        amount: rec.amount,
        amountInWords: rec.amountInWords,

        dueDayText: 'before 01st day of each month',
        receiptType: 'manual',
        isPreview: false,
      };
    }
    return null;
  }, [printModalRecord, activeRecord]);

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
          COMPACT TOP BAR: RECEIPT FILTER & ACTION BUTTONS
         ───────────────────────────────────────────────────────────── */}
      <div className="bg-white border-2 border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Left: Filter / Selector of Issued Slips */}
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700 shrink-0">
            <Filter className="w-4 h-4 text-teal-600" />
            <span>Select / Filter Slips:</span>
          </span>

          {/* Dropdown Selector */}
          <div className="relative min-w-[260px] sm:min-w-[320px] flex-1 max-w-md">
            <select
              value={selectedReceiptId}
              onChange={(e) => setSelectedReceiptId(e.target.value)}
              className="w-full pl-3 pr-8 py-1.5 text-xs font-bold rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-slate-50 text-slate-900"
            >
              <option value="new">✍️ New Blank Slip (Draft Mode)</option>
              {issuedList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.status === 'cancelled' ? '🚫 [CANCELLED]' : '✅'} {r.slipNumber} • {r.memberName} (PKR {r.amount.toLocaleString()})
                </option>
              ))}
            </select>
          </div>

          {/* Quick Filter Status Toggle */}
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-[10px]">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-2 py-1 rounded font-bold transition ${
                statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('issued')}
              className={`px-2 py-1 rounded font-bold transition ${
                statusFilter === 'issued' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600'
              }`}
            >
              Issued
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('cancelled')}
              className={`px-2 py-1 rounded font-bold transition ${
                statusFilter === 'cancelled' ? 'bg-rose-600 text-white shadow-2xs' : 'text-slate-600'
              }`}
            >
              Cancelled
            </button>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {isViewingIssued ? (
            <>
              <button
                type="button"
                onClick={handleStartNewSlip}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5"
              >
                <PlusCircle className="w-3.5 h-3.5 text-teal-600" />
                <span>+ New Slip</span>
              </button>

              <button
                type="button"
                onClick={() => setPrintModalRecord(activeRecord)}
                className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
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
                  className="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition flex items-center gap-1"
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
                className="px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-600 text-xs font-bold transition flex items-center gap-1"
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
                    <span>Issuing & Printing…</span>
                  </>
                ) : (
                  <>
                    <Printer className="w-4 h-4" />
                    <span>Issue & Print Receipt</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback Alerts */}
      {formError && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {successToast && (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessToast(null)}
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          MAIN HERO: AUTHENTIC LIVE EDITABLE A4 PAYMENT SLIP
         ───────────────────────────────────────────────────────────── */}
      <form
        id="editable-a4-slip-form"
        onSubmit={handleIssueAndPrint}
        className="bg-slate-200/90 p-2 sm:p-5 rounded-3xl border border-slate-300 shadow-inner flex justify-center"
      >
        {/* A4 Sheet Container */}
        <div
          className="relative bg-white w-full max-w-[794px] p-5 sm:p-7 shadow-xl rounded-md transition-all select-text"
          style={{
            border: '2px solid #1C3829',
            minHeight: '1020px',
            boxSizing: 'border-box',
          }}
        >
          {/* Status Watermark for Cancelled or Preview */}
          {activeRecord?.status === 'cancelled' && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
              <span className="text-rose-500/15 font-black text-7xl sm:text-8xl transform -rotate-25 tracking-widest uppercase border-8 border-rose-500/20 px-8 py-4 rounded-3xl">
                CANCELLED
              </span>
            </div>
          )}

          {!isViewingIssued && (
            <div className="absolute top-2 right-2 bg-amber-500/10 border border-amber-500/30 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded-full z-10 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              <span>EDITABLE LIVE A4 DRAFT</span>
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
            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 1. HEADER (Brand Logos, Society Info, Badge)                  */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="relative shrink-0">
              <div className="flex items-start justify-between gap-2">
                {/* Left Logo */}
                <div className="w-24 shrink-0 flex items-center justify-center pt-0.5">
                  <img
                    src="/new%20assests/updated%20Logo/prime-view-main-brand-logo.png"
                    alt="Prime View Logo"
                    className="h-[74px] w-auto object-contain block"
                    onError={(e) => {
                      e.currentTarget.src = '/invoice/prime-view-main-brand-logo.png';
                    }}
                  />
                </div>

                {/* Center Title */}
                <div className="grow text-center px-1">
                  <h1 className="font-serif font-black text-2xl sm:text-3xl tracking-[0.14em] text-[#1c3829] leading-tight">
                    {SOCIETY_CONTACT.name.toUpperCase()}
                  </h1>
                  <div className="text-[10px] sm:text-[11px] font-semibold text-[#2d5a3f] mt-1 space-y-0.5 leading-normal">
                    <div><strong>Head Office:</strong> {SOCIETY_CONTACT.headOffice}</div>
                    <div><strong>Site Office:</strong> {SOCIETY_CONTACT.siteOffice} &bull; <strong>Phones:</strong> {SOCIETY_CONTACT.phones}</div>
                  </div>

                  {/* Decorative Mountain Line */}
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

                {/* Right Logo & Badge */}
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
                      OFFICIAL SLIP
                    </div>
                    <div className="text-[6.5px] font-bold text-slate-600 tracking-tight leading-tight uppercase">
                      STANDALONE MANUAL
                    </div>
                  </div>
                </div>
              </div>

              {/* Title: PAYMENT RECEIPT */}
              <div className="flex items-center justify-center gap-3 my-1.5">
                <div className="h-[2px] bg-[#1c3829] grow max-w-[140px]" />
                <h2 className="font-serif font-black text-sm tracking-[0.24em] text-[#1c3829] uppercase whitespace-nowrap">
                  PAYMENT RECEIPT
                </h2>
                <div className="h-[2px] bg-[#1c3829] grow max-w-[140px]" />
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 2. RECEIPT META: Slip Number & Date (PKT)                     */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 flex items-center justify-between px-1 mb-2">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="font-bold text-slate-800">Receipt No:</span>
                {isViewingIssued ? (
                  <span className="font-mono font-bold text-slate-900 bg-slate-100 border border-slate-300 px-2 py-0.5 rounded">
                    {activeRecord?.slipNumber}
                  </span>
                ) : (
                  <input
                    type="text"
                    value={customSlipNumber}
                    onChange={(e) => setCustomSlipNumber(e.target.value)}
                    placeholder="PV-REC-M-[AUTO-GENERATED]"
                    title="Leave blank to auto-generate or type custom receipt number"
                    className="font-mono font-bold text-slate-900 bg-emerald-50/40 border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] focus:bg-white px-2 py-0.5 rounded text-xs min-w-[210px] transition"
                  />
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="font-bold text-slate-800">Dated:</span>
                {isViewingIssued ? (
                  <span className="font-bold text-slate-900 border-b border-slate-500 pb-0.5 px-2">
                    {activeRecord?.receiptDate}
                  </span>
                ) : (
                  <input
                    type="date"
                    max={maxDate}
                    value={receiptDate}
                    onChange={(e) => setReceiptDate(e.target.value)}
                    required
                    className="font-bold text-slate-900 border-b border-slate-500 focus:outline-hidden focus:border-[#2D4F37] bg-transparent pb-0.5 px-1 text-xs"
                  />
                )}
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 3. PAYMENT CHANNEL (Cash / Bank / Cheque)                     */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 rounded-md p-2 bg-[#f8faf8] border border-slate-300 mb-2 space-y-1.5">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                  Payment Mode:
                </span>

                {isViewingIssued ? (
                  <div className="flex items-center gap-6">
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                      <input type="radio" checked={activeRecord?.paymentMode === 'Cash'} readOnly />
                      <span>Cash</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                      <input type="radio" checked={activeRecord?.paymentMode === 'Bank'} readOnly />
                      <span>Bank</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                      <input type="radio" checked={activeRecord?.paymentMode === 'Cheque'} readOnly />
                      <span>Cheque</span>
                    </label>
                  </div>
                ) : (
                  <div className="flex items-center gap-6">
                    {(['Cash', 'Bank', 'Cheque'] as const).map((mode) => (
                      <label
                        key={mode}
                        className={`flex items-center gap-1.5 text-[11px] font-bold cursor-pointer ${
                          paymentMode === mode ? 'text-[#1C3829]' : 'text-slate-600'
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentMode"
                          value={mode}
                          checked={paymentMode === mode}
                          onChange={() => setPaymentMode(mode)}
                          className="accent-[#1C3829]"
                        />
                        <span>{mode}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Conditional Bank Details */}
              {((isViewingIssued && activeRecord?.paymentMode !== 'Cash') ||
                (!isViewingIssued && paymentMode !== 'Cash')) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-slate-200 text-[11px]">
                  <div>
                    <span className="text-slate-600 font-semibold">Bank Name: </span>
                    {isViewingIssued ? (
                      <span className="font-bold text-slate-900">{activeRecord?.bankName || '—'}</span>
                    ) : (
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. Meezan Bank"
                        required={paymentMode !== 'Cash'}
                        className="font-bold text-slate-900 border-b border-slate-400 focus:outline-hidden focus:border-[#2D4F37] bg-transparent px-1 w-full"
                      />
                    )}
                  </div>
                  <div>
                    <span className="text-slate-600 font-semibold">Ref / Cheque #: </span>
                    {isViewingIssued ? (
                      <span className="font-bold text-slate-900 font-mono">{activeRecord?.transactionReference || '—'}</span>
                    ) : (
                      <input
                        type="text"
                        value={transactionReference}
                        onChange={(e) => setTransactionReference(e.target.value)}
                        placeholder="e.g. TXN-102938"
                        className="font-bold text-slate-900 font-mono border-b border-slate-400 focus:outline-hidden focus:border-[#2D4F37] bg-transparent px-1 w-full"
                      />
                    )}
                  </div>
                  <div>
                    <span className="text-slate-600 font-semibold">Deposit Date: </span>
                    {isViewingIssued ? (
                      <span className="font-bold text-slate-900">{activeRecord?.depositDate || '—'}</span>
                    ) : (
                      <input
                        type="date"
                        max={maxDate}
                        value={depositDate}
                        onChange={(e) => setDepositDate(e.target.value)}
                        className="font-bold text-slate-900 border-b border-slate-400 focus:outline-hidden focus:border-[#2D4F37] bg-transparent px-1 w-full"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 4. MEMBER PARTICULARS                                         */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 space-y-1.5 px-1 mb-2">
              {/* Name */}
              <div className="flex items-baseline text-[11px]">
                <span className="w-32 shrink-0 font-bold text-slate-800">Name :</span>
                {isViewingIssued ? (
                  <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900">
                    {activeRecord?.memberName}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder="Enter full member name..."
                    required
                    className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 focus:outline-hidden focus:border-[#2D4F37] focus:bg-emerald-50/40 bg-transparent transition"
                  />
                )}
              </div>

              {/* Father / Husband Name */}
              <div className="flex items-baseline text-[11px]">
                <span className="w-32 shrink-0 font-bold text-slate-800">S/O, D/O, W/O :</span>
                {isViewingIssued ? (
                  <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900">
                    {activeRecord?.fatherOrHusbandName || '—'}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={fatherOrHusbandName}
                    onChange={(e) => setFatherOrHusbandName(e.target.value)}
                    placeholder="Enter father or husband name..."
                    className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 focus:outline-hidden focus:border-[#2D4F37] focus:bg-emerald-50/40 bg-transparent transition"
                  />
                )}
              </div>

              {/* CNIC and Membership No */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-baseline text-[11px]">
                  <span className="w-24 shrink-0 font-bold text-slate-800">CNIC No :</span>
                  {isViewingIssued ? (
                    <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 font-mono">
                      {activeRecord?.cnic || '—'}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={cnic}
                      onChange={(e) => setCnic(e.target.value)}
                      placeholder="e.g. 13101-1234567-1"
                      className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 font-mono focus:outline-hidden focus:border-[#2D4F37] focus:bg-emerald-50/40 bg-transparent transition"
                    />
                  )}
                </div>

                <div className="flex items-baseline text-[11px]">
                  <span className="w-32 shrink-0 font-bold text-slate-800">Membership No :</span>
                  {isViewingIssued ? (
                    <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 font-mono">
                      {activeRecord?.membershipNumber || '—'}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={membershipNumber}
                      onChange={(e) => setMembershipNumber(e.target.value)}
                      placeholder="e.g. PV-M-1024"
                      className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 font-mono focus:outline-hidden focus:border-[#2D4F37] focus:bg-emerald-50/40 bg-transparent transition"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 5. PROPERTY & BOOKING PARTICULARS                             */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 space-y-1.5 px-1 mb-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="flex items-baseline text-[11px]">
                  <span className="w-24 shrink-0 font-bold text-slate-800">File / Reg No :</span>
                  {isViewingIssued ? (
                    <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 font-mono">
                      {activeRecord?.bookingOrFileNumber || '—'}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={bookingOrFileNumber}
                      onChange={(e) => setBookingOrFileNumber(e.target.value)}
                      placeholder="BK-001"
                      className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 font-mono focus:outline-hidden focus:border-[#2D4F37] bg-transparent"
                    />
                  )}
                </div>

                <div className="flex items-baseline text-[11px]">
                  <span className="w-16 shrink-0 font-bold text-slate-800">Plot No :</span>
                  {isViewingIssued ? (
                    <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900">
                      {activeRecord?.plotNumber || '—'}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={plotNumber}
                      onChange={(e) => setPlotNumber(e.target.value)}
                      placeholder="e.g. 142"
                      className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 focus:outline-hidden focus:border-[#2D4F37] bg-transparent"
                    />
                  )}
                </div>

                <div className="flex items-baseline text-[11px]">
                  <span className="w-16 shrink-0 font-bold text-slate-800">Block :</span>
                  {isViewingIssued ? (
                    <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900">
                      {activeRecord?.blockName || '—'}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={blockName}
                      onChange={(e) => setBlockName(e.target.value)}
                      placeholder="Abbott Block"
                      className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 focus:outline-hidden focus:border-[#2D4F37] bg-transparent"
                    />
                  )}
                </div>
              </div>

              {/* Size, Plot Category & Plan */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="flex items-baseline text-[11px]">
                  <span className="w-16 shrink-0 font-bold text-slate-800">Size :</span>
                  {isViewingIssued ? (
                    <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900">
                      {activeRecord?.plotSize || '—'}
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={plotSize}
                      onChange={(e) => setPlotSize(e.target.value)}
                      placeholder="5 Marla"
                      className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 focus:outline-hidden focus:border-[#2D4F37] bg-transparent"
                    />
                  )}
                </div>

                {/* Plot Category (Residential vs Commercial) */}
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="font-bold text-slate-800">Type:</span>
                  {isViewingIssued ? (
                    <span className="font-bold text-slate-900">{activeRecord?.plotType}</span>
                  ) : (
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1 cursor-pointer font-medium">
                        <input
                          type="radio"
                          name="plotType"
                          value="Residential"
                          checked={plotType === 'Residential'}
                          onChange={() => setPlotType('Residential')}
                          className="accent-[#1C3829]"
                        />
                        <span>Residential</span>
                      </label>
                      <label className="flex items-center gap-1 cursor-pointer font-medium">
                        <input
                          type="radio"
                          name="plotType"
                          value="Commercial"
                          checked={plotType === 'Commercial'}
                          onChange={() => setPlotType('Commercial')}
                          className="accent-[#1C3829]"
                        />
                        <span>Commercial</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Membership Plan (Installments vs Full Payment) */}
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="font-bold text-slate-800">Plan:</span>
                  {isViewingIssued ? (
                    <span className="font-bold text-slate-900">{activeRecord?.membershipPlan}</span>
                  ) : (
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1 cursor-pointer font-medium">
                        <input
                          type="radio"
                          name="membershipPlan"
                          value="Installments"
                          checked={membershipPlan === 'Installments'}
                          onChange={() => setMembershipPlan('Installments')}
                          className="accent-[#1C3829]"
                        />
                        <span>Installments</span>
                      </label>
                      <label className="flex items-center gap-1 cursor-pointer font-medium">
                        <input
                          type="radio"
                          name="membershipPlan"
                          value="Full Payment"
                          checked={membershipPlan === 'Full Payment'}
                          onChange={() => setMembershipPlan('Full Payment')}
                          className="accent-[#1C3829]"
                        />
                        <span>Full Payment</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 6. PAYMENT CATEGORY CHECKBOXES                                */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 p-2 rounded-md bg-[#f1f5f1] border border-slate-300 mb-2">
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Payment Category :
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px]">
                {['Installment', 'Booking', 'Down Payment', 'Full settlement', 'Transfer Fee', 'Other'].map(
                  (cat) => {
                    const isChecked = isViewingIssued
                      ? activeRecord?.paymentCategory === cat
                      : paymentCategory === cat;
                    return (
                      <label
                        key={cat}
                        className={`flex items-center gap-1.5 select-none ${
                          isViewingIssued ? 'cursor-default' : 'cursor-pointer'
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentCategory"
                          value={cat}
                          checked={isChecked}
                          disabled={isViewingIssued}
                          onChange={() => setPaymentCategory(cat)}
                          className="accent-[#1C3829]"
                        />
                        <span className={`leading-none ${isChecked ? 'font-bold text-[#1C3829]' : 'text-slate-700'}`}>
                          {cat}
                        </span>
                      </label>
                    );
                  }
                )}
              </div>

              {/* Custom Other Category Label Input */}
              {((isViewingIssued && activeRecord?.paymentCategory === 'Other') ||
                (!isViewingIssued && paymentCategory === 'Other')) && (
                <div className="mt-2 pt-1 border-t border-slate-200 flex items-center gap-2 text-[11px]">
                  <span className="font-bold text-slate-700">Custom Category Label:</span>
                  {isViewingIssued ? (
                    <span className="font-bold text-slate-900">{activeRecord?.otherCategoryLabel}</span>
                  ) : (
                    <input
                      type="text"
                      value={otherCategoryLabel}
                      onChange={(e) => setOtherCategoryLabel(e.target.value)}
                      placeholder="e.g. Surcharge / Possession Fee"
                      required={paymentCategory === 'Other'}
                      className="grow font-bold text-slate-900 border-b border-slate-400 focus:outline-hidden focus:border-[#2D4F37] bg-white px-2 py-0.5 rounded"
                    />
                  )}
                </div>
              )}
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 7. ON ACCOUNT OF                                              */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 flex items-baseline text-[11px] px-1 mb-2">
              <span className="w-28 shrink-0 font-bold text-slate-800">On account of :</span>
              {isViewingIssued ? (
                <div className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900">
                  {activeRecord?.onAccountOf}
                </div>
              ) : (
                <input
                  type="text"
                  value={onAccountOf}
                  onChange={(e) => setOnAccountOf(e.target.value)}
                  placeholder="e.g. Monthly installment #1"
                  required
                  className="grow border-b border-slate-500 pb-0.5 px-1 font-bold text-slate-900 focus:outline-hidden focus:border-[#2D4F37] focus:bg-emerald-50/40 bg-transparent transition"
                />
              )}
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 8. AMOUNT (NUMERIC PKR + DYNAMIC IN WORDS)                    */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 rounded-md p-2 bg-[#f8faf8] border border-slate-300 mb-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
              {/* PKR Amount */}
              <div className="shrink-0 flex flex-col">
                <span className="text-[9.5px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Amount Received
                </span>
                <div className="flex items-center gap-1">
                  <span className="font-mono font-bold text-sm text-slate-700">PKR</span>
                  {isViewingIssued ? (
                    <div className="border border-slate-400 rounded bg-white px-3 py-1 font-mono font-black text-base text-slate-900 shadow-2xs">
                      {activeRecord?.amount.toLocaleString('en-US')}/-
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        max={500000000}
                        step={1}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        required
                        className="w-40 border border-slate-400 rounded bg-white px-2.5 py-1 font-mono font-black text-base text-slate-900 focus:outline-hidden focus:border-[#1C3829] focus:ring-1 focus:ring-[#1C3829]"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* In Words */}
              <div className="grow sm:border-l sm:border-slate-300 sm:pl-3 flex flex-col justify-center">
                <span className="text-[9.5px] font-bold text-slate-600 uppercase tracking-wider mb-0.5">
                  In Words
                </span>
                <div className="border-b border-slate-400 pb-0.5 text-[11px] font-bold text-slate-900 font-serif italic leading-tight">
                  {calculatedAmountInWords}
                </div>
              </div>
            </div>

            {/* ═════════════════════════════════════════════════════════════ */}
            {/* 9. SPECIAL INSTRUCTIONS, SECURITY HASH & QR CODE             */}
            {/* ═════════════════════════════════════════════════════════════ */}
            <div className="shrink-0 mb-1 grid grid-cols-12 gap-3 px-1">
              {/* Instructions */}
              <div className="col-span-12 sm:col-span-6 flex flex-col">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[10px]">
                  <Info className="w-3 h-3 text-slate-600" />
                  <span>SPECIAL INSTRUCTIONS</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-2 h-[115px] flex flex-col justify-center text-[9px] text-slate-700 leading-relaxed shadow-2xs">
                  <ol className="list-decimal pl-3 space-y-1 font-medium">
                    <li>Please make sure to pay the installment before 01st day of each month.</li>
                    <li>Don&apos;t forget to receive the duly stamped receipt from the treasurer.</li>
                    <li>Keep the receipt in original with your plot file, which shall be demanded at time of dues clearance certificate.</li>
                  </ol>
                </div>
              </div>

              {/* Security Hash Box */}
              <div className="col-span-6 sm:col-span-3 flex flex-col">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[9.5px]">
                  <Lock className="w-3 h-3 text-slate-600" />
                  <span>SECURITY HASH</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-2 h-[115px] flex flex-col justify-center items-center text-center shadow-2xs">
                  <span className="text-[8px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Digital Signature
                  </span>
                  {isViewingIssued ? (
                    <div className="border border-slate-300 rounded bg-slate-50 px-1.5 py-1 font-mono font-bold text-[9.5px] text-slate-900 select-all tracking-wider text-center break-all w-full">
                      {activeRecord?.securityHash}
                    </div>
                  ) : (
                    <div className="border border-amber-300 rounded bg-amber-50 px-1.5 py-1 font-mono font-bold text-[9px] text-amber-800 tracking-wider text-center w-full">
                      PREVIEW ONLY &bull; ISSUED ON SUBMIT
                    </div>
                  )}
                </div>
              </div>

              {/* Verification QR */}
              <div className="col-span-6 sm:col-span-3 flex flex-col">
                <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[10px]">
                  <ShieldCheck className="w-3 h-3 text-slate-600" />
                  <span>RECEIPT QR</span>
                </div>
                <div className="border border-slate-400 rounded-md bg-white p-1.5 h-[115px] flex flex-col justify-center items-center text-center shadow-2xs">
                  {isViewingIssued && activeQrUri ? (
                    <img
                      src={activeQrUri}
                      alt="Verification QR"
                      className="w-[84px] h-[84px] object-contain"
                    />
                  ) : (
                    <div className="w-[84px] h-[84px] border border-dashed border-slate-300 rounded flex flex-col items-center justify-center p-1 text-[8px] text-slate-400 text-center font-mono">
                      <span>QR GENERATED</span>
                      <span>ON SUBMIT</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Officer Signature Line */}
            <div className="shrink-0 flex items-end justify-between px-2 pt-2 border-t border-slate-200 text-[10px] text-slate-600">
              <div>
                <span>Issuing Officer: </span>
                <span className="font-bold text-slate-900">
                  {isViewingIssued
                    ? stripRoleFromOfficerName(activeRecord?.issuedByName || 'Society Officer')
                    : stripRoleFromOfficerName(session?.fullName || 'Society Secretariat')}
                </span>
              </div>
              <div className="text-right">
                <span>Verification Authority: </span>
                <span className="font-bold text-[#1C3829]">Prime View Cooperative Society</span>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* ─────────────────────────────────────────────────────────────
          MODAL: OFFICIAL 3-COPY PRINT MODAL (AUTO OPENS ON SUBMIT)
         ───────────────────────────────────────────────────────────── */}
      {printModalRecord && slipModelForPrint && (
        <OfficialA4PaymentSlip
          slip={slipModelForPrint}
          viewMode="full"
          onClose={() => setPrintModalRecord(null)}
          isReadOnly={false}
          dueDayText="before 01st day of each month"
          isOtherCategory={slipModelForPrint.isOtherCategory}
          otherCategoryLabel={slipModelForPrint.otherCategoryLabel}
          receiptType="manual"
          isPreview={false}
        />
      )}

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
                  className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 transition"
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
    </div>
  );
}

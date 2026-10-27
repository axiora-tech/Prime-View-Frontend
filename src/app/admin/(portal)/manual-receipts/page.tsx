'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  FileText,
  ShieldCheck,
  CreditCard,
  Building2,
  User,
  Calendar,
  DollarSign,
  ArrowLeft,
  Printer,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Eye,
  Send,
  Loader2,
  Lock,
} from 'lucide-react';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import { AdminSession } from '@/lib/mock/types';
import {
  createManualReceipt,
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

export default function ManualReceiptsPage() {
  const router = useRouter();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Form State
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [issuedReceipt, setIssuedReceipt] = useState<ManualReceiptRecord | null>(null);
  const [showIssuedModal, setShowIssuedModal] = useState<boolean>(false);

  // Idempotency Key Ref (reused on retries until success)
  const idempotencyKeyRef = useRef<string>('');
  if (!idempotencyKeyRef.current && typeof window !== 'undefined' && window.crypto?.randomUUID) {
    idempotencyKeyRef.current = window.crypto.randomUUID();
  }

  // Active Tab for Mobile (Form vs Preview)
  const [mobileTab, setMobileTab] = useState<'form' | 'preview'>('form');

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
  const hasAuthority = isSuper || Boolean(session?.permissions?.can_verify_receipts);

  // Numeric amount calculation
  const numericAmount = useMemo(() => {
    const parsed = parseInt(amount, 10);
    return isNaN(parsed) || parsed < 0 ? 0 : parsed;
  }, [amount]);

  const calculatedAmountInWords = useMemo(() => {
    return formatAmountInWords(numericAmount);
  }, [numericAmount]);

  const maxDate = getPktDateString();

  // Preview Model Build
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

      // Category Flags
      isInstallmentCategory: paymentCategory === 'Installment',
      isBookingCategory: paymentCategory === 'Booking',
      isDownPaymentCategory: paymentCategory === 'Down Payment',
      isFullSettlementCategory: paymentCategory === 'Full settlement',
      isTransferFeeCategory: paymentCategory === 'Transfer Fee',
      isOtherCategory: paymentCategory === 'Other',
      otherCategoryLabel: otherCategoryLabel.trim(),

      // Membership Plan
      isFullPaymentPlan: membershipPlan === 'Full Payment',
      isInstallmentsPlan: membershipPlan === 'Installments',

      // Payment Received In
      isCash,
      isBank,
      isCheque,
      bankName: bankName.trim(),
      transactionRef: transactionReference.trim(),
      depositDate: depositDate.trim(),

      verifiedDate: receiptDate,
      verifiedBy: stripRoleFromOfficerName(session?.fullName || 'Authorized Admin'),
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
    return {
      slipNumber: issuedReceipt.slipNumber,
      securityHash: issuedReceipt.securityHash,
      qrPayload: issuedReceipt.qrTarget,
      customerName: issuedReceipt.memberName,
      fatherOrHusbandName: issuedReceipt.fatherOrHusbandName || '',
      cnic: issuedReceipt.cnic || '',
      membershipNo: issuedReceipt.membershipNumber || '',
      bookingFileNo: issuedReceipt.bookingOrFileNumber || '',
      blockName: issuedReceipt.blockName || '',
      plotNumber: issuedReceipt.plotNumber || '',
      plotSize: issuedReceipt.plotSize || '',
      plotCategory: (issuedReceipt.plotType as any) || 'Residential',
      onAccountOf: issuedReceipt.onAccountOf,

      isInstallmentCategory: issuedReceipt.paymentCategory === 'Installment',
      isBookingCategory: issuedReceipt.paymentCategory === 'Booking',
      isDownPaymentCategory: issuedReceipt.paymentCategory === 'Down Payment',
      isFullSettlementCategory: issuedReceipt.paymentCategory === 'Full settlement',
      isTransferFeeCategory: issuedReceipt.paymentCategory === 'Transfer Fee',
      isOtherCategory: issuedReceipt.paymentCategory === 'Other',
      otherCategoryLabel: issuedReceipt.otherCategoryLabel || '',

      isFullPaymentPlan: issuedReceipt.membershipPlan === 'Full Payment',
      isInstallmentsPlan: issuedReceipt.membershipPlan === 'Installments',

      isCash: issuedReceipt.paymentMode === 'Cash',
      isBank: issuedReceipt.paymentMode === 'Bank',
      isCheque: issuedReceipt.paymentMode === 'Cheque',
      bankName: issuedReceipt.bankName || '',
      transactionRef: issuedReceipt.transactionReference || '',
      depositDate: issuedReceipt.depositDate || '',

      verifiedDate: issuedReceipt.receiptDate,
      verifiedBy: stripRoleFromOfficerName(issuedReceipt.issuedByName),
      amount: issuedReceipt.amount,
      amountInWords: issuedReceipt.amountInWords,

      dueDayText: 'before 01st day of each month',
      receiptType: 'manual',
      isPreview: false,
    };
  }, [issuedReceipt]);

  // Handle Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!session || !hasAuthority) {
      setErrorMessage('You do not have permission to issue receipts.');
      return;
    }

    // Required fields validation
    if (!memberName.trim()) {
      setErrorMessage('Member Name is required.');
      return;
    }
    if (!receiptDate) {
      setErrorMessage('Receipt Date is required.');
      return;
    }
    if (receiptDate > maxDate) {
      setErrorMessage('Receipt Date cannot be in the future.');
      return;
    }
    if (paymentMode !== 'Cash' && !bankName.trim()) {
      setErrorMessage(`Bank Name is required when payment received in ${paymentMode}.`);
      return;
    }
    if (paymentCategory === 'Other' && !otherCategoryLabel.trim()) {
      setErrorMessage('Please specify the custom label for "Other" payment category.');
      return;
    }
    if (!onAccountOf.trim()) {
      setErrorMessage('"On Account Of" line is required.');
      return;
    }
    if (onAccountOf.trim().length > 80) {
      setErrorMessage('"On Account Of" line cannot exceed 80 characters.');
      return;
    }
    if (numericAmount <= 0) {
      setErrorMessage('Amount received must be greater than 0 PKR.');
      return;
    }
    if (numericAmount > 500000000) {
      setErrorMessage('Amount cannot exceed PKR 500,000,000.');
      return;
    }

    const payload: CreateManualReceiptInput = {
      receiptDate,
      paymentMode,
      bankName: bankName.trim() || undefined,
      transactionReference: transactionReference.trim() || undefined,
      depositDate: depositDate.trim() || undefined,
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

    setIsSubmitting(true);
    try {
      const res = await createManualReceipt(session, payload, idempotencyKeyRef.current);
      if (!res.ok || !res.receipt) {
        setErrorMessage(res.message || res.error || 'Failed to issue manual receipt.');
        return;
      }

      setIssuedReceipt(res.receipt);
      setShowIssuedModal(true);
      // Reset idempotency key for subsequent new issuance
      if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
        idempotencyKeyRef.current = window.crypto.randomUUID();
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'An unexpected error occurred while issuing receipt.');
    } finally {
      setIsSubmitting(false);
    }
  };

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
    setIssuedReceipt(null);
    setShowIssuedModal(false);
    setErrorMessage(null);
    if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
      idempotencyKeyRef.current = window.crypto.randomUUID();
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-emerald-600 animate-spin" />
      </div>
    );
  }

  if (!hasAuthority) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-2xl border border-rose-200 shadow-xl text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">Access Denied</h2>
        <p className="text-sm text-slate-600">
          You do not have permission to issue receipts. Only Super Admins and sub-admins with Receipt Verification Authority can access this page.
        </p>
        <Link
          href="/admin/receipts"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Receipts
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/receipts"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
              title="Back to Receipts"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <FileText className="w-6 h-6 text-[#2D4F37]" />
              <span>Issue Manual Receipt</span>
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
              Standalone &bull; Member-Independent
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1 pl-8">
            Create an official verified payment slip directly. Nothing is looked up from members or plots.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Mobile view toggle */}
          <div className="lg:hidden flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setMobileTab('form')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                mobileTab === 'form' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Form
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('preview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                mobileTab === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
          </div>

          <Link
            href="/admin/receipts"
            className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5"
          >
            <span>Receipts List</span>
          </Link>
        </div>
      </div>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Form */}
        <div className={`lg:col-span-6 xl:col-span-6 space-y-6 ${mobileTab === 'preview' ? 'hidden lg:block' : ''}`}>
          <form onSubmit={handleSubmit} className="space-y-6">
            {errorMessage && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Card 1: Receipt Date & Payment Mode */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2">
                <Calendar className="w-4 h-4 text-[#2D4F37]" />
                <span>1. Receipt Details &amp; Payment Mode</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Receipt Date <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    value={receiptDate}
                    max={maxDate}
                    onChange={(e) => setReceiptDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                  />
                  <span className="text-[10px] text-slate-500 mt-1 block">Default today (PKT). Future dates not allowed.</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Received In <span className="text-rose-600">*</span>
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                    {(['Cash', 'Bank', 'Cheque'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setPaymentMode(mode)}
                        className={`py-1.5 text-xs font-bold rounded-lg transition ${
                          paymentMode === mode
                            ? 'bg-[#2D4F37] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bank Details (Visible for Bank or Cheque, optional for Cash) */}
              <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Bank Name {paymentMode !== 'Cash' && <span className="text-rose-600">*</span>}
                  </label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder={paymentMode === 'Cash' ? 'Optional' : 'e.g. Meezan Bank'}
                    required={paymentMode !== 'Cash'}
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                  />
                </div>

                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Transaction / Ref No.
                  </label>
                  <input
                    type="text"
                    value={transactionReference}
                    onChange={(e) => setTransactionReference(e.target.value)}
                    placeholder="e.g. TR-99824"
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                  />
                </div>

                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Deposit Date
                  </label>
                  <input
                    type="date"
                    value={depositDate}
                    onChange={(e) => setDepositDate(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Card 2: Member Details */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2">
                <User className="w-4 h-4 text-[#2D4F37]" />
                <span>2. Member Details</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder="e.g. Muhammad Farooq"
                    required
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Father’s / Husband’s Name
                  </label>
                  <input
                    type="text"
                    value={fatherOrHusbandName}
                    onChange={(e) => setFatherOrHusbandName(e.target.value)}
                    placeholder="e.g. Abdul Ghaffar"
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
                    placeholder="e.g. 13101-7654321-3"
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

            {/* Card 3: Property Details */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2">
                <Building2 className="w-4 h-4 text-[#2D4F37]" />
                <span>3. Property Details</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Booking / File No.
                  </label>
                  <input
                    type="text"
                    value={bookingOrFileNumber}
                    onChange={(e) => setBookingOrFileNumber(e.target.value)}
                    placeholder="e.g. PV-BK-501"
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Plot Number
                  </label>
                  <input
                    type="text"
                    value={plotNumber}
                    onChange={(e) => setPlotNumber(e.target.value)}
                    placeholder="e.g. 142"
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Block
                  </label>
                  <input
                    type="text"
                    value={blockName}
                    onChange={(e) => setBlockName(e.target.value)}
                    placeholder="e.g. Block A"
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Plot Size (Marla)
                  </label>
                  <input
                    type="text"
                    value={plotSize}
                    onChange={(e) => setPlotSize(e.target.value)}
                    placeholder="e.g. 5 Marla"
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:border-[#2D4F37] bg-white text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Plot Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPlotType('Residential')}
                      className={`py-1.5 text-xs font-bold rounded-xl border transition ${
                        plotType === 'Residential'
                          ? 'bg-[#2D4F37] text-white border-[#2D4F37]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Residential
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlotType('Commercial')}
                      className={`py-1.5 text-xs font-bold rounded-xl border transition ${
                        plotType === 'Commercial'
                          ? 'bg-[#2D4F37] text-white border-[#2D4F37]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Commercial
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 4: Category & Plan */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2">
                <CreditCard className="w-4 h-4 text-[#2D4F37]" />
                <span>4. Payment Category &amp; Plan</span>
              </h2>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Payment Category <span className="text-rose-600">*</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    'Installment',
                    'Booking',
                    'Down Payment',
                    'Full settlement',
                    'Transfer Fee',
                    'Other',
                  ].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setPaymentCategory(cat)}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border text-left transition flex items-center justify-between ${
                        paymentCategory === cat
                          ? 'bg-[#2D4F37] text-white border-[#2D4F37] shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{cat}</span>
                      {paymentCategory === cat && <span className="text-white text-xs">✔</span>}
                    </button>
                  ))}
                </div>

                {paymentCategory === 'Other' && (
                  <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                    <label className="block text-[11px] font-bold text-amber-900">
                      Custom Category Label <span className="text-rose-600">* (Max 40 chars)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={otherCategoryLabel}
                      onChange={(e) => setOtherCategoryLabel(e.target.value)}
                      placeholder="e.g. Mutation Fee / Late Surcharge"
                      required
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-amber-300 focus:outline-hidden focus:ring-1 focus:ring-amber-500 bg-white text-slate-900 font-medium"
                    />
                    <span className="text-[10px] text-amber-700 block">
                      This label will be printed on the official payment slip.
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100">
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Membership Plan
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Full Payment', 'Installments'] as const).map((plan) => (
                    <button
                      key={plan}
                      type="button"
                      onClick={() => setMembershipPlan(plan)}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border text-left transition flex items-center justify-between ${
                        membershipPlan === plan
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{plan}</span>
                      {membershipPlan === plan && <span className="text-white text-xs">✔</span>}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Card 5: Account & Amount */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2">
                <DollarSign className="w-4 h-4 text-[#2D4F37]" />
                <span>5. On Account Of &amp; Amount</span>
              </h2>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  On Account Of <span className="text-rose-600">* (Max 80 chars)</span>
                </label>
                <input
                  type="text"
                  maxLength={80}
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

      {/* Issued Receipt Modal with Full A4 Official Slip */}
      {showIssuedModal && issuedSlipModel && issuedReceipt && (
        <OfficialA4PaymentSlip
          slip={issuedSlipModel}
          viewMode="full"
          onClose={() => setShowIssuedModal(false)}
          isReadOnly={false}
          dueDayText="before 01st day of each month"
          isOtherCategory={issuedSlipModel.isOtherCategory}
          otherCategoryLabel={issuedSlipModel.otherCategoryLabel}
          receiptType="manual"
          isPreview={false}
        />
      )}
    </div>
  );
}

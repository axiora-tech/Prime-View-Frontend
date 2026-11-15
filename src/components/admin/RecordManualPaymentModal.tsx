'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  X,
  CreditCard,
  Banknote,
  Building2,
  Calendar,
  Upload,
  Lock,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Search,
  User,
  ShieldCheck,
  ChevronDown,
  FileText,
  Clock,
  Sparkles,
} from 'lucide-react';
import { AdminSession } from '@/lib/mock/types';
import { searchMembersForPicker, getAdminCustomerById, PickerMember } from '@/lib/dal/customers';
import { recordManualPayment, getAdminBalloonPreview } from '@/lib/dal/receipts';
import { BankCombobox } from '@/components/receipts/BankCombobox';
import { compressAndEncodeReceipt } from '@/lib/utils/imageCompression';
import { isExecutableReceiptFile, DISALLOWED_EXECUTABLE_MESSAGE } from '@/lib/dal/receipts';

interface RecordManualPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (verifiedReceipt: any) => void;
  session: AdminSession;
}

export function RecordManualPaymentModal({
  isOpen,
  onClose,
  onSuccess,
  session,
}: RecordManualPaymentModalProps) {
  // Member Search & Selection
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [memberSearchResults, setMemberSearchResults] = useState<PickerMember[]>([]);
  const [isSearchingMembers, setIsSearchingMembers] = useState(false);
  const [selectedMember, setSelectedMember] = useState<PickerMember | null>(null);
  const [customerDetails, setCustomerDetails] = useState<any | null>(null);
  const [isLoadingCustomer, setIsLoadingCustomer] = useState(false);

  // Plot Selection
  const [selectedPlotId, setSelectedPlotId] = useState<string>('');

  // Payment Form Fields
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank'>('cash');
  const [bankName, setBankName] = useState('');
  const [transactionRef, setTransactionRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [amountStr, setAmountStr] = useState<string>('');
  const [notes, setNotes] = useState('');

  // File Upload
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptFileName, setReceiptFileName] = useState('');
  const [receiptFileUrl, setReceiptFileUrl] = useState('');
  const [isCompressing, setIsCompressing] = useState(false);

  // Status & Validation
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Idempotency: one key per modal submission, reused on retry
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [selectedMember?.id, selectedPlotId]);

  // Search members when query changes
  useEffect(() => {
    if (!isOpen) return;
    const q = memberSearchQuery.trim();
    if (!q) {
      setMemberSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingMembers(true);
      try {
        const res = await searchMembersForPicker(session, q);
        if (res.ok && res.members) {
          setMemberSearchResults(res.members);
        }
      } catch {
        // ignore
      } finally {
        setIsSearchingMembers(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [memberSearchQuery, isOpen, session]);

  // Load customer details when a member is selected
  const handleSelectMember = useCallback(
    async (m: PickerMember) => {
      setSelectedMember(m);
      setMemberSearchQuery('');
      setMemberSearchResults([]);
      setSelectedPlotId('');
      setCustomerDetails(null);
      setIsLoadingCustomer(true);
      setFormError(null);

      try {
        const res = await getAdminCustomerById(session, m.id);
        if (res.ok && res.data) {
          setCustomerDetails(res.data);
          const installmentFeeTypes = ['plot_downpayment', 'plot_installment', 'plot_biannual', 'plot_possession'];
          const dueStatuses = ['pending', 'overdue', 'partially_paid'];
          const eligibleBookings = (res.data.bookings || []).filter((b: any) => {
            if (b.status !== 'active' && b.status !== 'completed') return false;
            if (b.paymentType !== 'installment') return false;
            return (b.payments || []).some(
              (p: any) =>
                installmentFeeTypes.includes(p.feeType) &&
                (dueStatuses.includes(p.status) || Number(p.paidAmount || 0) < Number(p.amount))
            );
          });
          if (eligibleBookings.length > 0) {
            setSelectedPlotId(eligibleBookings[0].plotId || eligibleBookings[0].plot?.id || '');
          } else {
            setSelectedPlotId('');
          }
        } else {
          setFormError('Failed to load member plot records. Please try again.');
        }
      } catch (err: any) {
        setFormError(err?.message || 'Error loading member details.');
      } finally {
        setIsLoadingCustomer(false);
      }
    },
    [session]
  );

  // Plots belonging to the selected member eligible for installment payments
  const memberPlots = useMemo(() => {
    if (!customerDetails || !customerDetails.bookings) return [];
    const installmentFeeTypes = ['plot_downpayment', 'plot_installment', 'plot_biannual', 'plot_possession'];
    const dueStatuses = ['pending', 'overdue', 'partially_paid'];

    return customerDetails.bookings
      .filter((b: any) => {
        // Must be active or completed booking
        if (b.status !== 'active' && b.status !== 'completed') return false;
        // Exclude plots purchased through full payment
        if (b.paymentType !== 'installment') return false;
        // Exclude fully settled plots: must have at least one unpaid installment bill
        const payments = b.payments || [];
        const hasUnpaid = payments.some(
          (p: any) =>
            installmentFeeTypes.includes(p.feeType) &&
            (dueStatuses.includes(p.status) || Number(p.paidAmount || 0) < Number(p.amount))
        );
        return hasUnpaid;
      })
      .map((b: any) => {
        const plot = b.plot || {};
        return {
          bookingId: b.id,
          plotId: b.plotId || plot.id,
          plotNumber: plot.plotNumber || '—',
          blockName: plot.block?.name || plot.blockId || '—',
          size: plot.size || '',
          category: plot.category || '',
          paymentType: b.paymentType,
          payments: b.payments || [],
        };
      });
  }, [customerDetails]);

  // Currently selected plot booking
  const currentPlotBooking = useMemo(() => {
    if (!selectedPlotId) return null;
    return memberPlots.find((p: any) => p.plotId === selectedPlotId) || null;
  }, [selectedPlotId, memberPlots]);

  // Outstanding payments on this plot
  const { pendingBills, remainingBalance, firstUnpaidBill, minAmount } = useMemo(() => {
    if (!currentPlotBooking || !currentPlotBooking.payments) {
      return { pendingBills: [], remainingBalance: 0, firstUnpaidBill: null, minAmount: 0 };
    }

    const installmentFeeTypes = ['plot_downpayment', 'plot_installment', 'plot_biannual', 'plot_possession'];
    const dueStatuses = ['pending', 'overdue', 'partially_paid'];

    const sorted = [...currentPlotBooking.payments]
      .filter(
        (p: any) =>
          installmentFeeTypes.includes(p.feeType) &&
          (dueStatuses.includes(p.status) || Number(p.paidAmount || 0) < Number(p.amount))
      )
      .sort((a: any, b: any) => {
        if (a.feeType === 'plot_downpayment' && b.feeType !== 'plot_downpayment') return -1;
        if (b.feeType === 'plot_downpayment' && a.feeType !== 'plot_downpayment') return 1;
        if (a.feeType === 'plot_possession' && b.feeType !== 'plot_possession') return 1;
        if (b.feeType === 'plot_possession' && a.feeType !== 'plot_possession') return -1;
        const timeA = a.dueDate ? new Date(a.dueDate).getTime() : 0;
        const timeB = b.dueDate ? new Date(b.dueDate).getTime() : 0;
        if (timeA !== timeB) return timeA - timeB;
        return (a.installmentNumber || 0) - (b.installmentNumber || 0);
      });

    const totalBalancePaisa = sorted.reduce(
      (sum: number, p: any) =>
        sum + Math.max(0, Math.round(Number(p.amount) * 100) - Math.round(Number(p.paidAmount || 0) * 100)),
      0
    );
    const totalBalance = totalBalancePaisa / 100;

    const first = sorted[0] || null;
    const min = first
      ? Math.max(0, Math.round(Number(first.amount) * 100) - Math.round(Number(first.paidAmount || 0) * 100)) / 100
      : 0;

    return {
      pendingBills: sorted,
      remainingBalance: totalBalance,
      firstUnpaidBill: first,
      minAmount: min,
    };
  }, [currentPlotBooking]);

  // Set default amount when plot changes
  useEffect(() => {
    if (minAmount > 0) {
      setAmountStr(String(minAmount));
    } else {
      setAmountStr('');
    }
    setFormError(null);
  }, [minAmount, selectedPlotId]);

  // Parse entered amount
  const enteredAmount = Number(amountStr) || 0;
  const isBalloonPayment = enteredAmount > minAmount && minAmount > 0;

  // Local waterfall preview calculation (integer paisa math to match backend allocateBalloon)
  const allocationPreview = useMemo(() => {
    const enteredPaisa = Math.round(enteredAmount * 100);
    if (enteredPaisa <= 0 || pendingBills.length === 0) return null;
    let remPaisa = enteredPaisa;
    const allocations: Array<{
      id: string;
      feeType: string;
      installmentNumber: number | null;
      label: string;
      billTotal: number;
      previouslyPaid: number;
      applied: number;
      newStatus: 'paid' | 'partially_paid';
      remainingDue: number;
    }> = [];

    for (const bill of pendingBills) {
      if (remPaisa <= 0) break;
      const billAmountPaisa = Math.round(Number(bill.amount) * 100);
      const paidPaisa = Math.round(Number(bill.paidAmount || 0) * 100);
      const outstandingPaisa = Math.max(0, billAmountPaisa - paidPaisa);
      const appliedPaisa = Math.min(remPaisa, outstandingPaisa);
      remPaisa -= appliedPaisa;
      const isFull = appliedPaisa >= outstandingPaisa;

      const label =
        bill.feeType === 'plot_downpayment'
          ? 'Down Payment'
          : bill.feeType === 'plot_possession'
          ? 'Possession'
          : bill.feeType === 'plot_biannual'
          ? `Bi-Annual #${bill.installmentNumber || 1}`
          : `Monthly #${bill.installmentNumber || 1}`;

      allocations.push({
        id: bill.id,
        feeType: bill.feeType,
        installmentNumber: bill.installmentNumber,
        label,
        billTotal: billAmountPaisa / 100,
        previouslyPaid: paidPaisa / 100,
        applied: appliedPaisa / 100,
        newStatus: isFull ? 'paid' : 'partially_paid',
        remainingDue: (outstandingPaisa - appliedPaisa) / 100,
      });
    }

    return allocations;
  }, [enteredAmount, pendingBills]);

  const onAccountOfText = useMemo(() => {
    if (!allocationPreview || allocationPreview.length === 0) return '';
    return allocationPreview.map((a) => {
      const ft = (a.feeType || '').toLowerCase();
      if (ft === 'plot_biannual' || ft.includes('biannual')) return `Bi-annual${a.installmentNumber || 1}`;
      if (ft === 'plot_downpayment') return 'Downpayment';
      if (ft === 'plot_possession') return 'Possession';
      return `Installment${a.installmentNumber || 1}`;
    }).join(', ');
  }, [allocationPreview]);

  // File upload handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (await isExecutableReceiptFile(file)) {
      setFormError(DISALLOWED_EXECUTABLE_MESSAGE);
      return;
    }

    setReceiptFile(file);
    setReceiptFileName(file.name);
    setIsCompressing(true);
    setFormError(null);

    try {
      const compressedDataUrl = await compressAndEncodeReceipt(file, 1200, 0.8);
      setReceiptFileUrl(compressedDataUrl);
    } catch {
      setFormError('Failed to process image. Please try another file.');
      setReceiptFile(null);
      setReceiptFileName('');
      setReceiptFileUrl('');
    } finally {
      setIsCompressing(false);
    }
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isCompressing) return;
    setFormError(null);

    if (!selectedMember || !selectedPlotId) {
      setFormError('Please select a member and plot.');
      return;
    }

    if (enteredAmount < minAmount) {
      setFormError(
        `The minimum amount is the current unpaid installment of PKR ${minAmount.toLocaleString()}.`
      );
      return;
    }

    if (enteredAmount > remainingBalance) {
      setFormError(
        `The amount cannot exceed the plot's remaining balance of PKR ${remainingBalance.toLocaleString()}.`
      );
      return;
    }

    if (paymentMethod === 'bank' && !bankName.trim()) {
      setFormError('Please select or enter the bank name.');
      return;
    }

    // Reuse existing key if retrying the same submission, otherwise mint a new key
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `idemp-desk-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    }

    setIsSubmitting(true);

    try {
      const payload = {
        customerId: selectedMember.id,
        plotId: selectedPlotId,
        amount: enteredAmount,
        paymentDate,
        paymentMethod,
        bankName: paymentMethod === 'bank' ? bankName.trim() : undefined,
        transactionRef: transactionRef.trim() || undefined,
        receiptFileUrl: receiptFileUrl || undefined,
        receiptFileName: receiptFileName || undefined,
        notes: notes.trim() || undefined,
      };

      const res = await recordManualPayment(session, payload, idempotencyKeyRef.current);
      if (res.ok && res.receipt) {
        idempotencyKeyRef.current = null;
        onSuccess(res.receipt);
        handleClose();
      } else {
        setFormError(res.message || res.error || 'Failed to record manual payment.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'An unexpected error occurred while recording payment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    idempotencyKeyRef.current = null;
    setSelectedMember(null);
    setCustomerDetails(null);
    setSelectedPlotId('');
    setPaymentMethod('cash');
    setBankName('');
    setTransactionRef('');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setAmountStr('');
    setNotes('');
    setReceiptFile(null);
    setReceiptFileName('');
    setReceiptFileUrl('');
    setFormError(null);
    onClose();
  };

  const formatPKR = (amt: number) => {
    const rounded = Math.round((Number(amt) || 0) * 100) / 100;
    const hasFraction = Math.round(rounded * 100) % 100 !== 0;
    return new Intl.NumberFormat('en-PK', {
      style: 'currency',
      currency: 'PKR',
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: hasFraction ? 2 : 0,
    }).format(rounded);
  };

  if (!isOpen) return null;

  return (
    <div
      id="record-manual-payment-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto"
    >
      <div className="bg-white rounded-3xl border border-black/10 shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-4 sm:p-6 bg-[#FAF9F7] border-b border-black/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#43612B]/10 border border-[#43612B]/20 flex items-center justify-center text-[#43612B] shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base sm:text-lg text-[#151914] flex items-center gap-2">
                <span>Record Manual Payment</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EAF0E7] text-[#43612B] border border-[#43612B]/20 uppercase">
                  Counter Desk
                </span>
              </h2>
              <p className="text-xs text-[#6B7462]">
                Record cash or direct bank payments and instantly generate official society verified receipts.
              </p>
            </div>
          </div>
          <button
            type="button"
            id="close-manual-payment-modal-btn"
            onClick={handleClose}
            className="w-9 h-9 rounded-xl border border-black/10 flex items-center justify-center text-[#6B7462] hover:text-[#151914] hover:bg-black/5 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {formError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{formError}</span>
            </div>
          )}

          {/* Section 1: Member Selection & Auto-filled Read-Only Fields */}
          <div className="space-y-3 p-4 rounded-2xl bg-[#FAF9F7] border border-black/[0.06]">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
                1. Select Society Member <span className="text-rose-600">*</span>
              </label>
              {selectedMember && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMember(null);
                    setCustomerDetails(null);
                    setSelectedPlotId('');
                  }}
                  className="text-[11px] font-semibold text-[#43612B] hover:underline cursor-pointer"
                >
                  Change Member
                </button>
              )}
            </div>

            {!selectedMember ? (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    id="member-picker-search-input"
                    value={memberSearchQuery}
                    onChange={(e) => setMemberSearchQuery(e.target.value)}
                    placeholder="Search by name, membership no, or CNIC..."
                    className="w-full pl-9 pr-4 py-2.5 text-xs sm:text-sm border border-black/10 rounded-xl focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] shadow-2xs"
                  />
                  {isSearchingMembers && (
                    <Loader2 className="w-4 h-4 text-[#43612B] animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>

                {memberSearchResults.length > 0 && (
                  <div className="max-h-48 overflow-y-auto border border-black/10 rounded-xl bg-white shadow-lg divide-y divide-black/5">
                    {memberSearchResults.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectMember(m)}
                        className="w-full p-2.5 text-left text-xs hover:bg-[#FAF9F7] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <div className="font-bold text-[#151914] flex items-center gap-1.5">
                            <span>{m.fullName}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/5 text-[#4A5347]">
                              {m.membershipNo || 'No MS#'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#6B7462]">
                            CNIC: {m.cnic} &bull; Plots: {m.plotCount}
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-[#43612B] shrink-0">Select &rarr;</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* Auto-filled member record fields (Read-Only) */
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#6B7462] uppercase tracking-wider block">
                    Member Name
                  </label>
                  <div className="px-3 py-2 bg-white rounded-xl border border-black/10 text-xs font-bold text-[#151914] flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#43612B]" />
                    <span className="truncate">{selectedMember.fullName}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#6B7462] uppercase tracking-wider block">
                    Membership No.
                  </label>
                  <div className="px-3 py-2 bg-white rounded-xl border border-black/10 text-xs font-mono font-bold text-[#43612B] flex items-center gap-1.5">
                    <Lock className="w-3 h-3 text-slate-400" />
                    <span>{selectedMember.membershipNo || '—'}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#6B7462] uppercase tracking-wider block">
                    CNIC Number
                  </label>
                  <div className="px-3 py-2 bg-white rounded-xl border border-black/10 text-xs font-mono font-bold text-[#151914] flex items-center gap-1.5">
                    <Lock className="w-3 h-3 text-slate-400" />
                    <span>{selectedMember.cnic || '—'}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Plot Selection (Limited strictly to selected member's plots) */}
          {selectedMember && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block flex items-center justify-between">
                <span>2. Select Member Plot <span className="text-rose-600">*</span></span>
                {isLoadingCustomer && (
                  <span className="text-xs text-[#6B7462] flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Loading plots…
                  </span>
                )}
              </label>

              {memberPlots.length === 0 && !isLoadingCustomer ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  This member does not currently have any active plots or bookings.
                </div>
              ) : (
                <select
                  id="manual-payment-plot-select"
                  value={selectedPlotId}
                  onChange={(e) => setSelectedPlotId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-black/10 rounded-xl bg-white text-[#151914] font-medium focus:ring-2 focus:ring-[#43612B] shadow-2xs"
                >
                  <option value="">-- Choose Plot --</option>
                  {memberPlots.map((p: any) => (
                    <option key={p.plotId} value={p.plotId}>
                      Plot {p.plotNumber} ({p.blockName}) {p.size ? `• ${p.size}` : ''}{' '}
                      {p.category ? `• ${p.category}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Section 3: Target Bill & Plot Balance Overview */}
          {currentPlotBooking && firstUnpaidBill && (
            <div className="p-4 rounded-2xl bg-[#FAF9F7] border border-[#43612B]/20 text-xs space-y-2">
              <div className="flex items-center justify-between font-bold flex-wrap gap-2">
                <span className="text-xs sm:text-sm text-[#151914] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#43612B]" />
                  <span>
                    Current Unpaid Bill:{' '}
                    {firstUnpaidBill.feeType === 'plot_downpayment'
                      ? 'Down Payment'
                      : firstUnpaidBill.feeType === 'plot_possession'
                      ? 'Possession'
                      : firstUnpaidBill.feeType === 'plot_biannual'
                      ? `Bi-Annual #${firstUnpaidBill.installmentNumber || 1}`
                      : `Monthly #${firstUnpaidBill.installmentNumber || 1}`}
                  </span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#EAF0E7] text-[#43612B] border border-[#43612B]/20">
                  Minimum Payable
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-[#6B7462]">
                <div>
                  Due Date:{' '}
                  <span className="font-semibold text-[#151914]">
                    {firstUnpaidBill.dueDate ? String(firstUnpaidBill.dueDate).split('T')[0] : '—'}
                  </span>
                </div>
                <div>
                  Bill Amount:{' '}
                  <span className="font-semibold text-[#151914]">{formatPKR(Number(firstUnpaidBill.amount))}</span>
                </div>
                {Number(firstUnpaidBill.paidAmount || 0) > 0 && (
                  <div>
                    Already Credited:{' '}
                    <span className="font-semibold text-emerald-700">
                      {formatPKR(Number(firstUnpaidBill.paidAmount))}
                    </span>
                  </div>
                )}
                <div>
                  Next Due on This Bill:{' '}
                  <strong className="text-[#43612B] font-bold">{formatPKR(minAmount)}</strong>
                </div>
                <div>
                  Plot Remaining Balance:{' '}
                  <strong className="text-slate-900 font-bold">{formatPKR(remainingBalance)}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Section 4: Amount & Waterfall Rules */}
          {currentPlotBooking && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
                    Amount (PKR) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    id="manual-payment-amount-input"
                    required
                    min={minAmount || 1}
                    max={remainingBalance || undefined}
                    step="any"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="Enter amount"
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-black/10 rounded-xl focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] font-bold shadow-2xs"
                  />
                  <div className="flex items-center justify-between text-[11px] text-[#6B7462]">
                    <span>Min: {formatPKR(minAmount)}</span>
                    <span>Max: {formatPKR(remainingBalance)}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
                    Payment Date <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    id="manual-payment-date-input"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-black/10 rounded-xl focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] shadow-2xs"
                  />
                </div>
              </div>

              {/* Waterfall Balloon Notice & Allocation Preview */}
              {isBalloonPayment && allocationPreview && allocationPreview.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 space-y-2">
                  <div className="flex items-center justify-between gap-2 font-bold text-indigo-900">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>Balloon Payment Allocation Preview ({allocationPreview.length} bills affected)</span>
                    </div>
                    <span className="text-[11px] font-bold text-indigo-800">
                      Total Applied:{' '}
                      {formatPKR(
                        allocationPreview.reduce((sum, item) => sum + Math.round(item.applied * 100), 0) / 100
                      )}
                    </span>
                  </div>
                  {onAccountOfText && (
                    <div className="px-2.5 py-1.5 rounded-xl bg-white border border-indigo-200 text-[11px] font-semibold text-indigo-950 flex items-center gap-1.5">
                      <span className="text-indigo-600 font-bold uppercase tracking-wider text-[10px]">On Account Of:</span>
                      <span className="font-mono text-slate-900 break-all">{onAccountOfText}</span>
                    </div>
                  )}
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                    {allocationPreview.map((item) => (
                      <div
                        key={item.id}
                        className="p-2 rounded-xl bg-white border border-indigo-100 flex items-center justify-between text-[11px]"
                      >
                        <div>
                          <span className="font-bold text-slate-800">{item.label}</span>
                          <span className="text-slate-500 ml-2">
                            Applied: <strong>{formatPKR(item.applied)}</strong> of {formatPKR(item.billTotal)}
                          </span>
                        </div>
                        {item.newStatus === 'paid' ? (
                          <span className="px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-800 text-[10px]">
                            Cleared (Paid)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800 text-[10px]">
                            Partially Paid (Next Due: {formatPKR(item.remainingDue)})
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Section 5: Payment Method (Cash vs Bank) */}
          <div className="space-y-3">
            <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
              Payment Method &amp; Banking Details
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                id="payment-method-cash-btn"
                onClick={() => setPaymentMethod('cash')}
                className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                  paymentMethod === 'cash'
                    ? 'bg-[#43612B] text-white border-[#43612B] shadow-2xs'
                    : 'bg-white text-[#4A5347] border-black/10 hover:bg-black/5'
                }`}
              >
                <Banknote className="w-4 h-4" />
                <span>Cash Counter</span>
              </button>
              <button
                type="button"
                id="payment-method-bank-btn"
                onClick={() => setPaymentMethod('bank')}
                className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                  paymentMethod === 'bank'
                    ? 'bg-[#43612B] text-white border-[#43612B] shadow-2xs'
                    : 'bg-white text-[#4A5347] border-black/10 hover:bg-black/5'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>Bank Deposit / Transfer</span>
              </button>
            </div>

            {paymentMethod === 'bank' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
                    Bank Name <span className="text-rose-600">*</span>
                  </label>
                  <BankCombobox
                    id="manual-payment-bank-combobox"
                    value={bankName}
                    onChange={setBankName}
                    required={paymentMethod === 'bank'}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
                    Receipt ID / Ref ID <span className="text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    id="manual-payment-ref-input"
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    placeholder="e.g. MEZN-7890123"
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-black/10 rounded-xl focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] font-mono shadow-2xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Section 6: Receipt Image Upload (Optional for Cash/Bank) */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block flex items-center justify-between">
              <span>Receipt Image Attachment</span>
              <span className="text-slate-400 font-normal text-[11px]">(Optional)</span>
            </label>
            <div className="border-2 border-dashed border-black/10 hover:border-[#43612B]/40 rounded-2xl p-4 text-center transition-colors bg-[#FAF9F7]">
              <input
                type="file"
                accept="image/*"
                id="manual-payment-image-upload"
                onChange={handleFileUpload}
                className="hidden"
              />
              <label htmlFor="manual-payment-image-upload" className="cursor-pointer block space-y-1">
                <Upload className="w-5 h-5 text-[#43612B] mx-auto" />
                <span className="text-xs font-bold text-[#151914] block">
                  {receiptFileName ? receiptFileName : 'Click to attach stamped challan or deposit photo'}
                </span>
                <span className="text-[11px] text-[#6B7462] block">
                  PNG or JPEG image (auto-compressed)
                </span>
              </label>
            </div>
          </div>

          {/* Section 7: Administrative Notes (Optional) */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#151914] uppercase tracking-wider block">
              Administrative Remarks / Notes <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <textarea
              id="manual-payment-notes-input"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Received cash at society main counter from member in person..."
              className="w-full px-3.5 py-2 text-xs border border-black/10 rounded-xl focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] resize-none shadow-2xs"
            />
          </div>

          {/* Modal Footer Controls */}
          <div className="pt-3 border-t border-black/[0.08] flex items-center justify-end gap-3">
            <button
              type="button"
              id="cancel-manual-payment-btn"
              onClick={handleClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#6B7462] hover:bg-black/5 disabled:opacity-40 cursor-pointer transition-colors"
            >
              Cancel
            </button>

            <button
              type="submit"
              id="submit-manual-payment-btn"
              disabled={isSubmitting || isCompressing || !selectedMember || !selectedPlotId}
              className="min-w-[170px] justify-center px-5 py-2.5 rounded-xl text-xs font-bold bg-[#43612B] hover:bg-[#365222] text-white shadow-xs disabled:opacity-50 flex items-center gap-2 cursor-pointer transition-all disabled:cursor-not-allowed"
            >
              {isSubmitting || isCompressing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isCompressing ? 'Processing Image…' : 'Recording Payment…'}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Record &amp; Verify Payment</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

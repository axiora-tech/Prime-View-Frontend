'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Lock, X, AlertTriangle, AlertCircle, Check, Send, Upload, FileText, CheckCircle2, Trash2, Loader2 } from 'lucide-react';
import { AdminSession } from '@/lib/mock/types';
import { formatCnic } from '@/lib/utils/cnic';
import { formatPhone } from '@/lib/utils/phone';
import { toSafeErrorMessage, NETWORK_ERROR_MESSAGE } from '@/lib/safeError';
import {
  CustomerCandidate,
  CustomerMatchResponse,
  matchCustomer,
  createMinimalBooking,
} from '@/lib/dal/customers';
import { createBookingRequest } from '@/lib/dal/booking-requests';
import { uploadReceiptFileToStorage } from '@/lib/dal/receipts';
import { CandidateMatchingCard } from './CandidateMatchingCard';

function toPlainNumber(val: any): number {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const parsed = Number(cleaned);
  return isNaN(parsed) ? 0 : parsed;
}

export interface QuickBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  plot: {
    id: string;
    plotNumber: string;
    size: string;
    price: number;
    blockId?: string;
    sectorName?: string;
  };
  session: AdminSession;
  lockToken?: string;
  reservationId?: string;
  reservedPrice?: number;
  initialData?: {
    customerName?: string;
    customerPhone?: string;
    customerEmail?: string;
    customerCnic?: string;
    city?: string;
    customerId?: string;
  };
  onSuccess: (result: {
    type: 'booking' | 'request';
    customerName: string;
    bookingId?: string;
    requestId?: string;
    price: number;
  }) => void;
}

export function QuickBookingModal({
  isOpen,
  onClose,
  plot,
  session,
  lockToken,
  reservationId,
  reservedPrice,
  initialData,
  onSuccess,
}: QuickBookingModalProps) {
  const isSuperAdmin = session.role === 'super_admin';

  // Form states
  const [formData, setFormData] = useState({
    customerName: initialData?.customerName || '',
    city: initialData?.city || '',
    phone: initialData?.customerPhone ? formatPhone(initialData.customerPhone) : '',
    cnic: initialData?.customerCnic ? formatCnic(initialData.customerCnic) : '',
    email: initialData?.customerEmail || '',
    paymentReference: '',
    price: plot.price > 0 ? String(plot.price) : '',
  });

  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank' | 'Cheque'>('Cash');
  const [initialPaymentType, setInitialPaymentType] = useState<'Full Payment' | 'Halfyear Payment' | 'Down Payment'>('Down Payment');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptStorageKey, setReceiptStorageKey] = useState<string | null>(null);
  const [receiptUploading, setReceiptUploading] = useState<boolean>(false);
  const [receiptUploadError, setReceiptUploadError] = useState<string | null>(null);

  const [priceDifferenceAcknowledged, setPriceDifferenceAcknowledged] = useState<boolean>(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // F-21: Sub-admin price proposal confirmation states
  const [priceChangeReason, setPriceChangeReason] = useState<string>('');
  const [showPriceConfirmModal, setShowPriceConfirmModal] = useState<boolean>(false);
  const [priceReasonError, setPriceReasonError] = useState<string | null>(null);
  const [confirmSubmitting, setConfirmSubmitting] = useState<boolean>(false);

  // Candidate matching states
  const [matchData, setMatchData] = useState<CustomerMatchResponse | null>(null);
  const [matchingLoading, setMatchingLoading] = useState(false);
  const [matchedCandidate, setMatchedCandidate] = useState<CustomerCandidate | null>(null);
  const [suggestionDismissed, setSuggestionDismissed] = useState(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  const numReservedPrice = typeof reservedPrice === 'number' && reservedPrice > 0 ? reservedPrice : 0;

  const prevIsOpenRef = useRef(false);
  const currentPlotIdRef = useRef<string | null>(null);

  // Reset form ONLY when modal opens fresh or when target plot changes
  useEffect(() => {
    if (isOpen && (!prevIsOpenRef.current || currentPlotIdRef.current !== plot.id)) {
      prevIsOpenRef.current = true;
      currentPlotIdRef.current = plot.id;
      setFormData({
        customerName: initialData?.customerName || '',
        city: initialData?.city || '',
        phone: initialData?.customerPhone ? formatPhone(initialData.customerPhone) : '',
        cnic: initialData?.customerCnic ? formatCnic(initialData.customerCnic) : '',
        email: initialData?.customerEmail || '',
        paymentReference: '',
        price: plot.price > 0 ? String(plot.price) : '',
      });
      setPaymentMethod('Cash');
      setInitialPaymentType('Down Payment');
      setReceiptFile(null);
      if (receiptPreviewUrl) {
        URL.revokeObjectURL(receiptPreviewUrl);
      }
      setReceiptPreviewUrl(null);
      setReceiptStorageKey(null);
      setReceiptUploading(false);
      setReceiptUploadError(null);
      setFieldErrors({});
      setGeneralError(null);
      setPriceChangeReason('');
      setShowPriceConfirmModal(false);
      setPriceReasonError(null);
      setMatchData(null);
      setMatchedCandidate(null);
      setSuggestionDismissed(false);
      setPriceDifferenceAcknowledged(false);
    } else if (!isOpen) {
      prevIsOpenRef.current = false;
      currentPlotIdRef.current = null;
      if (receiptPreviewUrl) {
        URL.revokeObjectURL(receiptPreviewUrl);
        setReceiptPreviewUrl(null);
      }
    }
  }, [isOpen, plot.id]);

  useEffect(() => {
    return () => {
      if (receiptPreviewUrl) {
        URL.revokeObjectURL(receiptPreviewUrl);
      }
    };
  }, [receiptPreviewUrl]);

  // Debounced identity candidate matching
  useEffect(() => {
    if (!isOpen) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const cleanCnic = formData.cnic.replace(/\D/g, '');
    const cleanPhone = formData.phone.replace(/\D/g, '');
    const cleanName = formData.customerName.trim();

    // Trigger match check only if at least 1 field has enough input
    if (cleanCnic.length >= 5 || cleanPhone.length >= 6 || cleanName.length >= 3) {
      debounceTimerRef.current = setTimeout(async () => {
        setMatchingLoading(true);
        try {
          const res = await matchCustomer(session, {
            cnic: cleanCnic,
            phone: cleanPhone,
            name: cleanName,
          });
          if (res.ok && res.data) {
            setMatchData(res.data);
            // If exact CNIC match exists, auto-lock candidate
            if (res.data.cnicMatch) {
              setMatchedCandidate(res.data.cnicMatch);
              setSuggestionDismissed(false);
            }
          }
        } catch {
          // ignore lookup errors
        } finally {
          setMatchingLoading(false);
        }
      }, 350);
    } else {
      setMatchData(null);
    }

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [isOpen, formData.cnic, formData.phone, formData.customerName, session]);

  if (!isOpen) return null;

  // Form Validation
  const validate = (): boolean => {
    const errs: Record<string, string> = {};

    if (!formData.customerName.trim()) {
      errs.customerName = 'Customer full name is required.';
    }

    if (!formData.city.trim()) {
      errs.city = 'Customer city is required.';
    }

    const rawPhone = formData.phone.replace(/\D/g, '');
    if (!rawPhone) {
      errs.phone = 'Phone number is required.';
    } else if (rawPhone.length < 10 || rawPhone.length > 11) {
      errs.phone = 'Please enter a valid 11-digit Pakistani phone number (e.g. 03001234567).';
    }

    const rawCnic = formData.cnic.replace(/\D/g, '');
    if (rawCnic && rawCnic.length !== 13) {
      errs.cnic = 'CNIC must be exactly 13 digits (e.g. 12345-1234567-1).';
    }

    if (formData.email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(formData.email.trim())) {
        errs.email = 'Please enter a valid email address.';
      }
    }

    const priceNum = toPlainNumber(formData.price);
    if (!priceNum || priceNum <= 0) {
      errs.price = 'Plot price must be greater than 0.';
    } else if (priceNum % 10 !== 0) {
      errs.price = 'Plot price must end in 0 (standard currency round).';
    }

    if (reservedPrice && plot.price > 0 && reservedPrice !== plot.price && priceNum === plot.price && !priceDifferenceAcknowledged) {
      errs.priceDifference = 'Please acknowledge and confirm the updated plot price before submitting.';
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleReceiptFileUpload = async (file: File) => {
    setReceiptUploadError(null);
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!validTypes.includes(file.type)) {
      setReceiptUploadError('Please select a valid image (JPEG, PNG, WEBP) or PDF file.');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setReceiptUploadError('File size exceeds the 10 MB limit.');
      return;
    }

    setReceiptFile(file);
    setReceiptUploading(true);
    try {
      const res = await uploadReceiptFileToStorage(file);
      if (res.ok && res.storageKey) {
        setReceiptStorageKey(res.storageKey);
      } else {
        setReceiptUploadError(res.error || 'Failed to upload receipt. Please try again.');
        setReceiptFile(null);
        setReceiptStorageKey(null);
      }
    } catch {
      setReceiptUploadError('Network error uploading receipt.');
      setReceiptFile(null);
      setReceiptStorageKey(null);
    } finally {
      setReceiptUploading(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent, confirmedReason?: string): Promise<boolean> => {
    if (e) e.preventDefault();
    if (submitting || confirmSubmitting) return false;
    setGeneralError(null);

    const priceNum = toPlainNumber(formData.price);

    if (!validate()) return false;
    if (!session) return false;

    if (reservedPrice && plot.price > 0 && reservedPrice !== plot.price && priceNum === plot.price && !priceDifferenceAcknowledged) {
      setGeneralError('Please check the confirmation box acknowledging the updated plot price before submitting.');
      return false;
    }

    // F-20: Super Admin direct booking must adhere to authoritative master plot price
    if (isSuperAdmin && plot.price > 0 && priceNum !== plot.price) {
      setFieldErrors((prev) => ({
        ...prev,
        price: `Direct booking must use authoritative master plot price (PKR ${plot.price.toLocaleString()}). Use Plot Price Management to adjust master pricing.`,
      }));
      return false;
    }

    // F-21: Sub-admin proposing a different price (lower or higher) must acknowledge via double-confirmation modal
    if (!isSuperAdmin && plot.price > 0 && priceNum !== plot.price && !confirmedReason) {
      setShowPriceConfirmModal(true);
      return false;
    }

    setSubmitting(true);
    try {
      const cleanCnic = formData.cnic.replace(/\D/g, '') || undefined;
      const cleanPhone = formData.phone.replace(/\D/g, '');

      // Determine matched customer ID:
      // If exact CNIC match exists, MUST attach to that member (Point 7)
      // Otherwise, only attach if admin explicitly confirmed suggestion (Point 1)
      const effectiveCustomerId = matchData?.cnicMatch
        ? matchData.cnicMatch.id
        : matchedCandidate?.id || initialData?.customerId || undefined;

      if (isSuperAdmin) {
        // Super Admin direct Quick Booking (creates Booking directly)
        const res = await createMinimalBooking(session, {
          plotId: plot.id,
          customerName: formData.customerName.trim(),
          phone: cleanPhone,
          email: formData.email.trim() || undefined,
          city: formData.city.trim(),
          cnic: cleanCnic,
          paymentReference: formData.paymentReference.trim() || undefined,
          paymentMethod,
          initialPaymentType,
          receiptStorageKey: receiptStorageKey || undefined,
          plotPrice: priceNum,
          lockToken,
          reservationId,
          customerId: effectiveCustomerId,
          matchedCustomerId: effectiveCustomerId,
        });

        if (res.ok && res.booking) {
          onSuccess({
            type: 'booking',
            customerName: formData.customerName.trim(),
            bookingId: res.booking.id,
            price: priceNum,
          });
          onClose();
          return true;
        } else {
          // F-22: Propagate plot status conflict event to synchronize parent Master Plan canvas
          if (
            res.status === 409 ||
            res.error === 'PLOT_ALREADY_BOOKED' ||
            res.error === 'PLOT_STATUS_CONFLICT' ||
            res.message?.includes('already booked') ||
            res.message?.includes('already reserved')
          ) {
            if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
              try {
                const channel = new BroadcastChannel('prime-view-sync');
                channel.postMessage({
                  type: 'PLOT_STATUS_CONFLICT',
                  plotId: plot.id,
                  blockId: plot.blockId,
                });
                channel.close();
              } catch { }
            }
          }
          const msg = toSafeErrorMessage(res.message || res.error || 'Failed to complete quick booking.');
          handleServerError(msg, res.fieldErrors, res.referenceId);
          return false;
        }
      } else {
        // Sub-admin Booking Request (Point 2: sub-admin cannot directly book)
        const res = await createBookingRequest(session, {
          plotId: plot.id,
          customerName: formData.customerName.trim(),
          phone: cleanPhone,
          email: formData.email.trim() || undefined,
          city: formData.city.trim(),
          cnic: cleanCnic,
          paymentReference: formData.paymentReference.trim() || undefined,
          paymentMethod,
          initialPaymentType,
          receiptStorageKey: receiptStorageKey || undefined,
          price: priceNum,
          priceChangeReason: confirmedReason || (priceChangeReason.trim() ? priceChangeReason.trim() : undefined),
          lockToken,
          reservationId,
          matchedCustomerId: effectiveCustomerId,
        });

        if (res.ok && res.request) {
          onSuccess({
            type: 'request',
            customerName: formData.customerName.trim(),
            requestId: res.request.id,
            price: priceNum,
          });
          onClose();
          return true;
        } else {
          const msg = toSafeErrorMessage(res.message || res.error || 'Failed to submit booking request.');
          handleServerError(msg, res.fieldErrors, res.referenceId);
          return false;
        }
      }
    } catch {
      setGeneralError(NETWORK_ERROR_MESSAGE);
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleServerError = (
    msg: string,
    incomingFieldErrors?: Record<string, string>,
    referenceId?: string
  ) => {
    let finalMsg = msg;
    if (referenceId && !finalMsg.includes(referenceId)) {
      finalMsg = `${finalMsg} (Ref: ${referenceId})`;
    }

    if (incomingFieldErrors && Object.keys(incomingFieldErrors).length > 0) {
      const mapped: Record<string, string> = {};
      const fieldMap: Record<string, string> = {
        price: 'price',
        plotPrice: 'price',
        cnic: 'cnic',
        phone: 'phone',
        mobile: 'phone',
        city: 'city',
        paymentReference: 'paymentReference',
        paperInstallmentRef: 'paymentReference',
        customerName: 'customerName',
        name: 'customerName',
        email: 'email',
      };
      for (const [k, v] of Object.entries(incomingFieldErrors)) {
        const target = fieldMap[k] || k;
        mapped[target] = v;
      }
      setFieldErrors((prev) => ({ ...prev, ...mapped }));
    } else {
      const lower = finalMsg.toLowerCase();
      if (lower.includes('price')) {
        setFieldErrors((prev) => ({ ...prev, price: finalMsg }));
      } else if (lower.includes('cnic')) {
        setFieldErrors((prev) => ({ ...prev, cnic: finalMsg }));
      } else if (lower.includes('phone') || lower.includes('mobile')) {
        setFieldErrors((prev) => ({ ...prev, phone: finalMsg }));
      } else if (lower.includes('city')) {
        setFieldErrors((prev) => ({ ...prev, city: finalMsg }));
      } else if (lower.includes('reference')) {
        setFieldErrors((prev) => ({ ...prev, paymentReference: finalMsg }));
      }
    }

    // Always display prominent general error banner at top of form
    setGeneralError(finalMsg);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between shrink-0">
          <h3 className="font-serif font-bold text-base text-slate-900 flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-600" />
            <span>
              {isSuperAdmin ? 'Quick Booking' : 'Booking Request'}: Plot {plot.plotNumber}
            </span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-4">
          {generalError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{generalError}</span>
            </div>
          )}

          {/* Plot Summary Banner */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl grid grid-cols-3 gap-2 text-center text-xs">
            <div>
              <span className="text-[10px] uppercase font-mono text-slate-400 font-bold block">Sector</span>
              <span className="font-bold text-slate-800">{plot.sectorName || plot.blockId || 'N/A'}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-mono text-slate-400 font-bold block">Plot Number</span>
              <span className="font-mono font-bold text-emerald-800">{plot.plotNumber}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-mono text-slate-400 font-bold block">Size</span>
              <span className="font-bold text-slate-800">{plot.size}</span>
            </div>
          </div>

          {/* Price Confirmation & Recheck Banner */}
          {Boolean(numReservedPrice > 0) && (
            numReservedPrice !== plot.price ? (
              <div className="p-3.5 bg-amber-50 border-2 border-amber-300 rounded-2xl text-xs space-y-2">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 space-y-1">
                    <h5 className="font-bold text-amber-950 text-xs">Plot Catalog Price Update Notice</h5>
                    <p className="text-[11px] text-amber-900/90 leading-relaxed">
                      The catalog price for Plot <strong>{plot.plotNumber}</strong> has changed since this reservation was recorded:
                    </p>
                    <div className="grid grid-cols-2 gap-2 bg-white/90 p-2.5 rounded-xl border border-amber-200/80 font-mono text-[11px] mt-1.5 shadow-2xs">
                      <div>
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Original Reserved Price</span>
                        <span className="font-bold text-slate-800">PKR {numReservedPrice.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Latest Master Price</span>
                        <span className={`font-bold ${plot.price > numReservedPrice ? 'text-rose-700' : 'text-emerald-700'}`}>
                          PKR {plot.price.toLocaleString()} ({plot.price > numReservedPrice ? `+PKR ${(plot.price - numReservedPrice).toLocaleString()}` : `-PKR ${(numReservedPrice - plot.price).toLocaleString()}`})
                        </span>
                      </div>
                    </div>
                    <label className="flex items-center gap-2 pt-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={priceDifferenceAcknowledged}
                        onChange={(e) => {
                          setPriceDifferenceAcknowledged(e.target.checked);
                          if (fieldErrors.priceDifference) {
                            setFieldErrors((prev) => ({ ...prev, priceDifference: '' }));
                          }
                        }}
                        className="w-4 h-4 text-emerald-600 rounded border-amber-400 focus:ring-emerald-500 cursor-pointer"
                      />
                      <span className="text-amber-950 font-bold text-[11px]">
                        I acknowledge and confirm the updated price of PKR {plot.price.toLocaleString()} for this booking request
                      </span>
                    </label>
                    {fieldErrors.priceDifference && (
                      <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1 pt-1">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span>{fieldErrors.priceDifference}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="px-3 py-2 bg-emerald-50/70 border border-emerald-200 rounded-xl text-emerald-900 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Reserved Price: <strong className="font-mono">PKR {numReservedPrice.toLocaleString()}</strong> (matches current master catalog price)
                </span>
              </div>
            )
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5 text-xs">
            {/* Customer Full Name */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">
                Customer Full Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="qb_customerName"
                type="text"
                required
                value={formData.customerName}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, customerName: e.target.value }));
                  if (fieldErrors.customerName) setFieldErrors((prev) => ({ ...prev, customerName: '' }));
                }}
                placeholder="e.g. Muhammad Hamza Tariq"
                className={`w-full px-3 py-2 border rounded-xl text-slate-900 transition-all ${fieldErrors.customerName
                  ? 'bg-rose-50/20 border-rose-400 ring-1 ring-rose-400/20 focus:outline-none focus:border-rose-500'
                  : 'bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10'
                  }`}
              />
              {fieldErrors.customerName && (
                <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>{fieldErrors.customerName}</span>
                </p>
              )}
            </div>

            {/* City */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">
                City <span className="text-rose-500">*</span>
              </label>
              <input
                id="qb_city"
                type="text"
                required
                value={formData.city}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, city: e.target.value }));
                  if (fieldErrors.city) setFieldErrors((prev) => ({ ...prev, city: '' }));
                }}
                placeholder="e.g. Abbottabad, Islamabad, Rawalpindi"
                className={`w-full px-3 py-2 border rounded-xl text-slate-900 transition-all ${fieldErrors.city
                  ? 'bg-rose-50/20 border-rose-400 ring-1 ring-rose-400/20 focus:outline-none focus:border-rose-500'
                  : 'bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10'
                  }`}
              />
              {fieldErrors.city && (
                <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>{fieldErrors.city}</span>
                </p>
              )}
            </div>

            {/* Phone Number */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">
                Phone Number <span className="text-rose-500">*</span>
              </label>
              <input
                id="qb_phone"
                type="tel"
                required
                value={formData.phone}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, phone: formatPhone(e.target.value) }));
                  if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: '' }));
                }}
                placeholder="0300-1234567"
                className={`w-full px-3 py-2 border rounded-xl text-slate-900 font-mono transition-all ${fieldErrors.phone
                  ? 'bg-rose-50/20 border-rose-400 ring-1 ring-rose-400/20 focus:outline-none focus:border-rose-500'
                  : 'bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10'
                  }`}
              />
              {fieldErrors.phone && (
                <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>{fieldErrors.phone}</span>
                </p>
              )}
            </div>

            {/* Customer CNIC (Optional, 13 digits) */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold flex items-center justify-between">
                <span>Customer CNIC <span className="text-slate-400 font-normal">(Optional)</span></span>
                <span className="text-[10px] text-slate-400">13 digits without dashes</span>
              </label>
              <input
                id="qb_cnic"
                type="text"
                maxLength={15}
                value={formData.cnic}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, cnic: formatCnic(e.target.value) }));
                  if (fieldErrors.cnic) setFieldErrors((prev) => ({ ...prev, cnic: '' }));
                }}
                placeholder="12345-1234567-1"
                className={`w-full px-3 py-2 border rounded-xl text-slate-900 font-mono transition-all ${fieldErrors.cnic
                  ? 'bg-rose-50/20 border-rose-400 ring-1 ring-rose-400/20 focus:outline-none focus:border-rose-500'
                  : 'bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10'
                  }`}
              />
              {fieldErrors.cnic && (
                <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>{fieldErrors.cnic}</span>
                </p>
              )}
            </div>

            {/* Candidate Matching Card (Real-time duplicate / identity suggestion) */}
            <CandidateMatchingCard
              matchData={matchData}
              loading={matchingLoading}
              matchedCustomer={matchedCandidate}
              isSuggestionDismissed={suggestionDismissed}
              onSelectCandidate={(candidate) => {
                setMatchedCandidate(candidate);
                if (candidate) {
                  // Optionally sync form values from matched member if empty
                  setFormData((prev) => ({
                    ...prev,
                    customerName: candidate.fullName || prev.customerName,
                    city: candidate.city || prev.city,
                    phone: candidate.phone ? formatPhone(candidate.phone) : prev.phone,
                    cnic: candidate.cnic ? formatCnic(candidate.cnic) : prev.cnic,
                  }));
                }
              }}
              onDismissSuggestion={() => {
                setSuggestionDismissed(true);
              }}
            />

            {/* Email Address (Optional) */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold flex items-center justify-between">
                <span>Email Address <span className="text-slate-400 font-normal">(Optional)</span></span>
              </label>
              <input
                id="qb_email"
                type="email"
                value={formData.email}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, email: e.target.value }));
                  if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
                }}
                placeholder="customer@example.com"
                className={`w-full px-3 py-2 border rounded-xl text-slate-900 transition-all ${fieldErrors.email
                  ? 'bg-rose-50/20 border-rose-400 ring-1 ring-rose-400/20 focus:outline-none focus:border-rose-500'
                  : 'bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10'
                  }`}
              />
              {fieldErrors.email && (
                <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>{fieldErrors.email}</span>
                </p>
              )}
            </div>

            {/* Payment Method */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">
                Payment Method <span className="text-rose-500">*</span>
              </label>
              <select
                id="qb_paymentMethod"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as any)}
                className="w-full px-3 py-2 border rounded-xl text-slate-900 bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10 cursor-pointer"
              >
                <option value="Cash">Cash</option>
                <option value="Bank">Bank</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>

            {/* Initial Payment Type */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">
                Initial Payment Type <span className="text-rose-500">*</span>
              </label>
              <select
                id="qb_initialPaymentType"
                value={initialPaymentType}
                onChange={(e) => setInitialPaymentType(e.target.value as any)}
                className="w-full px-3 py-2 border rounded-xl text-slate-900 bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10 cursor-pointer"
              >
                <option value="Full Payment">Full Payment</option>
                <option value="Halfyear Payment">Halfyear Payment</option>
                <option value="Down Payment">Down Payment</option>
              </select>
            </div>

            {/* Payment Reference No (Optional) */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold flex items-center justify-between">
                <span>Payment Reference No <span className="text-slate-400 font-normal">(Optional)</span></span>
              </label>
              <input
                id="qb_paymentReference"
                type="text"
                value={formData.paymentReference}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, paymentReference: e.target.value }));
                  if (fieldErrors.paymentReference) setFieldErrors((prev) => ({ ...prev, paymentReference: '' }));
                }}
                placeholder="e.g. Cash, Cheque #0045, Online transfer TXN-998"
                className="w-full px-3 py-2 border rounded-xl text-slate-900 font-mono transition-all bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10"
              />
            </div>

            {/* Payment Receipt Picture (Optional) */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold flex items-center justify-between text-xs sm:text-sm">
                <span>Payment Receipt Picture <span className="text-slate-400 font-normal">(Optional)</span></span>
                <span className="text-[10px] text-slate-400">Max 10MB</span>
              </label>

              {receiptStorageKey ? (
                <div className="flex items-center justify-between px-3 py-2 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 min-h-[44px]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {receiptPreviewUrl ? (
                      <img
                        src={receiptPreviewUrl}
                        alt="Receipt thumbnail"
                        className="w-9 h-9 rounded-lg object-cover border border-emerald-400 shadow-2xs shrink-0"
                      />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <span className="truncate font-medium text-xs font-mono block">{receiptFile?.name || 'receipt_file.jpg'}</span>
                      <span className="text-[10px] text-emerald-700 font-semibold">Uploaded & attached</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (receiptPreviewUrl) {
                        URL.revokeObjectURL(receiptPreviewUrl);
                        setReceiptPreviewUrl(null);
                      }
                      setReceiptFile(null);
                      setReceiptStorageKey(null);
                      setReceiptUploadError(null);
                    }}
                    className="p-1.5 text-slate-400 hover:text-rose-600 transition cursor-pointer rounded-lg hover:bg-rose-50"
                    title="Remove receipt"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div>
                  <label className="flex items-center justify-between px-3 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-100/70 active:bg-slate-100 cursor-pointer transition text-slate-600 bg-slate-50 min-h-[38px] group">
                    <div className="flex items-center gap-2 min-w-0">
                      {receiptUploading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 text-emerald-600 animate-spin shrink-0" />
                          <span className="font-semibold text-xs text-emerald-700 truncate">Uploading receipt…</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 shrink-0" />
                          <span className="text-xs text-slate-500 group-hover:text-slate-700 truncate">Choose receipt photo or PDF</span>
                        </>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-700 bg-white border border-slate-200 px-2 py-0.5 rounded-lg shrink-0 shadow-2xs group-hover:border-emerald-500">
                      Browse
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      disabled={receiptUploading}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          if (receiptPreviewUrl) {
                            URL.revokeObjectURL(receiptPreviewUrl);
                          }
                          if (file.type.startsWith('image/')) {
                            setReceiptPreviewUrl(URL.createObjectURL(file));
                          } else {
                            setReceiptPreviewUrl(null);
                          }
                          handleReceiptFileUpload(file);
                        }
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {receiptUploadError && (
                    <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span>{receiptUploadError}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Plot Price */}
            <div>
              <label className="block text-slate-700 mb-1 font-semibold flex items-center justify-between">
                <span>Plot Price (PKR) <span className="text-rose-500">*</span></span>
                {!isSuperAdmin && (
                  <span className="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-medium">
                    Requested Price (Subject to Approval)
                  </span>
                )}
              </label>
              <input
                id="qb_price"
                type="number"
                required
                min={1}
                step="any"
                value={formData.price}
                onWheel={(e) => e.currentTarget.blur()}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
                }}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, price: e.target.value }));
                  if (fieldErrors.price) setFieldErrors((prev) => ({ ...prev, price: '' }));
                }}
                placeholder="Enter plot price"
                className={`w-full px-3 py-2 border rounded-xl text-slate-900 font-mono font-bold transition-all ${fieldErrors.price
                  ? 'bg-rose-50/20 border-rose-400 ring-1 ring-rose-400/20 focus:outline-none focus:border-rose-500'
                  : 'bg-slate-50 border-slate-200 focus:bg-white focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10'
                  }`}
              />
              {fieldErrors.price && (
                <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>{fieldErrors.price}</span>
                </p>
              )}
            </div>

            {/* Buttons */}
            <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || confirmSubmitting}
                className={`px-5 py-2 rounded-xl text-white text-xs font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${isSuperAdmin
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
              >
                {submitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Processing...</span>
                  </>
                ) : isSuperAdmin ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirm Quick Booking</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Booking Request</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* F-21: Price Proposal Double-Confirmation Modal (Handles Lower and Higher) */}
      {showPriceConfirmModal && (() => {
        const currentPrice = toPlainNumber(formData.price);
        const isReduction = currentPrice < plot.price;
        const diff = currentPrice - plot.price;
        const pct = plot.price > 0 ? ((Math.abs(diff) / plot.price) * 100).toFixed(1) : '0';

        return (
          <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-amber-300 rounded-3xl w-full max-w-md shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center gap-2 text-amber-800 font-bold text-sm">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>{isReduction ? 'Lower Plot Price Confirmation' : 'Plot Price Adjustment Confirmation'}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isReduction
                  ? 'You are proposing a price lower than the society master price. If approved by an authorized administrator, this will atomically create the booking and update the master plot price.'
                  : 'You are proposing a price different from the society master price. If approved by an authorized administrator, this will atomically create the booking and update the master plot price.'}
              </p>
              <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-3 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Master Plot Price:</span>
                  <span className="font-mono font-semibold text-slate-900">PKR {plot.price.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-amber-900 font-semibold">
                  <span>Proposed Price:</span>
                  <span className="font-mono font-bold text-amber-900">PKR {currentPrice.toLocaleString()}</span>
                </div>
                <div className={`flex justify-between font-medium text-[11px] pt-1 border-t border-amber-200/60 ${isReduction ? 'text-rose-700' : 'text-emerald-700'}`}>
                  <span>Difference:</span>
                  <span className="font-mono font-bold">
                    {diff < 0 ? `- PKR ${Math.abs(diff).toLocaleString()}` : `+ PKR ${diff.toLocaleString()}`} ({pct}% {isReduction ? 'reduction' : 'increase'})
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">
                  {isReduction ? 'Reason for Price Reduction' : 'Reason for Price Adjustment'} <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={priceChangeReason}
                  onChange={(e) => {
                    setPriceChangeReason(e.target.value);
                    if (priceReasonError) setPriceReasonError(null);
                  }}
                  rows={2}
                  placeholder={
                    isReduction
                      ? 'Explain why this price is reduced (e.g. promotional discount, committee concession)...'
                      : 'Explain why this price is adjusted...'
                  }
                  className={`w-full px-3 py-2 border rounded-xl text-xs text-slate-900 transition-all ${priceReasonError
                    ? 'border-rose-400 bg-rose-50/20 ring-1 ring-rose-400/20'
                    : 'border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-amber-500'
                    }`}
                />
                {priceReasonError && (
                  <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span>{priceReasonError}</span>
                  </p>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={confirmSubmitting}
                  onClick={() => {
                    if (confirmSubmitting) return;
                    setShowPriceConfirmModal(false);
                    setPriceReasonError(null);
                  }}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  disabled={confirmSubmitting}
                  onClick={async () => {
                    const reason = priceChangeReason.trim();
                    if (!reason) {
                      setPriceReasonError('Please provide a justification reason for the price adjustment.');
                      return;
                    }
                    setConfirmSubmitting(true);
                    setPriceReasonError(null);
                    try {
                      const success = await handleSubmit(undefined, reason);
                      if (success) {
                        setShowPriceConfirmModal(false);
                      }
                    } catch {
                      // Handled within handleSubmit
                    } finally {
                      setConfirmSubmitting(false);
                      setShowPriceConfirmModal(false);
                    }
                  }}
                  className="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  {confirmSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Submitting Request...</span>
                    </>
                  ) : (
                    <span>Confirm & Submit Request</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export default QuickBookingModal;

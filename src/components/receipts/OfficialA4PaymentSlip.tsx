'use client';

import React from 'react';
import QRCode from 'qrcode';
import { ReceiptSubmission } from '@/lib/mock/types';
import {
  Printer,
  X,
  ShieldCheck,
  Receipt,
  Building2,
  Calendar,
  CreditCard,
  User,
  Home,
  FileText,
  Coins,
  PenLine,
  Info,
  Lock,
} from 'lucide-react';
import { formatCnic } from '@/lib/utils/cnic';
import { formatDateDDMMYYYY } from '@/lib/utils/dateFormatter';
import { SOCIETY_CONTACT } from '@/lib/constants/societyContact';
import { SocietyLetterhead } from './SocietyLetterhead';

export function stripRoleFromOfficerName(name?: string | null): string {
  if (!name) return '';
  return name
    .replace(/\s*\((?:super\s*admin(?:istrator)?|sub\s*admin(?:istrator)?)\)\s*$/i, '')
    .trim();
}

/**
 * Format CNIC to 5-7-1 (00000-0000000-0) before drawing on receipt:
 * Takes only digits from stored CNIC and places dashes after 5th and 12th digits.
 * If stored value does not contain exactly 13 digits, prints as stored without inventing digits.
 */
export function formatSlipCnic(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length !== 13) {
    return trimmed;
  }
  return formatCnic(trimmed);
}

/**
 * Stable public verify URL builder using current origin or NEXT_PUBLIC_APP_URL.
 */
export function getSlipVerifyUrl(slipNumber: string): string {
  const clean = encodeURIComponent((slipNumber || '').trim().replace(/[.,;:/\\]+$/, ''));
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');

  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = window.location.hostname;
    if ((host === 'localhost' || host === '127.0.0.1') && configuredAppUrl && !configuredAppUrl.includes('localhost') && !configuredAppUrl.includes('127.0.0.1') && !configuredAppUrl.includes('192.168.1.4')) {
      return `${configuredAppUrl}/verify/${clean}`;
    }
    return `${window.location.origin}/verify/${clean}`;
  }

  const base = (configuredAppUrl && !configuredAppUrl.includes('192.168.1.4')) ? configuredAppUrl : 'http://localhost:3000';
  return `${base}/verify/${clean}`;
}

const qrDataCache = new Map<string, string>();

/**
 * Hook to generate clean PNG QR code data URI using qrcode package.
 * Encodes getSlipVerifyUrl(slipNumber) with error correction 'M' and margin 2.
 * Renders as a single crisp image (avoids SVG duplicate-stack rendering quirks in browser img tags).
 */
export function useSlipQrCode(verifyUrl: string): string {
  const [dataUri, setDataUri] = React.useState<string>(() => qrDataCache.get(verifyUrl) || '');

  React.useEffect(() => {
    if (!verifyUrl) return;
    if (qrDataCache.has(verifyUrl)) {
      setDataUri(qrDataCache.get(verifyUrl)!);
      return;
    }
    let isCurrent = true;
    QRCode.toDataURL(verifyUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 280,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    })
      .then((pngUri) => {
        qrDataCache.set(verifyUrl, pngUri);
        if (isCurrent) {
          setDataUri(pngUri);
        }
      })
      .catch((err) => {
        console.error('Failed to generate verification QR code:', err);
      });

    return () => {
      isCurrent = false;
    };
  }, [verifyUrl]);

  return dataUri;
}

export function formatAmountInWords(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  if (rounded <= 0) return 'Zero Rupees Only';

  const units = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function toWords(n: number): string {
    if (n === 0) return '';
    if (n < 20) return units[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + units[n % 10] : '');
    if (n < 1000) return units[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + toWords(n % 100) : '');
    if (n < 1000000) return toWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 ? ' ' + toWords(n % 1000) : '');
    if (n < 1000000000) return toWords(Math.floor(n / 1000000)) + ' Million' + (n % 1000000 ? ' ' + toWords(n % 1000000) : '');
    return toWords(Math.floor(n / 1000000000)) + ' Billion' + (n % 1000000000 ? ' ' + toWords(n % 1000000000) : '');
  }

  return (toWords(rounded).trim() + ' Rupees Only').replace(/\s+/g, ' ');
}

export interface SlipRenderModel {
  slipNumber: string;
  securityHash: string;
  qrPayload: string;
  customerName: string;
  fatherOrHusbandName: string;
  cnic: string;
  membershipNo: string;
  bookingFileNo: string; // stays blank per requirements
  blockName: string;
  plotNumber: string;
  plotSize: string;
  plotCategory: string; // 'Residential' | 'Commercial'
  // Property Type Checkboxes:
  isResidentialProperty?: boolean;
  isCommercialProperty?: boolean;
  isFarmhouseProperty?: boolean;
  isChaletProperty?: boolean;
  installmentNumber?: number | null;
  paymentType?: string;
  feeType?: string;
  onAccountOf: string;
  // Category boxes:
  isInstallmentCategory: boolean;
  isFullSettlementCategory: boolean;
  isBookingCategory?: boolean;
  isMembershipShareFeeCategory?: boolean;
  isTransferFeeCategory: boolean;
  isDownPaymentCategory: boolean;
  // Additive optional properties for manual receipts and previews:
  customerPhone?: string;
  isOtherCategory?: boolean;
  otherCategoryLabel?: string;
  dueDayText?: string;
  receiptType?: 'manual' | 'normal' | string;
  isPreview?: boolean;
  // Membership plan boxes:
  isFullPaymentPlan: boolean;
  isInstallmentsPlan: boolean;
  isInstallmentPlan?: boolean;
  isHalfYearPlan?: boolean;
  // Payment Received In:
  isCash: boolean;
  isBank: boolean;
  isCheque: boolean;
  bankName: string;
  transactionRef: string;
  depositDate: string;
  verifiedDate: string;
  verifiedBy: string;
  amount: number;
  amountInWords: string;
}

export function buildSlipDataFromSubmission(
  sub: ReceiptSubmission | any,
  fallbacks?: {
    customerName?: string;
    membershipNo?: string;
    fatherOrHusbandName?: string;
    cnic?: string;
    plotNumber?: string;
    blockName?: string;
    plotSize?: string;
    plotCategory?: string;
  }
): SlipRenderModel {
  const customerName = (
    sub.customerName ||
    (sub as any).customer?.fullName ||
    fallbacks?.customerName ||
    ''
  ).trim();

  const fatherOrHusbandName = (
    sub.fatherOrHusbandName ||
    (sub as any).customer?.fatherOrHusbandName ||
    fallbacks?.fatherOrHusbandName ||
    ''
  ).trim();

  const rawCnic = (
    sub.customerCnic ||
    (sub as any).customer?.cnic ||
    (sub as any).cnic ||
    fallbacks?.cnic ||
    ''
  ).trim();
  const cnic = formatSlipCnic(rawCnic);

  const membershipNo = (
    sub.membershipNo ||
    (sub as any).customer?.membershipNo ||
    fallbacks?.membershipNo ||
    ''
  ).trim();

  const plotNumber = (
    sub.plotNumber ||
    (sub as any).plot?.plotNumber ||
    fallbacks?.plotNumber ||
    ''
  ).trim();

  const blockName = (
    sub.blockName ||
    (sub as any).plot?.blockName ||
    (sub as any).plot?.block?.name ||
    (sub as any).plot?.blockId ||
    fallbacks?.blockName ||
    ''
  ).trim();

  const plotSize = (
    sub.plotSize ||
    (sub as any).plot?.size ||
    fallbacks?.plotSize ||
    ''
  ).trim();

  const rawCategory = (
    sub.plotCategory ||
    (sub as any).plot?.category ||
    fallbacks?.plotCategory ||
    ''
  ).toLowerCase().trim();
  const plotCategory = rawCategory.includes('farm')
    ? 'Farm Houses'
    : rawCategory.includes('com')
    ? 'Commercial'
    : (rawCategory ? 'Residential' : 'Residential');

  const slipNumber =
    sub.slip?.slipNumber ||
    (sub as any).slipNumber ||
    `PV-SLIP-${new Date().getFullYear()}-${sub.id ? String(sub.id).slice(-4) : '0000'}`;

  const feeType = (
    sub.feeType ||
    (sub as any).paymentRecord?.feeType ||
    (sub as any).paymentRecordFeeType ||
    ''
  ).toLowerCase().trim();

  const instNum =
    sub.installmentNumber !== undefined && sub.installmentNumber !== null && !isNaN(Number(sub.installmentNumber))
      ? Number(sub.installmentNumber)
      : null;

  // Rules:
  // Check Installment, check Installments, and set On Account Of to Installment #N when the receipt is an installment.
  // Check Full Payment, leave Installment empty, and set On Account Of to Full Payment when the receipt is a full payment.
  // Check Full settlement only when the saved fee type is plot_one_time, or the payment type is one_time and there is no installment number.
  // Check Down Payment for plot_downpayment.
  // Leave Booking and Transfer Fee empty.
  // A balloon payment stays the installment or full payment it already is.

  // 1. Property Details Checkboxes
  const isEliteBlock =
    blockName.toLowerCase() === 'elite' ||
    blockName.toLowerCase().includes('elite') ||
    (sub as any).plot?.blockId?.toLowerCase() === 'elite';

  const isExplicitChaletSlug = Boolean(
    (sub as any).plot?.slug && (sub as any).plot.slug.includes('chalet')
  );
  const plotNum = parseInt(String(plotNumber || ''), 10);
  const isEliteChaletRange = !isNaN(plotNum) && plotNum >= 171 && plotNum <= 233;
  const isManualChalet =
    sub.plotType === 'Chalet' ||
    sub.plotCategory === 'Chalet' ||
    (sub as any).previewData?.plotType === 'Chalet';

  const isCommercialProperty =
    rawCategory.includes('com') ||
    sub.plotType === 'Commercial';

  const isFarmhouseProperty =
    rawCategory.includes('farm') ||
    sub.plotType === 'Farmhouse' ||
    sub.plotType === 'Farm Houses';

  const isChaletProperty =
    !isCommercialProperty &&
    !isFarmhouseProperty &&
    ((isEliteBlock && (isExplicitChaletSlug || isEliteChaletRange)) || isManualChalet);

  const isResidentialProperty =
    !isCommercialProperty &&
    !isFarmhouseProperty &&
    !isChaletProperty;

  // 2. Payment Category Checkboxes (Exactly 6 in order)
  const explicitPaymentCategory = (
    sub.paymentCategory ||
    (sub as any).previewData?.paymentCategory ||
    ''
  ).trim();

  const isExplicitOneTime = sub.paymentType === 'one_time' || feeType === 'plot_one_time';
  const isDownPayment =
    feeType === 'plot_downpayment' ||
    explicitPaymentCategory === 'Down Payment' ||
    (sub as any).previewData?.feeType === 'plot_downpayment' ||
    (sub as any).previewData?.onAccountOf === 'Down Payment' ||
    (sub as any).onAccountOf === 'Down Payment' ||
    (sub as any).paymentRecord?.feeType === 'plot_downpayment' ||
    (Array.isArray((sub as any).allocations) && (sub as any).allocations.some((a: any) =>
      (a.feeType || a.paymentRecord?.feeType || '').toLowerCase() === 'plot_downpayment'
    ));

  const isDownPaymentCategory = isDownPayment;
  const isFullSettlementCategory =
    !isDownPayment &&
    (feeType === 'plot_one_time' ||
     explicitPaymentCategory.toLowerCase().includes('settlement') ||
     (sub.paymentType === 'one_time' && instNum === null));

  const isInstallmentCategory =
    !isDownPaymentCategory &&
    !isFullSettlementCategory &&
    (feeType === 'plot_installment' ||
     feeType === 'plot_biannual' ||
     explicitPaymentCategory === 'Installment' ||
     (instNum !== null && instNum > 0) ||
     sub.paymentType === 'installment' ||
     (sub as any).paymentKind === 'balloon');

  const isMembershipShareFeeCategory =
    feeType === 'admission_fee' ||
    feeType === 'share_subscription_fee' ||
    explicitPaymentCategory === 'Membership & Share Fee';

  const isTransferFeeCategory = explicitPaymentCategory === 'Transfer Fee';
  const isOtherCategory = explicitPaymentCategory === 'Other';
  const otherCategoryLabel = sub.otherCategoryLabel || (sub as any).previewData?.otherCategoryLabel || undefined;

  // 3. Membership Plan Checkboxes (Exactly 3)
  const explicitPlan = (
    sub.membershipPlan ||
    (sub as any).previewData?.membershipPlan ||
    (sub as any).booking?.paymentType ||
    (sub as any).paymentType ||
    ''
  ).toLowerCase().trim();

  const isFullPaymentPlan =
    isFullSettlementCategory ||
    explicitPlan === 'one_time' ||
    explicitPlan === 'full payment';

  const isHalfYearPlan =
    !isFullPaymentPlan &&
    (feeType === 'plot_biannual' ||
     explicitPlan === 'half year payment' ||
     explicitPlan === 'halfyear payment' ||
     (sub as any).initialPaymentType === 'Halfyear Payment');

  const isInstallmentPlan =
    !isFullPaymentPlan &&
    !isHalfYearPlan &&
    (isDownPaymentCategory ||
     isInstallmentCategory ||
     explicitPlan === 'installment' ||
     explicitPlan === 'installments');

  const isInstallmentsPlan = isInstallmentPlan;
  const isBookingCategory = false;

  // Respect explicit or manually edited onAccountOf first.
  // When not set, follow only the three confirmed automatic defaults:
  // 1. Installment -> "Installment"
  // 2. Existing Booking context -> "Booking"
  // 3. Other -> entered Other description
  // No automatic Down Payment, Full Payment, or unapproved defaults.
  let onAccountOf = (sub as any).onAccountOf || (sub as any).previewData?.onAccountOf || '';
  if (!onAccountOf) {
    if (isInstallmentCategory || isInstallmentPlan || feeType === 'plot_installment' || (instNum !== null && instNum > 0)) {
      onAccountOf = 'Installment';
    } else if ((isOtherCategory || explicitPaymentCategory === 'Other') && (otherCategoryLabel || (sub as any).otherCategoryLabel)) {
      onAccountOf = String(otherCategoryLabel || (sub as any).otherCategoryLabel || '').trim();
    } else if ((sub as any).bookingId || (sub as any).booking || (sub as any).bookingOrFileNumber || (sub as any).isBookingContext || explicitPaymentCategory === 'Booking') {
      onAccountOf = 'Booking';
    } else {
      onAccountOf = (sub as any).notes || '';
    }
  }

  const amount = Number(sub.amount) || 0;

  return {
    slipNumber,
    securityHash: (
      sub.securityHashDisplay ||
      (sub.hashKeyVersion && sub.integrityHash ? sub.integrityHash.substring(0, 16) : '') ||
      sub.securityHash ||
      sub.slip?.securityHash ||
      (sub as any).securityHash ||
      ''
    ),
    qrPayload: (
      sub.slip?.qrTarget ||
      (sub as any).qrTarget ||
      (sub.slip?.qrPayload && sub.slip.qrPayload.startsWith('http') ? sub.slip.qrPayload : undefined) ||
      getSlipVerifyUrl(slipNumber)
    ).replace('http://192.168.1.4:3000', 'http://localhost:3000').replace('192.168.1.4', 'localhost'),
    customerName,
    fatherOrHusbandName,
    cnic,
    membershipNo,
    bookingFileNo: membershipNo,
    blockName,
    plotNumber,
    plotSize,
    plotCategory,
    isResidentialProperty,
    isCommercialProperty,
    isFarmhouseProperty,
    isChaletProperty,
    installmentNumber: instNum,
    paymentType: sub.paymentType,
    feeType,
    onAccountOf,
    isInstallmentCategory,
    isFullSettlementCategory,
    isBookingCategory,
    isMembershipShareFeeCategory,
    isTransferFeeCategory,
    isDownPaymentCategory,
    isOtherCategory,
    otherCategoryLabel,
    isFullPaymentPlan,
    isInstallmentPlan,
    isInstallmentsPlan,
    isHalfYearPlan,
    isCash: false,
    isBank: true, // "These receipts are bank deposits, so Bank is checked and Cash and Cheque are empty."
    isCheque: false,
    bankName: (sub.depositoryBank || sub.bankName || (sub as any).depository_bank || '').trim(),
    transactionRef: (sub.transactionRef || (sub as any).transaction_ref || '').trim(),
    depositDate: formatDateDDMMYYYY(sub.paymentDate),
    verifiedDate: formatDateDDMMYYYY(sub.verifiedAt || sub.paymentDate || new Date()),
    verifiedBy: stripRoleFromOfficerName(sub.verifiedByAdminName || (sub as any).verifiedBy || (sub as any).issuedByNameSnapshot || 'Society Secretariat / Treasurer'),
    amount,
    amountInWords: formatAmountInWords(amount),
  };
}

/**
 * Form Underline Field Component.
 * "Each value sits inside its own rule and does not touch the label."
 * The underline rule applies only to the value, not the label.
 */
const FormUnderlineField: React.FC<{
  label: string;
  value: React.ReactNode;
  labelWidth?: string;
  className?: string;
  rightSuffix?: React.ReactNode;
  allowWrap?: boolean;
}> = ({ label, value, labelWidth = 'auto', className = '', rightSuffix, allowWrap = false }) => {
  const strVal = typeof value === 'string' ? value : '';
  const isLong = strVal.length > 70;
  return (
    <div className={`flex ${allowWrap ? 'items-start' : 'items-baseline'} min-h-[22px] text-[11px] leading-tight ${className}`}>
      <span
        className={`shrink-0 text-slate-800 font-medium ${allowWrap ? 'pt-0.5' : ''}`}
        style={labelWidth !== 'auto' ? { width: labelWidth } : undefined}
      >
        {label}
      </span>
      <span className={`shrink-0 text-slate-500 font-normal px-1 ${allowWrap ? 'pt-0.5' : ''}`}>:</span>
      <div className="grow min-w-0 border-b border-slate-500 flex items-baseline px-1 pb-0.5 min-h-[17px]">
        {allowWrap ? (
          <span
            className={`font-bold text-slate-900 break-words leading-tight block w-full ${
              isLong ? 'text-[9.5px] leading-[12px]' : 'text-[10.5px] leading-[13.5px]'
            }`}
          >
            {value || ''}
          </span>
        ) : (
          <span className="font-bold text-slate-900 truncate">
            {value || ''}
          </span>
        )}
      </div>
      {rightSuffix && (
        <span className="shrink-0 text-slate-600 text-[10px] pl-1.5 self-center">
          {rightSuffix}
        </span>
      )}
    </div>
  );
};

/**
 * Official Form Checkbox Component matching client sheet aesthetics.
 */
const SlipCheckbox: React.FC<{
  label: string;
  checked?: boolean;
}> = ({ label, checked = false }) => (
  <div className="flex items-center gap-1.5 text-[11px] select-none">
    <div
      className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center font-bold text-[10px] leading-none shrink-0 ${
        checked
          ? 'bg-[#1f4a30] text-white border border-[#1f4a30]'
          : 'bg-white border border-slate-500'
      }`}
      style={{
        backgroundColor: checked ? '#1f4a30' : '#ffffff',
        borderColor: checked ? '#1f4a30' : '#64748b',
        color: checked ? '#ffffff' : 'transparent',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {checked ? '✔' : ''}
    </div>
    <span className={`text-[11px] leading-none ${checked ? 'font-bold text-slate-900' : 'text-slate-800 font-medium'}`}>
      {label}
    </span>
  </div>
);

/**
 * Official Section Header Banner with icon and muted green tint.
 */
const SectionHeader: React.FC<{
  title: string;
  icon: React.ReactNode;
}> = ({ title, icon }) => (
  <div
    className="rounded-md px-2 py-0.5 flex items-center gap-2 mb-1.5 border border-[#c6d7c4]"
    style={{
      backgroundColor: '#e6eee5',
      borderColor: '#c6d7c4',
      WebkitPrintColorAdjust: 'exact',
      printColorAdjust: 'exact',
    }}
  >
    <div
      className="w-4 h-4 rounded-xs flex items-center justify-center text-white shrink-0 p-0.5"
      style={{
        backgroundColor: '#1c3829',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {icon}
    </div>
    <span
      className="font-bold text-[10.5px] tracking-[0.16em] uppercase"
      style={{
        color: '#1c3829',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {title}
    </span>
  </div>
);

/**
 * Sanitizes and builds a clean verification URL or preview placeholder for the QR caption.
 * Prevents corrupted fragments (such as accidental SUPABASE_ concatenation) and guarantees
 * valid <origin>/verify/<token> format.
 */
export function buildCleanVerifyCaption(target?: string | null, token?: string | null, slipNo?: string | null): string {
  const origin = (typeof window !== 'undefined' && window.location?.origin) ? window.location.origin : 'https://primeview.pk';
  if (token && token.trim()) {
    return `${origin}/verify/${encodeURIComponent(token.trim())}`;
  }
  if (target && target.trim()) {
    let clean = target.trim();
    if (clean.includes('SUPABASE_')) {
      clean = clean.split('SUPABASE_')[0].replace(/\/$/, '');
    }
    if (!clean.includes('/verify/')) {
      const slug = token || slipNo || '';
      return `${origin}/verify/${encodeURIComponent(slug)}`;
    }
    return clean;
  }
  if (slipNo && slipNo.trim()) {
    return `${origin}/verify/${encodeURIComponent(slipNo.trim())}`;
  }
  return '[Assigned on issue]';
}

export interface OfficialReceiptCopyProps {
  slip: SlipRenderModel;
  copyBadgeText?: 'ADMIN COPY (OFFICIAL VERIFIED RECEIPT)' | 'MEMBER COPY (OFFICIAL VERIFIED RECEIPT)' | string;
  copyBadgeTitle?: string;
  isReadOnly?: boolean;
  dueDayText?: string;
  isOtherCategory?: boolean;
  otherCategoryLabel?: string;
  receiptType?: string;
  isPreview?: boolean;
  fillPage?: boolean;
}

/**
 * Single Official Receipt Sheet (Fits exactly on one A4 page).
 * Formulated with exact insetting, borders, logos, and print styles.
 */
export const OfficialReceiptCopy: React.FC<OfficialReceiptCopyProps> = ({
  slip,
  copyBadgeText,
  copyBadgeTitle,
  isReadOnly,
  dueDayText,
  isOtherCategory,
  otherCategoryLabel,
  receiptType,
  isPreview,
  fillPage = false,
}) => {
  const isPreviewMode = Boolean(slip.isPreview ?? isPreview);
  const qrDataUri = useSlipQrCode(isPreviewMode ? '' : slip.qrPayload);
  const isCommercial = slip.plotCategory === 'Commercial';
  const isFarmHouse = slip.plotCategory === 'Farm Houses' || Boolean(slip.plotCategory?.toLowerCase().includes('farm'));
  const plotTypeDisplay = isFarmHouse ? 'Farm Houses' : isCommercial ? 'Commercial' : (slip.plotCategory || 'Residential');

  const rawTarget = (slip.qrPayload || getSlipVerifyUrl(slip.slipNumber) || '').trim();
  const verifyAddress = rawTarget
    .replace('http://192.168.1.4:3000', 'http://localhost:3000')
    .replace('https://192.168.1.4:3000', 'http://localhost:3000')
    .replace('192.168.1.4:3000', 'localhost:3000')
    .replace('192.168.1.4', 'localhost');

  const verifyCaption = React.useMemo(() => {
    if (isPreviewMode) return '[Assigned on issue]';
    return buildCleanVerifyCaption(verifyAddress, (slip as any).verificationToken, slip.slipNumber);
  }, [isPreviewMode, verifyAddress, slip]);

  const badgeString = copyBadgeText || copyBadgeTitle || 'MEMBER COPY';
  const badgeMain = badgeString.includes('ADMIN') ? 'ADMIN COPY' : 'MEMBER COPY';
  const badgeSub = '(OFFICIAL VERIFIED RECEIPT)';

  return (
    <div className={`official-slip-page relative bg-white mx-auto select-text ${fillPage ? 'fill-page' : ''}`}>
      <div
        className="official-slip-container relative w-full h-full flex flex-col justify-between"
        style={{
          border: '2px solid #1C3829',
          borderRadius: '8px',
          boxSizing: 'border-box',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* HEADER SECTION (SocietyLetterhead component)                      */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <SocietyLetterhead
          badgeMain={badgeMain}
          badgeSub={badgeSub}
          title="PAYMENT RECEIPT"
        />

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 1. RECEIPT DETAILS                                                */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="shrink-0 mb-1.5">
          <SectionHeader
            title="RECEIPT DETAILS"
            icon={<Receipt className="w-2.5 h-2.5" />}
          />
          <div className="grid grid-cols-[1.25fr_1fr] gap-3 px-1">
            <div className="flex items-center gap-2">
              <Receipt className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-700 shrink-0">Receipt No.</span>
              <div className="grow min-w-0 border border-slate-400 rounded-md bg-white px-2 py-0.5 font-mono font-bold text-[10.5px] sm:text-[11.5px] text-slate-900 tracking-normal whitespace-nowrap overflow-visible shadow-2xs">
                {slip.slipNumber}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-700 shrink-0">Receipt Date</span>
              <div className="grow border border-slate-400 rounded-md bg-white px-2.5 py-0.5 font-mono font-bold text-[11.5px] text-slate-900 tracking-wider shadow-2xs">
                {formatDateDDMMYYYY(slip.verifiedDate)}
              </div>
            </div>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 2. PAYMENT RECEIVED IN                                            */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="shrink-0 mb-1.5">
          <SectionHeader
            title="PAYMENT RECEIVED IN"
            icon={<CreditCard className="w-2.5 h-2.5" />}
          />
          <div className="grid grid-cols-12 gap-3 px-1 items-center">
            {/* Left checkboxes: Bank checked, Cash and Cheque empty */}
            <div className="col-span-5 flex items-center justify-between pr-3 border-r border-slate-200">
              <SlipCheckbox label="Cash" checked={slip.isCash} />
              <SlipCheckbox label="Bank" checked={slip.isBank} />
              <SlipCheckbox label="Cheque" checked={slip.isCheque} />
            </div>

            {/* Right stacked lines: Bank Name, Transaction Ref, Deposit Date */}
            <div className="col-span-7 flex items-start gap-2 pl-1">
              <Building2 className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
              <div className="grow space-y-1">
                <FormUnderlineField
                  label="Bank Name"
                  value={slip.bankName}
                  labelWidth="160px"
                />
                <FormUnderlineField
                  label="Transaction / Reference No."
                  value={slip.transactionRef}
                  labelWidth="160px"
                />
                <FormUnderlineField
                  label="Deposit Date"
                  value={formatDateDDMMYYYY(slip.depositDate)}
                  labelWidth="160px"
                />
              </div>
            </div>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 3. MEMBER DETAILS                                                 */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="shrink-0 mb-1.5">
          <SectionHeader
            title="MEMBER DETAILS"
            icon={<User className="w-2.5 h-2.5" />}
          />
          <div className="grid grid-cols-2 gap-4 px-1">
            <div className="space-y-1">
              <FormUnderlineField
                label="Name"
                value={slip.customerName}
                labelWidth="60px"
              />
              <FormUnderlineField
                label="CNIC No."
                value={formatSlipCnic(slip.cnic)}
                labelWidth="60px"
              />
            </div>
            <div className="space-y-1">
              <FormUnderlineField
                label="Father’s / Husband’s Name"
                value={slip.fatherOrHusbandName}
                labelWidth="165px"
              />
              <FormUnderlineField
                label="Membership No."
                value={slip.membershipNo}
                labelWidth="165px"
              />
            </div>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 4. PROPERTY DETAILS                                               */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="shrink-0 mb-1.5">
          <SectionHeader
            title="PROPERTY DETAILS"
            icon={<Home className="w-2.5 h-2.5" />}
          />
          <div className="grid grid-cols-12 gap-3 px-1">
            {/* Left side — exactly three fields: Block Number, Plot Number, Plot Size */}
            <div className="col-span-6 pr-2 space-y-1">
              <FormUnderlineField
                label="Block Number"
                value={slip.blockName}
                labelWidth="90px"
              />
              <FormUnderlineField
                label="Plot Number"
                value={slip.plotNumber}
                labelWidth="90px"
              />
              <FormUnderlineField
                label="Plot Size"
                value={slip.plotSize}
                labelWidth="90px"
              />
            </div>

            {/* Right side — exactly four checkboxes: Residential, Commercial, Farmhouse, Chalet with vertical dotted separator */}
            <div className="col-span-6 border-l border-dashed border-slate-300 pl-3 flex flex-col justify-center">
              <div className="grid grid-cols-2 gap-y-2 gap-x-2">
                <SlipCheckbox label="Residential" checked={Boolean(slip.isResidentialProperty)} />
                <SlipCheckbox label="Commercial" checked={Boolean(slip.isCommercialProperty)} />
                <SlipCheckbox label="Farmhouse" checked={Boolean(slip.isFarmhouseProperty)} />
                <SlipCheckbox label="Chalet" checked={Boolean(slip.isChaletProperty)} />
              </div>
            </div>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 5. PAYMENT DETAILS                                                */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="shrink-0 mb-1.5">
          <SectionHeader
            title="PAYMENT DETAILS"
            icon={<FileText className="w-2.5 h-2.5" />}
          />
          <div className="grid grid-cols-12 gap-3 px-1">
            {/* Left: Exactly six payment categories in order: Down Payment, Full Settlement, Installment, Membership & Share Fee, Transfer Fee, Other */}
            <div className="col-span-6 pr-2">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-800 mb-1.5">
                PAYMENT CATEGORY
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 gap-x-2">
                <SlipCheckbox label="Down Payment" checked={Boolean(slip.isDownPaymentCategory)} />
                <SlipCheckbox label="Full Settlement" checked={Boolean(slip.isFullSettlementCategory)} />
                <SlipCheckbox label="Installment" checked={Boolean(slip.isInstallmentCategory)} />
                <SlipCheckbox label="Membership & Share Fee" checked={Boolean(slip.isMembershipShareFeeCategory)} />
                <SlipCheckbox label="Transfer Fee" checked={Boolean(slip.isTransferFeeCategory)} />
                <SlipCheckbox
                  label={(slip.otherCategoryLabel || otherCategoryLabel) ? `Other: ${slip.otherCategoryLabel || otherCategoryLabel}` : 'Other'}
                  checked={Boolean(slip.isOtherCategory ?? isOtherCategory)}
                />
              </div>
            </div>

            {/* Right: Membership Plan Boxes (Full Payment, Installment, Half Year Payment) & On Account Of */}
            <div className="col-span-6 border-l border-dashed border-slate-300 pl-3 flex flex-col justify-between min-w-0">
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-800 mb-1.5">
                  MEMBERSHIP PLAN
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 mb-2">
                  <SlipCheckbox label="Full Payment" checked={Boolean(slip.isFullPaymentPlan)} />
                  <SlipCheckbox label="Installment" checked={Boolean(slip.isInstallmentPlan ?? slip.isInstallmentsPlan)} />
                  <SlipCheckbox label="Half Year Payment" checked={Boolean(slip.isHalfYearPlan)} />
                </div>
              </div>

              <div className="mt-1">
                <FormUnderlineField
                  label="On Account Of"
                  value={slip.onAccountOf}
                  labelWidth="90px"
                  allowWrap={true}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 6. AMOUNT RECEIVED & IN WORDS                                     */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div
          className="shrink-0 mb-1.5 rounded-lg bg-[#ebf1eb] border border-[#cbd8cb] p-2 flex items-center justify-between gap-3 shadow-2xs"
          style={{
            backgroundColor: '#ebf1eb',
            borderColor: '#cbd8cb',
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          {/* Amount Box: PKR 520,833/- */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              className="w-7 h-7 rounded-full bg-[#1c3829] text-white flex items-center justify-center shrink-0"
              style={{
                backgroundColor: '#1c3829',
                color: '#ffffff',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <Coins className="w-3.5 h-3.5" />
            </div>
            <div className="flex flex-col">
              <span className="text-[9.5px] font-bold text-slate-700 leading-tight">Amount</span>
              <span className="text-[9.5px] font-bold text-slate-700 leading-tight">Received</span>
            </div>
            <div
              className="border border-slate-400 rounded-md bg-white px-3 py-1 font-mono font-black text-sm sm:text-base text-slate-900 shadow-2xs tracking-tight"
              style={{
                backgroundColor: '#ffffff',
                borderColor: '#94a3b8',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              PKR {Number(slip.amount).toLocaleString('en-US')}/-
            </div>
          </div>

          {/* In Words */}
          <div className="grow border-l border-slate-300 pl-3 flex flex-col justify-center">
            <span className="text-[9.5px] font-bold text-slate-600 uppercase tracking-wider mb-0.5">
              In Words
            </span>
            <div className="border-b border-slate-400 pb-0.5 text-[11px] font-bold text-slate-900 leading-tight">
              {slip.amountInWords}
            </div>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 7. LOWER SECTION: Instructions / Security Hash / Verification QR  */}
        {/* Stamp & Signature section removed; remaining sections reflowed to */}
        {/* close gap and pull form up neatly without leaving blank boxes.    */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="shrink-0 mb-1 grid grid-cols-12 gap-3 px-1">
          {/* Col 1: Special Instructions (Exact 1, 2) */}
          <div className="col-span-6 flex flex-col">
            <div className="flex items-center gap-1.5 mb-1 text-slate-800 font-bold text-[10px]">
              <Info className="w-3 h-3 text-slate-600" />
              <span>SPECIAL INSTRUCTIONS</span>
            </div>
            <div className="border border-slate-400 rounded-md bg-white p-2 h-[120px] flex flex-col justify-center text-[9px] text-slate-700 leading-relaxed shadow-2xs">
              <ol className="list-decimal pl-3 space-y-1.5 font-medium">
                <li>Please make sure to pay the installment before the 5th of each month.</li>
                <li>Keep the receipt and original with your plot file, which shall be demanded at the time of dues clearance certificate.</li>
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
                Digital Signature
              </span>
              {isPreviewMode ? (
                <div className="border border-amber-300 rounded bg-amber-50 px-2 py-1.5 font-mono font-bold text-[9px] text-amber-800 select-none tracking-wider text-center break-all shadow-2xs w-full">
                  PREVIEW ONLY
                </div>
              ) : (
                <div className="border border-slate-300 rounded bg-slate-50 px-2 py-1.5 font-mono font-bold text-[10px] text-slate-900 select-all tracking-wider text-center break-all shadow-2xs w-full">
                  {slip.securityHash || '—'}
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
            <div className="border border-slate-400 rounded-md bg-white p-1 h-[120px] flex flex-col items-center justify-center text-center shadow-2xs overflow-hidden">
              {isPreviewMode ? (
                <div className="flex flex-col items-center justify-center w-full px-1">
                  <div className="w-[66px] h-[66px] bg-amber-50/80 border border-amber-300 rounded-md flex flex-col items-center justify-center text-amber-900 text-[8px] font-bold select-none p-1 text-center">
                    <span>PREVIEW ONLY</span>
                    <span className="text-[6.5px] font-medium text-amber-700 mt-0.5">NO QR CODE</span>
                  </div>
                  <span className="text-[8.5px] font-bold text-slate-700 leading-tight mt-0.5">
                    Scan to Verify
                  </span>
                  <span
                    className="text-[6.5px] font-mono text-slate-600 leading-[1.1] max-w-full break-all select-all mt-0.5"
                    title={verifyCaption}
                  >
                    {verifyCaption}
                  </span>
                </div>
              ) : qrDataUri ? (
                <div className="flex flex-col items-center justify-center w-full px-1">
                  <img
                    src={qrDataUri}
                    alt="Receipt Verification QR"
                    className="w-[66px] h-[66px] object-contain block"
                  />
                  <span className="text-[8.5px] font-bold text-slate-700 leading-tight mt-0.5">
                    Scan to Verify
                  </span>
                  <span
                    className="text-[6.5px] font-mono text-slate-600 leading-[1.1] max-w-full break-all select-all mt-0.5"
                    title={verifyCaption}
                  >
                    {verifyCaption}
                  </span>
                </div>
              ) : (
                <div className="w-[66px] h-[66px] bg-slate-100 rounded-md flex items-center justify-center text-slate-400 text-[9px]">
                  Generating QR…
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* 8. FOOTER SECTION                                                 */}
        {/* Footer on screen and paper: green band and lines:                 */}
        {/* Prime View Cooperative Housing Society Limited                    */}
        {/* Hazara Division, Abbottabad                                       */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="relative shrink-0 mt-1 overflow-hidden rounded-b-md">
          {/* Footer content: Green band with text */}
          <div className="relative z-10 pt-1 pb-1">
            {/* Elegant multi-tone green vector wave band */}
            <div className="w-full h-2 mb-1.5">
              <svg
                viewBox="0 0 800 16"
                preserveAspectRatio="none"
                className="w-full h-full block"
                style={{
                  WebkitPrintColorAdjust: 'exact',
                  printColorAdjust: 'exact',
                }}
              >
                <path
                  d="M0,12 Q200,4 400,10 T800,4 L800,16 L0,16 Z"
                  fill="#c8d6c7"
                />
                <path
                  d="M0,14 Q250,6 500,12 T800,8 L800,16 L0,16 Z"
                  fill="#1C3829"
                />
              </svg>
            </div>

            <div className="text-right pr-3">
              <div
                className="font-serif font-bold text-[10px] tracking-wide"
                style={{
                  color: '#1c3829',
                  WebkitPrintColorAdjust: 'exact',
                  printColorAdjust: 'exact',
                }}
              >
                Prime View Cooperative Housing Society Limited
              </div>
              <div
                className="text-[7.5px] font-medium flex items-center justify-end gap-1.5 mt-0.5 text-right flex-wrap"
                style={{
                  color: '#2d5a3f',
                  WebkitPrintColorAdjust: 'exact',
                  printColorAdjust: 'exact',
                }}
              >
                <span><strong>Head Office:</strong> {SOCIETY_CONTACT.headOffice} • <strong>Site Office:</strong> {SOCIETY_CONTACT.siteOffice} • <strong>Contact:</strong> {SOCIETY_CONTACT.phones}</span>
              </div>
            </div>
          </div>
        </div>

      </div>

      <style jsx global>{`
        .official-slip-page {
          width: 210mm;
          min-height: 297mm;
          height: 297mm;
          box-sizing: border-box;
          padding: 8mm 10mm;
          margin: 0 auto;
          background: #ffffff;
        }

        .official-slip-container {
          width: 100%;
          height: 100%;
          border: 2px solid #1C3829 !important;
          border-radius: 8px !important;
          padding: 6mm 8mm;
          box-sizing: border-box;
          background: #ffffff;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }

        @media screen and (max-width: 820px) {
          .official-slip-page {
            width: 100%;
            height: auto;
            min-height: auto;
            padding: 12px;
          }
          .official-slip-container {
            padding: 12px;
          }
        }

        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          /* Hide the portal sidebar, header, navigation, and buttons on paper */
          .no-print, header, aside, nav, button, footer, #global-whatsapp-fab, [data-portal-sidebar], [data-portal-header], .member-sidebar, .admin-sidebar {
            display: none !important;
            visibility: hidden !important;
          }
          .page-break {
            page-break-after: always !important;
            break-after: page !important;
          }
          .official-slip-page-wrapper {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            overflow: hidden !important;
          }
          .official-slip-page {
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            margin: 0 !important;
            padding: 8mm 10mm !important;
            box-shadow: none !important;
            border: none !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            overflow: hidden !important;
            display: flex !important;
            align-items: stretch !important;
            justify-content: stretch !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .official-slip-page.fill-page {
            width: 210mm !important;
            min-height: 296mm !important;
            height: 296mm !important;
            max-height: 296mm !important;
            margin: 0 auto !important;
            padding: 7mm 9mm !important;
            box-sizing: border-box !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            overflow: hidden !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
          }
          .official-slip-page.fill-page .official-slip-container {
            height: 100% !important;
            padding: 6mm 8mm !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
          }
          .official-slip-container {
            width: 100% !important;
            height: 100% !important;
            padding: 6mm 8mm !important;
            border: 2px solid #1C3829 !important;
            border-radius: 8px !important;
            box-sizing: border-box !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
    </div>
  );
};

export interface OfficialA4PaymentSlipProps {
  slip: SlipRenderModel;
  submission?: ReceiptSubmission;
  viewMode?: 'admin' | 'customer' | 'full';
  onClose?: () => void;
  isReadOnly?: boolean;
  dueDayText?: string;
  isOtherCategory?: boolean;
  otherCategoryLabel?: string;
  receiptType?: string;
  isPreview?: boolean;
  fillPage?: boolean;
}

/**
 * Official A4 Payment Slip Component
 * Displays the rebuilt client form on screen and in print.
 * - Admin view: Page 1 (ADMIN COPY) then Page 2 (MEMBER COPY).
 * - Member view: Page 1 (MEMBER COPY only).
 */
export const OfficialA4PaymentSlip: React.FC<OfficialA4PaymentSlipProps> = ({
  slip,
  submission,
  viewMode = 'full',
  onClose,
  isReadOnly = false,
  dueDayText,
  isOtherCategory,
  otherCategoryLabel,
  receiptType,
  isPreview,
  fillPage = false,
}) => {
  const handlePrint = () => {
    window.print();
  };

  const isCustomerView = viewMode === 'customer';

  // Read-only inline mode
  if (isReadOnly) {
    return (
      <div className="w-full flex flex-col items-center">
        <OfficialReceiptCopy
          slip={slip}
          copyBadgeText="MEMBER COPY (OFFICIAL VERIFIED RECEIPT)"
          isReadOnly={true}
          dueDayText={dueDayText}
          isOtherCategory={isOtherCategory}
          otherCategoryLabel={otherCategoryLabel}
          receiptType={receiptType}
          isPreview={isPreview}
          fillPage={fillPage}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto print:p-0 print:bg-white print:static print:inset-auto">
      {/* Container simulating A4 preview on screen */}
      <div
        id="pv-official-slip-printable"
        className="relative max-w-4xl w-full bg-slate-100 text-[#151914] shadow-2xl rounded-2xl print:rounded-none print:shadow-none print:border-none print:bg-white border border-black/20 overflow-hidden flex flex-col my-auto print:m-0"
      >
        {/* Top Control Bar (Hidden on Print) */}
        <div className="no-print bg-[#151914] text-white px-5 sm:px-6 py-4 flex items-center justify-between border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#2D4F37] flex items-center justify-center text-white shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-sm tracking-tight">
                  {isCustomerView
                    ? `Official Member Payment Slip • ${slip.slipNumber}`
                    : `Official A4 Verified Payment Slip • ${slip.slipNumber}`}
                </h3>
                {submission?.replacesReceiptId ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200">
                    Reuploaded &amp; Verified
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200">
                    Verified
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#A6ADA0]">
                {isCustomerView
                  ? 'Official Member Copy (1 Page)'
                  : 'Page 1: ADMIN COPY • Page 2: MEMBER COPY'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 rounded-xl bg-[#2D4F37] hover:bg-[#233f2c] text-white font-bold text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{isCustomerView ? 'Print Member Slip' : 'Print A4 Slip'}</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* Printable Sheets Area                                            */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div className="p-4 sm:p-8 space-y-8 bg-slate-200 print:bg-white print:p-0 print:space-y-0 text-slate-900">
          {/* Member Portal Print: Shows Member Copy only (1 Page) */}
          {isCustomerView ? (
            <div className={`official-slip-page-wrapper ${fillPage ? 'fill-page' : ''}`}>
              <OfficialReceiptCopy
                slip={slip}
                copyBadgeText="MEMBER COPY (OFFICIAL VERIFIED RECEIPT)"
                dueDayText={dueDayText}
                isOtherCategory={isOtherCategory}
                otherCategoryLabel={otherCategoryLabel}
                receiptType={receiptType}
                isPreview={isPreview}
                fillPage={fillPage}
              />
            </div>
          ) : (
            /* Admin Print: Shows Page 1 (Admin copy) then Page 2 (Member copy) */
            <>
              {/* PAGE 1: ADMIN COPY */}
              <div className={`official-slip-page-wrapper page-break ${fillPage ? 'fill-page' : ''}`}>
                <OfficialReceiptCopy
                  slip={slip}
                  copyBadgeText="ADMIN COPY (OFFICIAL VERIFIED RECEIPT)"
                  dueDayText={dueDayText}
                  isOtherCategory={isOtherCategory}
                  otherCategoryLabel={otherCategoryLabel}
                  receiptType={receiptType}
                  isPreview={isPreview}
                  fillPage={fillPage}
                />
              </div>

              {/* PAGE 2: MEMBER COPY */}
              <div className={`official-slip-page-wrapper ${fillPage ? 'fill-page' : ''}`}>
                <OfficialReceiptCopy
                  slip={slip}
                  copyBadgeText="MEMBER COPY (OFFICIAL VERIFIED RECEIPT)"
                  dueDayText={dueDayText}
                  isOtherCategory={isOtherCategory}
                  otherCategoryLabel={otherCategoryLabel}
                  receiptType={receiptType}
                  isPreview={isPreview}
                  fillPage={fillPage}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

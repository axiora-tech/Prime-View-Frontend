'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { Printer, ArrowLeft, ShieldAlert, Loader2, CheckCircle2 } from 'lucide-react';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';
import { getBookingInstallmentPlan } from '@/lib/dal/customers';
import { AdminSession } from '@/lib/mock/types';
import { SocietyLetterhead, INSTALLMENT_PLAN_TITLE } from '@/components/receipts/SocietyLetterhead';
import { formatCnic } from '@/lib/utils/cnic';
import { formatDateDDMMYYYY } from '@/lib/utils/dateFormatter';
import { stripRoleFromOfficerName } from '@/components/receipts/OfficialA4PaymentSlip';

/**
 * Toggle between remaining row balance (default) vs demo cumulative scheduled balance
 */
const USE_CUMULATIVE_DEMO_BALANCE = false;

interface PlanPrintData {
  customer: {
    id: string;
    fullName: string;
    fatherOrHusbandName?: string | null;
    cnic?: string | null;
    membershipNo?: string | null;
    mailingAddress?: string | null;
    city?: string | null;
    phone?: string | null;
  };
  booking: {
    id: string;
    customerId: string;
    plotId: string;
    paymentType: string;
    status: string;
    bookingDate: string;
    paperInstallmentRef?: string | null;
    paymentReference?: string | null;
    installmentPlan?: {
      totalPayment?: number;
      downpayment?: number;
      planYears?: number;
      numberOfInstallments?: number;
      paidAfterEveryMonths?: number;
    } | null;
    plot: {
      id: string;
      plotNumber: string;
      blockId: string;
      size: string;
      category: string;
      price: number;
      block?: {
        id: string;
        name: string;
      } | null;
    };
    payments: Array<{
      id: string;
      feeType: string;
      installmentNumber?: number | null;
      dueDate?: string | null;
      amount: number;
      paidAmount: number;
      status: string;
      allocations?: Array<{
        id: string;
        amountApplied: number;
        allocationType: string;
        receipt?: {
          id: string;
          slipNumber?: string | null;
          status: string;
          verifiedAt?: string | null;
        } | null;
      }>;
    }>;
  };
}

function formatRowDescription(feeType: string, installmentNumber?: number | null): string {
  if (feeType === 'plot_downpayment' || feeType.includes('downpayment')) return 'Down Payment';
  if (feeType === 'plot_possession' || feeType.includes('possession')) return 'Possession';
  if (feeType === 'plot_biannual' || feeType.includes('biannual')) {
    return installmentNumber ? `Bi-Annual #${installmentNumber}` : 'Bi-Annual';
  }
  if (feeType === 'plot_installment' || feeType.includes('installment')) {
    return installmentNumber ? `Monthly installment #${installmentNumber}` : 'Monthly installment';
  }
  if (feeType === 'plot_one_time') return 'Full Payment';
  return String(feeType || 'Installment').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function InstallmentPlanPrintPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();

  const bookingId = params?.bookingId as string;
  const customerId = searchParams?.get('customerId') || '';

  const [session, setSession] = useState<AdminSession | null>(null);
  const [data, setData] = useState<PlanPrintData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number>(200);

  useEffect(() => {
    const active = getActiveAdminSession();
    if (!active) {
      router.push('/admin/login');
      return;
    }
    setSession(active);

    if (!bookingId || !customerId) {
      setError('Booking ID and Customer ID are required.');
      setLoading(false);
      return;
    }

    async function loadPlan() {
      setLoading(true);
      setError(null);
      const res = await getBookingInstallmentPlan(active, customerId, bookingId);
      if (!res.ok || !res.data) {
        setError(res.error || 'Failed to load installment plan.');
        setStatusCode(res.status || 404);
        setLoading(false);
        return;
      }
      setData(res.data);
      setLoading(false);
    }

    loadPlan();
  }, [bookingId, customerId, router]);

  // Set document title per requirement: "Installment-Plan-<membershipNo>-<plot>"
  useEffect(() => {
    if (data) {
      const membership = data.customer.membershipNo || data.customer.id.slice(0, 8);
      const plot = data.booking.plot?.plotNumber || 'Unassigned';
      document.title = `Installment-Plan-${membership}-${plot}`;
    }
  }, [data]);

  const isIframe = searchParams?.get('iframe') === 'true';

  // Trigger print or notify parent when embedded in print iframe or autoPrint is requested
  useEffect(() => {
    if (!loading && data) {
      if (isIframe) {
        const timer = setTimeout(() => {
          if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'PV_PLAN_PRINT_READY', bookingId }, '*');
          } else {
            window.print();
          }
        }, 300);
        return () => clearTimeout(timer);
      } else if (searchParams?.get('autoPrint') === 'true') {
        const timer = setTimeout(() => {
          window.print();
        }, 300);
        return () => clearTimeout(timer);
      }
    }
  }, [loading, data, isIframe, searchParams, bookingId]);

  // Computed summary metrics & table rows
  const planDetails = useMemo(() => {
    if (!data) return null;
    const { customer, booking } = data;
    const payments = booking.payments || [];

    const totalPlotPrice = booking.plot?.price || 0;
    const downPaymentRow = payments.find((p) => p.feeType === 'plot_downpayment' || p.feeType.includes('downpayment'));
    const downPayment = downPaymentRow ? downPaymentRow.amount : (booking.installmentPlan?.downpayment || 0);
    const planYears = booking.installmentPlan?.planYears || Math.max(1, Math.round(payments.length / 12));

    let runningCumulativeBalance = 0;
    const rows = payments.map((p, idx) => {
      const due = Number(p.amount) || 0;
      const received = Number(p.paidAmount) || 0;

      let balance = 0;
      if (USE_CUMULATIVE_DEMO_BALANCE) {
        runningCumulativeBalance += due - received;
        balance = runningCumulativeBalance;
      } else {
        balance = Math.max(0, due - received);
      }

      // Verified slip numbers allocated to this row
      const verifiedSlips = (p.allocations || [])
        .map((a) => a.receipt?.slipNumber)
        .filter((sn): sn is string => Boolean(sn && sn.trim()));
      const slipNo = verifiedSlips.length > 0 ? Array.from(new Set(verifiedSlips)).join(', ') : '—';

      // Status
      const isPaid = received >= due && due > 0;
      const isPartial = received > 0 && received < due;
      const statusLabel = isPaid ? 'Paid' : isPartial ? 'Partial' : 'Pending';

      return {
        sr: idx + 1,
        dueDate: p.dueDate ? formatDateDDMMYYYY(p.dueDate) : '—',
        description: formatRowDescription(p.feeType, p.installmentNumber),
        slipNo,
        due,
        received,
        balance,
        status: statusLabel,
        isPaid,
        isPartial,
      };
    });

    const totalDue = rows.reduce((sum, r) => sum + r.due, 0);
    const totalReceived = rows.reduce((sum, r) => sum + r.received, 0);
    const totalRemaining = totalDue - totalReceived;

    return {
      customer,
      booking,
      plot: booking.plot,
      totalPlotPrice,
      downPayment,
      totalRemaining,
      planYears,
      rows,
      totalDue,
      totalReceived,
    };
  }, [data]);

  const printedByOfficer = useMemo(() => {
    if (!session) return 'Admin Secretariat';
    return stripRoleFromOfficerName(session.fullName || session.username || 'Admin');
  }, [session]);

  const printDateStr = useMemo(() => {
    return formatDateDDMMYYYY(new Date());
  }, []);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-slate-500 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-700" />
        <span className="text-sm font-semibold">Loading official installment plan...</span>
      </div>
    );
  }

  if (error || !planDetails) {
    return (
      <div className="max-w-xl mx-auto my-12 p-6 bg-white border border-rose-200 rounded-2xl shadow-lg text-center space-y-4">
        <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">
          {statusCode === 404 ? '404 — Plan Not Found or Out of Scope' : 'Access Restricted'}
        </h2>
        <p className="text-sm text-slate-600">
          {error || 'You do not have administrative permission to view this installment plan.'}
        </p>
        <button
          type="button"
          onClick={() => router.push('/admin/customers-directory')}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Customer Directory</span>
        </button>
      </div>
    );
  }

  const { customer, booking, plot, totalPlotPrice, downPayment, totalRemaining, planYears, rows, totalDue, totalReceived } = planDetails;

  return (
    <div className={isIframe ? "bg-white p-0 m-0" : "min-h-screen bg-slate-100/80 py-4 sm:py-8 px-2 sm:px-4 print:bg-white print:p-0 print:m-0"}>
      {/* Screen Control Bar (Hidden when Printing or in Iframe) */}
      {!isIframe && (
        <div className="max-w-[210mm] mx-auto mb-4 flex items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm print:hidden">
          <button
            type="button"
            onClick={() => router.push('/admin/customers-directory')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Directory</span>
          </button>

          <div className="text-xs text-slate-600 font-medium hidden sm:block">
            Official Installment Plan &bull; {rows.length} Total Schedule Items
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-md hover:shadow-lg transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Official Plan</span>
          </button>
        </div>
      )}

      {/* Main Printable A4 Document Sheet */}
      <div className="official-plan-sheet bg-white max-w-[210mm] mx-auto p-6 sm:p-8 shadow-xl rounded-lg border border-slate-200 print:shadow-none print:border-none print:p-0 print:m-0 print:max-w-none print:w-full">
        {/* 1. Header (SocietyLetterhead) */}
        <SocietyLetterhead
          badgeMain="ADMIN COPY"
          badgeSub="(OFFICIAL INSTALLMENT PLAN)"
          title={INSTALLMENT_PLAN_TITLE}
        />

        {/* 2. Member & Property 2-Column Summary Box (Demo Layout Structure) */}
        <div className="my-2 border border-slate-300 rounded p-2 bg-slate-50/50 print:bg-white text-[9.5px] leading-tight">
          <div className="grid grid-cols-2 gap-3">
            {/* Left Column: Member Details */}
            <div className="space-y-1">
              <div className="font-bold text-[#1c3829] uppercase tracking-wider text-[9px] border-b border-slate-200 pb-0.5">
                Member Information
              </div>
              <div className="grid grid-cols-[90px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Member Name:</span>
                <span className="font-bold text-slate-900">{customer.fullName}</span>
              </div>
              <div className="grid grid-cols-[90px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Father / Husband:</span>
                <span className="font-semibold text-slate-800">{customer.fatherOrHusbandName || '—'}</span>
              </div>
              <div className="grid grid-cols-[90px_1fr] gap-1">
                <span className="text-slate-600 font-medium">CNIC No:</span>
                <span className="font-mono font-bold text-slate-900">{formatCnic(customer.cnic || '') || '—'}</span>
              </div>
              <div className="grid grid-cols-[90px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Membership #:</span>
                <span className="font-mono font-bold text-[#1c3829]">{customer.membershipNo || 'Pending'}</span>
              </div>
              <div className="grid grid-cols-[90px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Address:</span>
                <span className="text-slate-800 truncate" title={customer.mailingAddress || customer.city || ''}>
                  {customer.mailingAddress ? `${customer.mailingAddress}${customer.city ? `, ${customer.city}` : ''}` : customer.city || '—'}
                </span>
              </div>
              <div className="grid grid-cols-[90px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Contact / WhatsApp:</span>
                <span className="font-mono text-slate-800">{customer.phone || '—'}</span>
              </div>
            </div>

            {/* Right Column: Property & Plan Summary */}
            <div className="space-y-1 border-l border-slate-200 pl-3">
              <div className="font-bold text-[#1c3829] uppercase tracking-wider text-[9px] border-b border-slate-200 pb-0.5">
                Property & Plan Summary
              </div>
              <div className="grid grid-cols-[100px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Plot & Block:</span>
                <span className="font-bold text-slate-900">
                  Plot #{plot?.plotNumber || '—'} &bull; {plot?.block?.name || 'Main Society'}
                </span>
              </div>
              <div className="grid grid-cols-[100px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Size & Type:</span>
                <span className="font-semibold text-slate-800">
                  {plot?.size || '—'} &bull; {plot?.category || 'Residential'}
                </span>
              </div>
              <div className="grid grid-cols-[100px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Booking Date:</span>
                <span className="font-mono text-slate-800">{formatDateDDMMYYYY(booking.bookingDate)}</span>
              </div>
              <div className="grid grid-cols-[100px_1fr] gap-1 pt-0.5 border-t border-slate-200">
                <span className="text-slate-600 font-medium">Total Value:</span>
                <span className="font-mono font-black text-slate-900">PKR {totalPlotPrice.toLocaleString()}</span>
              </div>
              <div className="grid grid-cols-[100px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Down Payment:</span>
                <span className="font-mono font-bold text-emerald-800">PKR {downPayment.toLocaleString()}</span>
              </div>
              <div className="grid grid-cols-[100px_1fr] gap-1">
                <span className="text-slate-600 font-medium">Plan Period:</span>
                <span className="font-semibold text-slate-800">{planYears} Years ({rows.length} installments)</span>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Installment Plan Schedule Table */}
        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full text-left border-collapse border border-slate-300 text-[9px]">
            {/* Repeated Header on every page */}
            <thead className="bg-[#eaf1e9] text-[#1c3829] uppercase font-bold text-[8.5px] tracking-wider border-b-2 border-slate-400 table-header-group">
              <tr>
                <th className="py-1 px-1.5 border-r border-slate-300 text-center w-8">Sr #</th>
                <th className="py-1 px-2 border-r border-slate-300 w-20">Due Date</th>
                <th className="py-1 px-2 border-r border-slate-300">Description</th>
                <th className="py-1 px-2 border-r border-slate-300 w-28">Slip No</th>
                <th className="py-1 px-1.5 border-r border-slate-300 text-right w-20">Due (PKR)</th>
                <th className="py-1 px-1.5 border-r border-slate-300 text-right w-20">Received (PKR)</th>
                <th className="py-1 px-1.5 border-r border-slate-300 text-right w-20">Balance (PKR)</th>
                <th className="py-1 px-1.5 text-center w-16">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-[8.5px]">
              {rows.map((r) => (
                <tr
                  key={r.sr}
                  className="plan-row break-inside-avoid print:break-inside-avoid odd:bg-white even:bg-slate-50/75 hover:bg-amber-50/40"
                >
                  <td className="py-0.5 px-1.5 border-r border-slate-300 text-center font-bold text-slate-700">{r.sr}</td>
                  <td className="py-0.5 px-2 border-r border-slate-300 text-slate-800 whitespace-nowrap">{r.dueDate}</td>
                  <td className="py-0.5 px-2 border-r border-slate-300 font-sans font-medium text-slate-900 truncate max-w-[150px]">{r.description}</td>
                  <td className="py-0.5 px-2 border-r border-slate-300 text-slate-700 text-[8px] truncate max-w-[120px]" title={r.slipNo}>
                    {r.slipNo}
                  </td>
                  <td className="py-0.5 px-1.5 border-r border-slate-300 text-right font-bold text-slate-900">
                    {r.due.toLocaleString()}
                  </td>
                  <td className="py-0.5 px-1.5 border-r border-slate-300 text-right font-bold text-emerald-800">
                    {r.received.toLocaleString()}
                  </td>
                  <td className="py-0.5 px-1.5 border-r border-slate-300 text-right font-bold text-amber-900">
                    {r.balance.toLocaleString()}
                  </td>
                  <td className="py-0.5 px-1.5 text-center font-sans font-bold text-[8px] uppercase">
                    <span
                      className={`inline-block px-1 py-0.2 rounded ${
                        r.isPaid
                          ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                          : r.isPartial
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-slate-100 text-slate-600 border border-slate-300'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            {/* Totals Row */}
            <tfoot className="bg-[#f0f4f0] font-bold border-t-2 border-slate-400 font-mono text-[9px]">
              <tr>
                <td colSpan={4} className="py-1 px-2 border-r border-slate-300 text-right font-sans text-slate-900 uppercase tracking-wider">
                  Total Schedule Summary ({rows.length} Items):
                </td>
                <td className="py-1 px-1.5 border-r border-slate-300 text-right text-slate-900 font-black">
                  PKR {totalDue.toLocaleString()}
                </td>
                <td className="py-1 px-1.5 border-r border-slate-300 text-right text-emerald-900 font-black">
                  PKR {totalReceived.toLocaleString()}
                </td>
                <td className="py-1 px-1.5 border-r border-slate-300 text-right text-amber-900 font-black">
                  PKR {(totalDue - totalReceived).toLocaleString()}
                </td>
                <td className="py-1 px-1.5 text-center font-sans text-[8.5px] text-slate-600 uppercase">
                  {totalReceived >= totalDue ? 'Fully Settled' : 'Active'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* 4. Official Print Footer */}
        <div className="mt-4 pt-2 border-t border-slate-300 flex items-center justify-between text-[9px] text-slate-500 font-sans">
          <div>
            Official Computerized Schedule &bull; Prime View Cooperative Housing Society Ltd.
          </div>
          <div className="font-medium text-slate-700">
            Printed on <span className="font-mono font-bold text-slate-900">{printDateStr}</span> by <span className="font-semibold text-slate-900">{printedByOfficer}</span>
          </div>
        </div>
      </div>

      {/* Global Print & Page Styling */}
      <style jsx global>{`
        @page {
          size: A4 portrait;
          margin: 12mm;
        }

        @media print {
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .official-plan-sheet {
            max-width: 100% !important;
            width: 100% !important;
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
          }

          table {
            page-break-inside: auto;
          }

          thead {
            display: table-header-group !important;
          }

          tfoot {
            display: table-footer-group !important;
          }

          tr.plan-row {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }

          .print\\:hidden,
          header,
          nav,
          aside,
          #global-whatsapp-fab,
          [data-portal-sidebar],
          [data-portal-header] {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}


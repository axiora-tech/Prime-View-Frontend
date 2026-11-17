'use client';

import React, { useEffect, useMemo } from 'react';
import { Printer, X, ShieldCheck } from 'lucide-react';
import { SocietyLetterhead, INSTALLMENT_PLAN_TITLE } from '@/components/receipts/SocietyLetterhead';
import { formatCnic } from '@/lib/utils/cnic';
import { formatDateDDMMYYYY } from '@/lib/utils/dateFormatter';
import { stripRoleFromOfficerName } from '@/components/receipts/OfficialA4PaymentSlip';
import { getActiveAdminSession } from '@/lib/dal/adminAuth';

export interface InstallmentPlanPrintModalData {
  customer: {
    id?: string;
    fullName: string;
    fatherOrHusbandName?: string | null;
    cnic?: string | null;
    membershipNo?: string | null;
    mailingAddress?: string | null;
    city?: string | null;
    phone?: string | null;
  };
  booking?: {
    id?: string;
    bookingDate?: string | null;
    paymentType?: string | null;
    paperInstallmentRef?: string | null;
    installmentPlan?: {
      totalPayment?: number;
      downpayment?: number;
      planYears?: number;
      numberOfInstallments?: number;
    } | null;
  } | null;
  plot: {
    id?: string;
    plotNumber: string;
    blockName?: string | null;
    blockId?: string | null;
    size: string;
    category: string;
    price: number;
    bookingDate?: string | null;
  };
  payments?: Array<{
    id?: string;
    feeType?: string;
    installmentNumber?: number | null;
    dueDate?: string | null | Date;
    amount?: number;
    paidAmount?: number;
    status?: string;
    slipNumber?: string | null;
    allocations?: Array<{
      receipt?: {
        slipNumber?: string | null;
        status?: string;
      } | null;
    }>;
  }> | any[];
}

interface InstallmentPlanPrintModalProps {
  open: boolean;
  onClose: () => void;
  data: InstallmentPlanPrintModalData | null;
  autoPrint?: boolean;
}

function formatRowDescription(feeType: string, installmentNumber?: number | null): string {
  const ft = String(feeType || '').toLowerCase();
  if (ft === 'plot_downpayment' || ft.includes('downpayment')) return 'Down Payment';
  if (ft === 'plot_possession' || ft.includes('possession')) return 'Possession';
  if (ft === 'plot_biannual' || ft.includes('biannual')) {
    return installmentNumber ? `Bi-Annual #${installmentNumber}` : 'Bi-Annual';
  }
  if (ft === 'plot_installment' || ft.includes('installment')) {
    return installmentNumber ? `Monthly installment #${installmentNumber}` : 'Monthly installment';
  }
  if (ft === 'plot_one_time') return 'Full Payment';
  return String(feeType || 'Installment').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function InstallmentPlanPrintModal({
  open,
  onClose,
  data,
  autoPrint = false,
}: InstallmentPlanPrintModalProps) {
  // Trigger browser print preview automatically ONLY if explicitly enabled
  useEffect(() => {
    if (open && autoPrint && data) {
      const timer = setTimeout(() => {
        try {
          window.print();
        } catch (e) {
          console.error('Print preview failed:', e);
        }
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [open, autoPrint, data]);

  // Keyboard escape key to close
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const printedByOfficer = useMemo(() => {
    const session = getActiveAdminSession();
    if (!session) return 'Admin Secretariat';
    return stripRoleFromOfficerName(session.fullName || session.username || 'Admin');
  }, []);

  const printDateStr = useMemo(() => {
    return formatDateDDMMYYYY(new Date());
  }, []);

  const planDetails = useMemo(() => {
    if (!data) return null;
    const { customer, booking, plot, payments = [] } = data;

    const totalPlotPrice = plot.price || 0;
    const downPaymentRow = payments.find(
      (p) => p.feeType === 'plot_downpayment' || p.feeType?.includes('downpayment')
    );
    const downPayment = downPaymentRow
      ? downPaymentRow.amount
      : booking?.installmentPlan?.downpayment || 0;
    const planYears =
      booking?.installmentPlan?.planYears ||
      Math.max(1, Math.round(payments.length / 12));

    const rows = payments.map((p, idx) => {
      const due = Number(p.amount) || 0;
      const received = Number(p.paidAmount) || 0;
      const balance = Math.max(0, due - received);

      // Verified slip numbers allocated to this row
      const verifiedSlips = (p.allocations || [])
        .map((a: any) => a?.receipt?.slipNumber)
        .filter((sn: any): sn is string => Boolean(sn && typeof sn === 'string' && sn.trim()));
      const slipNo =
        verifiedSlips.length > 0
          ? Array.from(new Set(verifiedSlips)).join(', ')
          : p.slipNumber || '—';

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
      plot,
      totalPlotPrice,
      downPayment,
      totalRemaining,
      planYears,
      rows,
      totalDue,
      totalReceived,
    };
  }, [data]);

  if (!open || !data || !planDetails) return null;

  const { customer, booking, plot, totalPlotPrice, downPayment, planYears, rows, totalDue, totalReceived } = planDetails;

  return (
    <div
      id="pv-installment-plan-modal-overlay"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-start overflow-y-auto p-2 sm:p-4 print:static print:bg-white print:p-0 print:m-0 print:overflow-visible"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[210mm] mx-auto my-3 sm:my-6 print:my-0 print:w-full print:max-w-none">
        {/* Top Control Bar (Screen Only, Hidden on Print) */}
        <div className="sticky top-0 z-20 bg-[#1c3829] text-white px-4 py-3 sm:px-6 rounded-t-2xl flex items-center justify-between gap-3 shadow-md print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h3 className="font-bold text-xs sm:text-sm tracking-tight">
                Official Installment Plan • Plot {plot.plotNumber} ({plot.blockName || 'Prime View'})
              </h3>
              <p className="text-[10px] sm:text-[11px] text-emerald-200/80">
                {rows.length} Schedule Items • Ready for Print / Save as PDF
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Plan</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              title="Close Preview"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Official A4 Document Sheet */}
        <div
          id="pv-installment-plan-sheet"
          className="bg-white text-slate-900 p-6 sm:p-8 rounded-b-2xl shadow-2xl print:shadow-none print:border-none print:p-0 print:m-0 print:w-full print:rounded-none"
          style={{
            minHeight: '297mm',
            boxSizing: 'border-box',
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          {/* 1. Header (SocietyLetterhead) */}
          <SocietyLetterhead
            badgeMain="ADMIN COPY"
            badgeSub="(OFFICIAL INSTALLMENT PLAN)"
            title={INSTALLMENT_PLAN_TITLE}
          />

          {/* 2. Member & Property 2-Column Summary Box */}
          <div className="my-2.5 border border-slate-300 rounded p-2.5 bg-slate-50/50 print:bg-white text-[9.5px] leading-tight">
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
                  Property &amp; Plan Summary
                </div>
                <div className="grid grid-cols-[100px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Plot &amp; Block:</span>
                  <span className="font-bold text-slate-900">
                    Plot #{plot.plotNumber || '—'} &bull; {plot.blockName || 'Main Society'}
                  </span>
                </div>
                <div className="grid grid-cols-[100px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Size &amp; Type:</span>
                  <span className="font-semibold text-slate-800">
                    {plot.size || '—'} &bull; {plot.category ? plot.category.toUpperCase() : 'RESIDENTIAL'}
                  </span>
                </div>
                <div className="grid grid-cols-[100px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Booking Date:</span>
                  <span className="font-mono text-slate-800">
                    {formatDateDDMMYYYY(booking?.bookingDate || plot.bookingDate)}
                  </span>
                </div>
                <div className="grid grid-cols-[100px_1fr] gap-1 pt-0.5 border-t border-slate-200">
                  <span className="text-slate-600 font-medium">Total Value:</span>
                  <span className="font-mono font-black text-slate-900">
                    PKR {totalPlotPrice.toLocaleString()}
                  </span>
                </div>
                <div className="grid grid-cols-[100px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Down Payment:</span>
                  <span className="font-mono font-bold text-emerald-800">
                    PKR {downPayment.toLocaleString()}
                  </span>
                </div>
                <div className="grid grid-cols-[100px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Plan Period:</span>
                  <span className="font-semibold text-slate-800">
                    {planYears} Years ({rows.length} installments)
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Installment Plan Schedule Table */}
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full text-left border-collapse border border-slate-300 text-[9px]">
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
      </div>

      {/* Global Print & Page Styling */}
      <style jsx global>{`
        @page {
          size: A4 portrait;
          margin: 10mm;
        }

        @media print {
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          /* Hide all screen chrome, overlays, and other dialogs */
          .print\\:hidden,
          header,
          nav,
          aside,
          #global-whatsapp-fab,
          [data-portal-sidebar],
          [data-portal-header],
          .backdrop-blur-xs:not(#pv-installment-plan-modal-overlay) {
            display: none !important;
          }

          #pv-installment-plan-modal-overlay {
            position: static !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
          }

          #pv-installment-plan-sheet {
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
        }
      `}</style>
    </div>
  );
}

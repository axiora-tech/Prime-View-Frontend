'use client';

import React from 'react';
import {
  Printer,
  X,
  FileText,
  Building2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  User,
  Home,
  CreditCard,
} from 'lucide-react';
import { Customer } from '@/lib/mock/types';
import { PlotPaymentSchedule } from '@/lib/dal/payments';
import { SocietyLetterhead } from './SocietyLetterhead';
import { formatSlipCnic } from './OfficialA4PaymentSlip';
import { formatDateDDMMYYYY } from '@/lib/utils/dateFormatter';

interface OfficialInstallmentStatementModalProps {
  schedule?: PlotPaymentSchedule | null;
  profile?: Customer | null;
  onClose: () => void;
}

export const OfficialInstallmentStatementModal: React.FC<OfficialInstallmentStatementModalProps> = ({
  schedule,
  profile,
  onClose,
}) => {
  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  if (!schedule) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
        <div className="bg-white rounded-2xl p-6 max-w-md w-full text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-amber-600 mx-auto" />
          <h3 className="font-bold text-lg text-slate-900">No Installment Schedule Found</h3>
          <p className="text-xs text-slate-600">
            There is no active installment payment schedule available for this property file.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const plotNumber = schedule.plotNumber || '—';
  const blockName = schedule.blockName || 'Main Society';
  const plotSize = schedule.size || '—';
  const totalPrice = Number(schedule.totalPrice || 0);
  const totalPaid = Number(schedule.paidAmount || 0);
  const remainingBalance = Math.max(0, Number(schedule.remainingBalance ?? (totalPrice - totalPaid)));
  const percentSettled = schedule.percentSettled ?? (totalPrice > 0 ? Math.round((totalPaid / totalPrice) * 100) : 0);

  const formatPKR = (amt: number) => `PKR ${Math.round(amt).toLocaleString('en-US')}`;

  const formatItemDescription = (item: any) => {
    const ft = String(item.feeType || '').toLowerCase();
    if (ft === 'plot_downpayment' || ft.includes('downpayment')) return 'Down Payment';
    if (ft === 'plot_possession' || ft.includes('possession')) return 'Possession Fee';
    if (ft === 'plot_biannual' || ft.includes('biannual') || String(item.label || '').toLowerCase().includes('biannual')) {
      return item.installmentNumber ? `Bi-Annual #${item.installmentNumber}` : 'Bi-Annual Installment';
    }
    if (ft === 'plot_installment' || ft.includes('installment')) {
      return item.installmentNumber ? `Monthly Installment #${item.installmentNumber}` : 'Monthly Installment';
    }
    if (ft === 'plot_one_time') return 'Full Payment';
    return item.label || 'Installment';
  };

  const scheduleItems = Array.isArray(schedule.schedule) ? schedule.schedule : [];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 backdrop-blur-xs flex flex-col items-center justify-start print:bg-white print:p-0 print:m-0 print:static print:overflow-visible">
      <div className="w-full max-w-[210mm] mx-auto my-4 sm:my-8 print:my-0 print:w-full print:max-w-none">
        {/* Top Control Bar (Hidden when printing) */}
        <div className="bg-[#1c3829] text-white px-4 py-3 sm:px-6 rounded-t-2xl flex items-center justify-between gap-3 shadow-md print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h3 className="font-bold text-xs sm:text-sm tracking-tight">
                Official Installment Statement • Plot {plotNumber}
              </h3>
              <p className="text-[10px] sm:text-[11px] text-emerald-200/80">
                Member Copy • Ready for Print / Save as PDF
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save as PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              title="Close Statement"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ═════════════════════════════════════════════════════════════════ */}
        {/* Printable Official A4 Statement Sheet                             */}
        {/* ═════════════════════════════════════════════════════════════════ */}
        <div
          className="bg-white text-slate-900 p-6 sm:p-8 rounded-b-2xl shadow-2xl print:shadow-none print:border-none print:p-6 print:m-0 print:w-full"
          style={{
            minHeight: '297mm',
            boxSizing: 'border-box',
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          {/* 1. Official Society Letterhead */}
          <SocietyLetterhead
            badgeMain="MEMBER COPY"
            badgeSub="(OFFICIAL RECORD)"
            title="INSTALLMENT STATEMENT"
          />

          {/* 2. Member & Property 2-Column Summary Box */}
          <div className="my-3 border border-slate-300 rounded-lg p-2.5 bg-slate-50/60 text-[10px] leading-snug">
            <div className="grid grid-cols-2 gap-3">
              {/* Left Column: Member Details */}
              <div className="space-y-1">
                <div className="font-bold text-[#1c3829] uppercase tracking-wider text-[9.5px] border-b border-slate-200 pb-0.5">
                  Member Information
                </div>
                <div className="grid grid-cols-[90px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Member Name:</span>
                  <span className="font-bold text-slate-900">{profile?.fullName || '—'}</span>
                </div>
                <div className="grid grid-cols-[90px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Father / Husband:</span>
                  <span className="font-semibold text-slate-800">{profile?.fatherOrHusbandName || '—'}</span>
                </div>
                <div className="grid grid-cols-[90px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">CNIC No:</span>
                  <span className="font-mono font-bold text-slate-900">{formatSlipCnic(profile?.cnic) || '—'}</span>
                </div>
                <div className="grid grid-cols-[90px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Membership #:</span>
                  <span className="font-mono font-bold text-[#1c3829]">{profile?.membershipNo || 'Pending'}</span>
                </div>
                <div className="grid grid-cols-[90px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Contact:</span>
                  <span className="font-mono text-slate-800">{profile?.phone || '—'}</span>
                </div>
              </div>

              {/* Right Column: Property & Booking Summary */}
              <div className="space-y-1 border-l border-slate-200 pl-3">
                <div className="font-bold text-[#1c3829] uppercase tracking-wider text-[9.5px] border-b border-slate-200 pb-0.5">
                  Property &amp; Plan Summary
                </div>
                <div className="grid grid-cols-[95px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Plot &amp; Block:</span>
                  <span className="font-bold text-slate-900">
                    Plot #{plotNumber} &bull; {blockName}
                  </span>
                </div>
                <div className="grid grid-cols-[95px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Size &amp; Type:</span>
                  <span className="font-semibold text-slate-800">{plotSize} &bull; Residential</span>
                </div>
                <div className="grid grid-cols-[95px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Plan Type:</span>
                  <span className="font-semibold text-slate-900">Installment Plan</span>
                </div>
                <div className="grid grid-cols-[95px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Statement Date:</span>
                  <span className="font-mono text-slate-900">{formatDateDDMMYYYY(new Date())}</span>
                </div>
                <div className="grid grid-cols-[95px_1fr] gap-1">
                  <span className="text-slate-600 font-medium">Account Standing:</span>
                  <span className={`font-bold ${remainingBalance === 0 ? 'text-emerald-700' : 'text-slate-800'}`}>
                    {remainingBalance === 0 ? 'Fully Paid (100%)' : `${percentSettled}% Settled`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Financial Summary Overview Cards */}
          <div className="grid grid-cols-4 gap-2 my-2.5 text-center">
            <div className="border border-slate-300 rounded p-1.5 bg-slate-50">
              <span className="text-[8.5px] font-bold text-slate-600 uppercase tracking-wider block">
                Total Plot Price
              </span>
              <span className="text-xs font-black text-slate-900 font-mono mt-0.5 block">
                {formatPKR(totalPrice)}
              </span>
            </div>
            <div className="border border-slate-300 rounded p-1.5 bg-slate-50">
              <span className="text-[8.5px] font-bold text-slate-600 uppercase tracking-wider block">
                Down Payment
              </span>
              <span className="text-xs font-bold text-emerald-800 font-mono mt-0.5 block">
                {formatPKR(Number(schedule.downpaymentFee?.amount || 0))}
              </span>
            </div>
            <div className="border border-slate-300 rounded p-1.5 bg-emerald-50/50 border-emerald-200">
              <span className="text-[8.5px] font-bold text-emerald-800 uppercase tracking-wider block">
                Total Paid
              </span>
              <span className="text-xs font-black text-emerald-900 font-mono mt-0.5 block">
                {formatPKR(totalPaid)}
              </span>
            </div>
            <div className="border border-slate-300 rounded p-1.5 bg-amber-50/50 border-amber-200">
              <span className="text-[8.5px] font-bold text-amber-900 uppercase tracking-wider block">
                Remaining Balance
              </span>
              <span className="text-xs font-black text-amber-900 font-mono mt-0.5 block">
                {formatPKR(remainingBalance)}
              </span>
            </div>
          </div>

          {/* 4. Complete Installment Schedule Ledger Table */}
          <div className="my-2 border border-slate-300 rounded overflow-hidden">
            <table className="w-full text-left text-[9px] border-collapse">
              <thead>
                <tr className="bg-[#1c3829] text-white font-bold uppercase tracking-wider text-[8.5px]">
                  <th className="py-1.5 px-2 text-center w-8">#</th>
                  <th className="py-1.5 px-2">Description</th>
                  <th className="py-1.5 px-2">Due Date</th>
                  <th className="py-1.5 px-2 text-right">Amount Due</th>
                  <th className="py-1.5 px-2 text-right">Amount Paid</th>
                  <th className="py-1.5 px-2 text-right">Balance Due</th>
                  <th className="py-1.5 px-2 text-center">Status</th>
                  <th className="py-1.5 px-2">Reference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {scheduleItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-4 text-center text-slate-500 font-medium">
                      No schedule records available.
                    </td>
                  </tr>
                ) : (
                  scheduleItems.map((item, idx) => {
                    const dueAmt = Number(item.amount || 0);
                    const paidAmt = Number(item.paidAmount || 0);
                    const remDue = Math.max(0, dueAmt - paidAmt);
                    const isPaid = item.status === 'paid' || (paidAmt >= dueAmt && dueAmt > 0);
                    const isPartial = item.status === 'partially_paid' || (paidAmt > 0 && paidAmt < dueAmt);
                    const isOverdue = item.status === 'overdue';

                    return (
                      <tr
                        key={item.id || idx}
                        className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}
                      >
                        <td className="py-1 px-2 text-center font-mono text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-1 px-2 font-bold text-slate-900">
                          {formatItemDescription(item)}
                        </td>
                        <td className="py-1 px-2 font-mono text-slate-700 whitespace-nowrap">
                          {item.dueDate ? formatDateDDMMYYYY(item.dueDate) : '—'}
                        </td>
                        <td className="py-1 px-2 font-mono text-right text-slate-900">
                          {dueAmt.toLocaleString('en-US')}
                        </td>
                        <td className="py-1 px-2 font-mono text-right font-bold text-emerald-800">
                          {paidAmt > 0 ? paidAmt.toLocaleString('en-US') : '0'}
                        </td>
                        <td className="py-1 px-2 font-mono text-right text-slate-800">
                          {remDue > 0 ? remDue.toLocaleString('en-US') : '0'}
                        </td>
                        <td className="py-1 px-2 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-1.5 py-0.2 rounded text-[7.5px] font-bold uppercase tracking-wider ${
                              isPaid
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : isPartial
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : isOverdue
                                ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-slate-100 text-slate-700 border border-slate-300'
                            }`}
                          >
                            {isPaid ? 'PAID' : isPartial ? 'PARTIAL' : isOverdue ? 'OVERDUE' : 'PENDING'}
                          </span>
                        </td>
                        <td className="py-1 px-2 font-mono text-slate-600 truncate max-w-[90px]">
                          {item.transactionRef || '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-[9px]">
                  <td colSpan={3} className="py-1.5 px-2 text-slate-900 uppercase tracking-wide">
                    Total Schedule Portfolio
                  </td>
                  <td className="py-1.5 px-2 font-mono text-right text-slate-900">
                    {formatPKR(totalPrice)}
                  </td>
                  <td className="py-1.5 px-2 font-mono text-right text-emerald-900">
                    {formatPKR(totalPaid)}
                  </td>
                  <td className="py-1.5 px-2 font-mono text-right text-amber-900">
                    {formatPKR(remainingBalance)}
                  </td>
                  <td colSpan={2} className="py-1.5 px-2 text-center font-bold text-slate-800">
                    {percentSettled}% Settled
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Footer Disclaimer */}
          <div className="mt-4 pt-3 border-t border-slate-200 text-[8px] text-slate-500 flex items-center justify-between">
            <span>
              Prime View Cooperative Housing Society &bull; Official Account Statement &bull; KP Govt Reg # 411/Abbottabad
            </span>
            <span className="font-mono">
              Generated: {formatDateDDMMYYYY(new Date())}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

'use client';

import React from 'react';
import { PaymentRecord } from '@/lib/mock/types';
import { AlertCircle, CheckCircle2, Clock, Calendar, Check } from 'lucide-react';
import { sortLedgerBills } from '@/lib/utils/ledgerSort';

interface PaymentScheduleTableProps {
  schedule: PaymentRecord[];
  totalPrice: number;
  paidAmount: number;
}

export const PaymentScheduleTable: React.FC<PaymentScheduleTableProps> = ({
  schedule: rawSchedule,
  totalPrice,
  paidAmount,
}) => {
  const schedule = sortLedgerBills(rawSchedule);
  const remainingBalance = Math.max(0, totalPrice - paidAmount);
  const isFullyPaid = totalPrice > 0 && remainingBalance === 0 && (schedule.length === 0 || schedule.every((p) => {
    const pAmt = Number(p.amount || 0);
    const pPaid = Number(p.paidAmount || 0);
    return p.status === 'paid' || pPaid >= pAmt;
  }));
  const hasNoSchedule = schedule.length === 0;

  // The next due is the remainder of the earliest bill that is not fully paid.
  const earliestUnfinished = schedule.find((p) => {
    const pAmt = Number(p.amount || 0);
    const pPaid = Number(p.paidAmount || 0);
    return pPaid < pAmt;
  });

  const todayStr = new Date().toISOString().split('T')[0];
  const isEarliestOverdue = earliestUnfinished
    ? earliestUnfinished.status === 'overdue' || (Boolean(earliestUnfinished.dueDate) && String(earliestUnfinished.dueDate).split('T')[0] < todayStr)
    : false;

  const overdueInstallment = isEarliestOverdue ? earliestUnfinished : undefined;
  const nextPendingInstallment = !isEarliestOverdue ? earliestUnfinished : undefined;

  const formatPKR = (num: number) =>
    new Intl.NumberFormat('en-PK', {
      style: 'currency',
      currency: 'PKR',
      maximumFractionDigits: 0,
    }).format(num);

  const cleanDate = (val?: string | null) => (val ? String(val).split('T')[0] : '');

  const isBiannualRecord = (record: PaymentRecord) =>
    record && (
      record.feeType === 'plot_biannual' ||
      String(record.feeType || '').toLowerCase().includes('biannual') ||
      String(record.feeType || '').toLowerCase().includes('bi_annual') ||
      String((record as any).label || '').toLowerCase().includes('biannual') ||
      String((record as any).label || '').toLowerCase().includes('bi-annual')
    );

  const getBiannualNumber = (record: PaymentRecord) => {
    let bNum = record.installmentNumber;
    const biannuals = schedule
      .filter(isBiannualRecord)
      .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
    const idx = biannuals.findIndex((x) => x.id === record.id);
    if (idx >= 0) bNum = idx + 1;
    return bNum || 1;
  };

  const getFeeTypeBadge = (record: PaymentRecord) => {
    if (record.feeType === 'plot_downpayment') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[11px] font-bold border border-emerald-200">
          Down payment
        </span>
      );
    }
    if (isBiannualRecord(record)) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 text-[11px] font-bold border border-sky-200">
          Bi-Annual #{getBiannualNumber(record)}
        </span>
      );
    }
    if (record.feeType === 'plot_possession') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-purple-50 text-purple-800 text-[11px] font-bold border border-purple-200">
          Possession
        </span>
      );
    }
    if (record.feeType === 'plot_one_time') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 text-[11px] font-bold border border-amber-200">
          Full Payment
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[11px] font-bold border border-slate-200">
        Monthly installment #{record.installmentNumber || '1'}
      </span>
    );
  };

  const getFeeTypeTitle = (record: PaymentRecord) => {
    if (record.feeType === 'plot_downpayment') return 'Down payment';
    if (isBiannualRecord(record)) return `Bi-Annual #${getBiannualNumber(record)}`;
    if (record.feeType === 'plot_possession') return 'Possession';
    if (record.feeType === 'plot_one_time') return 'Full Payment';
    return `Monthly installment #${record.installmentNumber || '1'}`;
  };

  const isOverduePartial = overdueInstallment
    ? (Number(overdueInstallment.paidAmount || 0) > 0 && Number(overdueInstallment.paidAmount || 0) < Number(overdueInstallment.amount || 0)) || overdueInstallment.status === 'partially_paid'
    : false;
  const overdueRemaining = overdueInstallment
    ? Math.max(0, Number(overdueInstallment.amount) - Number(overdueInstallment.paidAmount || 0))
    : 0;

  const isPendingPartial = nextPendingInstallment
    ? (Number(nextPendingInstallment.paidAmount || 0) > 0 && Number(nextPendingInstallment.paidAmount || 0) < Number(nextPendingInstallment.amount || 0)) || nextPendingInstallment.status === 'partially_paid'
    : false;
  const pendingRemaining = nextPendingInstallment
    ? Math.max(0, Number(nextPendingInstallment.amount) - Number(nextPendingInstallment.paidAmount || 0))
    : 0;

  return (
    <div className="space-y-6">
      {/* Top Banner Alert for Overdue or Upcoming Installment */}
      {overdueInstallment ? (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 sm:p-5 flex items-start gap-4 text-red-900">
          <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center shrink-0 text-red-600">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h4 className="font-bold text-sm text-red-800 flex items-center gap-2 flex-wrap">
              <span>Action Required: {getFeeTypeTitle(overdueInstallment)} is Overdue</span>
              {isOverduePartial && (
                <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300">
                  Partially Paid
                </span>
              )}
            </h4>
            <p className="text-xs text-red-700 leading-relaxed">
              {isOverduePartial ? (
                <>
                  A remaining balance of <span className="font-bold">{formatPKR(overdueRemaining)}</span> for{' '}
                  <span className="font-bold">{getFeeTypeTitle(overdueInstallment)}</span>{' '}
                  ({formatPKR(Number(overdueInstallment.paidAmount || 0))} of {formatPKR(Number(overdueInstallment.amount))} paid) was due on{' '}
                  <span className="font-bold">{cleanDate(overdueInstallment.dueDate)}</span>.
                </>
              ) : (
                <>
                  <span className="font-bold">{getFeeTypeTitle(overdueInstallment)}</span> of{' '}
                  <span className="font-bold">{formatPKR(Number(overdueInstallment.amount))}</span> was due on{' '}
                  <span className="font-bold">{cleanDate(overdueInstallment.dueDate)}</span>.
                </>
              )}{' '}
              Please submit payment to the society accounts office to avoid any surcharge.
            </p>
          </div>
        </div>
      ) : nextPendingInstallment ? (
        <div className="bg-[#FAF9F5] border border-[#43612B]/20 rounded-2xl p-4 sm:p-5 flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-[#EAF0E7] flex items-center justify-center shrink-0 text-[#43612B]">
            <Calendar className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h4 className="font-bold text-sm text-[#151914] flex items-center gap-2 flex-wrap">
              <span>Next Upcoming Due: {getFeeTypeTitle(nextPendingInstallment)}</span>
              {isPendingPartial && (
                <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300">
                  Partially Paid
                </span>
              )}
            </h4>
            <p className="text-xs text-[#6B7462] leading-relaxed">
              Due Date: <span className="font-bold text-[#151914]">{cleanDate(nextPendingInstallment.dueDate)}</span> &bull; Remaining Due:{' '}
              <span className="font-bold text-[#43612B]">
                {formatPKR(pendingRemaining)}
              </span>
              {isPendingPartial && (
                <span className="text-[11px] text-amber-700 font-semibold ml-1.5">
                  ({formatPKR(Number(nextPendingInstallment.paidAmount || 0))} of {formatPKR(Number(nextPendingInstallment.amount))} paid)
                </span>
              )}
            </p>
          </div>
        </div>
      ) : isFullyPaid ? (
        <div className="bg-[#EAF0E7] border border-[#43612B]/20 rounded-2xl p-4 flex items-center gap-3 text-[#43612B]">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <p className="text-xs font-semibold">
            All installments have been fully paid. Your property clearance certificate is ready.
          </p>
        </div>
      ) : hasNoSchedule ? (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 sm:p-5 flex items-start gap-4 text-amber-900">
          <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0 text-amber-700">
            <Clock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h4 className="font-bold text-sm text-amber-900">
              Official Installment Schedule Pending Finalization
            </h4>
            <p className="text-xs text-amber-800 leading-relaxed">
              This plot booking is active with an outstanding balance of{' '}
              <span className="font-bold text-[#151914]">{formatPKR(remainingBalance)}</span>. Your verified installment plan breakdown will appear here once finalized by the society accounts office.
            </p>
          </div>
        </div>
      ) : (
        <div className="bg-[#FAF9F7] border border-black/10 rounded-2xl p-4 flex items-center gap-3 text-[#151914]">
          <Clock className="w-5 h-5 shrink-0 text-[#6B7462]" />
          <p className="text-xs font-medium text-[#6B7462]">
            Remaining plot balance: <span className="font-bold text-[#151914]">{formatPKR(remainingBalance)}</span>. No overdue installments recorded.
          </p>
        </div>
      )}

      {/* Installment Records Table */}
      <div className="bg-white rounded-2xl border border-black/[0.08] overflow-hidden shadow-xs">
        <div className="p-4 sm:p-5 border-b border-black/[0.06] flex items-center justify-between">
          <h4 className="font-display font-bold text-base text-[#151914]">
            Official Installment Ledger
          </h4>
          <span className="text-xs font-semibold text-[#6B7462]">
            {schedule.length === 0
              ? 'Pending Plan Assignment'
              : `${schedule.filter((p) => {
                  const amt = Number(p.amount || 0);
                  const paid = Number(p.paidAmount || 0);
                  return (paid >= amt && amt > 0) || (p.status === 'paid' && !(paid > 0 && paid < amt));
                }).length} of ${schedule.length} Paid`}
          </span>
        </div>

        {schedule.length === 0 ? (
          <div className="p-8 sm:p-12 text-center">
            <div className="w-12 h-12 rounded-2xl bg-black/5 text-[#6B7462] flex items-center justify-center mx-auto mb-3">
              <Calendar className="w-6 h-6 opacity-60" />
            </div>
            <h5 className="font-bold text-sm text-[#151914]">
              No Installment Records Generated Yet
            </h5>
            <p className="text-xs text-[#6B7462] max-w-md mx-auto mt-1 leading-relaxed">
              The installment payment schedule for this plot file is awaiting final administrative assignment. Once your plan is activated by the society office, all recurring due dates and amounts will appear in this ledger.
            </p>
          </div>
        ) : (
          <>
        {/* Mobile Stacked Cards (< 768px) */}
        <div className="md:hidden space-y-3 p-4">
          {schedule.map((record) => {
            let badgeClass = 'bg-black/5 text-[#6B7462] border-black/10';
            let Icon = Clock;
            let statusLabel: string = record.status;

            const paid = Number(record.paidAmount || 0);
            const amt = Number(record.amount || 0);
            const isPartiallyPaid = record.status === 'partially_paid' || (paid > 0 && paid < amt);
            const isPaid = (record.status === 'paid' || paid >= amt) && !isPartiallyPaid;

            if (isPaid) {
              badgeClass = 'bg-[#EAF0E7] text-[#43612B] border-[#43612B]/20';
              Icon = Check;
              statusLabel = 'Paid';
            } else if (isPartiallyPaid) {
              badgeClass = 'bg-amber-50 text-amber-800 border-amber-300';
              Icon = Clock;
              statusLabel = 'Partially Paid';
            } else if (record.status === 'overdue') {
              badgeClass = 'bg-red-50 text-red-700 border-red-200';
              Icon = AlertCircle;
              statusLabel = 'Overdue';
            } else {
              statusLabel = 'Pending';
            }

            return (
              <div
                key={record.id}
                className={`rounded-2xl border border-black/[0.08] p-4 space-y-2.5 bg-white shadow-2xs ${
                  record.status === 'overdue'
                    ? 'border-red-200 bg-red-50/20'
                    : isPartiallyPaid
                    ? 'border-amber-200 bg-amber-50/10'
                    : ''
                }`}
              >
                {/* 1. Inst. # & 4. Status */}
                <div className="flex items-center justify-between border-b border-black/[0.05] pb-2">
                  <div className="font-bold text-[#151914] text-sm">
                    {getFeeTypeBadge(record)}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badgeClass}`}
                  >
                    <Icon className="w-3 h-3" />
                    <span className="capitalize">{statusLabel}</span>
                  </span>
                </div>

                {/* 2. Due Date & 3. Amount */}
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#6B7462] block tracking-wider">Due Date</span>
                    <span className="text-[#151914] font-medium mt-0.5 block">{cleanDate(record.dueDate)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-[#6B7462] block tracking-wider">Amount</span>
                    <div className="font-bold text-sm text-[#151914] mt-0.5">{formatPKR(record.amount)}</div>
                    {isPartiallyPaid && (
                      <div className="text-[10px] font-semibold text-amber-800 mt-0.5">
                        Paid: {formatPKR(paid)} • Left: {formatPKR(Math.max(0, amt - paid))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 5. Paid Date & 6. Receipt Ref */}
                <div className="flex items-center justify-between text-xs border-t border-black/[0.05] pt-2 text-[#6B7462]">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#6B7462] block tracking-wider">Paid Date</span>
                    <span className="text-[#151914] font-medium">{cleanDate(record.paidDate) || '—'}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-[#6B7462] block tracking-wider">Receipt Ref</span>
                    <span className="font-mono text-[11px] text-[#151914] font-semibold">{record.transactionRef || '—'}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Table (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#FAF9F5] border-b border-black/[0.06] text-[#6B7462] font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3.5 px-4">Inst. / Bill #</th>
                <th className="py-3.5 px-4">Due Date</th>
                <th className="py-3.5 px-4">Amount</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Paid Date</th>
                <th className="py-3.5 px-4">Receipt Ref</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {schedule.map((record) => {
                let badgeClass = 'bg-black/5 text-[#6B7462] border-black/10';
                let Icon = Clock;
                let statusLabel: string = record.status;

                const paid = Number(record.paidAmount || 0);
                const amt = Number(record.amount || 0);
                const isPartiallyPaid = record.status === 'partially_paid' || (paid > 0 && paid < amt);
                const isPaid = (record.status === 'paid' || paid >= amt) && !isPartiallyPaid;

                if (isPaid) {
                  badgeClass = 'bg-[#EAF0E7] text-[#43612B] border-[#43612B]/20';
                  Icon = Check;
                  statusLabel = 'Paid';
                } else if (isPartiallyPaid) {
                  badgeClass = 'bg-amber-50 text-amber-800 border-amber-300';
                  Icon = Clock;
                  statusLabel = 'Partially Paid';
                } else if (record.status === 'overdue') {
                  badgeClass = 'bg-red-50 text-red-700 border-red-200';
                  Icon = AlertCircle;
                  statusLabel = 'Overdue';
                } else {
                  statusLabel = 'Pending';
                }

                return (
                  <tr
                    key={record.id}
                    className={`hover:bg-black/[0.01] transition-colors ${
                      record.status === 'overdue' ? 'bg-red-50/40' : isPartiallyPaid ? 'bg-amber-50/20' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4 font-bold text-[#151914]">
                      {getFeeTypeBadge(record)}
                    </td>
                    <td className="py-3.5 px-4 text-[#151914] font-medium">
                      {cleanDate(record.dueDate)}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-[#151914]">
                      <div>{formatPKR(record.amount)}</div>
                      {isPartiallyPaid && (
                        <div className="text-[10px] font-semibold text-amber-800 mt-0.5">
                          Paid: {formatPKR(paid)} &bull; Left: {formatPKR(Math.max(0, amt - paid))}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badgeClass}`}
                      >
                        <Icon className="w-3 h-3" />
                        <span className="capitalize">{statusLabel}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-[#6B7462]">
                      {cleanDate(record.paidDate) || '—'}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-[#6B7462]">
                      {record.transactionRef || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
          </>
        )}
      </div>
    </div>
  );
};

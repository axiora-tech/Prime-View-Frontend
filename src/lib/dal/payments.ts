import { PaymentRecord, PaymentStatus, PaymentType } from '../mock/types';
import { requireMemberSession } from './auth';
import { handleMemberSessionExpired } from './auth';
import { apiGet } from '../api';
import { computePlotLedger } from '../ledger/plotLedger';
import { fetchWith60sCache, setCache } from './apiCache';
import { getMemberRawPlots } from './plots';
import { sortLedgerBills } from '../utils/ledgerSort';

export interface HeldPlotInfo {
  plotId: string;
  plotNumber: string;
  blockId: string;
  blockName: string;
  size: string;
  status: 'held_pending_plan';
}

export interface PlotPaymentSchedule {
  plotId: string;
  plotNumber: string;
  blockId: string;
  blockName: string;
  size: string;
  paymentType: PaymentType;
  totalPrice: number;
  paidAmount: number;
  remainingBalance: number;
  percentSettled?: number;
  downpaymentFee?: PaymentRecord;
  installmentPlan?: import('../mock/types').InstallmentPlanConfig;
  schedule: PaymentRecord[];
}

export interface PaymentTransaction {
  id: string;
  date: string;
  plotId: string;
  plotNumber: string;
  description: string;
  amount: number;
  status: PaymentStatus;
  transactionRef?: string;
}

export async function getMemberRawPayments(
  token: string,
  customerId: string,
  plotIdOrSignal?: string | AbortSignal,
  maybeSignal?: AbortSignal
): Promise<any[]> {
  let plotId: string | undefined;
  let signal: AbortSignal | undefined;

  if (typeof plotIdOrSignal === 'string') {
    plotId = plotIdOrSignal;
    signal = maybeSignal;
  } else if (plotIdOrSignal && typeof (plotIdOrSignal as any).aborted === 'boolean') {
    signal = plotIdOrSignal as AbortSignal;
  } else {
    signal = maybeSignal;
  }

  const normalizedPlotId = plotId && plotId !== 'all' ? plotId.trim() : 'all';
  const cacheKey = `/me/payments:${customerId}:${normalizedPlotId}`;

  return fetchWith60sCache(
    cacheKey,
    async () => {
      const query = normalizedPlotId !== 'all' ? `?plotId=${encodeURIComponent(normalizedPlotId)}` : '';
      const paymentsRes = await apiGet<any[]>(`/me/payments${query}`, token);

      if (!paymentsRes.ok) {
        if (paymentsRes.error === 'REQUEST_ABORTED') {
          throw new Error('REQUEST_ABORTED');
        }
        if (paymentsRes.status === 401) {
          handleMemberSessionExpired();
          throw new Error('MEMBER_SESSION_EXPIRED');
        }
        // Other failure: throw so caller keeps existing data and nothing is cached
        throw new Error(paymentsRes.error || 'FETCH_FAILED');
      }

      const data = Array.isArray(paymentsRes.data) ? paymentsRes.data : [];
      if (normalizedPlotId === 'all') {
        setCache(`/me/payments:${customerId}`, data);
      }
      return data;
    },
    signal
  );
}

export async function getPaymentSchedule(
  plotId?: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; data: PlotPaymentSchedule[]; heldPlots: HeldPlotInfo[]; error?: string }> {
  try {
    const session = requireMemberSession();

    const [plotsData, paymentsData] = await Promise.all([
      getMemberRawPlots(session.token, session.customerId, signal),
      getMemberRawPayments(session.token, session.customerId, signal),
    ]);

    const allPayments: any[] = Array.isArray(paymentsData) ? paymentsData : [];
    let plots = Array.isArray(plotsData) ? plotsData : [];

    if (plotId && plotId !== 'all') {
      plots = plots.filter((p) => p.id === plotId || p.plotNumber === plotId);
      if (plots.length === 0) {
        return { ok: false, data: [], heldPlots: [], error: 'NOT_FOUND' };
      }
    }

    const schedules: PlotPaymentSchedule[] = [];
    const heldPlots: HeldPlotInfo[] = [];
    for (const plot of plots) {
      const booking = plot.bookings && plot.bookings.length > 0 ? plot.bookings[0] : null;
      if (!booking) {
        heldPlots.push({
          plotId: plot.id,
          plotNumber: plot.plotNumber || 'Plot',
          blockId: String(plot.blockId || ''),
          blockName: plot.block?.name || plot.blockName || 'Prime View Block',
          size: plot.size || '',
          status: 'held_pending_plan',
        });
        continue;
      }

      const bookingPayments = allPayments
        .filter((p) => p.bookingId === booking.id || p.plotId === plot.id)
        .map((p) => {
          const amt = Number(p.amount) || 0;
          const paid = Number(p.paidAmount) || 0;
          let status = p.status;
          if (paid >= amt && amt > 0) {
            status = 'paid';
          } else if (paid > 0 && paid < amt) {
            status = 'partially_paid';
          }
          return {
            ...p,
            status,
            dueDate: p.dueDate ? String(p.dueDate).split('T')[0] : '',
            paidDate: p.paidDate ? String(p.paidDate).split('T')[0] : undefined,
            amount: amt,
            paidAmount: paid,
          };
        });

      // Plot price payments only
      const plotPricePayments = bookingPayments.filter(
        (p) =>
          p.feeType === 'plot_installment' ||
          p.feeType === 'plot_one_time' ||
          p.feeType === 'plot_downpayment' ||
          p.feeType === 'plot_biannual' ||
          p.feeType === 'plot_possession'
      );

      // Separate held plots BEFORE any balance is calculated so a plot with zero bills shows no amount owed
      if (plotPricePayments.length === 0) {
        heldPlots.push({
          plotId: plot.id,
          plotNumber: plot.plotNumber || 'Plot',
          blockId: String(plot.blockId || ''),
          blockName: plot.block?.name || plot.blockName || 'Prime View Block',
          size: plot.size || '',
          status: 'held_pending_plan',
        });
        continue;
      }

      const downpaymentFee = bookingPayments.find((p) => p.feeType === 'plot_downpayment');

      const effectivePlotPrice = Number(booking.installmentPlan?.totalPayment || plot.price || 0);
      const ledger = computePlotLedger(effectivePlotPrice, bookingPayments);
      const totalPrice = ledger.totalPlotPrice;
      const paidAmount = ledger.totalPaidToDate;
      const remainingBalance = ledger.remainingBalance;

      schedules.push({
        plotId: plot.id,
        plotNumber: plot.plotNumber || 'Plot',
        blockId: String(plot.blockId || ''),
        blockName: plot.block?.name || plot.blockName || 'Prime View Block',
        size: plot.size || '',
        paymentType: booking.paymentType || 'installment',
        totalPrice,
        paidAmount,
        remainingBalance,
        percentSettled: ledger.percentSettled,
        downpaymentFee,
        installmentPlan: booking.installmentPlan,
        schedule: sortLedgerBills(plotPricePayments),
      });
    }

    return { ok: true, data: schedules, heldPlots };
  } catch (err: unknown) {
    if (err instanceof Error && (err.message === 'MEMBER_SESSION_EXPIRED' || err.message === 'UNAUTHORIZED')) {
      if (err.message === 'UNAUTHORIZED') {
        handleMemberSessionExpired();
      }
      return { ok: false, data: [], heldPlots: [], error: 'UNAUTHORIZED' };
    }
    if (err instanceof Error && err.message === 'REQUEST_ABORTED') {
      return { ok: false, data: [], heldPlots: [], error: 'REQUEST_ABORTED' };
    }
    return { ok: false, data: [], heldPlots: [], error: 'FETCH_FAILED' };
  }
}

export async function getPaymentHistory(
  filterPlotId?: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; data: PaymentTransaction[]; error?: string }> {
  try {
    const session = requireMemberSession();

    // Query payments directly using backend plotId filtering (eliminates redundant getMemberRawPlots call)
    const paymentsData = await getMemberRawPayments(
      session.token,
      session.customerId,
      filterPlotId,
      signal
    );

    let payments = Array.isArray(paymentsData) ? paymentsData : [];

    // Filter out obsolete statutory fees
    payments = payments.filter((p) => p.feeType !== 'admission_fee' && p.feeType !== 'share_subscription_fee');

    // Safety guard for plot filtering
    if (filterPlotId && filterPlotId !== 'all') {
      payments = payments.filter((p) => {
        const pPlotId = p.plotId || p.booking?.plotId;
        const pPlotNum = p.plotNumber || p.booking?.plot?.plotNumber;
        return pPlotId === filterPlotId || (pPlotNum && String(pPlotNum) === filterPlotId);
      });
    }

    const transactions: PaymentTransaction[] = [];

    for (const payment of payments) {
      const amt = Number(payment.amount) || 0;
      const paid = Number(payment.paidAmount) || 0;
      const isPaid = (payment.status === 'paid' || paid >= amt) && !(paid > 0 && paid < amt);
      const isPartial = payment.status === 'partially_paid' || (paid > 0 && paid < amt);
      if (isPaid || isPartial || payment.transactionRef) {
        const rawPlotNumber = payment.plotNumber || payment.booking?.plot?.plotNumber;
        const plotNumber = rawPlotNumber ? String(rawPlotNumber) : 'Plot';
        const plotId = payment.plotId || payment.booking?.plotId || '';

        let desc = 'Plot Payment';
        if (payment.feeType === 'plot_downpayment') {
          desc = 'Down Payment';
        } else if (payment.feeType === 'plot_possession') {
          desc = 'Possession Fee';
        } else if (payment.feeType === 'plot_biannual' || String(payment.feeType || '').toLowerCase().includes('biannual')) {
          desc = payment.installmentNumber ? `Bi-Annual #${payment.installmentNumber} Payment` : 'Bi-Annual Payment';
        } else if (payment.feeType === 'plot_installment' && payment.installmentNumber) {
          desc = `Monthly #${payment.installmentNumber} Payment`;
        } else if (payment.feeType === 'plot_one_time') {
          desc = 'Full Payment';
        } else {
          desc = 'Plot Payment';
        }

        if (isPartial) {
          desc += ' (Partial)';
        }

        const rawDate = payment.paidDate || payment.dueDate || new Date().toISOString();
        const displayAmount = isPartial
          ? Number(payment.paidAmount)
          : Number(payment.paidAmount) || Number(payment.amount) || 0;

        transactions.push({
          id: payment.id,
          date: String(rawDate).split('T')[0],
          plotId,
          plotNumber,
          description: desc,
          amount: displayAmount,
          status: payment.status as PaymentStatus,
          transactionRef: payment.transactionRef,
        });
      }
    }

    transactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return { ok: true, data: transactions };
  } catch (err: unknown) {
    if (err instanceof Error && (err.message === 'MEMBER_SESSION_EXPIRED' || err.message === 'UNAUTHORIZED')) {
      if (err.message === 'UNAUTHORIZED') {
        handleMemberSessionExpired();
      }
      return { ok: false, data: [], error: 'UNAUTHORIZED' };
    }
    if (err instanceof Error && err.message === 'REQUEST_ABORTED') {
      return { ok: false, data: [], error: 'REQUEST_ABORTED' };
    }
    return { ok: false, data: [], error: 'FETCH_FAILED' };
  }
}

export interface BookingProgressData {
  paymentType: PaymentType;
  percent: number;
  paidInstallments?: number;
  totalInstallments?: number;
  paidAmount: number;
  totalAmount: number;
  remainingAmount: number;
  isCompleted: boolean;
}

export function getBookingProgress(_bookingId: string): BookingProgressData {
  return {
    paymentType: 'installment',
    percent: 0,
    paidAmount: 0,
    totalAmount: 0,
    remainingAmount: 0,
    isCompleted: false,
  };
}

export function getCustomerPortfolioProgress(_customerId: string): {
  totalPlots: number;
  totalVolume: number;
  totalPaid: number;
  overallPercent: number;
} {
  return {
    totalPlots: 0,
    totalVolume: 0,
    totalPaid: 0,
    overallPercent: 0,
  };
}

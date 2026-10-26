import { sortLedgerBills } from './ledgerSort';

export const STANDARD_INSTALLMENT_PLAN = {
  DOWN_PAYMENT_PERCENT: 25,
  BIANNUAL_PERCENT: 28.8,
  POSSESSION_PERCENT: 8,
  MONTHLY_PERCENT: 38.2,
  DOWN_PAYMENT_BP: 2500,
  BIANNUAL_BP: 2880,
  POSSESSION_BP: 800,
  MONTHLY_BP: 3820,
} as const;

export interface FrontendScheduleRow {
  seq: number;
  feeType: 'plot_downpayment' | 'plot_installment' | 'plot_biannual' | 'plot_possession';
  label: string;
  installmentNumber: number | null;
  year: number;
  dueDate: Date;
  dueDateStr: string;
  amount: number;
  cumulativePaid: number;
  balance: number;
  status: 'paid' | 'pending';
  paidAmount: number;
}

export interface FrontendScheduleResult {
  rows: FrontendScheduleRow[];
  rowCount: number;
  monthlyInstallmentCount: number;
  biannualInstallmentCount: number;
  numberOfInstallments: number;
}

export interface GenerateFrontendScheduleOptions {
  plotPriceRupees: number;
  planYears: number; // 1, 2, 3, 4, or 5
  bookingDate?: Date | string;
  downPaymentPercent?: number; // v2 only (default 25)
  biannualPercent?: number; // v2 only (default 28.8)
  downPaymentBp?: number;
  biannualBp?: number;
  scheduleVersion?: 1 | 2;
}

export function generateFrontendScheduleResult(options: GenerateFrontendScheduleOptions): FrontendScheduleResult {
  const {
    plotPriceRupees,
    planYears,
    bookingDate = new Date(),
    scheduleVersion = 2,
  } = options;

  if (![1, 2, 3, 4, 5].includes(planYears)) {
    throw new Error('Invalid planYears: must be 1, 2, 3, 4, or 5');
  }

  // Parse booking date in Asia/Karachi (UTC+5)
  const bDate = typeof bookingDate === 'string' ? new Date(bookingDate) : bookingDate;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(bDate);
  const bYear = parseInt(parts.find((p) => p.type === 'year')!.value, 10);
  const bMonth = parseInt(parts.find((p) => p.type === 'month')!.value, 10);
  const bDay = parseInt(parts.find((p) => p.type === 'day')!.value, 10);

  const makeUtcNoonDate = (y: number, m: number, d: number) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return new Date(`${y}-${pad(m)}-${pad(d)}T12:00:00.000Z`);
  };

  const pricePaisa = Math.round(plotPriceRupees * 100);

  if (scheduleVersion === 1) {
    // Legacy v1 generator
    const downpaymentPaisa = Math.floor((pricePaisa * 250) / 1000);
    const monthlyPoolPaisa = Math.floor((pricePaisa * 382) / 1000);
    const biannualPoolPaisa = Math.floor((pricePaisa * 288) / 1000);
    const possessionPaisa = pricePaisa - (downpaymentPaisa + monthlyPoolPaisa + biannualPoolPaisa);

    const totalRows = planYears * 12;
    const biannualCount = planYears * 2;
    const monthlyCount = totalRows - 1 - biannualCount - 1;

    const baseMonthlyPaisa = Math.floor(monthlyPoolPaisa / monthlyCount);
    const lastMonthlyPaisa = monthlyPoolPaisa - baseMonthlyPaisa * (monthlyCount - 1);

    const baseBiannualPaisa = Math.floor(biannualPoolPaisa / biannualCount);
    const lastBiannualPaisa = biannualPoolPaisa - baseBiannualPaisa * (biannualCount - 1);

    const schedule: FrontendScheduleRow[] = [];
    let cumulativePaisa = 0;
    let monthlyIdx = 0;
    let biannualIdx = 0;

    for (let r = 1; r <= totalRows; r++) {
      let feeType: 'plot_downpayment' | 'plot_installment' | 'plot_biannual' | 'plot_possession';
      let label: string;
      let installmentNumber: number | null = null;
      let amountPaisa = 0;
      let dueDate: Date;
      const billYear = r === 1 ? 0 : Math.ceil((r - 1) / 12);

      if (r === 1) {
        feeType = 'plot_downpayment';
        label = 'Down payment';
        installmentNumber = 0;
        amountPaisa = downpaymentPaisa;
        dueDate = makeUtcNoonDate(bYear, bMonth, bDay);
      } else {
        const totalMonths = (bMonth - 1) + (r - 1);
        const curYear = bYear + Math.floor(totalMonths / 12);
        const curMonth = (totalMonths % 12) + 1;
        dueDate = makeUtcNoonDate(curYear, curMonth, 1);

        if (r === totalRows) {
          feeType = 'plot_possession';
          label = 'Possession';
          installmentNumber = null;
          amountPaisa = possessionPaisa;
        } else if (r === totalRows - 1 || r % 6 === 0) {
          biannualIdx++;
          feeType = 'plot_biannual';
          label = `Bi-Annual #${biannualIdx}`;
          installmentNumber = biannualIdx;
          amountPaisa = (biannualIdx === biannualCount) ? lastBiannualPaisa : baseBiannualPaisa;
        } else {
          monthlyIdx++;
          feeType = 'plot_installment';
          label = `Monthly installment #${monthlyIdx}`;
          installmentNumber = monthlyIdx;
          amountPaisa = (monthlyIdx === monthlyCount) ? lastMonthlyPaisa : baseMonthlyPaisa;
        }
      }

      cumulativePaisa += amountPaisa;
      schedule.push({
        seq: r,
        feeType,
        label,
        installmentNumber,
        year: billYear,
        dueDate,
        dueDateStr: dueDate.toISOString().split('T')[0],
        amount: amountPaisa / 100,
        cumulativePaid: cumulativePaisa / 100,
        balance: (pricePaisa - cumulativePaisa) / 100,
        status: r === 1 ? 'paid' : 'pending',
        paidAmount: r === 1 ? downpaymentPaisa / 100 : 0,
      });
    }

    return {
      rows: sortLedgerBills(schedule),
      rowCount: totalRows,
      monthlyInstallmentCount: monthlyCount,
      biannualInstallmentCount: biannualCount,
      numberOfInstallments: monthlyCount + biannualCount,
    };
  }

  // v2 configurable generator
  const downBp = options.downPaymentBp !== undefined
    ? options.downPaymentBp
    : Math.round((options.downPaymentPercent ?? STANDARD_INSTALLMENT_PLAN.DOWN_PAYMENT_PERCENT) * 100);
  const biBp = options.biannualBp !== undefined
    ? options.biannualBp
    : Math.round((options.biannualPercent ?? STANDARD_INSTALLMENT_PLAN.BIANNUAL_PERCENT) * 100);
  const possBp = STANDARD_INSTALLMENT_PLAN.POSSESSION_BP;
  const monthlyBp = 10000 - downBp - biBp - possBp;

  const downpaymentPaisa = Math.floor((pricePaisa * downBp) / 10000);
  const biannualPoolPaisa = Math.floor((pricePaisa * biBp) / 10000);
  const possessionPaisa = Math.floor((pricePaisa * possBp) / 10000);
  const monthlyPoolPaisa = pricePaisa - downpaymentPaisa - biannualPoolPaisa - possessionPaisa;

  const totalRows = planYears * 12 + 1;
  const biannualCount = biBp > 0 ? planYears * 2 : 0;
  const monthlyCount = totalRows - 2 - biannualCount;

  const baseMonthlyPaisa = Math.floor(monthlyPoolPaisa / monthlyCount);
  const lastMonthlyPaisa = monthlyPoolPaisa - baseMonthlyPaisa * (monthlyCount - 1);

  const baseBiannualPaisa = biannualCount > 0 ? Math.floor(biannualPoolPaisa / biannualCount) : 0;
  const lastBiannualPaisa = biannualCount > 0 ? biannualPoolPaisa - baseBiannualPaisa * (biannualCount - 1) : 0;

  const schedule: FrontendScheduleRow[] = [];
  let cumulativePaisa = 0;
  let monthlyIdx = 0;
  let biannualIdx = 0;

  for (let r = 1; r <= totalRows; r++) {
    let feeType: 'plot_downpayment' | 'plot_installment' | 'plot_biannual' | 'plot_possession';
    let label: string;
    let installmentNumber: number | null = null;
    let amountPaisa = 0;
    let dueDate: Date;
    const billYear = r === 1 ? 0 : Math.ceil((r - 1) / 12);

    if (r === 1) {
      feeType = 'plot_downpayment';
      label = 'Down payment';
      installmentNumber = 0;
      amountPaisa = downpaymentPaisa;
      dueDate = makeUtcNoonDate(bYear, bMonth, bDay);
    } else {
      const totalMonths = (bMonth - 1) + (r - 1);
      const curYear = bYear + Math.floor(totalMonths / 12);
      const curMonth = (totalMonths % 12) + 1;
      dueDate = makeUtcNoonDate(curYear, curMonth, 1);

      if (r === totalRows) {
        feeType = 'plot_possession';
        label = 'Possession';
        installmentNumber = null;
        amountPaisa = possessionPaisa;
      } else if (biBp > 0 && r % 6 === 0) {
        biannualIdx++;
        feeType = 'plot_biannual';
        label = `Bi-Annual #${biannualIdx}`;
        installmentNumber = biannualIdx;
        amountPaisa = (biannualIdx === biannualCount) ? lastBiannualPaisa : baseBiannualPaisa;
      } else {
        monthlyIdx++;
        feeType = 'plot_installment';
        label = `Monthly installment #${monthlyIdx}`;
        installmentNumber = monthlyIdx;
        amountPaisa = (monthlyIdx === monthlyCount) ? lastMonthlyPaisa : baseMonthlyPaisa;
      }
    }

    cumulativePaisa += amountPaisa;
    schedule.push({
      seq: r,
      feeType,
      label,
      installmentNumber,
      year: billYear,
      dueDate,
      dueDateStr: dueDate.toISOString().split('T')[0],
      amount: amountPaisa / 100,
      cumulativePaid: cumulativePaisa / 100,
      balance: (pricePaisa - cumulativePaisa) / 100,
      status: r === 1 ? 'paid' : 'pending',
      paidAmount: r === 1 ? downpaymentPaisa / 100 : 0,
    });
  }

  return {
    rows: sortLedgerBills(schedule),
    rowCount: totalRows,
    monthlyInstallmentCount: monthlyCount,
    biannualInstallmentCount: biannualCount,
    numberOfInstallments: monthlyCount + biannualCount,
  };
}

export function generateFrontendSchedule(options: GenerateFrontendScheduleOptions): FrontendScheduleRow[] {
  return generateFrontendScheduleResult(options).rows;
}

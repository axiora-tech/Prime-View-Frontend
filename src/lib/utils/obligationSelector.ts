/**
 * Canonical Payment Obligation Selector & Resolution Utilities
 *
 * Implements unified, reliable obligation identification, sorting, and next-actionable
 * bill resolution across:
 * - Member payment notifications (notifications.ts)
 * - Member dashboard cards & alerts (dashboard/page.tsx)
 * - Member payment page next unpaid bill & modals (payments/page.tsx)
 * - Member receipts re-upload & replacement selectors (receipts/page.tsx)
 *
 * Business Rules & Invariants:
 * 1. An obligation is actionable if:
 *    - remaining balance (amount - paidAmount) > 0
 *    - status !== 'cancelled'
 * 2. Fully paid obligations (remaining balance <= 0) are strictly excluded.
 * 3. Partially paid obligations (0 < paidAmount < amount) remain fully actionable.
 * 4. Monthly installments and bi-annual/balloon payments are distinct obligations.
 *    Installment #1 and Bi-Annual #1 are never confused.
 * 5. Established Schedule Order:
 *    Down Payment -> Chronological Due Date -> (If same due date: Monthly before Bi-Annual) -> Installment Number -> Possession last.
 * 6. Calendar dates are parsed strictly to avoid timezone off-by-one shifts.
 */

import { formatDateDDMMYYYY } from './dateFormatter';

export interface ObligationRow {
  id?: string;
  plotId?: string;
  feeType?: string;
  feeTitle?: string;
  label?: string;
  identifier?: string;
  installmentNumber?: number | null;
  amount: number | string;
  paidAmount?: number | string | null;
  dueDate?: string | Date | null;
  status?: string | null;
  paymentType?: string | null;
  paymentKind?: string | null;
  [key: string]: any;
}

export interface ResolvedObligationDisplay {
  feeType: 'plot_downpayment' | 'plot_installment' | 'plot_biannual' | 'plot_possession' | string;
  isBiannual: boolean;
  isDownpayment: boolean;
  isPossession: boolean;
  isMonthly: boolean;
  displayNumber?: number;
  label: string;
  totalAmount: number;
  paidAmount: number;
  remainingBalance: number;
  isPartiallyPaid: boolean;
  isOverdue: boolean;
  daysOverdue: number;
  cleanDueDate?: string;
  formattedDueDate: string;
}

/**
 * Checks whether an obligation represents a Down Payment.
 */
export function isDownpaymentObligation(item: any): boolean {
  if (!item) return false;
  if (item.feeType === 'plot_downpayment') return true;
  const ft = String(item.feeType || '').toLowerCase();
  if (ft.includes('downpayment') || ft.includes('down_payment')) return true;
  const label = String(item.label || item.feeTitle || item.identifier || '').toLowerCase();
  return label.includes('down payment') || label.includes('downpayment');
}

/**
 * Checks whether an obligation represents a Possession fee.
 */
export function isPossessionObligation(item: any): boolean {
  if (!item) return false;
  if (item.feeType === 'plot_possession') return true;
  const ft = String(item.feeType || '').toLowerCase();
  if (ft.includes('possession')) return true;
  const label = String(item.label || item.feeTitle || item.identifier || '').toLowerCase();
  return label.includes('possession');
}

/**
 * Checks whether an obligation represents a Bi-Annual / Half-Yearly payment.
 */
export function isBiannualObligation(item: any): boolean {
  if (!item) return false;
  if (isDownpaymentObligation(item) || isPossessionObligation(item)) return false;
  if (item.feeType === 'plot_biannual') return true;
  const ft = String(item.feeType || '').toLowerCase();
  if (ft.includes('biannual') || ft.includes('bi_annual') || ft.includes('bi-annual')) return true;
  const label = String(item.label || item.feeTitle || item.identifier || '').toLowerCase();
  if (label.includes('bi-annual') || label.includes('biannual') || label.includes('bi_annual')) return true;
  return false;
}

/**
 * Checks whether an obligation represents a Monthly Installment.
 */
export function isMonthlyObligation(item: any): boolean {
  if (!item) return false;
  return !isDownpaymentObligation(item) && !isPossessionObligation(item) && !isBiannualObligation(item);
}

/**
 * Cleanly extracts YYYY-MM-DD string from Date or string without timezone drift.
 */
export function getCleanDateString(d: string | Date | undefined | null): string | null {
  if (!d) return null;
  if (d instanceof Date) {
    if (isNaN(d.getTime())) return null;
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Karachi',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      return formatter.format(d);
    } catch {
      return d.toISOString().split('T')[0];
    }
  }
  const s = String(d).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const t = Date.parse(s);
  if (!isNaN(t)) {
    return getCleanDateString(new Date(t));
  }
  return null;
}

/**
 * Gets today's calendar date string in Asia/Karachi timezone.
 */
export function getKarachiTodayString(): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

/**
 * Determines whether a due date has passed compared to today in Asia/Karachi.
 */
export function isPastDueDate(dueDate: string | Date | undefined | null): boolean {
  const cleanDue = getCleanDateString(dueDate);
  if (!cleanDue) return false;
  const today = getKarachiTodayString();
  return cleanDue < today;
}

/**
 * Calculates days overdue based on calendar date difference in Asia/Karachi.
 */
export function getDaysOverdue(dueDate: string | Date | undefined | null): number {
  const cleanDue = getCleanDateString(dueDate);
  if (!cleanDue) return 0;
  const today = getKarachiTodayString();
  if (cleanDue >= today) return 0;
  const dueMs = Date.parse(`${cleanDue}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  return Math.max(0, Math.floor((todayMs - dueMs) / (1000 * 60 * 60 * 24)));
}

/**
 * Extracts normalized UTC noon timestamp for sorting calendar dates.
 */
function getDueDateSortTimestamp(d: string | Date | undefined | null): number {
  if (!d) return 0;
  const clean = getCleanDateString(d);
  if (clean) {
    const parts = clean.split('-');
    return Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
  }
  if (d instanceof Date) return d.getTime();
  const t = Date.parse(String(d));
  return isNaN(t) ? 0 : t;
}

/**
 * Canonical sort comparator for payment obligations.
 * Ordering rules:
 * 1. Down Payment first.
 * 2. Possession fee last.
 * 3. Schedule sequence (seq) if explicitly present.
 * 4. Chronological by Due Date.
 * 5. Same due date: Follow established schedule sequence:
 *    - Monthly of index N precedes Bi-Annual of index N, while Bi-Annual of index N precedes Monthly of index > N.
 *    - Same type: by installmentNumber ascending.
 * 6. Stable tie-breaker: Record ID.
 */
export function compareObligations(a: ObligationRow, b: ObligationRow): number {
  const isDownA = isDownpaymentObligation(a);
  const isDownB = isDownpaymentObligation(b);
  if (isDownA && !isDownB) return -1;
  if (!isDownA && isDownB) return 1;

  const isPossA = isPossessionObligation(a);
  const isPossB = isPossessionObligation(b);
  if (isPossA && !isPossB) return 1;
  if (!isPossA && isPossB) return -1;

  // 1. Explicit sequence number if present and distinct from schedule generator
  const seqA = typeof a.seq === 'number' && !isNaN(a.seq) ? a.seq : undefined;
  const seqB = typeof b.seq === 'number' && !isNaN(b.seq) ? b.seq : undefined;
  if (seqA !== undefined && seqB !== undefined && seqA !== seqB) {
    return seqA - seqB;
  }

  // 2. Chronological by Due Date
  const timeA = getDueDateSortTimestamp(a.dueDate);
  const timeB = getDueDateSortTimestamp(b.dueDate);
  if (timeA !== timeB) {
    return timeA - timeB;
  }

  // 3. Same due date tie-breaker without hardcoded formula:
  const isBiA = isBiannualObligation(a);
  const isBiB = isBiannualObligation(b);
  if (!isBiA && isBiB) {
    const mNum = typeof a.installmentNumber === 'number' && a.installmentNumber > 0 ? a.installmentNumber : 1;
    const bNum = typeof b.installmentNumber === 'number' && b.installmentNumber > 0 ? b.installmentNumber : 1;
    return mNum <= bNum ? -1 : 1;
  }
  if (isBiA && !isBiB) {
    const bNum = typeof a.installmentNumber === 'number' && a.installmentNumber > 0 ? a.installmentNumber : 1;
    const mNum = typeof b.installmentNumber === 'number' && b.installmentNumber > 0 ? b.installmentNumber : 1;
    return mNum <= bNum ? 1 : -1;
  }

  // Same type on same date: sort by installmentNumber
  const numA = typeof a.installmentNumber === 'number' ? a.installmentNumber : 0;
  const numB = typeof b.installmentNumber === 'number' ? b.installmentNumber : 0;
  if (numA !== numB) {
    return numA - numB;
  }

  // 4. Stable tie-breaker: Record ID
  if (a.id && b.id && a.id !== b.id) {
    return String(a.id).localeCompare(String(b.id));
  }
  return 0;
}

/**
 * Sorts an array of obligations according to the canonical business schedule.
 */
export function sortScheduleObligations<T extends ObligationRow>(bills: T[]): T[] {
  if (!Array.isArray(bills) || bills.length <= 1) return bills ? [...bills] : [];
  return [...bills].sort(compareObligations);
}

/**
 * Determines whether an obligation has an outstanding actionable balance.
 * Actionable if:
 * - not cancelled
 * - total scheduled amount > 0
 * - remaining balance (amount - paidAmount) > 0.009 (greater than zero paisa)
 */
export function isObligationActionable(item: ObligationRow | null | undefined): boolean {
  if (!item) return false;
  if (item.status === 'cancelled') return false;

  const amt = Number(item.amount || 0);
  if (amt <= 0) return false;

  const paid = Number(item.paidAmount || 0);
  const remaining = Math.max(0, amt - paid);
  return remaining > 0.009;
}

/**
 * Resolves the next outstanding actionable obligation from a schedule or array of rows.
 */
export function getNextOutstandingObligation<T extends ObligationRow>(
  scheduleOrRows: { schedule?: T[] } | T[] | null | undefined
): T | null {
  if (!scheduleOrRows) return null;
  const rows: T[] = Array.isArray(scheduleOrRows)
    ? scheduleOrRows
    : Array.isArray((scheduleOrRows as any).schedule)
    ? (scheduleOrRows as any).schedule
    : [];

  if (rows.length === 0) return null;

  const actionable = rows.filter(isObligationActionable);
  if (actionable.length === 0) return null;

  const sorted = sortScheduleObligations(actionable);
  return sorted[0] || null;
}

/**
 * Resolves the display metadata (type, number, label, balance, status) for any obligation.
 */
export function resolveObligationDisplay(
  item: ObligationRow | null | undefined,
  allScheduleRows?: ObligationRow[] | null
): ResolvedObligationDisplay {
  if (!item) {
    return {
      feeType: 'plot_installment',
      isBiannual: false,
      isDownpayment: false,
      isPossession: false,
      isMonthly: true,
      displayNumber: undefined,
      label: 'No unpaid installments',
      totalAmount: 0,
      paidAmount: 0,
      remainingBalance: 0,
      isPartiallyPaid: false,
      isOverdue: false,
      daysOverdue: 0,
      cleanDueDate: undefined,
      formattedDueDate: '—',
    };
  }

  const isDown = isDownpaymentObligation(item);
  const isPoss = isPossessionObligation(item);
  const isBi = isBiannualObligation(item);
  const isMonthly = !isDown && !isPoss && !isBi;

  const totalAmount = Number(item.amount || 0);
  const paidAmount = Number(item.paidAmount || 0);
  const remainingBalance = Math.max(0, totalAmount - paidAmount);
  const isPartiallyPaid = paidAmount > 0.009 && remainingBalance > 0.009;

  const cleanDueDate = getCleanDateString(item.dueDate) || undefined;
  const isOverdue =
    item.status === 'overdue' ||
    (Boolean(cleanDueDate) && isPastDueDate(item.dueDate));
  const daysOverdue = isOverdue ? getDaysOverdue(item.dueDate) : 0;
  const formattedDueDate = item.dueDate ? formatDateDDMMYYYY(item.dueDate) : 'Pending Date';

  let feeType = 'plot_installment';
  let displayNumber: number | undefined = undefined;
  let label = 'Installment';

  const allRows = Array.isArray(allScheduleRows) ? allScheduleRows : [];

  if (isDown) {
    feeType = 'plot_downpayment';
    displayNumber = 0;
    label = 'Down payment';
  } else if (isPoss) {
    feeType = 'plot_possession';
    displayNumber = undefined;
    label = 'Possession fee';
  } else if (isBi) {
    feeType = 'plot_biannual';
    if (allRows.length > 0) {
      const biannuals = sortScheduleObligations(allRows.filter(isBiannualObligation));
      const idx = biannuals.findIndex(
        (x) =>
          (x.id && item.id && x.id === item.id) ||
          (typeof x.seq === 'number' && typeof item.seq === 'number' && x.seq === item.seq) ||
          (x.dueDate && item.dueDate && getDueDateSortTimestamp(x.dueDate) === getDueDateSortTimestamp(item.dueDate))
      );
      displayNumber = idx >= 0 ? idx + 1 : (item.installmentNumber || 1);
    } else {
      displayNumber = item.installmentNumber || 1;
    }
    label = `Bi-Annual #${displayNumber}`;
  } else {
    feeType = 'plot_installment';
    if (allRows.length > 0) {
      const monthlies = sortScheduleObligations(allRows.filter(isMonthlyObligation));
      const idx = monthlies.findIndex(
        (x) =>
          (x.id && item.id && x.id === item.id) ||
          (typeof x.seq === 'number' && typeof item.seq === 'number' && x.seq === item.seq) ||
          (x.dueDate && item.dueDate && getDueDateSortTimestamp(x.dueDate) === getDueDateSortTimestamp(item.dueDate))
      );
      displayNumber = idx >= 0 ? idx + 1 : (item.installmentNumber || 1);
    } else {
      displayNumber = item.installmentNumber || 1;
    }
    label = `Monthly Installment #${displayNumber}`;
  }

  return {
    feeType,
    isBiannual: isBi,
    isDownpayment: isDown,
    isPossession: isPoss,
    isMonthly,
    displayNumber,
    label,
    totalAmount,
    paidAmount,
    remainingBalance,
    isPartiallyPaid,
    isOverdue,
    daysOverdue,
    cleanDueDate,
    formattedDueDate,
  };
}

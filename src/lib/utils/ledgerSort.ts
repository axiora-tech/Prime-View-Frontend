import { compareObligations, sortScheduleObligations } from './obligationSelector';

/**
 * Sorts installment ledger rows by due date for every customer, old and new.
 * - Downpayment stays first.
 * - Possession fee stays last.
 * - Rows are ordered chronologically by due date.
 * - Bi-annual rows sit between monthly rows around their own due date.
 * - Tie-breaker: monthly before bi-annual if due on the same date, then installment number.
 */
export function sortLedgerBills<T extends { feeType?: string; dueDate?: string | Date; installmentNumber?: number | null }>(
  bills: T[]
): T[] {
  if (!Array.isArray(bills) || bills.length <= 1) return bills ? [...bills] : [];
  return [...bills].sort(compareObligations as any);
}

export { compareObligations, sortScheduleObligations };


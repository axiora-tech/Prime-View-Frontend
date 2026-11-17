import { PlotPaymentSchedule } from './payments';
import { formatDateDDMMYYYY } from '../utils/dateFormatter';
import {
  getNextOutstandingObligation,
  resolveObligationDisplay,
  getCleanDateString,
  isPastDueDate,
  getDaysOverdue,
  ObligationRow,
} from '../utils/obligationSelector';

export interface MemberNotification {
  id: string;
  plotId: string;
  plotNumber: string;
  blockId: string;
  blockName: string;
  size: string;
  feeType: string;
  installmentNumber?: number;
  displayNumber?: number;
  amount: number;
  totalAmount: number;
  paidAmount: number;
  dueDate: string;
  rawDueDate?: string;
  notificationDate: string;
  isOverdue: boolean;
  isPartiallyPaid: boolean;
  isRead: boolean;
  title: string;
  message: string;
}

const STORAGE_PREFIX = 'pv_read_notifs_';

function getReadSet(customerId?: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  const key = `${STORAGE_PREFIX}${customerId || 'default'}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveReadSet(set: Set<string>, customerId?: string): void {
  if (typeof window === 'undefined') return;
  const key = `${STORAGE_PREFIX}${customerId || 'default'}`;
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // Non-blocking
  }
}

export function markNotificationAsRead(notificationId: string, customerId?: string): void {
  const readSet = getReadSet(customerId);
  readSet.add(notificationId);
  saveReadSet(readSet, customerId);

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({ type: 'NOTIFICATION_READ', notificationId });
      channel.close();
    } catch {
      // Non-blocking
    }
  }
}

export function markAllNotificationsAsRead(notificationIds: string[], customerId?: string): void {
  const readSet = getReadSet(customerId);
  for (const id of notificationIds) {
    readSet.add(id);
  }
  saveReadSet(readSet, customerId);

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({ type: 'NOTIFICATIONS_ALL_READ' });
      channel.close();
    } catch {
      // Non-blocking
    }
  }
}

export function deriveMemberNotifications(
  schedules: PlotPaymentSchedule[],
  customerId?: string
): { notifications: MemberNotification[]; unreadCount: number } {
  if (!Array.isArray(schedules) || schedules.length === 0) {
    return { notifications: [], unreadCount: 0 };
  }

  const readSet = getReadSet(customerId);
  const notifications: MemberNotification[] = [];

  for (const s of schedules) {
    if (s.paymentType !== 'installment') continue;

    // Use canonical next-outstanding-obligation selector
    const nextItem = getNextOutstandingObligation(s.schedule as ObligationRow[]);
    if (!nextItem) continue;

    const resolved = resolveObligationDisplay(nextItem as ObligationRow, s.schedule as ObligationRow[]);
    const notifId = `notif-${s.plotId}-${nextItem.id || resolved.displayNumber || resolved.feeType}`;
    const feeLabel = resolved.label;

    const title = resolved.isOverdue
      ? `Overdue: ${feeLabel} • Plot ${s.plotNumber}`
      : `Upcoming: ${feeLabel} • Plot ${s.plotNumber}`;

    const formattedAmount = `PKR ${resolved.remainingBalance.toLocaleString()}`;
    const formattedDueDate = resolved.formattedDueDate;

    const message = resolved.isPartiallyPaid
      ? `${feeLabel} for Plot ${s.plotNumber} (${s.blockName}) has a remaining balance of ${formattedAmount} due on ${formattedDueDate} (PKR ${resolved.paidAmount.toLocaleString()} of PKR ${resolved.totalAmount.toLocaleString()} paid).`
      : resolved.isOverdue
      ? `${feeLabel} for Plot ${s.plotNumber} (${s.blockName}) of ${formattedAmount} is overdue since ${formattedDueDate}${resolved.daysOverdue > 0 ? ` (${resolved.daysOverdue} ${resolved.daysOverdue === 1 ? 'day' : 'days'} overdue)` : ''}.`
      : `${feeLabel} for Plot ${s.plotNumber} (${s.blockName}) of ${formattedAmount} is due on ${formattedDueDate}.`;

    const isRead = readSet.has(notifId);

    notifications.push({
      id: notifId,
      plotId: s.plotId,
      plotNumber: s.plotNumber,
      blockId: s.blockId,
      blockName: s.blockName,
      size: s.size,
      feeType: resolved.feeType,
      installmentNumber: resolved.displayNumber || (nextItem.installmentNumber as number) || 1,
      displayNumber: resolved.displayNumber,
      amount: resolved.remainingBalance,
      totalAmount: resolved.totalAmount,
      paidAmount: resolved.paidAmount,
      dueDate: formattedDueDate,
      rawDueDate: resolved.cleanDueDate || (nextItem.dueDate ? String(nextItem.dueDate) : undefined),
      notificationDate: formattedDueDate !== '—' && formattedDueDate !== 'Pending Date' ? formattedDueDate : formatDateDDMMYYYY(new Date()),
      isOverdue: resolved.isOverdue,
      isPartiallyPaid: resolved.isPartiallyPaid,
      isRead,
      title,
      message,
    });
  }

  // Sort: Overdue first, then by due date timestamp ascending
  notifications.sort((a, b) => {
    if (a.isOverdue && !b.isOverdue) return -1;
    if (!a.isOverdue && b.isOverdue) return 1;
    const timeA = a.rawDueDate ? new Date(a.rawDueDate).getTime() : 0;
    const timeB = b.rawDueDate ? new Date(b.rawDueDate).getTime() : 0;
    return timeA - timeB;
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  return { notifications, unreadCount };
}

export function getUnreadNotificationsCount(
  schedules: PlotPaymentSchedule[],
  customerId?: string
): number {
  const { unreadCount } = deriveMemberNotifications(schedules, customerId);
  return unreadCount;
}

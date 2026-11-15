import { PlotPaymentSchedule } from './payments';
import { formatDateDDMMYYYY } from '../utils/dateFormatter';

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
  const today = new Date().toISOString().split('T')[0];
  const eligibleTypes = ['plot_downpayment', 'plot_installment', 'plot_biannual', 'plot_possession'];
  const notifications: MemberNotification[] = [];

  for (const s of schedules) {
    if (s.paymentType !== 'installment') continue;

    // Filter unpaid / partially paid plot price obligations
    const pendingItems = (s.schedule || [])
      .filter((item) => {
        if (!eligibleTypes.includes(item.feeType)) return false;
        const paid = Number(item.paidAmount || 0);
        const amt = Number(item.amount || 0);
        return paid < amt;
      })
      .sort((a, b) => {
        if (a.feeType === 'plot_downpayment' && b.feeType !== 'plot_downpayment') return -1;
        if (b.feeType === 'plot_downpayment' && a.feeType !== 'plot_downpayment') return 1;
        if (a.feeType === 'plot_possession' && b.feeType !== 'plot_possession') return 1;
        if (b.feeType === 'plot_possession' && a.feeType !== 'plot_possession') return -1;
        const cmp = String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
        if (cmp !== 0) return cmp;
        return (a.installmentNumber || 0) - (b.installmentNumber || 0);
      });

    if (pendingItems.length === 0) continue;

    // The next actionable bill for this specific plot
    const nextItem = pendingItems[0];
    const notifId = `notif-${s.plotId}-${nextItem.id || nextItem.installmentNumber || nextItem.feeType}`;
    const remainingDue = Math.max(0, Number(nextItem.amount) - Number(nextItem.paidAmount || 0));
    const isItemOverdue =
      nextItem.status === 'overdue' ||
      (Boolean(nextItem.dueDate) && String(nextItem.dueDate).split('T')[0] < today);

    const isBiannualItem = (item: any) =>
      item?.feeType === 'plot_biannual' ||
      String(item?.feeType || '').toLowerCase().includes('biannual') ||
      String(item?.label || '').toLowerCase().includes('bi-annual') ||
      String(item?.label || '').toLowerCase().includes('biannual');

    const isItemBiannual = isBiannualItem(nextItem);
    let displayNumber = nextItem.installmentNumber || 1;
    if (isItemBiannual) {
      const biannualRecords = s.schedule
        .filter(isBiannualItem)
        .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
      const bIdx = biannualRecords.findIndex(
        (item) => (item.id && item.id === nextItem.id) || item.dueDate === nextItem.dueDate
      );
      displayNumber = bIdx >= 0 ? bIdx + 1 : (nextItem.installmentNumber || 1);
    }

    const isItemPartial =
      Number(nextItem.paidAmount || 0) > 0 &&
      Number(nextItem.paidAmount || 0) < Number(nextItem.amount);

    const feeLabel =
      nextItem.feeType === 'plot_downpayment'
        ? 'Down payment'
        : nextItem.feeType === 'plot_possession'
        ? 'Possession fee'
        : isItemBiannual
        ? `Bi-Annual #${displayNumber}`
        : `Monthly Installment #${displayNumber}`;

    const title = isItemOverdue
      ? `Overdue: ${feeLabel} • Plot ${s.plotNumber}`
      : `Upcoming: ${feeLabel} • Plot ${s.plotNumber}`;

    const formattedAmount = `PKR ${remainingDue.toLocaleString()}`;
    const formattedDueDate = nextItem.dueDate ? formatDateDDMMYYYY(nextItem.dueDate) : 'Pending Date';

    const message = isItemPartial
      ? `${feeLabel} for Plot ${s.plotNumber} (${s.blockName}) has a remaining balance of ${formattedAmount} due on ${formattedDueDate} (PKR ${Number(
          nextItem.paidAmount || 0
        ).toLocaleString()} of PKR ${Number(nextItem.amount).toLocaleString()} paid).`
      : `${feeLabel} for Plot ${s.plotNumber} (${s.blockName}) of ${formattedAmount} is ${
          isItemOverdue ? 'overdue since' : 'due on'
        } ${formattedDueDate}.`;

    const isRead = readSet.has(notifId);

    notifications.push({
      id: notifId,
      plotId: s.plotId,
      plotNumber: s.plotNumber,
      blockId: s.blockId,
      blockName: s.blockName,
      size: s.size,
      feeType: isItemBiannual ? 'plot_biannual' : nextItem.feeType,
      installmentNumber: nextItem.installmentNumber || 1,
      displayNumber,
      amount: remainingDue,
      totalAmount: Number(nextItem.amount),
      paidAmount: Number(nextItem.paidAmount || 0),
      dueDate: formattedDueDate,
      rawDueDate: nextItem.dueDate ? String(nextItem.dueDate) : undefined,
      notificationDate: nextItem.dueDate ? formatDateDDMMYYYY(nextItem.dueDate) : formatDateDDMMYYYY(new Date()),
      isOverdue: isItemOverdue,
      isPartiallyPaid: isItemPartial,
      isRead,
      title,
      message,
    });
  }

  // Sort: Overdue first, then by due date ascending
  notifications.sort((a, b) => {
    if (a.isOverdue && !b.isOverdue) return -1;
    if (!a.isOverdue && b.isOverdue) return 1;
    return String(a.rawDueDate || '').localeCompare(String(b.rawDueDate || ''));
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

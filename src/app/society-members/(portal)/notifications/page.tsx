'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { MemberHeader } from '@/components/member-portal/MemberHeader';
import { useMemberStore } from '@/lib/store/useMemberStore';
import {
  deriveMemberNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  MemberNotification,
} from '@/lib/dal/notifications';
import {
  Bell,
  CheckCircle2,
  AlertCircle,
  Clock,
  ArrowRight,
  CheckCheck,
  Building2,
  Calendar,
  CreditCard,
  Filter,
  XCircle,
  RefreshCw,
} from 'lucide-react';

export default function MemberNotificationsPage() {
  const { profile, schedules, fetchPayments, isLoading, paymentsLoading, fetchError } = useMemberStore();
  const [activeFilter, setActiveFilter] = useState<'all' | 'unread' | 'overdue'>('all');
  const [selectedPlotId, setSelectedPlotId] = useState<string>('all');
  const [readVersion, setReadVersion] = useState(0);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // Real-time synchronization for read state updates
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const channel = new BroadcastChannel('prime-view-sync');

    channel.onmessage = (event) => {
      const data = event.data;
      if (data?.type === 'NOTIFICATION_READ' || data?.type === 'NOTIFICATIONS_ALL_READ') {
        setReadVersion((v) => v + 1);
      }
    };

    return () => {
      channel.close();
    };
  }, []);

  const { notifications, unreadCount } = useMemo(() => {
    return deriveMemberNotifications(schedules, profile?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedules, profile?.id, readVersion]);

  // List of unique plots with notifications for quick plot filtering
  const plotFilters = useMemo(() => {
    const map = new Map<string, { plotId: string; plotNumber: string; blockName: string }>();
    for (const n of notifications) {
      if (!map.has(n.plotId)) {
        map.set(n.plotId, { plotId: n.plotId, plotNumber: n.plotNumber, blockName: n.blockName });
      }
    }
    return Array.from(map.values());
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (selectedPlotId !== 'all' && n.plotId !== selectedPlotId) return false;
      if (activeFilter === 'unread' && n.isRead) return false;
      if (activeFilter === 'overdue' && !n.isOverdue) return false;
      return true;
    });
  }, [notifications, selectedPlotId, activeFilter]);

  const overdueCount = useMemo(() => {
    return notifications.filter((n) => n.isOverdue).length;
  }, [notifications]);

  const handleMarkAsRead = useCallback(
    (notifId: string) => {
      markNotificationAsRead(notifId, profile?.id);
      setReadVersion((v) => v + 1);
    },
    [profile?.id]
  );

  const handleMarkAllAsRead = useCallback(() => {
    const unreadIds = notifications.filter((n) => !n.isRead).map((n) => n.id);
    if (unreadIds.length > 0) {
      markAllNotificationsAsRead(unreadIds, profile?.id);
      setReadVersion((v) => v + 1);
    }
  }, [notifications, profile?.id]);

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      <MemberHeader
        title="Notifications"
        subtitle="Separate installment alerts and payment reminders by plot"
      />

      <main className="px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+5.5rem)] sm:p-6 md:p-8 max-w-5xl w-full mx-auto space-y-4 sm:space-y-6">
        {/* Header Overview Box */}
        <div className="bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-[#EAF0E7] text-[#43612B] flex items-center justify-center font-bold">
                <Bell className="w-4 h-4" />
              </div>
              <h3 className="font-display font-bold text-base sm:text-lg text-[#151914]">
                Installment Alerts
              </h3>
              {unreadCount > 0 ? (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-600 text-white shadow-2xs">
                  {unreadCount} Unread
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                  All Caught Up
                </span>
              )}
              {overdueCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
                  {overdueCount} Overdue
                </span>
              )}
            </div>
            <p className="text-xs text-[#6B7462]">
              Each plot obligation is tracked independently. Review your upcoming or overdue installments per plot below.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all as read</span>
              </button>
            )}
            <span className="px-3 py-1.5 rounded-full bg-[#FAF9F5] border border-black/[0.08] text-xs font-semibold text-[#151914] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#43612B]" />
              <span>{schedules.length} Active Plots</span>
            </span>
          </div>
        </div>

        {/* Counters Summary Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-black/[0.08] shadow-2xs">
            <span className="text-[10px] uppercase font-bold text-[#6B7462] tracking-wider block">
              Total Alerts
            </span>
            <span className="font-display font-bold text-xl sm:text-2xl text-[#151914] mt-1 block">
              {notifications.length}
            </span>
          </div>

          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-black/[0.08] shadow-2xs">
            <span className="text-[10px] uppercase font-bold text-[#6B7462] tracking-wider block">
              Unread
            </span>
            <span className={`font-display font-bold text-xl sm:text-2xl mt-1 block ${unreadCount > 0 ? 'text-amber-600' : 'text-[#43612B]'}`}>
              {unreadCount}
            </span>
          </div>

          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-black/[0.08] shadow-2xs">
            <span className="text-[10px] uppercase font-bold text-[#6B7462] tracking-wider block">
              Overdue
            </span>
            <span className={`font-display font-bold text-xl sm:text-2xl mt-1 block ${overdueCount > 0 ? 'text-rose-600' : 'text-[#4A5347]'}`}>
              {overdueCount}
            </span>
          </div>

          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-black/[0.08] shadow-2xs">
            <span className="text-[10px] uppercase font-bold text-[#6B7462] tracking-wider block">
              Plots with Dues
            </span>
            <span className="font-display font-bold text-xl sm:text-2xl text-[#43612B] mt-1 block">
              {plotFilters.length}
            </span>
          </div>
        </div>

        {/* Filter Controls Bar */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-black/[0.06] shadow-2xs">
          {/* Status Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
            <button
              onClick={() => setActiveFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeFilter === 'all'
                  ? 'bg-[#43612B] text-white shadow-xs'
                  : 'text-[#4A5347] hover:bg-black/5'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              onClick={() => setActiveFilter('unread')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                activeFilter === 'unread'
                  ? 'bg-[#43612B] text-white shadow-xs'
                  : 'text-[#4A5347] hover:bg-black/5'
              }`}
            >
              <span>Unread</span>
              {unreadCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    activeFilter === 'unread' ? 'bg-white/30 text-white' : 'bg-emerald-700 text-white'
                  }`}
                >
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveFilter('overdue')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                activeFilter === 'overdue'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-[#4A5347] hover:bg-black/5'
              }`}
            >
              <span>Overdue</span>
              {overdueCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    activeFilter === 'overdue' ? 'bg-white/30 text-white' : 'bg-rose-600 text-white'
                  }`}
                >
                  {overdueCount}
                </span>
              )}
            </button>
          </div>

          {/* Plot Dropdown Filter for Members with Multiple Plots */}
          {plotFilters.length > 1 && (
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Filter className="w-3.5 h-3.5 text-[#6B7462] shrink-0" />
              <select
                value={selectedPlotId}
                onChange={(e) => setSelectedPlotId(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold border border-black/10 rounded-xl bg-[#FAF9F7] text-[#151914] focus:ring-2 focus:ring-[#43612B] w-full sm:w-auto"
              >
                <option value="all">All Plots ({plotFilters.length})</option>
                {plotFilters.map((p) => (
                  <option key={p.plotId} value={p.plotId}>
                    Plot {p.plotNumber} ({p.blockName})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Notifications List */}
        {(isLoading || paymentsLoading) && schedules.length === 0 ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-3 animate-pulse">
                <div className="h-4 w-48 bg-slate-200 rounded" />
                <div className="h-3 w-3/4 bg-slate-100 rounded" />
                <div className="h-8 w-32 bg-slate-100 rounded-xl" />
              </div>
            ))}
          </div>
        ) : fetchError && schedules.length === 0 ? (
          <div className="bg-white rounded-3xl border border-red-200/80 p-8 sm:p-14 text-center space-y-3 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-500 flex items-center justify-center mx-auto">
              <XCircle className="w-7 h-7" />
            </div>
            <h4 className="font-display font-bold text-lg text-[#151914]">
              Could Not Load Notifications
            </h4>
            <p className="text-xs text-[#6B7462] max-w-md mx-auto leading-relaxed">
              {fetchError}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => fetchPayments()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#43612B] text-white text-xs font-bold hover:bg-[#344c22] transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="bg-white rounded-3xl border border-black/[0.08] p-8 sm:p-14 text-center space-y-3 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF0E7] text-[#43612B] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h4 className="font-display font-bold text-lg text-[#151914]">
              {activeFilter === 'unread'
                ? 'No Unread Notifications'
                : activeFilter === 'overdue'
                ? 'No Overdue Installments'
                : 'All Plots Up to Date'}
            </h4>
            <p className="text-xs text-[#6B7462] max-w-md mx-auto leading-relaxed">
              {activeFilter === 'unread'
                ? 'You have caught up with all your payment alerts.'
                : activeFilter === 'overdue'
                ? 'Great news! None of your property files have overdue installment payments.'
                : 'There are no pending installment reminders for your registered properties.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredNotifications.map((notif) => {
              return (
                <div
                  key={notif.id}
                  onClick={() => !notif.isRead && handleMarkAsRead(notif.id)}
                  className={`bg-white rounded-2xl border p-4 sm:p-5 transition-all shadow-xs hover:shadow-md ${
                    notif.isOverdue
                      ? 'border-rose-300 bg-rose-50/30'
                      : notif.isRead
                      ? 'border-black/[0.08]'
                      : 'border-[#43612B]/40 bg-emerald-50/15'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-black/[0.06]">
                    {/* Plot Badge & Title */}
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-[#EAF0E7] text-[#43612B] border border-[#43612B]/20">
                        Plot {notif.plotNumber}
                      </span>
                      <span className="text-xs font-semibold text-[#151914]">
                        {notif.blockName} • {notif.size}
                      </span>
                      {notif.isOverdue ? (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-300 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" />
                          <span>Overdue Alert</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>Upcoming Alert</span>
                        </span>
                      )}
                      {notif.isPartiallyPaid && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300">
                          Partially Paid
                        </span>
                      )}
                    </div>

                    {/* Unread indicator / Notification Date */}
                    <div className="flex items-center gap-2.5">
                      <span className="text-[11px] text-[#6B7462]">
                        Issued: {notif.notificationDate}
                      </span>
                      {!notif.isRead ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white">
                          New
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#6B7462] flex items-center gap-1">
                          <CheckCheck className="w-3 h-3 text-[#43612B]" />
                          <span>Read</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="py-3 text-xs text-[#4A5347] leading-relaxed space-y-1">
                    <p className="text-sm font-bold text-[#151914]">{notif.title}</p>
                    <p>{notif.message}</p>
                  </div>

                  {/* Obligation Breakdown & CTA */}
                  <div className="pt-3 border-t border-black/[0.06] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[#FAF9F5] -mx-4 sm:-mx-5 -mb-4 sm:-mb-5 p-3 sm:px-5 rounded-b-2xl">
                    <div className="flex items-center gap-4 text-xs">
                      <div>
                        <span className="text-[#6B7462] block text-[10px] uppercase font-bold">Amount Due</span>
                        <span className="font-mono font-bold text-sm text-[#151914]">
                          PKR {notif.amount.toLocaleString()}
                        </span>
                      </div>
                      <div className="border-l border-black/10 pl-4">
                        <span className="text-[#6B7462] block text-[10px] uppercase font-bold">Due Date</span>
                        <span className="font-medium text-[#151914] flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-[#43612B]" />
                          <span>{notif.dueDate}</span>
                        </span>
                      </div>
                    </div>

                    <Link
                      href={`/society-members/payments?plot=${notif.plotId}`}
                      onClick={() => handleMarkAsRead(notif.id)}
                      className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all shadow-xs w-full sm:w-auto ${
                        notif.isOverdue
                          ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20'
                          : 'bg-[#43612B] hover:bg-[#365222] text-white shadow-[#43612B]/20'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Upload Receipt / Pay for Plot {notif.plotNumber}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { siteConfig } from '@/data/site';
import {
  LayoutDashboard,
  Map,
  BookmarkCheck,
  LogOut,
  Layers,
  Users,
  UserPlus,
  FileEdit,
  ScrollText,
  FileCheck,
  FileText,
  X,
  ArrowRight,
  Inbox,
  Send,
} from 'lucide-react';
import { AdminSession } from '@/lib/mock/types';
import { adminLogout, getActiveAdminSession } from '@/lib/dal/adminAuth';
import { getAllBookingRequests, getMyBookingRequests } from '@/lib/dal/booking-requests';
import { getReservations } from '@/lib/dal/reservations';
import { getAdminReceipts } from '@/lib/dal/receipts';

interface AdminSidebarProps {
  session: AdminSession | null;
  isOpen?: boolean;
  onClose?: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ session, isOpen, onClose }) => {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    await adminLogout();
    router.push('/admin/login');
  };

  const [mounted, setMounted] = React.useState(false);
  const [activeSession, setActiveSession] = React.useState<AdminSession | null>(session || null);

  React.useEffect(() => {
    setMounted(true);
    setActiveSession(session || getActiveAdminSession());
  }, [session]);

  const currentSession = mounted ? activeSession : null;
  const isSuper = currentSession?.role === 'super_admin';
  const isSessionLoading = !mounted;

  const [pendingRequestsCount, setPendingRequestsCount] = React.useState<number>(0);
  const [pendingReservationsCount, setPendingReservationsCount] = React.useState<number>(0);
  const [pendingReceiptsCount, setPendingReceiptsCount] = React.useState<number>(0);

  // Box 1a: View Master Plan (keys: can_view_master_plan)
  // Box 1b: Reserve / Book / Sort Reservations (keys: can_reserve, can_book)
  const canReserveBookSort = isSuper || Boolean(
    currentSession?.permissions?.can_reserve &&
    currentSession?.permissions?.can_book
  );
  const canViewMasterPlan = isSessionLoading || isSuper || Boolean(
    currentSession?.permissions?.can_view_master_plan || currentSession?.permissions?.can_reserve || canReserveBookSort
  );
  const canSortReservations = isSessionLoading || isSuper || Boolean(
    currentSession?.permissions?.can_reserve || canReserveBookSort
  );

  // Box 2: Create Customer Account and View Customer Directory (keys: can_create_customer, can_view_customers)
  const canCustomerBox = isSessionLoading || isSuper || Boolean(
    currentSession?.permissions?.can_create_customer &&
    currentSession?.permissions?.can_view_customers
  );

  // Box 3: View Sales History (keys: can_view_sales_reports, can_view_sales_history)
  const canSalesBox = isSessionLoading || isSuper || Boolean(
    currentSession?.permissions?.can_view_sales_reports &&
    currentSession?.permissions?.can_view_sales_history
  );

  // Box 4: Edit Website Plans
  const canEditContent = isSessionLoading || isSuper || Boolean(currentSession?.permissions?.can_edit_content);

  // Box 5: Receipt Verification
  const canVerifyReceipts = isSessionLoading || isSuper || Boolean(currentSession?.permissions?.can_verify_receipts);

  // Box 5b: Manual Receipts
  const canManualReceipts = isSessionLoading || isSuper || Boolean(currentSession?.permissions?.can_issue_manual_receipts || currentSession?.permissions?.can_verify_receipts);

  // Box 6: View Inventory Overview
  const canViewInventory = isSessionLoading || isSuper || Boolean(currentSession?.permissions?.can_view_inventory);

  // Booking access includes My Booking Requests and approval authority
  const canApproveBookingRequests = mounted && (isSuper || Boolean(currentSession?.permissions?.can_approve_booking_requests) || Boolean(currentSession?.permissions?.can_book && currentSession?.role !== 'sub_admin'));
  const canViewMyBookingRequests = mounted && (isSuper || Boolean(currentSession?.permissions?.can_reserve || canReserveBookSort));

  const refreshCounts = React.useCallback(() => {
    if (!currentSession) return;

    // 1. Booking Requests badge
    if (canApproveBookingRequests) {
      getAllBookingRequests(currentSession, { status: 'pending', pageSize: 1 })
        .then((res) => {
          if (res.ok && res.pendingCount !== undefined) {
            setPendingRequestsCount(res.pendingCount);
          } else if (res.ok && res.total !== undefined) {
            setPendingRequestsCount(res.total);
          }
        })
        .catch(() => {});
    } else if (canReserveBookSort) {
      getMyBookingRequests(currentSession, { status: 'pending', pageSize: 1 })
        .then((res) => {
          if (res.ok && res.pendingCount !== undefined) {
            setPendingRequestsCount(res.pendingCount);
          } else if (res.ok && res.total !== undefined) {
            setPendingRequestsCount(res.total);
          }
        })
        .catch(() => {});
    }

    // 2. Sort Reservations badge (Active pending reservations requiring attention)
    if (canSortReservations) {
      getReservations(currentSession, { status: 'active', pageSize: 1 })
        .then((res) => {
          if (res.ok && typeof res.total === 'number') {
            setPendingReservationsCount(res.total);
          }
        })
        .catch(() => {});
    }

    // 3. Receipt Verification badge (Pending receipts requiring verification)
    if (canVerifyReceipts) {
      getAdminReceipts(currentSession, 'pending', 1, 1)
        .then((res) => {
          if (res.ok && typeof res.totalCount === 'number') {
            setPendingReceiptsCount(res.totalCount);
          }
        })
        .catch(() => {});
    }
  }, [currentSession, isSuper, canViewMyBookingRequests, canSortReservations, canVerifyReceipts]);

  React.useEffect(() => {
    refreshCounts();
  }, [refreshCounts, pathname]);

  // Live synchronization via BroadcastChannel
  React.useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('prime-view-sync');
      channel.onmessage = () => {
        refreshCounts();
      };
    } catch {}

    const handleFocus = () => {
      refreshCounts();
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      if (channel) channel.close();
      window.removeEventListener('focus', handleFocus);
    };
  }, [refreshCounts]);

  const coreNavItems = [
    {
      label: 'Admin Dashboard',
      href: '/admin/dashboard',
      icon: LayoutDashboard,
      iconColor: 'text-emerald-600',
      activeColor: 'bg-emerald-50 text-emerald-950 border-emerald-600',
      active: pathname === '/admin/dashboard',
      visible: true,
    },
    {
      label: 'Master Plan',
      href: '/admin/master-plan',
      icon: Map,
      iconColor: 'text-indigo-600',
      activeColor: 'bg-indigo-50 text-indigo-950 border-indigo-600',
      active: pathname.startsWith('/admin/master-plan'),
      visible: canViewMasterPlan,
    },
    {
      label: 'Inventory Overview',
      href: '/admin/inventory',
      icon: Layers,
      iconColor: 'text-teal-600',
      activeColor: 'bg-teal-50 text-teal-950 border-teal-600',
      active: pathname === '/admin/inventory',
      visible: canViewInventory,
    },
    {
      label: 'Sort Reservations',
      href: '/admin/reservations',
      icon: BookmarkCheck,
      iconColor: 'text-amber-600',
      activeColor: 'bg-amber-50 text-amber-950 border-amber-600',
      active: pathname === '/admin/reservations',
      badge: pendingReservationsCount,
      visible: canSortReservations,
    },
    {
      label: 'Customer Directory',
      href: '/admin/customers-directory',
      icon: Users,
      iconColor: 'text-cyan-600',
      activeColor: 'bg-cyan-50 text-cyan-950 border-cyan-600',
      active: pathname === '/admin/customers-directory',
      visible: canCustomerBox,
    },
    {
      label: 'Customer Bookings',
      href: '/admin/customers',
      icon: UserPlus,
      iconColor: 'text-blue-600',
      activeColor: 'bg-blue-50 text-blue-950 border-blue-600',
      active: pathname === '/admin/customers',
      visible: canCustomerBox,
    },
    {
      label: 'Booking Requests',
      href: '/admin/booking-requests',
      icon: Inbox,
      iconColor: 'text-indigo-600',
      activeColor: 'bg-indigo-50 text-indigo-950 border-indigo-600',
      active: pathname === '/admin/booking-requests',
      badge: pendingRequestsCount,
      visible: canApproveBookingRequests,
    },
    {
      label: 'My Booking Requests',
      href: '/admin/my-booking-requests',
      icon: Send,
      iconColor: 'text-indigo-600',
      activeColor: 'bg-indigo-50 text-indigo-950 border-indigo-600',
      active: pathname === '/admin/my-booking-requests',
      badge: pendingRequestsCount,
      visible: !canApproveBookingRequests && canViewMyBookingRequests,
    },
    {
      label: 'Sales History',
      href: '/admin/sales-history',
      icon: ScrollText,
      iconColor: 'text-emerald-600',
      activeColor: 'bg-emerald-50 text-emerald-950 border-emerald-600',
      active: pathname === '/admin/sales-history',
      visible: canSalesBox,
    },
    {
      label: 'Receipt Verification',
      href: '/admin/receipts',
      icon: FileCheck,
      iconColor: 'text-purple-600',
      activeColor: 'bg-purple-50 text-purple-950 border-purple-600',
      active: pathname === '/admin/receipts',
      badge: pendingReceiptsCount,
      visible: canVerifyReceipts,
    },
    {
      label: 'Manual Receipts',
      href: '/admin/manual-receipts',
      icon: FileText,
      iconColor: 'text-teal-600',
      activeColor: 'bg-teal-50 text-teal-950 border-teal-600',
      active: pathname.startsWith('/admin/manual-receipts'),
      visible: canManualReceipts,
    },
    {
      label: 'Content CMS',
      href: '/admin/content',
      icon: FileEdit,
      iconColor: 'text-violet-600',
      activeColor: 'bg-violet-50 text-violet-950 border-violet-600',
      active: pathname === '/admin/content',
      visible: canEditContent,
    },
  ];

  const adminNavItems = [
    {
      label: 'Teams & Access',
      href: '/admin/sub-admins',
      icon: Users,
      iconColor: 'text-rose-600',
      activeColor: 'bg-rose-50 text-rose-950 border-rose-600',
      active: pathname === '/admin/sub-admins',
      visible: isSuper,
    },
    {
      label: 'System Audit Log',
      href: '/admin/audit-log',
      icon: ScrollText,
      iconColor: 'text-slate-700',
      activeColor: 'bg-slate-100 text-slate-950 border-slate-700',
      active: pathname === '/admin/audit-log',
      visible: isSuper,
    },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-40 lg:hidden transition-opacity"
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 lg:w-64 shrink-0 bg-white text-slate-800 flex flex-col border-r border-slate-200/90 select-none h-screen shadow-lg lg:shadow-xs transition-transform duration-300 ease-in-out lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative w-11 h-11 rounded-2xl bg-white border border-slate-200/90 shadow-xs p-1 flex items-center justify-center shrink-0">
              <Image
                src={siteConfig.logoPath}
                alt="Prime View Logo"
                width={36}
                height={36}
                className="object-contain"
                priority
              />
            </div>
            <div>
              <div className="font-serif font-bold text-base tracking-tight text-[#10251E] leading-tight">
                PRIME VIEW
              </div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-emerald-700 mt-0.5">
                Admin Core • Management
              </div>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="lg:hidden w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Core Operations
          </div>
          {coreNavItems.filter((i) => i.visible).map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 ${
                  item.active
                    ? `${item.activeColor} border-l-4 shadow-xs font-bold`
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 ${item.active ? '' : item.iconColor}`} />
                <span>{item.label}</span>
                {Boolean(item.badge && item.badge > 0) && (
                  <span className="ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono bg-amber-500 text-slate-950">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}

          {isSuper && (
            <>
              <div className="pt-5 px-3 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Governance & Audit
              </div>
              {adminNavItems.filter((i) => i.visible).map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 ${
                      item.active
                        ? `${item.activeColor} border-l-4 shadow-xs font-bold`
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${item.active ? '' : item.iconColor}`} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </>
          )}
        </nav>

      {/* Admin Scope Panel (Clickable to /admin/profile) */}
      <div className="p-3.5 border-t border-slate-100 bg-slate-50/50 shrink-0">
        <Link
          href="/admin/profile"
          onClick={onClose}
          className="flex items-center justify-between px-3.5 py-2.5 bg-white border border-slate-200/90 rounded-2xl shadow-xs hover:border-emerald-500 hover:shadow-md transition-all group cursor-pointer"
          title="Open Admin Profile"
        >
          <span className="text-xs font-bold text-slate-800 group-hover:text-emerald-800 transition-colors">
            Profile
          </span>
          <ArrowRight className="w-4 h-4 text-emerald-700 group-hover:translate-x-0.5 transition-transform" />
        </Link>

        {/* Sign Out Button */}
        <button
          onClick={handleLogout}
          className="w-full mt-2.5 flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-200 transition-colors cursor-pointer text-center"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out Admin</span>
        </button>
      </div>
    </aside>
    </>
  );
};

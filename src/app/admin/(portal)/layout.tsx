'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { getActiveAdminSession, getAdminProfile, updateActiveAdminSession, adminLogout } from '@/lib/dal/adminAuth';
import { AdminSession } from '@/lib/mock/types';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { getSupabaseBrowserClient } from '@/lib/supabaseClient';

export default function AdminPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Prevent mouse wheel from inadvertently changing values in number inputs across the admin portal
  useEffect(() => {
    const handleWheel = () => {
      const active = document.activeElement;
      if (
        active &&
        active.tagName === 'INPUT' &&
        (active as HTMLInputElement).type === 'number'
      ) {
        (active as HTMLInputElement).blur();
      }
    };
    window.addEventListener('wheel', handleWheel, { passive: true });
    return () => window.removeEventListener('wheel', handleWheel);
  }, []);

  useEffect(() => {
    const active = getActiveAdminSession();
    if (!active) {
      router.push('/admin/login');
      setAuthChecked(true);
      return;
    }
    setSession(active);
    setAuthChecked(true);

    let isMounted = true;

    const refreshSessionFromProfile = async () => {
      const current = getActiveAdminSession();
      if (!current || !current.token) {
        return;
      }

      // Log out only when the real session expiry time has passed
      const isExpired = Boolean(
        current.expiresAt && typeof current.expiresAt === 'number' && current.expiresAt <= Date.now()
      );
      if (isExpired) {
        if (isMounted) {
          await adminLogout('Your session has expired. Please sign in again.');
          router.push('/admin/login');
        }
        return;
      }

      try {
        const res = await getAdminProfile(current);
        if (!isMounted) return;

        // A failed or slow profile check must not log them out
        if (!res.ok || !res.admin) {
          return;
        }

        const { status, permissions, assignedBlocks, fullName } = res.admin;

        // Log out only when the account is inactive or suspended
        if (status === 'inactive' || status === 'suspended') {
          await adminLogout();
          router.push('/admin/login');
          return;
        }

        // Only update React session state if identity, status, permissions, or assignedBlocks actually changed.
        // Avoiding unnecessary setSession(newObject) prevents tearing down Realtime channels & sidebar counts every 30s.
        const nextFullName = fullName || current.fullName;
        const nextStatus = status || current.status;
        const nextPermissions = (permissions as any) || current.permissions;
        const nextBlocks = assignedBlocks || current.assignedBlocks;

        const hasChanged =
          nextFullName !== current.fullName ||
          nextStatus !== current.status ||
          JSON.stringify(nextPermissions || {}) !== JSON.stringify(current.permissions || {}) ||
          JSON.stringify(nextBlocks || []) !== JSON.stringify(current.assignedBlocks || []);

        if (hasChanged) {
          const updated: AdminSession = {
            ...current,
            fullName: nextFullName,
            status: nextStatus,
            permissions: nextPermissions,
            assignedBlocks: nextBlocks,
            token: current.token,
            expiresAt: current.expiresAt,
          };

          updateActiveAdminSession(updated);
          setSession(updated);
        }
      } catch {
        // Failed or slow profile check must not log them out
      }
    };

    // Initial check on mount to ensure fresh state
    refreshSessionFromProfile();

    // Refresh every 60 seconds
    const intervalId = setInterval(refreshSessionFromProfile, 60000);

    // Refresh when tab becomes visible or receives focus
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshSessionFromProfile();
      }
    };
    const handleFocus = () => {
      refreshSessionFromProfile();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [router]);

  // Supabase Realtime bridge for cross-computer live sync
  useEffect(() => {
    if (!session) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('prime-view-sync');
      }
    } catch {}

    const handleBroadcast = (event: string, payload: any) => {
      if (bc) {
        try {
          bc.postMessage({ type: event, ...payload });
        } catch {}
      }
    };

    // 1. Admin notifications (booking requests, reservation cancellations)
    const adminNotifChannel = supabase.channel('admin_notifications');
    adminNotifChannel
      .on('broadcast', { event: 'BOOKING_REQUEST_CREATED' }, ({ payload }) => handleBroadcast('BOOKING_REQUEST_CREATED', payload))
      .on('broadcast', { event: 'BOOKING_REQUEST_APPROVED' }, ({ payload }) => handleBroadcast('BOOKING_REQUEST_APPROVED', payload))
      .on('broadcast', { event: 'BOOKING_REQUEST_REJECTED' }, ({ payload }) => handleBroadcast('BOOKING_REQUEST_REJECTED', payload))
      .on('broadcast', { event: 'BOOKING_REQUEST_CANCELLED' }, ({ payload }) => handleBroadcast('BOOKING_REQUEST_CANCELLED', payload))
      .on('broadcast', { event: 'RESERVATION_CANCELLED' }, ({ payload }) => handleBroadcast('RESERVATION_CANCELLED', payload))
      .subscribe();

    // 2. Plots channel (plot status, locks, availability)
    const plotsChannel = supabase.channel('plots');
    plotsChannel
      .on('broadcast', { event: 'PLOT_BOOKED' }, ({ payload }) => handleBroadcast('PLOT_BOOKED', payload))
      .on('broadcast', { event: 'PLOT_AVAILABLE' }, ({ payload }) => handleBroadcast('PLOT_AVAILABLE', payload))
      .on('broadcast', { event: 'PLOT_UNLOCKED' }, ({ payload }) => handleBroadcast('PLOT_UNLOCKED', payload))
      .on('broadcast', { event: 'PLOT_STATUS_CHANGED' }, ({ payload }) => handleBroadcast('PLOT_STATUS_CHANGED', payload))
      .subscribe();

    // 3. Receipts channel (submissions, verifications, rejections, cancellations)
    const receiptsChannel = supabase.channel('receipts');
    receiptsChannel
      .on('broadcast', { event: 'RECEIPT_SUBMITTED' }, ({ payload }) => handleBroadcast('RECEIPT_SUBMITTED', payload))
      .on('broadcast', { event: 'RECEIPT_VERIFIED' }, ({ payload }) => handleBroadcast('RECEIPT_VERIFIED', payload))
      .on('broadcast', { event: 'RECEIPT_REJECTED' }, ({ payload }) => handleBroadcast('RECEIPT_REJECTED', payload))
      .on('broadcast', { event: 'RECEIPT_CANCELLED' }, ({ payload }) => handleBroadcast('RECEIPT_CANCELLED', payload))
      .subscribe();

    return () => {
      if (bc) bc.close();
      supabase.removeChannel(adminNotifChannel);
      supabase.removeChannel(plotsChannel);
      supabase.removeChannel(receiptsChannel);
    };
  }, [session]);

  // Send the user to login only when the browser has checked and there is no session
  if (authChecked && !session) {
    return null;
  }

  // Derive header title from pathname
  let pageTitle = '';
  let pageSubtitle = '';
  if (pathname.includes('/admin/dashboard')) {
    pageTitle = 'Dashboard';
    pageSubtitle = 'Society Overview';
  } else if (pathname.includes('/admin/master-plan')) {
    pageTitle = 'Master Plan';
    pageSubtitle = 'Inventory & Plot Grid';
  } else if (pathname.includes('/admin/inventory')) {
    pageTitle = 'Inventory Overview';
    pageSubtitle = 'Category Breakdown & Availability';
  } else if (pathname.includes('/admin/reservations')) {
    pageTitle = 'Sort Reservations';
    pageSubtitle = 'Token Priority & Disputes';
  } else if (pathname.includes('/admin/customers-directory')) {
    pageTitle = 'Customer Directory';
    pageSubtitle = 'Member Dossiers & Compliance Ledger';
  } else if (pathname.includes('/admin/customers')) {
    pageTitle = 'Customer Bookings';
    pageSubtitle = 'Paper Application Form & Accounts';
  } else if (pathname.includes('/admin/sales-history')) {
    pageTitle = 'Sales History';
    pageSubtitle = 'Audit Ledger & Revenue Attribution';
  } else if (pathname.includes('/admin/manual-receipts')) {
    pageTitle = 'Manual Receipts';
    pageSubtitle = 'Direct Issue & Register';
  } else if (pathname.includes('/admin/receipts')) {
    pageTitle = 'Receipt Verification';
    pageSubtitle = 'Payment Approvals & Bank Slips';
  } else if (pathname.includes('/admin/content')) {
    pageTitle = 'Content CMS';
    pageSubtitle = 'Plans & Society Events';
  } else if (pathname.includes('/admin/sub-admins')) {
    pageTitle = 'Teams & Access';
    pageSubtitle = 'Access Delegation & Sector Scopes';
  } else if (pathname.includes('/admin/audit-log')) {
    pageTitle = 'Audit Trail';
    pageSubtitle = 'Activity Logs & Modification Diffs';
  }

  return (
    <div className="h-screen flex overflow-hidden bg-[#F8FAF9] text-slate-900 print:h-auto print:overflow-visible print:bg-white print:block">
      <div className="print:hidden shrink-0">
        <AdminSidebar session={session} isOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      </div>
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden print:h-auto print:overflow-visible print:block">
        <div className="print:hidden">
          <AdminHeader
            session={session}
            title={pageTitle}
            subtitle={pageSubtitle}
            onOpenMobileMenu={() => setMobileOpen(true)}
          />
        </div>
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-6 lg:p-8 bg-[#F4F7F5] print:p-0 print:m-0 print:bg-white print:overflow-visible print:h-auto print:block">
          {children}
        </main>
      </div>
    </div>
  );
}

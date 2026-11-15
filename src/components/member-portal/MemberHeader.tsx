'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { Menu, User, ShieldCheck, Bell } from 'lucide-react';
import { useAuth } from '@/lib/hooks/useAuth';
import { usePortal } from './PortalContext';
import { useMemberStore } from '@/lib/store/useMemberStore';
import { deriveMemberNotifications } from '@/lib/dal/notifications';

interface MemberHeaderProps {
  title: string;
  subtitle?: string;
  onOpenMobileMenu?: () => void;
}

export const MemberHeader: React.FC<MemberHeaderProps> = ({
  title,
  subtitle,
  onOpenMobileMenu,
}) => {
  const { currentUser } = useAuth();
  const portal = usePortal();
  const { openTermsModal, profile, schedules } = useMemberStore();
  const [mounted, setMounted] = React.useState(false);
  const [readVersion, setReadVersion] = useState(0);

  React.useEffect(() => {
    setMounted(true);
  }, []);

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

  const unreadNotifsCount = useMemo(() => {
    return deriveMemberNotifications(schedules, profile?.id).unreadCount;
  }, [schedules, profile?.id, readVersion]);

  const handleOpenMenu = onOpenMobileMenu || portal.openMobileMenu;

  return (
    <header className="bg-[#FAF9F7] border-b border-black/[0.08] px-4 sm:px-8 py-2.5 sm:py-4 sticky top-0 z-30 flex items-center justify-between">
      <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 mr-2">
        <button
          onClick={handleOpenMenu}
          className="lg:hidden w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-black/10 bg-white text-[#151914] hover:bg-black/5 transition-colors shrink-0"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="font-display font-bold text-lg sm:text-2xl text-[#151914] leading-tight truncate">
            {title}
          </h1>
          {subtitle && (
            <p className="text-xs text-[#6B7462] font-medium mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        <Link
          href="/society-members/notifications"
          className="relative w-11 h-11 min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-xl sm:rounded-lg text-[#6B7462] hover:text-[#151914] hover:bg-black/5 transition-colors border border-black/10 sm:border-transparent bg-white sm:bg-transparent"
          aria-label="View notifications"
          title="Installment Notifications"
        >
          <Bell className="w-5 h-5 sm:w-4 sm:h-4 text-[#43612B]" />
          {mounted && unreadNotifsCount > 0 && (
            <span
              id="header-notifications-badge"
              className="absolute -top-1 -right-1 sm:top-0 sm:right-0 px-1.5 py-0.2 text-[9px] font-bold rounded-full bg-amber-600 text-white min-w-[16px] text-center shadow-xs"
            >
              {unreadNotifsCount > 99 ? '99+' : unreadNotifsCount}
            </span>
          )}
        </Link>

        <button
          type="button"
          onClick={openTermsModal}
          title="Click to review Society Terms & Conditions Agreement"
          className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#EAF0E7] hover:bg-[#dbe7d7] border border-[#43612B]/20 text-[#43612B] text-xs font-semibold transition-all cursor-pointer shadow-2xs hover:shadow-xs active:scale-95"
        >
          <ShieldCheck className="w-4 h-4 text-[#43612B]" />
          <span>Verified Member File</span>
        </button>

        <div className="flex items-center gap-2.5 pl-2 border-l border-black/10">
          <div className="relative w-11 h-11 min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 sm:min-w-0 sm:min-h-0 rounded-full bg-[#43612B] text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0 overflow-hidden">
            {profile?.applicantPhotoUrl ? (
              <img
                src={profile.applicantPhotoUrl}
                alt={currentUser?.fullName || 'Member'}
                className="w-full h-full object-cover"
              />
            ) : (
              <User className="w-4 h-4" />
            )}
          </div>
          <div className="hidden md:block text-left" suppressHydrationWarning>
            {mounted && currentUser?.fullName ? (
              <p className="text-xs font-bold text-[#151914] leading-tight">
                {currentUser.fullName}
              </p>
            ) : (
              <span className="inline-block w-24 h-3.5 bg-black/10 animate-pulse rounded" />
            )}
            {mounted && (profile?.membershipNo || (currentUser as any)?.membershipNo) ? (
              <p className="text-[10px] text-[#6B7462] font-mono">{profile?.membershipNo || (currentUser as any)?.membershipNo}</p>
            ) : (
              <span className="inline-block w-16 h-2.5 bg-black/10 animate-pulse rounded mt-0.5" />
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

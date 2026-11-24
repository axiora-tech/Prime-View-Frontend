'use client';

import React, { useState, useCallback } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { siteConfig } from '@/data/site';
import { useAuth } from '@/lib/hooks/useAuth';
import { TurnstileWidget } from '@/components/auth/TurnstileWidget';

import { Shield, ArrowRight, AlertCircle, ArrowLeft, Eye, EyeOff, Ban, Mail, Phone, MapPin } from 'lucide-react';
import { toSafeErrorMessage, NETWORK_ERROR_MESSAGE } from '@/lib/safeError';
import { SOCIETY_CONTACT } from '@/lib/constants/societyContact';

export default function MemberLoginPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAccountSuspended, setIsAccountSuspended] = useState(false);
  const [suspensionReason, setSuspensionReason] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const isTurnstileEnforced = process.env.NEXT_PUBLIC_TURNSTILE_ENFORCE === 'true';
  const { login } = useAuth();
  const router = useRouter();

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const expiredReason = sessionStorage.getItem('pv_member_expired_reason');
      if (expiredReason) {
        setErrorMessage(expiredReason);
        sessionStorage.removeItem('pv_member_expired_reason');
        return;
      }
      const queryMessage = new URLSearchParams(window.location.search).get('message');
      if (queryMessage) {
        setErrorMessage(queryMessage);
      }
    }
  }, []);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken(null);
    setTurnstileResetSignal((prev) => prev + 1);
  }, []);

  const handleTurnstileSuccess = useCallback((token: string) => {
    setTurnstileToken(token);
    setErrorMessage((prev) =>
      prev && prev.toLowerCase().includes('security verification') ? null : prev
    );
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken(null);
    setErrorMessage('Security verification expired. Please complete it again.');
  }, []);

  const handleTurnstileError = useCallback(() => {
    setTurnstileToken(null);
    setErrorMessage('Security verification encountered an error. Please try again.');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    if (!identifier.trim() || !password.trim()) {
      setErrorMessage('Please enter both your username and password.');
      return;
    }

    if (isTurnstileEnforced && !turnstileToken) {
      setErrorMessage('Please complete the security verification challenge.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await login(identifier, password, turnstileToken || undefined);
      if (res.ok) {
        router.push('/society-members/dashboard');
      } else if (res.isSuspended) {
        setIsAccountSuspended(true);
        setSuspensionReason(res.suspensionReason || null);
        resetTurnstile();
      } else {
        const msg = toSafeErrorMessage(res.error || 'Incorrect username or password. Please check your credentials and try again.');
        setErrorMessage(msg);
        resetTurnstile();
      }
    } catch {
      setErrorMessage(NETWORK_ERROR_MESSAGE);
      resetTurnstile();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F7F5] flex flex-col justify-between selection:bg-[#43612B] selection:text-white">
      {/* Top Bar */}
      <div className="p-4 sm:p-6 max-w-6xl w-full mx-auto flex flex-col min-[380px]:flex-row items-start min-[380px]:items-center justify-between gap-2.5">
        <Link
          href="/society-members"
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#6B7462] hover:text-[#151914] transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-[#43612B]" />
          <span>Back to Eligibility Guidelines</span>
        </Link>
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#43612B]" />
          <span className="text-xs font-bold text-[#151914] uppercase tracking-wider">
            Secure Portal
          </span>
        </div>
      </div>

      {/* Main Login Card / Suspended Screen */}
      <div className="flex-1 flex items-center justify-center px-4 py-8">
        {isAccountSuspended ? (
          <div className="max-w-lg w-full bg-white rounded-3xl border border-rose-200 shadow-[0_16px_50px_rgba(225,29,72,0.08)] p-6 sm:p-8 space-y-6 animate-in fade-in zoom-in-95 duration-200">
            {/* Header with Ban Icon and Exact Required Message */}
            <div className="text-center space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto shadow-2xs">
                <Ban className="w-8 h-8" />
              </div>
              <p className="text-base sm:text-lg font-bold text-slate-900 leading-relaxed">
                Your account is suspended. Please contact admin.
              </p>
            </div>

            {/* Administrative Suspension Reason */}
            <div className="bg-rose-50/80 border border-rose-200 rounded-2xl p-4 text-xs space-y-1.5">
              <span className="text-[10px] font-mono font-bold text-rose-700 uppercase tracking-wider block">
                Administrative Suspension Reason:
              </span>
              <p className="text-xs sm:text-sm font-semibold text-rose-950 leading-relaxed">
                &ldquo;{suspensionReason || 'No reason provided by administration.'}&rdquo;
              </p>
            </div>

            {/* Official Society Secretariat Contact */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs text-slate-600 space-y-2">
              <div className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                {SOCIETY_CONTACT.name}
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                <span><strong>Head Office:</strong> {SOCIETY_CONTACT.headOffice}</span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                <span><strong>Site Office:</strong> {SOCIETY_CONTACT.siteOffice}</span>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span><strong>Phones:</strong> {SOCIETY_CONTACT.phones}</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span><strong>Email:</strong>{' '}
                  <a
                    href={`mailto:${SOCIETY_CONTACT.email}`}
                    className="text-[#43612B] hover:text-[#365222] font-semibold underline underline-offset-2"
                  >
                    {SOCIETY_CONTACT.email}
                  </a>
                </span>
              </div>
            </div>

            {/* Action to Return to Sign In */}
            <button
              type="button"
              id="return-to-signin-btn"
              onClick={() => {
                setIsAccountSuspended(false);
                setSuspensionReason(null);
                setErrorMessage(null);
              }}
              className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm tracking-wide shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Return to Sign In</span>
            </button>
          </div>
        ) : (
          <div className="max-w-md w-full bg-white rounded-3xl border border-black/[0.08] shadow-[0_16px_50px_rgba(0,0,0,0.06)] p-8 sm:p-10 space-y-6">
            {/* Brand Header */}
            <div className="text-center space-y-2">
              <div className="relative inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-white border border-black/[0.08] shadow-[0_4px_20px_rgba(0,0,0,0.06)] p-2 mb-1">
                <Image
                  src={siteConfig.logoPath}
                  alt="Prime View Logo"
                  width={64}
                  height={64}
                  className="object-contain"
                  priority
                />
              </div>
              <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#151914]">
                Member Portal
              </h1>
              <p className="text-xs sm:text-sm text-[#6B7462] leading-relaxed">
                Sign in to view your society plot ledger, installment schedule, and verified receipts.
              </p>
            </div>

            {/* Inline Error Alert */}
            {errorMessage && (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-red-800 text-xs animate-shake">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <p className="font-medium leading-relaxed">{errorMessage}</p>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="identifier"
                  className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                >
                  Username
                </label>
                <input
                  id="identifier"
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Username"
                  autoComplete="username"
                  className="w-full px-4 py-3 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] placeholder-[#6B7462]/50 shadow-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="text-xs font-bold text-[#151914] uppercase tracking-wider block"
                  >
                    Password
                  </label>
                </div>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className="w-full px-4 py-3 pr-11 text-xs sm:text-sm border border-black/[0.1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#43612B] bg-white text-[#151914] placeholder-[#6B7462]/50 shadow-xs"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7462] hover:text-[#151914] transition-colors p-1 rounded-lg focus:outline-none cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Cloudflare Turnstile Verification Widget */}
              <TurnstileWidget
                onSuccess={handleTurnstileSuccess}
                onExpire={handleTurnstileExpire}
                onError={handleTurnstileError}
                resetSignal={turnstileResetSignal}
              />

              <button
                type="submit"
                disabled={isSubmitting || (isTurnstileEnforced && !turnstileToken)}
                className="w-full mt-2 min-h-[48px] py-3 px-6 rounded-xl bg-[#43612B] hover:bg-[#365222] disabled:opacity-60 text-white font-bold text-xs sm:text-sm tracking-wide shadow-[0_4px_16px_rgba(67,97,43,0.3)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                    <span>Logging in…</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to Member Portal</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Self-Registration & Forgot Password Restriction (Section 2.2) */}
            <div className="pt-2 text-center text-xs text-[#6B7462] space-y-1 border-t border-black/[0.06]">
              <p className="font-semibold text-[#151914]">
                Self-registration is disabled for society security.
              </p>
              <p>
                Forgot your credentials? Contact your society administrator or the main booking office.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Footer Note */}
      <div className="p-4 text-center text-xs text-[#6B7462]">
        Prime View Co-Operative Housing Society Ltd &bull; Member Access Portal
      </div>
    </div>
  );
}


'use client';

import React, { useEffect, useRef, useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import Script from 'next/script';
import { ShieldAlert, RefreshCw } from 'lucide-react';

export interface TurnstileWidgetRef {
  reset: () => void;
}

export interface TurnstileWidgetProps {
  siteKey?: string;
  onSuccess: (token: string) => void;
  onError?: (errorCode?: string) => void;
  onExpire?: () => void;
  resetSignal?: number;
  className?: string;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        params: {
          sitekey: string;
          callback: (token: string) => void;
          'error-callback'?: (errorCode?: string) => void;
          'expired-callback'?: () => void;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          action?: string;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

export const TurnstileWidget = forwardRef<TurnstileWidgetRef, TurnstileWidgetProps>(
  function TurnstileWidget(
    {
      siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '0x4AAAAAAF5lBBWLDQ0OFBsw',
      onSuccess,
      onError,
      onExpire,
      resetSignal = 0,
      className = '',
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const widgetIdRef = useRef<string | null>(null);
    const [scriptLoaded, setScriptLoaded] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [retryCount, setRetryCount] = useState(0);

    // Keep latest callbacks in a stable ref to prevent re-triggering the render effect
    const callbacksRef = useRef({ onSuccess, onError, onExpire });
    useEffect(() => {
      callbacksRef.current = { onSuccess, onError, onExpire };
    });

    // Detect if window.turnstile is already loaded globally
    useEffect(() => {
      if (typeof window !== 'undefined' && window.turnstile && !scriptLoaded) {
        setScriptLoaded(true);
      }
    }, [scriptLoaded]);

    const resetWidget = useCallback(() => {
      if (typeof window !== 'undefined' && window.turnstile && widgetIdRef.current) {
        try {
          window.turnstile.reset(widgetIdRef.current);
        } catch {
          // If reset throws, ignore safely
        }
      }
    }, []);

    useImperativeHandle(ref, () => ({
      reset: resetWidget,
    }), [resetWidget]);

    // Handle reset signal changes from parent
    useEffect(() => {
      if (resetSignal > 0) {
        resetWidget();
      }
    }, [resetSignal, resetWidget]);

    // Render Turnstile when script is loaded and container is mounted
    useEffect(() => {
      if (!scriptLoaded || !containerRef.current || !siteKey || typeof window === 'undefined' || !window.turnstile) {
        return;
      }

      // Avoid re-rendering if widget is already mounted in this container
      if (widgetIdRef.current) {
        return;
      }

      try {
        const id = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token: string) => {
            callbacksRef.current.onSuccess?.(token);
          },
          'error-callback': (code?: string) => {
            callbacksRef.current.onError?.(code);
          },
          'expired-callback': () => {
            callbacksRef.current.onExpire?.();
          },
          theme: 'light',
          size: 'normal',
          action: 'member_login',
        });
        widgetIdRef.current = id;
      } catch (err) {
        console.error('[Turnstile] Render error:', err);
        setLoadError(true);
      }

      return () => {
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // Safe teardown
          }
          widgetIdRef.current = null;
        }
      };
    }, [scriptLoaded, siteKey, retryCount]);

    const handleRetry = () => {
      setLoadError(false);
      setScriptLoaded(false);
      setRetryCount((prev) => prev + 1);
    };

    return (
      <div className={`w-full flex flex-col items-center justify-center my-2 ${className}`}>
        {/* Cloudflare Turnstile API Script */}
        <Script
          key={`turnstile-script-${retryCount}`}
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onLoad={() => {
            setScriptLoaded(true);
            setLoadError(false);
          }}
          onError={() => {
            setLoadError(true);
          }}
        />

        {/* Turnstile Container */}
        <div
          ref={containerRef}
          className="min-h-[65px] flex items-center justify-center"
          aria-label="Cloudflare Turnstile Security Verification"
        />

        {/* Loading placeholder skeleton before script is ready */}
        {!scriptLoaded && !loadError && (
          <div className="w-[300px] h-[65px] rounded-xl border border-black/[0.08] bg-slate-50/70 flex items-center justify-center text-xs text-[#6B7462] animate-pulse">
            <span>Loading security check…</span>
          </div>
        )}

        {/* Load Error State */}
        {loadError && (
          <div className="p-3 w-full rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Security verification could not load.</span>
            </div>
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}
      </div>
    );
  },
);


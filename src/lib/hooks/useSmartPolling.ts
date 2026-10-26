import { useEffect, useRef, useCallback } from 'react';

export interface UseSmartPollingOptions {
  intervalMs?: number; // Base polling interval in ms (default: 30000)
  jitterRangeMs?: number; // Randomized jitter spread to prevent refresh storms (default: 4000 -> +/- 2000ms)
  enabled?: boolean; // Whether polling is active (e.g., false while user is editing or filtering)
  pauseWhenHidden?: boolean; // Stop polling when document.visibilityState === 'hidden' (default: true)
  onPoll: (signal: AbortSignal) => Promise<void>;
}

/**
 * Intelligent background polling hook.
 *
 * Guarantees:
 * - Maintains 30-second background refresh with randomized jitter to prevent refresh storms.
 * - Pauses polling when the browser tab is hidden/backgrounded.
 * - Resumes immediately when the page becomes visible again.
 * - Cancels in-flight requests on unmount or tab hide.
 * - Prevents overlapping/duplicate polling requests if a previous poll is still in flight.
 */
export function useSmartPolling({
  intervalMs = 30000,
  jitterRangeMs = 4000,
  enabled = true,
  pauseWhenHidden = true,
  onPoll,
}: UseSmartPollingOptions): { refreshNow: () => void } {
  const isRunningRef = useRef<boolean>(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const onPollRef = useRef(onPoll);

  useEffect(() => {
    onPollRef.current = onPoll;
  }, [onPoll]);

  const executePoll = useCallback(async () => {
    if (isRunningRef.current) return;
    isRunningRef.current = true;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await onPollRef.current(controller.signal);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && !controller.signal.aborted) {
        // Safe silent swallow of background refresh error to preserve UI
      }
    } finally {
      isRunningRef.current = false;
    }
  }, []);

  const scheduleNext = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    if (!enabled) return;

    if (pauseWhenHidden && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return; // Do not schedule while tab is hidden
    }

    // Add randomized jitter spread (e.g., 30s +/- 2s = 28s to 32s)
    const jitter = Math.floor(Math.random() * jitterRangeMs) - jitterRangeMs / 2;
    const nextInterval = Math.max(5000, intervalMs + jitter);

    timerRef.current = setTimeout(async () => {
      await executePoll();
      scheduleNext();
    }, nextInterval);
  }, [enabled, intervalMs, jitterRangeMs, pauseWhenHidden, executePoll]);

  // Handle visibility changes
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (enabled) {
          executePoll(); // Refresh immediately on tab return
          scheduleNext();
        }
      } else {
        // Tab hidden: cancel in-flight request and clear schedule
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
        }
        if (timerRef.current) {
          clearTimeout(timerRef.current);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled, executePoll, scheduleNext]);

  // Initial scheduling and unmount cleanup
  useEffect(() => {
    if (enabled) {
      scheduleNext();
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [enabled, scheduleNext]);

  const refreshNow = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    executePoll();
    scheduleNext();
  }, [executePoll, scheduleNext]);

  return { refreshNow };
}

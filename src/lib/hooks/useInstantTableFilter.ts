import { useState, useEffect, useRef, useCallback } from 'react';

export interface InstantTableFilterConfig<TFilters extends Record<string, any>> {
  initialSearch?: string;
  initialFilters: TFilters;
  debounceMs?: number;
  minSearchLength?: number;
  syncToUrl?: boolean;
  onFilterChange?: (
    state: { search: string; filters: TFilters },
    signal: AbortSignal
  ) => void | Promise<void>;
}

/**
 * Utility to sync key-value filters and search to window URL query parameters
 * without causing full Next.js page re-renders or unmounting.
 */
export function syncQueryToUrl(params: Record<string, string | number | boolean | undefined | null>) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    Object.entries(params).forEach(([key, val]) => {
      if (
        val === undefined ||
        val === null ||
        val === '' ||
        val === 'all' ||
        (key === 'page' && (val === 1 || val === '1'))
      ) {
        url.searchParams.delete(key);
      } else {
        url.searchParams.set(key, String(val));
      }
    });
    const newSearch = url.searchParams.toString();
    const newUrl = url.pathname + (newSearch ? `?${newSearch}` : '');
    window.history.replaceState(null, '', newUrl);
  } catch {
    // Ignore history replaceState failures in test/SSR environments
  }
}

/**
 * Read query parameters from URL on initial load / reload.
 */

/**
 * Safely read a single query param from the URL on initial mount / reload.
 */
export function readUrlParam<T extends string | number | boolean = string>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const sp = new URLSearchParams(window.location.search);
    const val = sp.get(key);
    if (val === null) return fallback;
    if (typeof fallback === 'number') {
      const num = Number(val);
      return (isNaN(num) ? fallback : num) as T;
    }
    if (typeof fallback === 'boolean') {
      return (val === 'true') as T;
    }
    return val as T;
  } catch {
    return fallback;
  }
}

export function readQueryFromUrl<T extends Record<string, any>>(defaults: T): T {
  if (typeof window === 'undefined') return defaults;
  try {
    const sp = new URLSearchParams(window.location.search);
    const result: any = { ...defaults };
    for (const key of Object.keys(defaults)) {
      const val = sp.get(key);
      if (val !== null) {
        const defaultVal = defaults[key];
        if (typeof defaultVal === 'number') {
          result[key] = Number(val);
        } else if (typeof defaultVal === 'boolean') {
          result[key] = val === 'true';
        } else {
          result[key] = val;
        }
      }
    }
    return result;
  } catch {
    return defaults;
  }
}

/**
 * Universal hook providing instant table filtering:
 * 1. 250 ms search debounce with a 2-character minimum, with 1-character numeric allowed after debounce.
 * 2. Enter key or Search-button triggers immediate search at any length.
 * 3. Dropdown and status filters apply immediately with no debounce.
 * 4. AbortController lifecycle for every in-flight fetch request.
 * 5. Zero-flicker loading state (keeps previous rows rendered instead of blanking table).
 * 6. Distinct first-load skeleton flag (isInitialLoading) vs background refetching (isRefetching).
 * 7. Automatic two-way URL searchParams synchronization (reading on first load and updating on change).
 */
export function useInstantTableFilter<TFilters extends Record<string, any>>({
  initialSearch = '',
  initialFilters,
  debounceMs = 250,
  minSearchLength = 2,
  syncToUrl = true,
  onFilterChange,
}: InstantTableFilterConfig<TFilters>) {
  // Read initial values from URL if in browser
  const getUrlInitialSearch = () => {
    if (typeof window === 'undefined') return initialSearch;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('search') || sp.get('q') || initialSearch;
  };

  const getUrlInitialFilters = (): TFilters => {
    if (typeof window === 'undefined') return initialFilters;
    return readQueryFromUrl(initialFilters);
  };

  const [searchInput, setSearchInput] = useState<string>(getUrlInitialSearch);
  const [committedSearch, setCommittedSearch] = useState<string>(getUrlInitialSearch);
  const [filters, setFilters] = useState<TFilters>(getUrlInitialFilters);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const abortControllerRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isFirstRender = useRef(true);

  // Generates a clean AbortSignal for the next request, aborting any prior request
  const getAbortSignal = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    return abortControllerRef.current.signal;
  }, []);

  // Update URL whenever committed search or filters change
  useEffect(() => {
    if (!syncToUrl) return;
    syncQueryToUrl({
      search: committedSearch,
      ...filters,
    });
  }, [committedSearch, filters, syncToUrl]);

  // Debounced search with 2-character minimum (numeric-only 1-character allowed after debounce)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const trimmed = searchInput.trim();

    // 2-character minimum check:
    // If length is 1 and NOT a single digit (0-9), do NOT commit search
    const isSingleNonDigit = trimmed.length === 1 && !/^\d$/.test(trimmed);
    if (isSingleNonDigit) {
      return;
    }

    // If length is 0 (cleared), 1-digit, or >= 2 chars, debounce commit
    debounceTimerRef.current = setTimeout(() => {
      setCommittedSearch(trimmed);
    }, debounceMs);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [searchInput, debounceMs, minSearchLength]);

  // Immediate search execution (Enter key or Search button click)
  const triggerImmediateSearch = useCallback((explicitValue?: string) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    const val = (explicitValue !== undefined ? explicitValue : searchInput).trim();
    setCommittedSearch(val);
  }, [searchInput]);

  const handleSearchKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerImmediateSearch();
    }
  }, [triggerImmediateSearch]);

  // When committed search or filters change, notify subscriber with AbortSignal
  useEffect(() => {
    if (!onFilterChange) return;
    const signal = getAbortSignal();
    setLoading(true);

    const maybePromise = onFilterChange(
      { search: committedSearch, filters },
      signal
    );

    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.finally(() => {
        if (!signal.aborted) {
          setLoading(false);
          setHasLoadedOnce(true);
        }
      });
    }
  }, [committedSearch, filters, getAbortSignal, onFilterChange]);

  const updateFilter = useCallback(<K extends keyof TFilters>(key: K, value: TFilters[K]) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    setFilters((prev) => ({
      ...prev,
      [key]: value,
    }));
  }, []);

  const updateFilters = useCallback((updates: Partial<TFilters>) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    setFilters((prev) => ({
      ...prev,
      ...updates,
    }));
  }, []);

  const resetSearch = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    setSearchInput('');
    setCommittedSearch('');
  }, []);

  return {
    searchInput,
    setSearchInput,
    committedSearch,
    setCommittedSearch,
    triggerImmediateSearch,
    handleSearchKeyDown,
    filters,
    setFilters,
    updateFilter,
    updateFilters,
    resetSearch,
    loading,
    setLoading,
    hasLoadedOnce,
    setHasLoadedOnce,
    isInitialLoading: loading && !hasLoadedOnce,
    isRefetching: loading && hasLoadedOnce,
    getAbortSignal,
  };
}

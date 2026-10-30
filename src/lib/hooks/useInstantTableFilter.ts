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
 * Universal hook providing instant table filtering:
 * 1. 250 ms search debounce with a 2-character minimum (discards 1-character keystroke network spam).
 * 2. AbortController lifecycle for every in-flight fetch request.
 * 3. Zero-flicker loading state (keeps previous rows rendered instead of blanking table).
 * 4. Distinct first-load skeleton flag (isInitialLoading) vs background refetching (isRefetching).
 * 5. Automatic two-way URL searchParams synchronization.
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
    const sp = new URLSearchParams(window.location.search);
    const merged = { ...initialFilters };
    for (const key of Object.keys(initialFilters)) {
      const val = sp.get(key);
      if (val !== null) {
        const defaultVal = initialFilters[key];
        if (typeof defaultVal === 'number') {
          (merged as any)[key] = Number(val);
        } else if (typeof defaultVal === 'boolean') {
          (merged as any)[key] = val === 'true';
        } else {
          (merged as any)[key] = val;
        }
      }
    }
    return merged;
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

  // Debounced search with 2-character minimum
  useEffect(() => {
    // Skip on first render if already initialized
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const trimmed = searchInput.trim();

    // 2-character minimum check:
    // If length is 1, do NOT commit search (do not trigger network request)
    if (trimmed.length === 1) {
      return;
    }

    // If length is 0 (cleared) or >= 2, debounce commit
    debounceTimerRef.current = setTimeout(() => {
      setCommittedSearch(trimmed);
    }, debounceMs);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [searchInput, debounceMs, minSearchLength]);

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
    setFilters((prev) => ({
      ...prev,
      [key]: value,
    }));
  }, []);

  const updateFilters = useCallback((updates: Partial<TFilters>) => {
    setFilters((prev) => ({
      ...prev,
      ...updates,
    }));
  }, []);

  const resetSearch = useCallback(() => {
    setSearchInput('');
    setCommittedSearch('');
  }, []);

  return {
    searchInput,
    setSearchInput,
    committedSearch,
    setCommittedSearch,
    filters,
    setFilters,
    updateFilter,
    updateFilters,
    resetSearch,
    loading,
    setLoading,
    hasLoadedOnce,
    setHasLoadedOnce,
    // isInitialLoading: true ONLY on the very first mount before any data arrived
    isInitialLoading: loading && !hasLoadedOnce,
    // isRefetching: true when filtering/searching while previous rows remain visible
    isRefetching: loading && hasLoadedOnce,
    getAbortSignal,
  };
}

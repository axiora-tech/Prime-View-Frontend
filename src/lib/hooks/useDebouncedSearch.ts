import { useState, useEffect, useRef, useCallback } from 'react';

export interface UseDebouncedSearchOptions<T> {
  initialQuery?: string;
  debounceMs?: number; // Recommended: 250-400ms
  minSearchLength?: number; // Minimum characters before searching (default: 2)
  onSearch: (query: string, signal: AbortSignal) => Promise<T>;
  onSuccess?: (data: T) => void;
  onError?: (error: any) => void;
}

export interface UseDebouncedSearchResult<T> {
  input: string;
  setInput: (value: string) => void;
  clearSearch: () => void;
  query: string;
  data: T | null;
  loading: boolean;
  error: string | null;
  hasSearched: boolean;
  isEmpty: boolean;
}

/**
 * Hook for predictable, high-performance search inputs.
 *
 * Guarantees:
 * - Debounces rapid typing by 250-400ms (default 300ms).
 * - Avoids requests on single-character inputs (min length 2, or empty to clear).
 * - Cancels and ignores superseded in-flight searches using AbortController and sequence numbers.
 * - Prevents stale slower responses from overwriting newer search results.
 * - Tracks loading, empty, and error states.
 */
export function useDebouncedSearch<T>({
  initialQuery = '',
  debounceMs = 300,
  minSearchLength = 2,
  onSearch,
  onSuccess,
  onError,
}: UseDebouncedSearchOptions<T>): UseDebouncedSearchResult<T> {
  const [input, setInput] = useState<string>(initialQuery);
  const [query, setQuery] = useState<string>(initialQuery);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState<boolean>(false);

  const seqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const executeSearch = useCallback(
    async (searchQuery: string) => {
      // Cancel any active in-flight search request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const currentSeq = ++seqRef.current;

      setLoading(true);
      setError(null);
      setHasSearched(true);

      try {
        const result = await onSearch(searchQuery, controller.signal);

        // Only process results from the most recent request
        if (currentSeq === seqRef.current) {
          setData(result);
          setLoading(false);
          onSuccess?.(result);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || controller.signal.aborted) {
          // Ignored superseded search
          return;
        }
        if (currentSeq === seqRef.current) {
          const errMsg = err?.message || 'Search failed. Please try again.';
          setError(errMsg);
          setLoading(false);
          onError?.(err);
        }
      }
    },
    [onSearch, onSuccess, onError]
  );

  useEffect(() => {
    const trimmed = input.trim();

    // 1. If input is empty, clear search query immediately
    if (trimmed.length === 0) {
      const timer = setTimeout(() => {
        setQuery('');
        executeSearch('');
      }, debounceMs);
      return () => clearTimeout(timer);
    }

    // 2. Reject inputs below minimum search length (e.g., 1 character)
    if (trimmed.length < minSearchLength) {
      // Do not fire backend query for 1-character input
      return;
    }

    // 3. Debounce valid search inputs
    const timer = setTimeout(() => {
      setQuery(trimmed);
      executeSearch(trimmed);
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [input, debounceMs, minSearchLength, executeSearch]);

  const clearSearch = useCallback(() => {
    setInput('');
    setQuery('');
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    executeSearch('');
  }, [executeSearch]);

  // Determine if result set is empty
  const isEmpty =
    hasSearched &&
    !loading &&
    !error &&
    (Array.isArray(data) ? data.length === 0 : !data);

  return {
    input,
    setInput,
    clearSearch,
    query,
    data,
    loading,
    error,
    hasSearched,
    isEmpty,
  };
}

export interface PlotSearchCandidate {
  id: string;
  blockId: string;
  plotNumber: string;
  size?: string;
  category?: string;
  status: string;
  isAdjustment?: boolean;
  price?: number;
}

export interface PlotSearchSessionScope {
  role?: string;
  assignedBlocks?: string[];
}

export interface PlotSearchTracker {
  next: () => number;
  invalidate: () => number;
  isCurrent: (seq: number) => boolean;
}

/**
 * Filter returned plot rows for booking eligibility within the caller's administrative scope.
 */
export function filterEligibleAvailablePlots<T extends PlotSearchCandidate>(
  plots: T[],
  session: PlotSearchSessionScope | null | undefined,
): T[] {
  if (!Array.isArray(plots) || !session) return [];
  return plots.filter((p) => {
    if (p.status !== 'available') return false;
    if (p.category === 'amenity') return false;
    if (p.isAdjustment) return false;
    if (session.role !== 'super_admin' && !session.assignedBlocks?.includes(p.blockId)) {
      return false;
    }
    return true;
  });
}

/**
 * Resolve the select placeholder copy across loading, error, idle, populated, and empty states.
 */
export function getPlotSelectorPlaceholder(state: {
  loading: boolean;
  searchError: string | null;
  resultsCount: number;
  hasSearched: boolean;
}): string {
  if (state.loading) return 'Searching...';
  if (state.searchError) return '-- Error loading plots (click Retry) --';
  if (state.resultsCount > 0) return '-- Select Available Plot --';
  if (state.hasSearched) return '-- No matching available plots found --';
  return '-- Type to search plots --';
}

/**
 * Monotonic sequence tracker used to discard out-of-order async plot search responses.
 */
export function createPlotSearchTracker(): PlotSearchTracker {
  let currentSeq = 0;
  return {
    next() {
      currentSeq += 1;
      return currentSeq;
    },
    invalidate() {
      currentSeq += 1;
      return currentSeq;
    },
    isCurrent(seq: number) {
      return seq === currentSeq;
    },
  };
}

/**
 * Return true when the search query satisfies the 2-character minimum after trimming whitespace.
 */
export function isValidPlotSearchQuery(query: string): boolean {
  return query.trim().length >= 2;
}


import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterEligibleAvailablePlots,
  getPlotSelectorPlaceholder,
  createPlotSearchTracker,
  isValidPlotSearchQuery,
} from '../src/lib/utils/plotSelectorHelpers.ts';

test('PlotSelector helpers: filterEligibleAvailablePlots filters unavailable, amenity, adjustment, and out-of-scope plots', () => {
  const samplePlots = [
    { id: 'p1', blockId: 'elite', plotNumber: '150', size: '1 Kanal', status: 'available', category: 'residential', isAdjustment: false },
    { id: 'p2', blockId: 'elite', plotNumber: '114', size: '2 Kanal', status: 'booked', category: 'residential', isAdjustment: false },
    { id: 'p3', blockId: 'elite', plotNumber: '115', size: '1 Kanal', status: 'reserved', category: 'residential', isAdjustment: false },
    { id: 'p4', blockId: 'elite', plotNumber: 'A-1', size: '5 Marla', status: 'available', category: 'amenity', isAdjustment: false },
    { id: 'p5', blockId: 'elite', plotNumber: 'ADJ-1', size: '1 Kanal', status: 'available', category: 'residential', isAdjustment: true },
    { id: 'p6', blockId: 'overseas', plotNumber: '201', size: '2 Kanal', status: 'available', category: 'residential', isAdjustment: false },
  ];

  const subAdminSession = { role: 'sub_admin', assignedBlocks: ['elite'] };
  const subFiltered = filterEligibleAvailablePlots(samplePlots, subAdminSession);
  assert.deepEqual(subFiltered.map((p) => p.id), ['p1']);

  const superAdminSession = { role: 'super_admin', assignedBlocks: [] };
  const superFiltered = filterEligibleAvailablePlots(samplePlots, superAdminSession);
  assert.deepEqual(superFiltered.map((p) => p.id), ['p1', 'p6']);

  assert.deepEqual(filterEligibleAvailablePlots(samplePlots, null), []);
});

test('PlotSelector helpers: placeholder copy distinguishes loading, error, results, empty search, and idle', () => {
  assert.equal(
    getPlotSelectorPlaceholder({ loading: true, searchError: null, resultsCount: 0, hasSearched: false }),
    'Searching...',
  );
  assert.equal(
    getPlotSelectorPlaceholder({ loading: false, searchError: 'Network error', resultsCount: 0, hasSearched: true }),
    '-- Error loading plots (click Retry) --',
  );
  assert.equal(
    getPlotSelectorPlaceholder({ loading: false, searchError: null, resultsCount: 2, hasSearched: true }),
    '-- Select Available Plot --',
  );
  assert.equal(
    getPlotSelectorPlaceholder({ loading: false, searchError: null, resultsCount: 0, hasSearched: true }),
    '-- No matching available plots found --',
  );
  assert.equal(
    getPlotSelectorPlaceholder({ loading: false, searchError: null, resultsCount: 0, hasSearched: false }),
    '-- Type to search plots --',
  );
});

test('PlotSelector helpers: monotonic sequence tracker discards stale out-of-order responses and invalidated queries', () => {
  const tracker = createPlotSearchTracker();
  const seq1 = tracker.next();
  const seq2 = tracker.next();
  assert.equal(tracker.isCurrent(seq1), false);
  assert.equal(tracker.isCurrent(seq2), true);

  tracker.invalidate();
  assert.equal(tracker.isCurrent(seq2), false);

  const seq3 = tracker.next();
  assert.equal(tracker.isCurrent(seq3), true);
});

test('PlotSelector helpers: isValidPlotSearchQuery trims whitespace before checking 2-char minimum', () => {
  assert.equal(isValidPlotSearchQuery('   '), false);
  assert.equal(isValidPlotSearchQuery(' 1 '), false);
  assert.equal(isValidPlotSearchQuery(' 15 '), true);
  assert.equal(isValidPlotSearchQuery('1 Kanal'), true);
});


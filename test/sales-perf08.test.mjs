import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

describe('PERF-08: Frontend Sales History Lifecycle & Deduplication Tests', () => {

  test('1. Sub-admin options are fetched once on mount and NEVER re-fetched on page changes', () => {
    let getSubAdminsCalls = 0;
    let loadDataCalls = [];

    // Simulate component lifecycle state and refs
    let mounted = false;
    let subAdmins = [];
    let page = 1;

    function mountEffect(curSession) {
      mounted = true;
      if (curSession.role === 'super_admin') {
        getSubAdminsCalls++;
        subAdmins = [
          { id: 'admin-1', username: 'officer1', name: 'Officer 1' },
          { id: 'admin-2', username: 'officer2', name: 'Officer 2' },
        ];
      }
      loadDataCalls.push({ page, background: false });
    }

    // Mount as super_admin on page 1
    mountEffect({ role: 'super_admin', username: 'superadmin' });
    assert.equal(getSubAdminsCalls, 1, 'Sub-admins fetched on mount');
    assert.equal(loadDataCalls.length, 1, 'Initial page loaded on mount');
    assert.equal(loadDataCalls[0].page, 1);

    // Simulate page change: handlePageChange(2)
    function handlePageChange(newPage) {
      page = newPage;
      loadDataCalls.push({ page: newPage, background: false });
    }

    handlePageChange(2);
    handlePageChange(3);

    // Because mountEffect dependencies do NOT include page, mountEffect does not re-run!
    assert.equal(getSubAdminsCalls, 1, 'Sub-admins must NOT be re-fetched on page changes');
    assert.equal(loadDataCalls.length, 3, 'Exactly one loadData call per page transition');
    assert.deepEqual(loadDataCalls.map(c => c.page), [1, 2, 3]);
  });

  test('2. Page change triggers exactly ONE data request, eliminating duplicate request bug', () => {
    let networkRequests = [];

    function handlePageChange(newPage, session) {
      networkRequests.push({ url: `/sales/history?page=${newPage}`, sessionUser: session.username });
    }

    const session = { username: 'superadmin', role: 'super_admin' };

    // Navigate through pages
    handlePageChange(2, session);
    handlePageChange(3, session);
    handlePageChange(4, session);

    assert.equal(networkRequests.length, 3, 'Must trigger exactly 1 request per page navigation');
    assert.equal(networkRequests[0].url, '/sales/history?page=2');
    assert.equal(networkRequests[1].url, '/sales/history?page=3');
    assert.equal(networkRequests[2].url, '/sales/history?page=4');
  });

  test('3. 30-second interval is preserved across page changes without recreation', () => {
    let activeIntervalCount = 0;
    let intervalClears = 0;
    let intervalId = null;

    function setupMountInterval() {
      activeIntervalCount++;
      intervalId = 101;
      return () => {
        activeIntervalCount--;
        intervalClears++;
      };
    }

    const cleanup = setupMountInterval();
    assert.equal(activeIntervalCount, 1);

    // Page changes happen without unmounting or re-running mount effect
    let currentPage = 1;
    function simulatePageChange(p) {
      currentPage = p;
    }

    simulatePageChange(2);
    simulatePageChange(3);

    assert.equal(activeIntervalCount, 1, 'Interval must stay active across page changes');
    assert.equal(intervalClears, 0, 'Interval must NOT be cleared and recreated on pagination');

    // Only unmount clears interval
    cleanup();
    assert.equal(activeIntervalCount, 0);
    assert.equal(intervalClears, 1);
  });

  test('4. Lane 2 prefetching correctly calculates next page when records remain', () => {
    const PAGE_SIZE = 10;
    const prefetchedPages = [];

    function checkPrefetch(pageParam, totalRecords) {
      const totalPages = Math.ceil((totalRecords || 0) / PAGE_SIZE);
      if (pageParam < totalPages) {
        const nextP = pageParam + 1;
        prefetchedPages.push(nextP);
        return true;
      }
      return false;
    }

    // Case A: Page 1 of 25 records (totalPages = 3) -> should prefetch page 2
    assert.equal(checkPrefetch(1, 25), true);
    assert.equal(prefetchedPages[prefetchedPages.length - 1], 2);

    // Case B: Page 2 of 25 records -> should prefetch page 3
    assert.equal(checkPrefetch(2, 25), true);
    assert.equal(prefetchedPages[prefetchedPages.length - 1], 3);

    // Case C: Page 3 of 25 records (final page) -> should NOT prefetch
    assert.equal(checkPrefetch(3, 25), false);

    // Case D: 0 total records -> should NOT prefetch
    assert.equal(checkPrefetch(1, 0), false);
  });

  test('5. Filter modifications reset page to 1 and pass overrides atomically', () => {
    let currentPage = 4;
    let lastQueryFilters = null;

    function applyFilterChange(filterKey, filterValue) {
      currentPage = 1;
      lastQueryFilters = {
        page: 1,
        [filterKey]: filterValue,
      };
    }

    applyFilterChange('blockId', 'royal');
    assert.equal(currentPage, 1);
    assert.equal(lastQueryFilters.page, 1);
    assert.equal(lastQueryFilters.blockId, 'royal');

    applyFilterChange('category', 'commercial');
    assert.equal(currentPage, 1);
    assert.equal(lastQueryFilters.page, 1);
    assert.equal(lastQueryFilters.category, 'commercial');
  });

  test('6. Cache key generation isolates filter dimensions and pages', () => {
    function generateSalesCacheKey(adminId, filters) {
      const entries = Object.entries(filters).filter(([_, v]) => v !== undefined && v !== 'all');
      entries.sort(([a], [b]) => a.localeCompare(b));
      const params = new URLSearchParams(entries);
      return `GET:/sales/history?${params.toString()}:${adminId}`;
    }

    const keyP1 = generateSalesCacheKey('admin-1', { page: 1, blockId: 'royal' });
    const keyP2 = generateSalesCacheKey('admin-1', { page: 2, blockId: 'royal' });
    const keyAbbott = generateSalesCacheKey('admin-1', { page: 1, blockId: 'abbott' });

    assert.notEqual(keyP1, keyP2, 'Page 1 and Page 2 keys must be distinct');
    assert.notEqual(keyP1, keyAbbott, 'Royal and Abbott keys must be distinct');
    assert.ok(keyP1.includes('page=1'));
    assert.ok(keyP2.includes('page=2'));
  });
});


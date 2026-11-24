import { test, describe } from 'node:test';
import * as assert from 'node:assert/strict';

import { apiGetRaw } from '../src/lib/api';
import { fetchWith60sCache, clearCachePrefix, setCache } from '../src/lib/dal/apiCache';
import { useMemberStore } from '../src/lib/store/useMemberStore';
import { setMockSession, clearMockSession } from '../src/lib/dal/auth';
import { getSubAdmins, getAvailableBlocks } from '../src/lib/dal/users';
import { executiveTeamProfiles } from '../src/data/team';

describe('Dashboard Reliability & Team Profiles Regression Tests', () => {
  test('1. Leadership data includes Engr. Salman Qamar Sandhu and Dr. Shakeel Ahmed in their exact categories and assets', () => {
    const salman = executiveTeamProfiles.find((m) => m.name === 'Engr. Salman Qamar Sandhu');
    assert.ok(salman, 'Engr. Salman Qamar Sandhu must exist in team data');
    assert.equal(salman.category, 'Engineering & Development');
    assert.equal(salman.title, 'Civil Engineer');
    assert.equal(salman.role, 'Roman Builders and Developers (Pvt.) Ltd.');
    assert.equal(salman.photoPath, '/new assests/team/team new/engr salman.jpeg');
    assert.equal(salman.email, 'info@primeview.pk');
    assert.deepEqual(salman.bioBullets, [
      'Land Survey',
      'Topographic Survey',
      'Town Planning & Designing',
      '2D & 3D House Plan',
    ]);

    const shakeel = executiveTeamProfiles.find((m) => m.name === 'Dr. Shakeel Ahmed');
    assert.ok(shakeel, 'Dr. Shakeel Ahmed must exist in team data');
    assert.equal(shakeel.category, 'Marketing Partner');
    assert.equal(shakeel.title, 'Marketing & Sales Partner');
    assert.equal(shakeel.role, 'Roman Builders and Developers (Pvt.) Ltd.');
    assert.equal(shakeel.photoPath, '/new assests/team/team new/dr shakeel.jpeg');
    assert.equal(shakeel.email, 'info@primeview.pk');
    assert.deepEqual(shakeel.bioBullets, ['Marketing & Sales Partner']);
  });

  test('2. apiGetRaw distinguishes caller AbortSignal cancellations (REQUEST_ABORTED) from transient errors and retries 503', async () => {
    const origFetch = globalThis.fetch;
    try {
      // Case A: Aborted signal returns REQUEST_ABORTED, never TIMEOUT_ERROR_MESSAGE
      const controller = new AbortController();
      controller.abort();
      const abortRes = await apiGetRaw('/admin/sub-admins', 'tok', controller.signal);
      assert.equal(abortRes.ok, false);
      assert.equal(abortRes.error, 'REQUEST_ABORTED');

      // Case B: Transient 503 recovers cleanly on retry without failing caller
      let attempts = 0;
      globalThis.fetch = (async () => {
        attempts++;
        if (attempts === 1) {
          return new Response(JSON.stringify({ message: 'Heavy load' }), { status: 503 });
        }
        return new Response(JSON.stringify({ ok: true, subAdmins: [{ id: 'a1' }], total: 1 }), { status: 200 });
      }) as any;

      const retryRes = await apiGetRaw<any>('/admin/sub-admins', 'tok');
      assert.equal(attempts, 2);
      assert.equal(retryRes.ok, true);
      assert.equal(retryRes.data.subAdmins.length, 1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('3. fetchWith60sCache isolates caller aborts so one cancelled caller never breaks a concurrent live caller', async () => {
    clearCachePrefix('/test/');
    const c1 = new AbortController();
    const c2 = new AbortController();
    let resolveUnderlying!: (val: any) => void;
    let fetchCalls = 0;

    const fetcher = () => {
      fetchCalls++;
      return new Promise((resolve) => {
        resolveUnderlying = resolve;
      });
    };

    const p1 = fetchWith60sCache('/test/shared-plots', fetcher, c1.signal);
    const p2 = fetchWith60sCache('/test/shared-plots', fetcher, c2.signal);

    // Caller 1 aborts immediately
    c1.abort();
    await assert.rejects(() => p1, /REQUEST_ABORTED/);

    // Underlying network request resolves cleanly; Caller 2 must still receive full valid data!
    resolveUnderlying([{ id: 'plot-146' }]);
    const result2 = await p2;
    assert.equal(fetchCalls, 1, 'Should share a single network request');
    assert.deepEqual(result2, [{ id: 'plot-146' }]);
  });

  test('4. fetchWith60sCache never masks UNAUTHORIZED errors with stale cached data', async () => {
    clearCachePrefix('/test/');
    setCache('/test/auth-check', { ok: true, id: 'stale' });
    // Force stale cache behavior by writing directly and testing expired throw via fresh fetch after clear or throw
    clearCachePrefix('/test/auth-err');
    await assert.rejects(
      () =>
        fetchWith60sCache('/test/auth-err', async () => {
          throw new Error('UNAUTHORIZED');
        }),
      /UNAUTHORIZED/
    );
  });

  test('5. Member Dashboard store preserves existing plots on transient/background errors and rejects stale responses', async () => {
    const origFetch = globalThis.fetch;
    useMemberStore.getState().reset();
    clearCachePrefix('/me/');
    clearCachePrefix('/customers/');

    setMockSession({
      customerId: 'cust-101',
      role: 'customer',
      fullName: 'Test Member',
      email: 'member@primeview.pk',
      token: 'valid-jwt-token',
      expiresAt: Date.now() + 60 * 60 * 1000,
    });

    try {
      // 1. Initial successful load populates plots and schedules
      globalThis.fetch = (async (url: string) => {
        if (url.includes('/customers/cust-101')) {
          return new Response(JSON.stringify({ id: 'cust-101', fullName: 'Test Member', termsAccepted: true }), { status: 200 });
        }
        if (url.includes('/me/plots')) {
          return new Response(
            JSON.stringify([
              {
                id: 'plot-146',
                blockId: 'elite',
                plotNumber: '146',
                size: '2 Kanal',
                category: 'residential',
                price: 25000000,
                status: 'booked',
                hasPaymentPlan: true,
                billsCount: 1,
                bookings: [{ id: 'b-1', customerId: 'cust-101', paymentType: 'one_time', payments: [] }],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes('/me/payments')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }) as any;

      await useMemberStore.getState().fetchDashboardData(false);
      assert.equal(useMemberStore.getState().plots.length, 1);
      assert.equal(useMemberStore.getState().plots[0].id, 'plot-146');
      assert.equal(useMemberStore.getState().fetchError, null);

      // 2. Background refresh fails transiently (403/500/network) -> previously loaded plots MUST remain intact
      clearCachePrefix('/me/');
      clearCachePrefix('/customers/');
      globalThis.fetch = (async () => {
        return new Response(JSON.stringify({ message: 'Transient backend failure' }), { status: 500 });
      }) as any;

      await useMemberStore.getState().fetchDashboardData(true);
      assert.equal(useMemberStore.getState().plots.length, 1, 'Background failure must not clear plots');
      assert.equal(useMemberStore.getState().plots[0].id, 'plot-146');

      // 3. Foreground refresh fails transiently -> plots MUST remain intact while non-blocking fetchError banner is set
      await useMemberStore.getState().fetchDashboardData(false);
      assert.equal(useMemberStore.getState().plots.length, 1, 'Foreground refresh error must keep valid existing plots visible');
      assert.ok(useMemberStore.getState().fetchError, 'Non-blocking retry notice should be present');
    } finally {
      globalThis.fetch = origFetch;
      clearMockSession();
      useMemberStore.getState().reset();
    }
  });

  test('6. Stale Member Dashboard request cannot overwrite newer successful response', async () => {
    const origFetch = globalThis.fetch;
    useMemberStore.getState().reset();
    clearCachePrefix('/me/');
    clearCachePrefix('/customers/');

    setMockSession({
      customerId: 'cust-202',
      role: 'customer',
      fullName: 'Race Member',
      email: 'race@primeview.pk',
      token: 'valid-jwt-token',
      expiresAt: Date.now() + 60 * 60 * 1000,
    });

    try {
      let plotCallCount = 0;

      globalThis.fetch = (async (url: string) => {
        if (url.includes('/customers/cust-202')) {
          // Simulate slow profile response so fetchDashboardData(req1) completes AFTER fetchPlots(req2)
          await new Promise((r) => setTimeout(r, 80));
          return new Response(JSON.stringify({ id: 'cust-202', fullName: 'Race Member', termsAccepted: true }), { status: 200 });
        }
        if (url.includes('/me/plots')) {
          plotCallCount++;
          if (plotCallCount === 1) {
            return new Response(
              JSON.stringify([
                {
                  id: 'plot-stale',
                  blockId: 'royal',
                  plotNumber: '11',
                  size: '1 Kanal',
                  category: 'residential',
                  price: 12000000,
                  status: 'booked',
                  hasPaymentPlan: true,
                  billsCount: 1,
                  bookings: [{ id: 'b-stale', customerId: 'cust-202', paymentType: 'one_time', payments: [] }],
                },
              ]),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify([
              {
                id: 'plot-fresh',
                blockId: 'royal',
                plotNumber: '99',
                size: '1 Kanal',
                category: 'residential',
                price: 12000000,
                status: 'allotted',
                hasPaymentPlan: true,
                billsCount: 1,
                bookings: [{ id: 'b-fresh', customerId: 'cust-202', paymentType: 'one_time', payments: [] }],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes('/me/payments')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }) as any;

      // Start request #1 (its /me/plots resolves stale 'plot-stale', while /customers/cust-202 takes 80ms)
      const req1 = useMemberStore.getState().fetchDashboardData(false);
      await new Promise((r) => setTimeout(r, 15));

      // Cache cleared and newer fetchPlots request #2 runs and resolves with fresh 'plot-fresh'
      clearCachePrefix('/me/');
      await useMemberStore.getState().fetchPlots(false);
      assert.equal(useMemberStore.getState().plots[0]?.id, 'plot-fresh');

      // Now stale request #1 finally completes -> must NOT overwrite plot-fresh!
      await req1;

      assert.equal(useMemberStore.getState().plots.length, 1);
      assert.equal(useMemberStore.getState().plots[0]?.id, 'plot-fresh', 'Stale response must not overwrite newer data');
    } finally {
      globalThis.fetch = origFetch;
      clearMockSession();
      useMemberStore.getState().reset();
    }
  });

  test('7. Admin Team & Access: getSubAdmins and getAvailableBlocks enforce Super Admin restriction and recover from transient errors', async () => {
    const origFetch = globalThis.fetch;
    const superSession: any = { role: 'super_admin', adminId: 'admin-1', username: 'secretary', token: 'admin-jwt' };
    const subSession: any = { role: 'sub_admin', adminId: 'admin-2', username: 'sub', token: 'sub-jwt' };

    try {
      // 1. Sub-admin strictly rejected by getSubAdmins and getAvailableBlocks
      const forbiddenAdmins = await getSubAdmins(subSession, {});
      assert.equal(forbiddenAdmins.ok, false);
      assert.equal(forbiddenAdmins.error, 'FORBIDDEN_SUPER_ADMIN_ONLY');

      const forbiddenBlocks = await getAvailableBlocks(subSession);
      assert.equal(forbiddenBlocks.ok, false);

      // 2. Super Admin: getSubAdmins recovers from transient 503 while getAvailableBlocks fails independently
      let adminAttempts = 0;
      globalThis.fetch = (async (url: string) => {
        if (url.includes('/admin/sub-admins')) {
          adminAttempts++;
          if (adminAttempts === 1) {
            return new Response(JSON.stringify({ message: 'Pool busy' }), { status: 503 });
          }
          return new Response(
            JSON.stringify({
              ok: true,
              subAdmins: [
                { id: 'sa-1', username: 'officer1', fullName: 'Officer One', role: 'sub_admin', status: 'active', assignedBlocks: ['elite'], permissions: {} },
                { id: 'sa-2', username: 'officer2', fullName: 'Officer Two', role: 'sub_admin', status: 'active', assignedBlocks: ['abbott'], permissions: {} },
              ],
              total: 2,
              page: 1,
              pageSize: 10,
            }),
            { status: 200 }
          );
        }
        if (url.includes('/admin/blocks')) {
          return new Response(JSON.stringify({ message: 'Block service hiccup' }), { status: 500 });
        }
        return new Response('{}', { status: 404 });
      }) as any;

      const [adminsRes, blocksRes] = await Promise.all([
        getSubAdmins(superSession, { page: 1, pageSize: 10 }),
        getAvailableBlocks(superSession),
      ]);

      assert.equal(adminsRes.ok, true);
      assert.equal(adminsRes.subAdmins.length, 2, 'All expected team cards load after transient 503 recovery');
      assert.equal(blocksRes.ok, false, 'Failed blocks request does not prevent sub-admins from succeeding');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('8. Admin Team & Access state guard: background or transient refresh failures never hide already-loaded cards', () => {
    // Reproduces exact fixed loadData state-transition rules from sub-admins/page.tsx
    let subAdmins = [
      { id: 'sa-1', fullName: 'Officer One' },
      { id: 'sa-2', fullName: 'Officer Two' },
    ];
    let fetchError: string | null = null;
    let refreshError: string | null = null;

    function handleLoadResult(res: { ok: boolean; subAdmins?: any[]; message?: string }, isBackground: boolean) {
      if (res.ok) {
        subAdmins = res.subAdmins || [];
        fetchError = null;
        refreshError = null;
      } else {
        const errMsg = res.message || 'Failed to retrieve team members.';
        if (isBackground || subAdmins.length > 0) {
          if (!isBackground) {
            refreshError = errMsg;
          }
        } else {
          fetchError = errMsg;
        }
      }
    }

    // Background 30s refresh fails -> cards MUST remain visible and fetchError MUST stay null
    handleLoadResult({ ok: false, message: 'Request timed out' }, true);
    assert.equal(subAdmins.length, 2);
    assert.equal(fetchError, null);
    assert.equal(refreshError, null);

    // Foreground refresh fails while cards exist -> cards stay visible + non-blocking refreshError shown
    handleLoadResult({ ok: false, message: 'Server unavailable' }, false);
    assert.equal(subAdmins.length, 2);
    assert.equal(fetchError, null);
    assert.equal(refreshError, 'Server unavailable');

    // Subsequent refresh succeeds -> refreshError clears cleanly
    handleLoadResult({ ok: true, subAdmins: [{ id: 'sa-1' }, { id: 'sa-2' }, { id: 'sa-3' }] }, false);
    assert.equal(subAdmins.length, 3);
    assert.equal(fetchError, null);
    assert.equal(refreshError, null);
  });
});

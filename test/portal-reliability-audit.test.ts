import { test, describe } from 'node:test';
import * as assert from 'node:assert/strict';

import { useMemberStore } from '../src/lib/store/useMemberStore';
import { setMockSession, clearMockSession } from '../src/lib/dal/auth';
import { clearCachePrefix } from '../src/lib/dal/apiCache';
import { getAdminMasterPlanBlocks, releaseLockSync } from '../src/lib/dal/adminPlots';
import { changeAdminPassword } from '../src/lib/dal/adminAuth';

describe('Portal Reliability Audit Regression Suite (Frontend)', () => {
  const memberSession = {
    customerId: 'cust-audit-1',
    role: 'customer' as const,
    fullName: 'Audit Member',
    email: 'audit@primeview.pk',
    token: 'mock-member-token',
    expiresAt: Date.now() + 3600_000,
  };

  const superAdminSession = {
    adminId: 'admin-audit-1',
    username: 'superadmin',
    fullName: 'Super Admin',
    email: 'super@primeview.pk',
    role: 'super_admin' as const,
    assignedBlocks: [],
    permissions: { can_reserve: true, can_book: true, can_create_customer: true, can_edit_content: true },
    token: 'mock-admin-token',
    expiresAt: Date.now() + 3600_000,
  };

  test('1. useMemberStore tracks paymentsLoading independently and prevents stale fetchPayments from overwriting fetchPaymentHistory', async () => {
    const origFetch = globalThis.fetch;
    try {
      clearCachePrefix('/');
      useMemberStore.getState().reset();
      setMockSession(memberSession);

      let resolvePaymentsAll!: (v: any) => void;

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/me/plots')) {
          return new Response(
            JSON.stringify([
              { id: 'plot-1', plotNumber: '10', blockId: 'elite', blockName: 'Elite Block', size: '5 Marla', status: 'booked', price: 2500000, bookings: [{ id: 'b-1', paymentType: 'installment', bookingDate: '2026-11-01' }] },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/me/payments?plotId=plot-1')) {
          return new Response(
            JSON.stringify([
              { id: 'rec-plot-1', bookingId: 'b-1', plotId: 'plot-1', plotNumber: '10', feeType: 'down_payment', amount: 250000, paidAmount: 250000, status: 'paid', paidDate: '2026-11-20', dueDate: '2026-11-01' },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/me/payments')) {
          return await new Promise<Response>((res) => {
            resolvePaymentsAll = (data) =>
              res(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      // Start plots + full payments concurrently (same as payments/page.tsx mount)
      const plotsP = useMemberStore.getState().fetchPlots();
      const paymentsP = useMemberStore.getState().fetchPayments();

      await plotsP;
      // Even though fetchPlots already completed, paymentsLoading & isLoading stay true until /me/payments arrives
      assert.equal(useMemberStore.getState().plotsLoading, false);
      assert.equal(useMemberStore.getState().paymentsLoading, true);
      assert.equal(useMemberStore.getState().isLoading, true);

      // Simulate newer plot-filtered history query completing before the older all-history fetchPayments resolves
      await useMemberStore.getState().fetchPaymentHistory('plot-1');
      assert.equal(useMemberStore.getState().transactions[0]?.id, 'rec-plot-1');

      resolvePaymentsAll([
        { id: 'rec-stale-all', bookingId: 'b-2', plotId: 'plot-99', plotNumber: '99', feeType: 'installment', amount: 1000, paidAmount: 1000, status: 'paid', paidDate: '2026-11-01', dueDate: '2026-11-01' },
      ]);
      await paymentsP;

      assert.equal(useMemberStore.getState().paymentsLoading, false);
      assert.equal(useMemberStore.getState().isLoading, false);
      assert.equal(useMemberStore.getState().transactions[0]?.id, 'rec-plot-1', 'Stale fetchPayments history must not overwrite newer filter');
    } finally {
      clearMockSession();
      clearCachePrefix('/');
      globalThis.fetch = origFetch;
    }
  });

  test('2. useMemberStore.fetchPaymentHistory preserves transactions and sets historyError/fetchError on 500 error', async () => {
    const origFetch = globalThis.fetch;
    try {
      clearCachePrefix('/');
      useMemberStore.getState().reset();
      setMockSession(memberSession);

      // Seed valid transaction first
      useMemberStore.setState({
        transactions: [
          { id: 'tx-existing', bookingId: 'b-1', plotId: 'p-1', plotNumber: '10', description: 'Down Payment', amount: 500000, date: '2026-11-01', status: 'paid' } as any,
        ],
      });

      globalThis.fetch = (async () => {
        return new Response(JSON.stringify({ message: 'DB error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      await useMemberStore.getState().fetchPaymentHistory('all');
      assert.equal(useMemberStore.getState().transactions.length, 1, 'Existing transactions preserved on failure');
      assert.equal(useMemberStore.getState().historyError, null);

      // Now test initial failure with empty state -> must surface historyError & fetchError
      useMemberStore.setState({ transactions: [], historyError: null, fetchError: null });
      await useMemberStore.getState().fetchPaymentHistory('all');
      assert.ok(useMemberStore.getState().historyError, 'Initial 500 error must set historyError');
      assert.ok(useMemberStore.getState().fetchError, 'Initial 500 error must set fetchError');
    } finally {
      clearMockSession();
      clearCachePrefix('/');
      globalThis.fetch = origFetch;
    }
  });

  test('3. getAdminMasterPlanBlocks isolates caller AbortSignal so aborting caller 1 never breaks sibling caller 2', async () => {
    const origFetch = globalThis.fetch;
    try {
      clearCachePrefix('/');
      let fetchCalls = 0;
      let releaseServer!: () => void;

      globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        fetchCalls++;
        assert.equal(init?.signal, undefined, 'Shared /blocks HTTP call must not be bound to caller 1 AbortSignal');
        await new Promise<void>((r) => {
          releaseServer = r;
        });
        return new Response(
          JSON.stringify([
            { id: 'elite', name: 'Elite Block', description: 'Elite', totalPlots: 256, availableCount: 100, reservedCount: 5, bookedCount: 10, allottedCount: 1 },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const controller1 = new AbortController();
      const controller2 = new AbortController();

      const p1 = getAdminMasterPlanBlocks(superAdminSession as any, controller1.signal);
      const p2 = getAdminMasterPlanBlocks(superAdminSession as any, controller2.signal);

      controller1.abort();
      const res1 = await p1;
      assert.equal(res1.ok, false);
      assert.equal(res1.error, 'REQUEST_ABORTED');

      releaseServer();
      const res2 = await p2;
      assert.equal(fetchCalls, 1, 'Concurrent callers deduplicated to 1 HTTP request');
      assert.equal(res2.ok, true);
      assert.equal(res2.blocks.length, 1);
      assert.equal(res2.blocks[0].id, 'elite');
    } finally {
      clearCachePrefix('/');
      globalThis.fetch = origFetch;
    }
  });

  test('4. changeAdminPassword surfaces sanitized server error instead of generic fallback', async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({ message: 'Current password is incorrect.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const res = await changeAdminPassword(superAdminSession as any, 'WrongPass', 'NewStrongPass1!');
      assert.equal(res.ok, false);
      assert.equal(res.error, 'Current password is incorrect.');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('5. releaseLockSync sends Authorization header when admin token is present', () => {
    const origFetch = globalThis.fetch;
    const origWindow = (globalThis as any).window;
    const origSessionStorage = (globalThis as any).sessionStorage;
    const origLocalStorage = (globalThis as any).localStorage;
    const capturedCalls: Array<{ url: string; init?: RequestInit }> = [];
    try {
      (globalThis as any).window = {};
      (globalThis as any).sessionStorage = {
        getItem: (k: string) => (k === 'prime_view_admin_session' ? JSON.stringify({ token: 'tok-xyz' }) : null),
      };
      (globalThis as any).localStorage = { getItem: () => null };
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedCalls.push({ url: String(input), init });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      releaseLockSync('plot-lock-1', 'admin-1');
      assert.equal(capturedCalls.length, 1);
      assert.match(capturedCalls[0].url, /\/plots\/plot-lock-1\/lock$/);
      assert.equal(capturedCalls[0].init?.method, 'DELETE');
      assert.equal((capturedCalls[0].init?.headers as any)?.Authorization, 'Bearer tok-xyz');
      assert.equal(capturedCalls[0].init?.keepalive, true);
    } finally {
      globalThis.fetch = origFetch;
      (globalThis as any).window = origWindow;
      (globalThis as any).sessionStorage = origSessionStorage;
      (globalThis as any).localStorage = origLocalStorage;
    }
  });

  test('6. Overlapping fetchPlots/fetchDashboardData and fetchPaymentHistory/fetchPayments never leave loading locked true', async () => {
    const origFetch = globalThis.fetch;
    try {
      clearCachePrefix('/');
      useMemberStore.getState().reset();
      setMockSession(memberSession);

      let resolvePlots!: (v: any) => void;
      let plotCallCount = 0;

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/me/plots')) {
          plotCallCount++;
          if (plotCallCount === 1) {
            return await new Promise<Response>((res) => {
              resolvePlots = (data) =>
                res(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }));
            });
          }
          return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.includes('/me/profile')) {
          return new Response(JSON.stringify({ id: 'cust-audit-1', fullName: 'Audit Member', termsAccepted: true }), { status: 200 });
        }
        if (url.includes('/me/payments')) {
          return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch;

      const plotsReq = useMemberStore.getState().fetchPlots();
      const dashReq = useMemberStore.getState().fetchDashboardData();
      resolvePlots([]);
      await Promise.all([plotsReq, dashReq]);

      assert.equal(useMemberStore.getState().plotsLoading, false, 'plotsLoading must clear even when fetchDashboardData supersedes fetchPlots');
      assert.equal(useMemberStore.getState().paymentsLoading, false);
      assert.equal(useMemberStore.getState().isLoading, false);

      const histReq = useMemberStore.getState().fetchPaymentHistory();
      const payReq = useMemberStore.getState().fetchPayments();
      await Promise.all([histReq, payReq]);

      assert.equal(useMemberStore.getState().historyLoading, false, 'historyLoading must clear when fetchPayments supersedes fetchPaymentHistory');
      assert.equal(useMemberStore.getState().paymentsLoading, false);
      assert.equal(useMemberStore.getState().isLoading, false);
    } finally {
      clearMockSession();
      clearCachePrefix('/');
      globalThis.fetch = origFetch;
    }
  });

  test('7. getAdminMasterPlanBlocks with force=true bypasses in-flight /blocks request', async () => {
    const origFetch = globalThis.fetch;
    try {
      clearCachePrefix('/');
      let fetchCalls = 0;
      let resolveFirst!: (v: any) => void;

      globalThis.fetch = (async () => {
        fetchCalls++;
        if (fetchCalls === 1) {
          return await new Promise<Response>((res) => {
            resolveFirst = (blocks) =>
              res(new Response(JSON.stringify(blocks), { status: 200, headers: { 'Content-Type': 'application/json' } }));
          });
        }
        return new Response(JSON.stringify([{ id: 'elite', name: 'Elite Block', totalPlots: 100 }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const firstPromise = getAdminMasterPlanBlocks(superAdminSession);
      const forcedRes = await getAdminMasterPlanBlocks(superAdminSession, undefined, true);
      assert.equal(forcedRes.ok, true);
      assert.equal(fetchCalls, 2, 'force=true must issue a fresh network request even while another /blocks request is in flight');

      resolveFirst([{ id: 'royal', name: 'Royal Block', totalPlots: 50 }]);
      await firstPromise;
    } finally {
      clearCachePrefix('/');
      globalThis.fetch = origFetch;
    }
  });
});

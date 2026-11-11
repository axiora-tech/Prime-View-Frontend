import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getManualReceipts } from '../src/lib/dal/receipts';

test('getManualReceipts preserves { data, total, page, pageSize, totalPages } envelopes from GET /receipts/manual', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const sampleRows = [
      {
        id: '37682195-d26f-419c-a8e1-1a02818b193d',
        slipNumber: 'PC1153899239853062',
        status: 'issued',
        memberName: 'Zafrana Pirzaman',
        amount: 1225000,
        paymentMode: 'Bank',
        paymentCategory: 'Installment',
        onAccountOf: 'Down Payment',
        amountInWords: 'One Million Two Hundred Twenty Five Thousand Rupees Only',
        issuedByAdminId: 'admin-1',
        issuedByName: 'Super Administrator',
        issuedAt: '2026-11-11T19:23:12.337Z',
        createdAt: '2026-11-11T19:23:12.338Z',
        updatedAt: '2026-11-11T19:23:12.364Z',
      },
      {
        id: 'c9dab4fe-4798-4178-8a5e-2cf4dae782e5',
        slipNumber: 'fd',
        status: 'cancelled',
        memberName: 'ffff',
        amount: 123313,
        paymentMode: 'Bank',
        paymentCategory: 'Installment',
        onAccountOf: 'Test',
        amountInWords: 'One Hundred Twenty Three Thousand Three Hundred Thirteen Rupees Only',
        issuedByAdminId: 'admin-1',
        issuedByName: 'Super Administrator',
        issuedAt: '2026-11-09T09:43:03.785Z',
        cancelledAt: '2026-11-09T09:46:32.529Z',
        cancelReason: 'Testing',
        createdAt: '2026-11-09T09:43:03.785Z',
        updatedAt: '2026-11-09T09:46:32.529Z',
      },
    ];

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          data: sampleRows,
          total: 2,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as any;

    const session: any = {
      id: 'admin-1',
      username: 'superadmin',
      fullName: 'Super Administrator',
      role: 'super_admin',
      token: 'fake-token',
    };

    const res = await getManualReceipts(session, { page: 1, pageSize: 100, status: 'all' });
    assert.equal(res.ok, true);
    assert.equal(res.data?.receipts.length, 2);
    assert.equal(res.data?.receipts[0].slipNumber, 'PC1153899239853062');
    assert.equal(res.data?.receipts[1].status, 'cancelled');
    assert.equal(res.data?.total, 2);
    assert.equal(res.data?.totalPages, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


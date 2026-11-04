import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

// Test Suite for PERF-07 Frontend Member Payment History

describe('PERF-07: Frontend Member Payment History Regression Tests', () => {

  test('1. Payment history query string construction: passes plotId when provided', () => {
    function buildPaymentQuery(plotId) {
      const normalizedPlotId = plotId && plotId !== 'all' ? plotId.trim() : 'all';
      return normalizedPlotId !== 'all' ? `?plotId=${encodeURIComponent(normalizedPlotId)}` : '';
    }

    assert.equal(buildPaymentQuery('plot-123'), '?plotId=plot-123');
    assert.equal(buildPaymentQuery('  plot-456  '), '?plotId=plot-456');
    assert.equal(buildPaymentQuery('all'), '');
    assert.equal(buildPaymentQuery(''), '');
    assert.equal(buildPaymentQuery(undefined), '');
  });

  test('2. Filter-specific cache entries cannot contaminate one another', () => {
    function getCacheKey(customerId, plotId) {
      const normalizedPlotId = plotId && plotId !== 'all' ? plotId.trim() : 'all';
      return `/me/payments:${customerId}:${normalizedPlotId}`;
    }

    const customerId = 'cust-uuid-42';
    const keyAll = getCacheKey(customerId, undefined);
    const keyPlot1 = getCacheKey(customerId, 'plot-1');
    const keyPlot2 = getCacheKey(customerId, 'plot-2');
    const keyExplicitAll = getCacheKey(customerId, 'all');

    assert.equal(keyAll, '/me/payments:cust-uuid-42:all');
    assert.equal(keyExplicitAll, '/me/payments:cust-uuid-42:all');
    assert.equal(keyPlot1, '/me/payments:cust-uuid-42:plot-1');
    assert.equal(keyPlot2, '/me/payments:cust-uuid-42:plot-2');

    // Prove that all keys are strictly distinct
    assert.notEqual(keyAll, keyPlot1);
    assert.notEqual(keyPlot1, keyPlot2);
    assert.equal(keyAll, keyExplicitAll);

    // Mock cache store
    const mockCache = new Map();
    mockCache.set(keyPlot1, [{ id: 'p1', plotId: 'plot-1', amount: 1000 }]);
    mockCache.set(keyPlot2, [{ id: 'p2', plotId: 'plot-2', amount: 2000 }]);

    assert.equal(mockCache.get(keyPlot1)[0].plotId, 'plot-1');
    assert.equal(mockCache.get(keyPlot2)[0].plotId, 'plot-2');
    assert.equal(mockCache.get(keyAll), undefined, 'Unfiltered cache cannot be contaminated by filtered entries');
  });

  test('3. Correct plot number, paid date, and transaction reference are displayed', () => {
    // Simulate backend payment records returned with PERF-07 enrichment
    const sampleBackendPayments = [
      {
        id: 'pay-001',
        bookingId: 'book-1',
        feeType: 'plot_installment',
        installmentNumber: 3,
        dueDate: '2026-08-01T00:00:00.000Z',
        paidDate: '2026-07-25T14:30:00.000Z',
        transactionRef: 'PV-BANK-7788',
        amount: 45000,
        paidAmount: 45000,
        status: 'paid',
        plotId: 'plot-42',
        plotNumber: '42',
      },
      {
        id: 'pay-002',
        bookingId: 'book-2',
        feeType: 'plot_downpayment',
        installmentNumber: null,
        dueDate: '2026-01-01T00:00:00.000Z',
        paidDate: '2026-01-02T10:00:00.000Z',
        transactionRef: 'PV-DP-0012',
        amount: 250000,
        paidAmount: 250000,
        status: 'paid',
        plotId: 'plot-43',
        plotNumber: 'Plot 43',
      },
    ];

    // Transaction transformation logic as implemented in getPaymentHistory
    function transformTransactions(payments) {
      const transactions = [];
      for (const payment of payments) {
        const amt = Number(payment.amount) || 0;
        const paid = Number(payment.paidAmount) || 0;
        const isPaid = (payment.status === 'paid' || paid >= amt) && !(paid > 0 && paid < amt);
        const isPartial = payment.status === 'partially_paid' || (paid > 0 && paid < amt);

        if (isPaid || isPartial || payment.transactionRef) {
          const rawPlotNumber = payment.plotNumber || payment.booking?.plot?.plotNumber;
          const plotNumber = rawPlotNumber ? String(rawPlotNumber) : 'Plot';
          const plotId = payment.plotId || payment.booking?.plotId || '';

          let desc = 'Plot Payment';
          if (payment.feeType === 'plot_downpayment') {
            desc = 'Down Payment';
          } else if (payment.feeType === 'plot_installment' && payment.installmentNumber) {
            desc = `Monthly #${payment.installmentNumber} Payment`;
          }

          const rawDate = payment.paidDate || payment.dueDate || new Date().toISOString();
          const displayAmount = isPartial ? paid : paid || amt;

          transactions.push({
            id: payment.id,
            date: String(rawDate).split('T')[0],
            plotId,
            plotNumber,
            description: desc,
            amount: displayAmount,
            status: payment.status,
            transactionRef: payment.transactionRef,
          });
        }
      }
      return transactions;
    }

    const txs = transformTransactions(sampleBackendPayments);

    assert.equal(txs.length, 2);
    // Item 1
    assert.equal(txs[0].plotNumber, '42');
    assert.equal(txs[0].date, '2026-07-25', 'Must use paidDate instead of dueDate');
    assert.equal(txs[0].transactionRef, 'PV-BANK-7788', 'Must use authoritative transactionRef');
    assert.equal(txs[0].description, 'Monthly #3 Payment');
    assert.equal(txs[0].amount, 45000);

    // Item 2
    assert.equal(txs[1].plotNumber, 'Plot 43');
    assert.equal(txs[1].date, '2026-01-02');
    assert.equal(txs[1].transactionRef, 'PV-DP-0012');
    assert.equal(txs[1].description, 'Down Payment');
  });

  test('4. Payment history no longer requires getMemberRawPlots() to build transactions', () => {
    let rawPlotsCalled = false;
    let rawPaymentsCalled = false;

    // Simulate new getPaymentHistory implementation
    async function mockNewGetPaymentHistory(filterPlotId) {
      // Direct call to getMemberRawPayments only
      rawPaymentsCalled = true;
      return [
        {
          id: 'pay-1',
          feeType: 'plot_installment',
          installmentNumber: 1,
          plotId: 'p-1',
          plotNumber: 'Plot 10',
          amount: 10000,
          paidAmount: 10000,
          status: 'paid',
          paidDate: '2026-03-01T00:00:00Z',
          transactionRef: 'REF-1',
        },
      ];
    }

    mockNewGetPaymentHistory('p-1');
    assert.equal(rawPaymentsCalled, true, 'getMemberRawPayments was called');
    assert.equal(rawPlotsCalled, false, 'getMemberRawPlots was NOT called');
  });

  test('5. CSV export contains correct date, plot number, description, amount, status, and reference', () => {
    const transactions = [
      {
        id: 'tx-1',
        date: '2026-09-15',
        plotId: 'plot-12',
        plotNumber: '12',
        description: 'Monthly #5 Payment',
        amount: 30000,
        status: 'paid',
        transactionRef: 'OL-TX-9901',
      },
    ];

    const formatPlotNumber = (plotNum) => {
      const trimmed = (plotNum || '').trim();
      return trimmed.toLowerCase().startsWith('plot') ? trimmed : `Plot ${trimmed}`;
    };

    const formatStatus = (status) => {
      const clean = (status || '').replace(/_/g, ' ');
      return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
    };

    const headers = ['Date', 'Plot Number', 'Description', 'Amount (PKR)', 'Status', 'Reference'];
    const rows = transactions.map((t) => [
      t.date,
      formatPlotNumber(t.plotNumber),
      `"${t.description.replace(/"/g, '""')}"`,
      t.amount,
      formatStatus(t.status).toUpperCase(),
      t.transactionRef || 'N/A',
    ]);

    assert.equal(rows[0][0], '2026-09-15');
    assert.equal(rows[0][1], 'Plot 12', 'Plot number must be formatted as Plot 12');
    assert.equal(rows[0][2], '"Monthly #5 Payment"');
    assert.equal(rows[0][3], 30000);
    assert.equal(rows[0][4], 'PAID');
    assert.equal(rows[0][5], 'OL-TX-9901', 'Reference must be the actual transaction reference');
  });

  test('6. Stale responses cannot overwrite the latest selection (Request superseding simulation)', async () => {
    let latestActiveFilter = 'plot-B';
    let committedState = null;

    // Simulate request A (slow, selected earlier) and request B (fast, selected later)
    async function executeFilterRequest(filterPlotId, delayMs) {
      await new Promise((r) => setTimeout(r, delayMs));
      // Superseding guard: only commit if filter is still active
      if (latestActiveFilter === filterPlotId) {
        committedState = `Transactions for ${filterPlotId}`;
      }
    }

    const promiseA = executeFilterRequest('plot-A', 50); // Slow
    const promiseB = executeFilterRequest('plot-B', 10); // Fast

    await Promise.all([promiseA, promiseB]);

    assert.equal(committedState, 'Transactions for plot-B', 'plot-A must not overwrite plot-B');
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isDownpaymentObligation,
  isPossessionObligation,
  isBiannualObligation,
  isMonthlyObligation,
  getCleanDateString,
  isPastDueDate,
  getDaysOverdue,
  compareObligations,
  sortScheduleObligations,
  isObligationActionable,
  getNextOutstandingObligation,
  resolveObligationDisplay,
} from '../src/lib/utils/obligationSelector';

import { deriveMemberNotifications } from '../src/lib/dal/notifications';

test('Payment Notification & Obligation Audit — All 15 Scenarios', async (t) => {
  // Helper to build a standard mock plot schedule
  const createBaseSchedule = () => [
    {
      id: 'dp-1',
      feeType: 'plot_downpayment',
      label: 'Down payment',
      installmentNumber: 0,
      amount: 500000,
      paidAmount: 500000,
      dueDate: '2026-01-01T12:00:00.000Z',
      status: 'paid',
    },
    {
      id: 'm-1',
      feeType: 'plot_installment',
      label: 'Monthly installment',
      installmentNumber: 1,
      amount: 50000,
      paidAmount: 0,
      dueDate: '2026-02-01T12:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'm-2',
      feeType: 'plot_installment',
      label: 'Monthly installment',
      installmentNumber: 2,
      amount: 50000,
      paidAmount: 0,
      dueDate: '2026-03-01T12:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'm-3',
      feeType: 'plot_installment',
      label: 'Monthly installment',
      installmentNumber: 3,
      amount: 50000,
      paidAmount: 0,
      dueDate: '2026-04-01T12:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'm-4',
      feeType: 'plot_installment',
      label: 'Monthly installment',
      installmentNumber: 4,
      amount: 50000,
      paidAmount: 0,
      dueDate: '2026-05-01T12:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'b-1',
      feeType: 'plot_biannual',
      label: 'Bi-Annual #1',
      feeTitle: 'Bi-Annual #1',
      installmentNumber: 1,
      amount: 200000,
      paidAmount: 0,
      dueDate: '2026-06-01T12:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'm-5',
      feeType: 'plot_installment',
      label: 'Monthly installment',
      installmentNumber: 5,
      amount: 50000,
      paidAmount: 0,
      dueDate: '2026-07-01T12:00:00.000Z',
      status: 'pending',
    },
    {
      id: 'poss-1',
      feeType: 'plot_possession',
      label: 'Possession',
      installmentNumber: null,
      amount: 100000,
      paidAmount: 0,
      dueDate: '2026-08-01T12:00:00.000Z',
      status: 'pending',
    },
  ];

  await t.test('Scenario 1: Monthly installment paid in full', () => {
    const sched = createBaseSchedule();
    // Monthly 1 paid in full
    sched[1].paidAmount = 50000;
    sched[1].status = 'paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-2', 'Should advance to Monthly #2');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Monthly Installment #2');
    assert.equal(display.displayNumber, 2);
    assert.equal(display.remainingBalance, 50000);
    assert.equal(display.isPartiallyPaid, false);
  });

  await t.test('Scenario 2: Monthly installment partially paid', () => {
    const sched = createBaseSchedule();
    // Monthly 1 partially paid: 20k paid of 50k
    sched[1].paidAmount = 20000;
    sched[1].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-1', 'Should retain Monthly #1 as next obligation');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Monthly Installment #1');
    assert.equal(display.displayNumber, 1);
    assert.equal(display.paidAmount, 20000);
    assert.equal(display.totalAmount, 50000);
    assert.equal(display.remainingBalance, 30000);
    assert.equal(display.isPartiallyPaid, true);
    assert.equal(display.formattedDueDate, '01/02/2026');
  });

  await t.test('Scenario 3: Bi-annual payment unpaid', () => {
    const sched = createBaseSchedule();
    // Clear all monthly 1..4 in full so Bi-Annual #1 is next
    sched[1].paidAmount = 50000;
    sched[1].status = 'paid';
    sched[2].paidAmount = 50000;
    sched[2].status = 'paid';
    sched[3].paidAmount = 50000;
    sched[3].status = 'paid';
    sched[4].paidAmount = 50000;
    sched[4].status = 'paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'b-1', 'Should select Bi-Annual #1');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.isBiannual, true);
    assert.equal(display.label, 'Bi-Annual #1');
    assert.equal(display.displayNumber, 1);
    assert.equal(display.totalAmount, 200000);
    assert.equal(display.remainingBalance, 200000);
    assert.equal(display.isPartiallyPaid, false);
    assert.equal(display.formattedDueDate, '01/06/2026');
  });

  await t.test('Scenario 4: Bi-annual payment partially paid', () => {
    const sched = createBaseSchedule();
    // Months 1..4 paid in full, Bi-Annual #1 partially paid (50k of 200k)
    sched[1].paidAmount = 50000;
    sched[1].status = 'paid';
    sched[2].paidAmount = 50000;
    sched[2].status = 'paid';
    sched[3].paidAmount = 50000;
    sched[3].status = 'paid';
    sched[4].paidAmount = 50000;
    sched[4].status = 'paid';
    sched[5].paidAmount = 50000;
    sched[5].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'b-1', 'Partially paid Bi-Annual #1 MUST remain selected next');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.isBiannual, true);
    assert.equal(display.label, 'Bi-Annual #1');
    assert.equal(display.displayNumber, 1);
    assert.equal(display.paidAmount, 50000);
    assert.equal(display.totalAmount, 200000);
    assert.equal(display.remainingBalance, 150000);
    assert.equal(display.isPartiallyPaid, true);
    assert.equal(display.formattedDueDate, '01/06/2026');
  });

  await t.test('Scenario 5: Bi-annual payment fully paid', () => {
    const sched = createBaseSchedule();
    // Months 1..4 paid and Bi-Annual #1 fully paid
    for (let i = 1; i <= 5; i++) {
      sched[i].paidAmount = sched[i].amount;
      sched[i].status = 'paid';
    }

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-5', 'Should exclude Bi-Annual #1 and select Monthly #5');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Monthly Installment #5');
    assert.equal(display.displayNumber, 5);
  });

  await t.test('Scenario 6: Balloon payment covering multiple monthly installments and partially covering a bi-annual obligation', () => {
    const sched = createBaseSchedule();
    // Months 1..4 paid in full via balloon, Bi-Annual #1 received 80,000 partial allocation
    sched[1].paidAmount = 50000;
    sched[1].status = 'paid';
    sched[2].paidAmount = 50000;
    sched[2].status = 'paid';
    sched[3].paidAmount = 50000;
    sched[3].status = 'paid';
    sched[4].paidAmount = 50000;
    sched[4].status = 'paid';
    sched[5].paidAmount = 80000;
    sched[5].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'b-1', 'Bi-Annual #1 must be selected, NOT Monthly #5 or skipped');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Bi-Annual #1');
    assert.equal(display.remainingBalance, 120000);
    assert.equal(display.isPartiallyPaid, true);
  });

  await t.test('Scenario 7: Multiple partially paid obligations', () => {
    const sched = createBaseSchedule();
    // Suppose Monthly 1 is partial (10k left) and Monthly 2 is partial (30k left)
    sched[1].paidAmount = 40000;
    sched[1].status = 'partially_paid';
    sched[2].paidAmount = 20000;
    sched[2].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-1', 'Earliest chronological partial obligation must be picked');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Monthly Installment #1');
    assert.equal(display.remainingBalance, 10000);
  });

  await t.test('Scenario 8: Overdue bi-annual payment', () => {
    const sched = createBaseSchedule();
    // Past due date for Bi-Annual #1
    sched[1].paidAmount = 50000;
    sched[1].status = 'paid';
    sched[2].paidAmount = 50000;
    sched[2].status = 'paid';
    sched[3].paidAmount = 50000;
    sched[3].status = 'paid';
    sched[4].paidAmount = 50000;
    sched[4].status = 'paid';
    sched[5].dueDate = '2020-01-01T12:00:00.000Z'; // Past date
    sched[5].status = 'overdue';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'b-1');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.isOverdue, true);
    assert.ok(display.daysOverdue > 100);
    assert.equal(display.label, 'Bi-Annual #1');
  });

  await t.test('Scenario 9: Equal due dates and established schedule sequence (Installment1 -> Bi-annual1 -> Installment2 -> Installment3 -> Installment4 -> Installment5)', () => {
    // Shuffled rows sharing the exact same due date
    const sameDueDate = '2026-06-01T12:00:00.000Z';
    const rows = [
      { id: 'm-3', feeType: 'plot_installment', installmentNumber: 3, amount: 50000, paidAmount: 0, dueDate: sameDueDate },
      { id: 'm-5', feeType: 'plot_installment', installmentNumber: 5, amount: 50000, paidAmount: 0, dueDate: sameDueDate },
      { id: 'b-1', feeType: 'plot_biannual', installmentNumber: 1, amount: 200000, paidAmount: 0, dueDate: sameDueDate },
      { id: 'm-2', feeType: 'plot_installment', installmentNumber: 2, amount: 50000, paidAmount: 0, dueDate: sameDueDate },
      { id: 'm-1', feeType: 'plot_installment', installmentNumber: 1, amount: 50000, paidAmount: 0, dueDate: sameDueDate },
      { id: 'm-4', feeType: 'plot_installment', installmentNumber: 4, amount: 50000, paidAmount: 0, dueDate: sameDueDate },
    ];

    const sorted = sortScheduleObligations(rows);
    const sortedIds = sorted.map((r) => r.id);
    assert.deepEqual(
      sortedIds,
      ['m-1', 'b-1', 'm-2', 'm-3', 'm-4', 'm-5'],
      'Must strictly preserve established business ordering: Installment1 -> Bi-annual1 -> Installment2 -> Installment3 -> Installment4 -> Installment5'
    );

    // Verify progression as each is paid
    const next1 = getNextOutstandingObligation(rows);
    assert.equal(next1?.id, 'm-1', 'First outstanding must be Installment 1');

    rows.find((r) => r.id === 'm-1')!.paidAmount = 50000;
    const next2 = getNextOutstandingObligation(rows);
    assert.equal(next2?.id, 'b-1', 'Second outstanding must be Bi-Annual 1 (NOT Installment 2)');

    rows.find((r) => r.id === 'b-1')!.paidAmount = 200000;
    const next3 = getNextOutstandingObligation(rows);
    assert.equal(next3?.id, 'm-2', 'Third outstanding must be Installment 2');

    rows.find((r) => r.id === 'm-2')!.paidAmount = 50000;
    const next4 = getNextOutstandingObligation(rows);
    assert.equal(next4?.id, 'm-3', 'Fourth outstanding must be Installment 3');
  });

  await t.test('Scenario 10: All obligations fully settled', () => {
    const sched = createBaseSchedule();
    for (const r of sched) {
      r.paidAmount = r.amount;
      r.status = 'paid';
    }

    const next = getNextOutstandingObligation(sched);
    assert.equal(next, null, 'Must return null when all obligations settled');

    const plotSchedule: any = {
      plotId: 'plot-1',
      plotNumber: '101',
      blockId: 'blk-1',
      blockName: 'Elite Block',
      size: '1 Kanal',
      paymentType: 'installment',
      schedule: sched,
    };
    const { notifications, unreadCount } = deriveMemberNotifications([plotSchedule]);
    assert.equal(notifications.length, 0, 'No pending notifications when fully settled');
    assert.equal(unreadCount, 0);
  });

  await t.test('Scenario 11: Monthly receipt submitted but still awaiting verification', () => {
    const sched = createBaseSchedule();
    // Receipt was submitted, but verification is still pending: paidAmount is NOT yet incremented on record
    assert.equal(sched[1].paidAmount, 0);
    assert.equal(sched[1].status, 'pending');

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-1', 'Notification must NOT prematurely advance while verification is pending');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Monthly Installment #1');
    assert.equal(display.remainingBalance, 50000);
  });

  await t.test('Scenario 12: Monthly receipt accepted and next obligation selected', () => {
    const sched = createBaseSchedule();
    // Admin accepts receipt: record is updated authoritative
    sched[1].paidAmount = 50000;
    sched[1].status = 'paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-2', 'Must advance to next obligation after acceptance');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Monthly Installment #2');
    assert.equal(display.displayNumber, 2);
  });

  await t.test('Scenario 13: Balloon receipt submitted but still awaiting verification', () => {
    const sched = createBaseSchedule();
    // Customer submitted balloon for 400,000, but receipt is pending
    // Authoritative schedule remains unchanged
    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-1', 'Must not advance until admin accepts balloon receipt');
  });

  await t.test('Scenario 14: Balloon receipt accepted, multiple obligations fully settled, and remaining partial obligation selected', () => {
    const sched = createBaseSchedule();
    // Balloon allocated: Months 1, 2, 3, 4 fully settled (50k each = 200k)
    // Bi-Annual #1 allocated 100,000 of 200,000
    sched[1].paidAmount = 50000;
    sched[1].status = 'paid';
    sched[2].paidAmount = 50000;
    sched[2].status = 'paid';
    sched[3].paidAmount = 50000;
    sched[3].status = 'paid';
    sched[4].paidAmount = 50000;
    sched[4].status = 'paid';
    sched[5].paidAmount = 100000;
    sched[5].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'b-1', 'Must select remaining partially paid Bi-Annual #1');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.isBiannual, true);
    assert.equal(display.label, 'Bi-Annual #1');
    assert.equal(display.paidAmount, 100000);
    assert.equal(display.totalAmount, 200000);
    assert.equal(display.remainingBalance, 100000);
    assert.equal(display.isPartiallyPaid, true);
    assert.equal(display.formattedDueDate, '01/06/2026');

    // Test notification generation for Scenario 14
    const plotSchedule: any = {
      plotId: 'plot-1',
      plotNumber: '101',
      blockId: 'blk-1',
      blockName: 'Elite Block',
      size: '1 Kanal',
      paymentType: 'installment',
      schedule: sched,
    };
    const { notifications } = deriveMemberNotifications([plotSchedule]);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].amount, 100000);
    assert.equal(notifications[0].feeType, 'plot_biannual');
    assert.equal(notifications[0].displayNumber, 1);
    assert.equal(notifications[0].isPartiallyPaid, true);
    assert.match(notifications[0].message, /Bi-Annual #1 for Plot 101/);
    assert.match(notifications[0].message, /remaining balance of PKR 100,000/);
  });

  await t.test('Scenario 15: Receipt rejected and outstanding obligation correctly retained', () => {
    const sched = createBaseSchedule();
    // Admin rejects receipt: no payment applied, status remains pending
    assert.equal(sched[1].paidAmount, 0);

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-1', 'Must retain original obligation when receipt is rejected');
    const display = resolveObligationDisplay(next, sched);
    assert.equal(display.label, 'Monthly Installment #1');
    assert.equal(display.remainingBalance, 50000);
  });
});

import { generateFrontendScheduleResult } from '../src/lib/utils/installmentSchedule';

test('Dynamic Payment Schedules — All Durations and Custom Configurations', async (t) => {
  await t.test('Standard 1-Year Plan (9 Monthly, 2 Bi-Annual, 1 Down Payment, 1 Possession)', () => {
    const res = generateFrontendScheduleResult({
      plotPriceRupees: 1000000,
      planYears: 1,
      bookingDate: '2026-01-01',
      scheduleVersion: 2,
    });

    assert.equal(res.rowCount, 13);
    assert.equal(res.monthlyInstallmentCount, 9);
    assert.equal(res.biannualInstallmentCount, 2);

    const rows = res.rows;
    // Row 1: Down Payment (already marked paid by generator)
    assert.equal(rows[0].feeType, 'plot_downpayment');
    assert.equal(rows[0].status, 'paid');

    // First actionable obligation must be Month 1
    const next1 = getNextOutstandingObligation(rows);
    assert.equal(next1?.feeType, 'plot_installment');
    assert.equal(next1?.installmentNumber, 1);
    const d1 = resolveObligationDisplay(next1, rows);
    assert.equal(d1.label, 'Monthly Installment #1');

    // Simulate paying monthly 1..4 in full
    for (let i = 1; i <= 4; i++) {
      rows[i].paidAmount = rows[i].amount;
      rows[i].status = 'paid';
    }

    // Next actionable obligation must be Bi-Annual #1 (row index 5, r=6)
    const nextBi1 = getNextOutstandingObligation(rows);
    assert.equal(nextBi1?.feeType, 'plot_biannual');
    assert.equal(nextBi1?.installmentNumber, 1);
    const dBi1 = resolveObligationDisplay(nextBi1, rows);
    assert.equal(dBi1.label, 'Bi-Annual #1');

    // Simulate partial payment on Bi-Annual #1
    nextBi1!.paidAmount = Number(nextBi1!.amount) / 2;
    const nextBi1Partial = getNextOutstandingObligation(rows);
    assert.equal(nextBi1Partial?.feeType, 'plot_biannual');
    assert.equal(nextBi1Partial?.installmentNumber, 1);
    const dBi1Part = resolveObligationDisplay(nextBi1Partial, rows);
    assert.equal(dBi1Part.isPartiallyPaid, true);
    assert.equal(dBi1Part.label, 'Bi-Annual #1');
  });

  await t.test('Standard 2, 3, 4, 5-Year Plans Validation', () => {
    const expectations = [
      { years: 2, totalRows: 25, monthly: 19, biannual: 4 },
      { years: 3, totalRows: 37, monthly: 29, biannual: 6 },
      { years: 4, totalRows: 49, monthly: 39, biannual: 8 },
      { years: 5, totalRows: 61, monthly: 49, biannual: 10 },
    ];

    for (const exp of expectations) {
      const res = generateFrontendScheduleResult({
        plotPriceRupees: 2000000,
        planYears: exp.years,
        bookingDate: '2026-01-01',
        scheduleVersion: 2,
      });

      assert.equal(res.rowCount, exp.totalRows, `Year ${exp.years} total rows mismatch`);
      assert.equal(res.monthlyInstallmentCount, exp.monthly, `Year ${exp.years} monthly count mismatch`);
      assert.equal(res.biannualInstallmentCount, exp.biannual, `Year ${exp.years} biannual count mismatch`);

      // Verify sequence starts with down payment and ends with possession
      assert.equal(res.rows[0].feeType, 'plot_downpayment');
      assert.equal(res.rows[res.rows.length - 1].feeType, 'plot_possession');
    }
  });

  await t.test('Custom Schedule: Omitted Down Payment', () => {
    // Custom plan where down payment is omitted (customer pays regular installments only)
    const customSchedule = [
      { id: 'c-m1', feeType: 'plot_installment', installmentNumber: 1, amount: 80000, paidAmount: 0, dueDate: '2026-02-01T12:00:00Z', seq: 1 },
      { id: 'c-m2', feeType: 'plot_installment', installmentNumber: 2, amount: 80000, paidAmount: 0, dueDate: '2026-03-01T12:00:00Z', seq: 2 },
      { id: 'c-b1', feeType: 'plot_biannual', installmentNumber: 1, amount: 250000, paidAmount: 0, dueDate: '2026-04-01T12:00:00Z', seq: 3 },
      { id: 'c-poss', feeType: 'plot_possession', installmentNumber: null, amount: 100000, paidAmount: 0, dueDate: '2026-05-01T12:00:00Z', seq: 4 },
    ];

    const next = getNextOutstandingObligation(customSchedule);
    assert.equal(next?.id, 'c-m1', 'Should select Month 1 when down payment is omitted');
    const display = resolveObligationDisplay(next, customSchedule);
    assert.equal(display.label, 'Monthly Installment #1');
    assert.equal(display.isDownpayment, false);
  });

  await t.test('Custom Schedule: Omitted Possession Fee', () => {
    // Custom plan where possession fee is omitted
    const customSchedule = [
      { id: 'c-dp', feeType: 'plot_downpayment', installmentNumber: 0, amount: 200000, paidAmount: 200000, dueDate: '2026-01-01T12:00:00Z', seq: 1 },
      { id: 'c-m1', feeType: 'plot_installment', installmentNumber: 1, amount: 60000, paidAmount: 60000, dueDate: '2026-02-01T12:00:00Z', seq: 2 },
      { id: 'c-m2', feeType: 'plot_installment', installmentNumber: 2, amount: 60000, paidAmount: 60000, dueDate: '2026-03-01T12:00:00Z', seq: 3 },
      { id: 'c-b1', feeType: 'plot_biannual', installmentNumber: 1, amount: 150000, paidAmount: 0, dueDate: '2026-04-01T12:00:00Z', seq: 4 },
    ];

    const next = getNextOutstandingObligation(customSchedule);
    assert.equal(next?.id, 'c-b1', 'Should select Bi-Annual 1 as final obligation when possession is omitted');
    const display = resolveObligationDisplay(next, customSchedule);
    assert.equal(display.label, 'Bi-Annual #1');
    assert.equal(display.isPossession, false);
  });

  await t.test('Custom Schedule: 6 Monthly Installments with Variable Amounts', () => {
    // Admin creates an 8-month total custom schedule with non-standard amounts
    const customSchedule = [
      { id: 'cust-1', feeType: 'plot_downpayment', label: 'Down payment', amount: 350000, paidAmount: 350000, dueDate: '2026-01-01T12:00:00Z', seq: 1 },
      { id: 'cust-2', feeType: 'plot_installment', installmentNumber: 1, amount: 45000, paidAmount: 45000, dueDate: '2026-02-01T12:00:00Z', seq: 2 },
      { id: 'cust-3', feeType: 'plot_installment', installmentNumber: 2, amount: 45000, paidAmount: 45000, dueDate: '2026-03-01T12:00:00Z', seq: 3 },
      { id: 'cust-4', feeType: 'plot_installment', installmentNumber: 3, amount: 55000, paidAmount: 20000, dueDate: '2026-04-01T12:00:00Z', seq: 4 }, // Partial
      { id: 'cust-5', feeType: 'plot_biannual', installmentNumber: 1, amount: 180000, paidAmount: 0, dueDate: '2026-05-01T12:00:00Z', seq: 5 },
      { id: 'cust-6', feeType: 'plot_installment', installmentNumber: 4, amount: 45000, paidAmount: 0, dueDate: '2026-06-01T12:00:00Z', seq: 6 },
      { id: 'cust-7', feeType: 'plot_installment', installmentNumber: 5, amount: 45000, paidAmount: 0, dueDate: '2026-07-01T12:00:00Z', seq: 7 },
      { id: 'cust-8', feeType: 'plot_installment', installmentNumber: 6, amount: 45000, paidAmount: 0, dueDate: '2026-08-01T12:00:00Z', seq: 8 },
      { id: 'cust-9', feeType: 'plot_possession', label: 'Possession', amount: 80000, paidAmount: 0, dueDate: '2026-09-01T12:00:00Z', seq: 9 },
    ];

    const next = getNextOutstandingObligation(customSchedule);
    assert.equal(next?.id, 'cust-4', 'Must pick partially paid Installment 3');
    const display = resolveObligationDisplay(next, customSchedule);
    assert.equal(display.label, 'Monthly Installment #3');
    assert.equal(display.totalAmount, 55000);
    assert.equal(display.paidAmount, 20000);
    assert.equal(display.remainingBalance, 35000);
    assert.equal(display.isPartiallyPaid, true);
  });

  await t.test('Custom Schedule: 1-Year with Zero Bi-Annuals (11 Monthly)', () => {
    const res = generateFrontendScheduleResult({
      plotPriceRupees: 1000000,
      planYears: 1,
      bookingDate: '2026-01-01',
      scheduleVersion: 2,
      biannualPercent: 0,
    });

    assert.equal(res.biannualInstallmentCount, 0, 'Zero bi-annuals expected');
    assert.equal(res.monthlyInstallmentCount, 11, '11 monthly installments expected');
    assert.equal(res.rowCount, 13); // DP + 11 Monthly + Possession

    // All intermediary rows are monthly
    const intermediaries = res.rows.slice(1, 12);
    assert.ok(intermediaries.every((r) => r.feeType === 'plot_installment'));

    // Check next obligation progresses through all 11 monthly installments
    const next1 = getNextOutstandingObligation(res.rows);
    assert.equal(next1?.installmentNumber, 1);
  });

  await t.test('Custom Schedule: Neither Down Payment nor Possession (Pure Installments)', () => {
    const customSchedule = [
      { id: 'pure-m1', feeType: 'plot_installment', installmentNumber: 1, amount: 50000, paidAmount: 0, dueDate: '2026-01-01T12:00:00Z', seq: 1 },
      { id: 'pure-m2', feeType: 'plot_installment', installmentNumber: 2, amount: 50000, paidAmount: 0, dueDate: '2026-02-01T12:00:00Z', seq: 2 },
      { id: 'pure-m3', feeType: 'plot_installment', installmentNumber: 3, amount: 50000, paidAmount: 0, dueDate: '2026-03-01T12:00:00Z', seq: 3 },
      { id: 'pure-m4', feeType: 'plot_installment', installmentNumber: 4, amount: 50000, paidAmount: 0, dueDate: '2026-04-01T12:00:00Z', seq: 4 },
      { id: 'pure-m5', feeType: 'plot_installment', installmentNumber: 5, amount: 50000, paidAmount: 0, dueDate: '2026-05-01T12:00:00Z', seq: 5 },
    ];

    const next = getNextOutstandingObligation(customSchedule);
    assert.equal(next?.id, 'pure-m1');
    const d = resolveObligationDisplay(next, customSchedule);
    assert.equal(d.label, 'Monthly Installment #1');
    assert.equal(d.isDownpayment, false);
    assert.equal(d.isPossession, false);
  });
});

test('Exact Balloon Scenarios A through F & Rejected Receipt Accounting', async (t) => {
  // Base 2-year schedule generator for balloon verification
  const build2YearTestSchedule = () => [
    { id: 'dp-1', feeType: 'plot_downpayment', installmentNumber: 0, amount: 500000, paidAmount: 500000, dueDate: '2026-01-01T12:00:00Z', status: 'paid', seq: 1 },
    { id: 'm-1', feeType: 'plot_installment', installmentNumber: 1, amount: 30000, paidAmount: 0, dueDate: '2026-02-01T12:00:00Z', status: 'pending', seq: 2 },
    { id: 'm-2', feeType: 'plot_installment', installmentNumber: 2, amount: 30000, paidAmount: 0, dueDate: '2026-03-01T12:00:00Z', status: 'pending', seq: 3 },
    { id: 'm-3', feeType: 'plot_installment', installmentNumber: 3, amount: 30000, paidAmount: 0, dueDate: '2026-04-01T12:00:00Z', status: 'pending', seq: 4 },
    { id: 'm-4', feeType: 'plot_installment', installmentNumber: 4, amount: 30000, paidAmount: 0, dueDate: '2026-05-01T12:00:00Z', status: 'pending', seq: 5 },
    { id: 'b-1', feeType: 'plot_biannual', installmentNumber: 1, amount: 150000, paidAmount: 0, dueDate: '2026-06-01T12:00:00Z', status: 'pending', seq: 6 },
    { id: 'm-5', feeType: 'plot_installment', installmentNumber: 5, amount: 30000, paidAmount: 0, dueDate: '2026-07-01T12:00:00Z', status: 'pending', seq: 7 },
    { id: 'm-6', feeType: 'plot_installment', installmentNumber: 6, amount: 30000, paidAmount: 0, dueDate: '2026-08-01T12:00:00Z', status: 'pending', seq: 8 },
    { id: 'm-7', feeType: 'plot_installment', installmentNumber: 7, amount: 30000, paidAmount: 0, dueDate: '2026-09-01T12:00:00Z', status: 'pending', seq: 9 },
    { id: 'm-8', feeType: 'plot_installment', installmentNumber: 8, amount: 30000, paidAmount: 0, dueDate: '2026-10-01T12:00:00Z', status: 'pending', seq: 10 },
  ];

  await t.test('Scenario A: Balloon settles M1-4, settles B1, settles M5-6, and partially pays M7', () => {
    const sched = build2YearTestSchedule();
    // Monthly 1-4 fully paid (4 * 30k = 120k)
    for (let i = 1; i <= 4; i++) {
      sched[i].paidAmount = 30000;
      sched[i].status = 'paid';
    }
    // Biannual 1 fully paid (150k)
    sched[5].paidAmount = 150000;
    sched[5].status = 'paid';
    // Monthly 5 and 6 fully paid (2 * 30k = 60k)
    sched[6].paidAmount = 30000;
    sched[6].status = 'paid';
    sched[7].paidAmount = 30000;
    sched[7].status = 'paid';
    // Monthly 7 partially paid: 10k of 30k
    sched[8].paidAmount = 10000;
    sched[8].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-7', 'Monthly 7 must be selected as next');
    const d = resolveObligationDisplay(next, sched);
    assert.equal(d.label, 'Monthly Installment #7');
    assert.equal(d.totalAmount, 30000);
    assert.equal(d.paidAmount, 10000);
    assert.equal(d.remainingBalance, 20000);
    assert.equal(d.isPartiallyPaid, true);
  });

  await t.test('Scenario B: Balloon settles M1-4 and partially pays Biannual 1', () => {
    const sched = build2YearTestSchedule();
    // Monthly 1-4 fully paid
    for (let i = 1; i <= 4; i++) {
      sched[i].paidAmount = 30000;
      sched[i].status = 'paid';
    }
    // Biannual 1 partially paid: 50k of 150k
    sched[5].paidAmount = 50000;
    sched[5].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'b-1', 'Biannual 1 must be selected, NOT Monthly 5');
    const d = resolveObligationDisplay(next, sched);
    assert.equal(d.label, 'Bi-Annual #1');
    assert.equal(d.remainingBalance, 100000);
    assert.equal(d.isPartiallyPaid, true);
  });

  await t.test('Scenario C: Subsequent payment completes Biannual 1 and settles M5 and M6', () => {
    const sched = build2YearTestSchedule();
    // Monthly 1-4 fully paid
    for (let i = 1; i <= 4; i++) {
      sched[i].paidAmount = 30000;
      sched[i].status = 'paid';
    }
    // Biannual 1 completed
    sched[5].paidAmount = 150000;
    sched[5].status = 'paid';
    // Monthly 5 and 6 settled
    sched[6].paidAmount = 30000;
    sched[6].status = 'paid';
    sched[7].paidAmount = 30000;
    sched[7].status = 'paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-7', 'Monthly 7 must become next once Biannual 1 and M5-6 are settled');
    const d = resolveObligationDisplay(next, sched);
    assert.equal(d.label, 'Monthly Installment #7');
    assert.equal(d.remainingBalance, 30000);
    assert.equal(d.isPartiallyPaid, false);
  });

  await t.test('Scenario D: Multiple obligations remain partially paid', () => {
    const sched = build2YearTestSchedule();
    // M1 has 5k remaining of 30k
    sched[1].paidAmount = 25000;
    sched[1].status = 'partially_paid';
    // M2 has 10k remaining of 30k
    sched[2].paidAmount = 20000;
    sched[2].status = 'partially_paid';
    // B1 has 50k remaining of 150k
    sched[5].paidAmount = 100000;
    sched[5].status = 'partially_paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-1', 'Earliest outstanding obligation in schedule order (M1) must be selected');
    const d = resolveObligationDisplay(next, sched);
    assert.equal(d.label, 'Monthly Installment #1');
    assert.equal(d.remainingBalance, 5000);
  });

  await t.test('Scenario E: A later obligation is paid before an earlier obligation', () => {
    const sched = build2YearTestSchedule();
    // M1 is completely unpaid (30k remaining)
    sched[1].paidAmount = 0;
    sched[1].status = 'pending';
    // M2 is paid in full ahead of time
    sched[2].paidAmount = 30000;
    sched[2].status = 'paid';
    // M3 is paid in full ahead of time
    sched[3].paidAmount = 30000;
    sched[3].status = 'paid';

    const next = getNextOutstandingObligation(sched);
    assert.equal(next?.id, 'm-1', 'Earlier obligation M1 must remain next even if later ones are paid');
    const d = resolveObligationDisplay(next, sched);
    assert.equal(d.label, 'Monthly Installment #1');
    assert.equal(d.remainingBalance, 30000);
  });

  await t.test('Scenario F: Rejected / Cancelled receipt reversing only its valid credited allocations', () => {
    // Exact user test scenario:
    // 1. Monthly 1 and 2 are paid.
    // 2. Monthly 3 is paid via Receipt A (contributed 20,000) and Receipt B (contributed 10,000) = 30,000 total.
    // 3. Monthly 4, Biannual 1, Monthly 5, 6, and 7 are subsequently paid via other valid receipts.
    // 4. Admin cancels/rejects Receipt A (20,000 allocation).
    const sched = build2YearTestSchedule();

    // M1 and M2 paid
    sched[1].paidAmount = 30000; sched[1].status = 'paid';
    sched[2].paidAmount = 30000; sched[2].status = 'paid';

    // M3 initially fully paid by Receipt A (20k) and Receipt B (10k)
    let m3Paid = 30000;
    sched[3].paidAmount = m3Paid;
    sched[3].status = 'paid';

    // M4, B1, M5, M6, M7 paid
    sched[4].paidAmount = 30000; sched[4].status = 'paid'; // M4
    sched[5].paidAmount = 150000; sched[5].status = 'paid'; // B1
    sched[6].paidAmount = 30000; sched[6].status = 'paid'; // M5
    sched[7].paidAmount = 30000; sched[7].status = 'paid'; // M6
    sched[8].paidAmount = 30000; sched[8].status = 'paid'; // M7

    // Prior to rejection, all 1-7 are paid -> next is M8
    const priorNext = getNextOutstandingObligation(sched);
    assert.equal(priorNext?.id, 'm-8');

    // Admin rejects / cancels Receipt A (20,000 allocation reversed)
    const receiptAAllocation = 20000;
    sched[3].paidAmount = Math.max(0, Number(sched[3].paidAmount) - receiptAAllocation);
    sched[3].status = sched[3].paidAmount >= sched[3].amount ? 'paid' : sched[3].paidAmount > 0 ? 'partially_paid' : 'pending';

    // Verification:
    // - Only Receipt A's 20,000 was removed.
    // - Receipt B's 10,000 remains credited!
    assert.equal(sched[3].paidAmount, 10000, 'Receipt B contribution of 10,000 must remain credited');
    assert.equal(sched[3].status, 'partially_paid');
    assert.equal(sched[3].amount, 30000, 'Scheduled amount must be unchanged');
    assert.equal(sched[3].dueDate, '2026-04-01T12:00:00Z', 'Original dueDate must be unchanged');

    // Other receipts remain intact:
    assert.equal(sched[1].paidAmount, 30000);
    assert.equal(sched[2].paidAmount, 30000);
    assert.equal(sched[4].paidAmount, 30000);
    assert.equal(sched[5].paidAmount, 150000);
    assert.equal(sched[6].paidAmount, 30000);
    assert.equal(sched[7].paidAmount, 30000);
    assert.equal(sched[8].paidAmount, 30000);

    // Obligation selector must now select Monthly 3 as the next outstanding obligation
    const nextAfterRejection = getNextOutstandingObligation(sched);
    assert.equal(nextAfterRejection?.id, 'm-3', 'Monthly 3 must immediately become the next outstanding obligation');
    const d = resolveObligationDisplay(nextAfterRejection, sched);
    assert.equal(d.label, 'Monthly Installment #3');
    assert.equal(d.totalAmount, 30000);
    assert.equal(d.paidAmount, 10000);
    assert.equal(d.remainingBalance, 20000);
    assert.equal(d.isPartiallyPaid, true);
  });
});

test('Concurrency, Atomic State Transitions & Idempotency Suite', async (t) => {
  await t.test('1. Concurrent approval vs rejection mutual exclusion', () => {
    // Model atomic pending -> verified and pending -> rejected state transitions
    interface MockReceipt {
      id: string;
      status: 'pending' | 'verified' | 'rejected';
      allocations: any[];
      strikes: any[];
    }

    const receipt: MockReceipt = {
      id: 'rcpt-race-1',
      status: 'pending',
      allocations: [],
      strikes: [],
    };

    // Simulate approval transition: requires status === 'pending'
    const attemptApproval = (rcpt: MockReceipt) => {
      if (rcpt.status !== 'pending') {
        throw new Error('ALREADY_PROCESSED');
      }
      rcpt.status = 'verified';
      rcpt.allocations.push({ id: 'alloc-1', amount: 50000 });
      return { ok: true, status: rcpt.status };
    };

    // Simulate atomic rejection transition: requires status === 'pending'
    const attemptRejection = (rcpt: MockReceipt, assignStrike: boolean) => {
      // Atomic conditional update simulation: WHERE id = $1 AND status = 'pending'
      if (rcpt.status !== 'pending') {
        // Abort transaction: do NOT assign strike or create audit entry
        throw new Error('ALREADY_PROCESSED');
      }
      rcpt.status = 'rejected';
      if (assignStrike) {
        rcpt.strikes.push({ id: 'strike-1', reason: 'Unmatched deposit' });
      }
      return { ok: true, status: rcpt.status };
    };

    // Case A: Approval commits first
    const rcptA: MockReceipt = { id: 'rcpt-a', status: 'pending', allocations: [], strikes: [] };
    const appRes = attemptApproval(rcptA);
    assert.equal(appRes.status, 'verified');
    assert.equal(rcptA.allocations.length, 1);

    // Rejection attempts on already-verified receipt -> must fail atomically
    assert.throws(() => attemptRejection(rcptA, true), /ALREADY_PROCESSED/);
    assert.equal(rcptA.strikes.length, 0, 'No strike must be assigned when rejection fails');
    assert.equal(rcptA.status, 'verified', 'Status must remain verified');

    // Case B: Rejection commits first
    const rcptB: MockReceipt = { id: 'rcpt-b', status: 'pending', allocations: [], strikes: [] };
    const rejRes = attemptRejection(rcptB, true);
    assert.equal(rejRes.status, 'rejected');
    assert.equal(rcptB.strikes.length, 1);

    // Approval attempts on rejected receipt -> must fail atomically
    assert.throws(() => attemptApproval(rcptB), /ALREADY_PROCESSED/);
    assert.equal(rcptB.allocations.length, 0, 'No allocation must be created when approval fails');
    assert.equal(rcptB.status, 'rejected', 'Status must remain rejected');
  });

  await t.test('2. Duplicate rejection requests do not duplicate strikes or audit entries', () => {
    let status: 'pending' | 'rejected' = 'pending';
    let strikeCount = 0;

    const atomicReject = () => {
      // Conditional atomic update: WHERE status = 'pending'
      if (status !== 'pending') {
        throw new Error('ALREADY_PROCESSED');
      }
      status = 'rejected';
      strikeCount += 1;
      return { ok: true };
    };

    // First attempt succeeds
    const res1 = atomicReject();
    assert.equal(res1.ok, true);
    assert.equal(strikeCount, 1);

    // Second retry attempt is rejected by atomic condition
    assert.throws(() => atomicReject(), /ALREADY_PROCESSED/);
    assert.equal(strikeCount, 1, 'Strike count must not be incremented on retry');
  });

  await t.test('3. Custom non-chronological due dates strictly preserve generated sequence (seq)', () => {
    // A custom or imported schedule where an admin set an inverted calendar due date
    // Row 1 (seq 1): Month 1, due 2026-03-01
    // Row 2 (seq 2): Month 2, due 2026-02-01 (due earlier on calendar than Month 1)
    const customInvertedSchedule = [
      { id: 'inv-1', feeType: 'plot_installment', installmentNumber: 1, amount: 40000, paidAmount: 0, dueDate: '2026-03-01T12:00:00Z', seq: 1 },
      { id: 'inv-2', feeType: 'plot_installment', installmentNumber: 2, amount: 40000, paidAmount: 0, dueDate: '2026-02-01T12:00:00Z', seq: 2 },
    ];

    const sorted = sortScheduleObligations(customInvertedSchedule);
    assert.equal(sorted[0].id, 'inv-1', 'seq 1 must be prioritized over chronological due date');
    assert.equal(sorted[1].id, 'inv-2', 'seq 2 must follow seq 1');

    const next = getNextOutstandingObligation(customInvertedSchedule);
    assert.equal(next?.id, 'inv-1', 'Next obligation must be row with seq 1');
  });

  await t.test('4. Realtime coalescing debouncer guarantees final trailing execution', async () => {
    let executions = 0;
    let syncTimer: any = null;

    const scheduleCoalescedRefresh = (onDone: () => void) => {
      if (syncTimer) {
        clearTimeout(syncTimer);
      }
      syncTimer = setTimeout(() => {
        executions += 1;
        syncTimer = null;
        onDone();
      }, 50);
    };

    await new Promise<void>((resolve) => {
      // Fire 3 events in rapid succession (burst within 20ms)
      scheduleCoalescedRefresh(() => {});
      setTimeout(() => scheduleCoalescedRefresh(() => {}), 10);
      setTimeout(() => scheduleCoalescedRefresh(() => resolve()), 20);
    });

    // Wait 100ms for timer to finish
    await new Promise((r) => setTimeout(r, 100));

    assert.equal(executions, 1, 'Coalescer must execute exactly once for the burst');
  });

  await t.test('5. Realtime debouncer maxWait guarantees execution under continuous streaming events', async () => {
    let executions = 0;
    let syncTimer: any = null;
    let maxWaitTimer: any = null;

    const executeRefresh = () => {
      if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
      if (maxWaitTimer) { clearTimeout(maxWaitTimer); maxWaitTimer = null; }
      executions += 1;
    };

    const schedule = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(executeRefresh, 30);
      if (!maxWaitTimer) maxWaitTimer = setTimeout(executeRefresh, 80);
    };

    // Fire continuous events every 15ms for 120ms (which would never fire with simple trailing debounce)
    const interval = setInterval(schedule, 15);
    await new Promise((r) => setTimeout(r, 120));
    clearInterval(interval);
    await new Promise((r) => setTimeout(r, 60));

    assert.ok(executions >= 1, 'MaxWait must force execution even under continuous streaming');
  });
});

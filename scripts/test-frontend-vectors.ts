import { generateFrontendScheduleResult } from '../src/lib/utils/installmentSchedule.ts';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runTests() {
  console.log('===============================================================');
  console.log('FRONTEND INSTALLMENT V2 UNIT TESTS (SECTION 5 VECTORS)');
  console.log('===============================================================\n');

  const bookingDate = new Date('2026-10-26T10:00:00.000Z');
  const price = 2500000;

  // Case 1: 1 yr, 25% down, 28.8% bi
  const res1 = generateFrontendScheduleResult({
    plotPriceRupees: price,
    planYears: 1,
    downPaymentPercent: 25,
    biannualPercent: 28.8,
    bookingDate,
    scheduleVersion: 2,
  });
  assert(res1.rowCount === 13, `Case 1 rowCount expected 13, got ${res1.rowCount}`);
  assert(res1.monthlyInstallmentCount === 9, `Case 1 monthly expected 9, got ${res1.monthlyInstallmentCount}`);
  assert(res1.biannualInstallmentCount === 2, `Case 1 bi-annual expected 2, got ${res1.biannualInstallmentCount}`);
  assert(res1.rows[0].amount === 625000, `Case 1 downpayment expected 625000, got ${res1.rows[0].amount}`);
  assert(res1.rows[12].amount === 200000, `Case 1 possession expected 200000, got ${res1.rows[12].amount}`);
  console.log('✓ Case 1 passed');

  // Case 2: 3 yr, 25% down, 28.8% bi
  const res2 = generateFrontendScheduleResult({
    plotPriceRupees: price,
    planYears: 3,
    downPaymentPercent: 25,
    biannualPercent: 28.8,
    bookingDate,
    scheduleVersion: 2,
  });
  assert(res2.rowCount === 37, `Case 2 rowCount expected 37, got ${res2.rowCount}`);
  assert(res2.monthlyInstallmentCount === 29, `Case 2 monthly expected 29, got ${res2.monthlyInstallmentCount}`);
  assert(res2.biannualInstallmentCount === 6, `Case 2 bi-annual expected 6, got ${res2.biannualInstallmentCount}`);
  console.log('✓ Case 2 passed');

  // Case 3: 1 yr, 20% down, 0% bi
  const res3 = generateFrontendScheduleResult({
    plotPriceRupees: price,
    planYears: 1,
    downPaymentPercent: 20,
    biannualPercent: 0,
    bookingDate,
    scheduleVersion: 2,
  });
  assert(res3.rowCount === 13, `Case 3 rowCount expected 13, got ${res3.rowCount}`);
  assert(res3.monthlyInstallmentCount === 11, `Case 3 monthly expected 11, got ${res3.monthlyInstallmentCount}`);
  assert(res3.biannualInstallmentCount === 0, `Case 3 bi-annual expected 0, got ${res3.biannualInstallmentCount}`);
  assert(res3.rows[0].amount === 500000, `Case 3 downpayment expected 500000, got ${res3.rows[0].amount}`);
  console.log('✓ Case 3 passed');

  // Case 4: 3 yr, 20% down, 0% bi
  const res4 = generateFrontendScheduleResult({
    plotPriceRupees: price,
    planYears: 3,
    downPaymentPercent: 20,
    biannualPercent: 0,
    bookingDate,
    scheduleVersion: 2,
  });
  assert(res4.rowCount === 37, `Case 4 rowCount expected 37, got ${res4.rowCount}`);
  assert(res4.monthlyInstallmentCount === 35, `Case 4 monthly expected 35, got ${res4.monthlyInstallmentCount}`);
  assert(res4.biannualInstallmentCount === 0, `Case 4 bi-annual expected 0, got ${res4.biannualInstallmentCount}`);
  console.log('✓ Case 4 passed');

  // Case 5: 4 yr, 25% down, 0% bi
  const res5 = generateFrontendScheduleResult({
    plotPriceRupees: price,
    planYears: 4,
    downPaymentPercent: 25,
    biannualPercent: 0,
    bookingDate,
    scheduleVersion: 2,
  });
  assert(res5.rowCount === 49, `Case 5 rowCount expected 49, got ${res5.rowCount}`);
  assert(res5.monthlyInstallmentCount === 47, `Case 5 monthly expected 47, got ${res5.monthlyInstallmentCount}`);
  assert(res5.biannualInstallmentCount === 0, `Case 5 bi-annual expected 0, got ${res5.biannualInstallmentCount}`);
  assert(res5.rows[0].amount === 625000, `Case 5 downpayment expected 625000, got ${res5.rows[0].amount}`);
  console.log('✓ Case 5 passed');

  console.log('\nALL 5 FRONTEND REFERENCE VECTORS PASSED!');
}

runTests().catch((e) => {
  console.error(e);
  process.exit(1);
});

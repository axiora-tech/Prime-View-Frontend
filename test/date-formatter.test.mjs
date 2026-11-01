import test from 'node:test';
import assert from 'node:assert/strict';

// Import our pure function
import { formatDateDDMMYYYY } from '../src/lib/utils/dateFormatter.ts';

test('formatDateDDMMYYYY date-only string YYYY-MM-DD directly without timezone shift', () => {
  assert.equal(formatDateDDMMYYYY('2026-10-15'), '15/10/2026');
  assert.equal(formatDateDDMMYYYY('2026-01-01'), '01/01/2026');
  assert.equal(formatDateDDMMYYYY('2026-12-31'), '31/12/2026');
});

test('formatDateDDMMYYYY handles midnight ISO strings without shifting backward to previous day', () => {
  assert.equal(formatDateDDMMYYYY('2026-10-30T00:00:00.000Z'), '30/10/2026');
  assert.equal(formatDateDDMMYYYY('2026-10-30T00:00:00Z'), '30/10/2026');
  assert.equal(formatDateDDMMYYYY('2026-10-30T00:00:00'), '30/10/2026');
});

test('formatDateDDMMYYYY preserves existing DD/MM/YYYY input unchanged', () => {
  assert.equal(formatDateDDMMYYYY('15/10/2026'), '15/10/2026');
  assert.equal(formatDateDDMMYYYY('01/05/2025'), '01/05/2025');
});

test('formatDateDDMMYYYY converts timestamp to Asia/Karachi (UTC+5) calendar date', () => {
  // 2026-10-15T20:00:00.000Z in UTC is 2026-10-16 01:00:00 in Karachi (UTC+5)
  assert.equal(formatDateDDMMYYYY('2026-10-15T20:00:00.000Z'), '16/10/2026');
});

test('formatDateDDMMYYYY handles null, undefined, empty, and invalid strings gracefully', () => {
  assert.equal(formatDateDDMMYYYY(null), '—');
  assert.equal(formatDateDDMMYYYY(undefined), '—');
  assert.equal(formatDateDDMMYYYY(''), '—');
  assert.equal(formatDateDDMMYYYY('   '), '—');
  assert.equal(formatDateDDMMYYYY('null'), '—');
  assert.equal(formatDateDDMMYYYY('undefined'), '—');
});

test('formatDateDDMMYYYY handles Date objects', () => {
  const d = new Date('2026-06-15T12:00:00.000Z');
  assert.equal(formatDateDDMMYYYY(d), '15/06/2026');
  assert.equal(formatDateDDMMYYYY(new Date(NaN)), '—');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMl, formatDifference, previousReferenceMonth } from '../src/lib/format.js';
import { withQuery, boothApi } from '../src/lib/api.js';

test('distinguishes missing values from explicit zero and keeps integer-ml precision', () => {
  assert.equal(formatMl(null), '—');
  assert.equal(formatMl(0), '0 ml');
  assert.equal(formatMl(14825), '14.825 L');
  assert.equal(formatDifference(-165), '−165 ml');
  assert.equal(formatDifference(1000), '+1 L');
});
test('collection reference month changes on the 16th', () => {
  assert.equal(previousReferenceMonth('2026-12-06'), '2026-10');
  assert.equal(previousReferenceMonth('2026-12-15'), '2026-10');
  assert.equal(previousReferenceMonth('2026-12-16'), '2026-11');
  assert.equal(previousReferenceMonth('2027-01-01'), '2026-11');
});
test('booth URLs keep the scope explicit and omit empty filters', () => {
  assert.equal(withQuery(boothApi(2, 'dashboard'), { date: '2026-12-06', territoryId: '' }), '/booths/2/dashboard?date=2026-12-06');
});

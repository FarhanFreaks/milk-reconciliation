import test from 'node:test';
import assert from 'node:assert/strict';
import { countsFromPackets, selections, absenceEntries, poolFromEntries, salesOptions, returnOptions, volumeOf, reportFilters, sameSelections } from '../src/features/operations/roundUtils.js';

const green = { presetId: 1, productName: 'Green Magic', unitVolumeMl: 500, quantityCount: 2 };
const fullCream = { presetId: 2, productName: 'FCM', unitVolumeMl: 165, quantityCount: 5 };
const customers = [
  { customerId: 10, regularPacketItems: [green, fullCream] },
  { customerId: 20, regularPacketItems: [green] },
];

test('absence-only requests contain only nonzero undelivered packet selections', () => {
  const counts = { 10: countsFromPackets([green, fullCream]), 20: { 1: '0' } };
  assert.deepEqual(absenceEntries(customers, counts), [{ customerId: 10, packetItems: [{ presetId: 1, quantityCount: 2 }, { presetId: 2, quantityCount: 5 }] }]);
  assert.deepEqual(absenceEntries(customers, {}), []);
});

test('packet selection rejects fractions, unknown identities and excessive counts', () => {
  for (const counts of [{ 1: '2.5' }, { 1: '-1' }, { 1: '3' }, { 9: '1' }]) assert.throws(() => selections(counts, [green]));
  assert.deepEqual(selections({ 1: '' }, [green]), []);
});

test('pool aggregates the actual packet identities across customers', () => {
  const entries = absenceEntries(customers, { 10: { 1: 2, 2: 5 }, 20: { 1: 2 } });
  const pool = poolFromEntries(customers, entries);
  assert.equal(volumeOf(pool, pool), 2825);
  const sold = selections({ 1: 2 }, pool);
  assert.equal(volumeOf(pool, pool) - volumeOf(sold, pool), 1825);
  assert.throws(() => selections({ 2: 6 }, pool));
});

test('saved extra sales remain visible when absence pool is reduced', () => {
  const options = salesOptions([fullCream], [green]);
  assert.equal(options.find(packet => packet.presetId === 1).quantityCount, 0);
  assert.throws(() => selections({ 1: 2 }, options));
  assert.deepEqual(selections({ 1: 0 }, options), []);
});

test('historical returns may select original snapshots while normal returns use active catalogue', () => {
  const presets = [{ id: 3, productName: 'Delite', packSizeMl: 500, active: true }, { id: 1, productName: 'Green Magic', packSizeMl: 500, active: false }];
  const state = { customers, returnItems: [fullCream] };
  assert.deepEqual(returnOptions(presets, state, false).map(packet => packet.presetId), [3]);
  const historical = returnOptions(presets, state, true);
  assert.deepEqual(historical.map(packet => packet.presetId).sort(), [1, 2, 3]);
  assert.equal(volumeOf(selections({ 3: 1, 2: 4 }, historical), historical), 1160);
  assert.deepEqual(selections({}, historical), []);
});

test('report filters send only one of reference month or collection start', () => {
  assert.deepEqual(reportFilters('collection', '2026-12', '3', ''), { collectionStart: '2026-12-16', territoryId: '3', customerId: '' });
  assert.deepEqual(reportFilters('reference', '2026-11', '', '10'), { referenceMonth: '2026-11', territoryId: '', customerId: '10' });
});

test('packet comparison detects changed composition even with same total volume', () => {
  assert.equal(sameSelections([green, fullCream], [fullCream, green]), true);
  assert.equal(sameSelections([green], [{ ...green, presetId: 9 }]), false);
  assert.equal(sameSelections(null, []), false);
  assert.equal(sameSelections(null, null), true);
});

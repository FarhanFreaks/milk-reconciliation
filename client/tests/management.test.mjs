import test from 'node:test';
import assert from 'node:assert/strict';
import { customerReference, findDuplicateCandidates, initialCounts, packetRequest } from '../src/features/management/managementUtils.js';

const presets = [
  { id: 1, active: true, packSizeMl: 500 },
  { id: 2, active: true, packSizeMl: 165 },
  { id: 3, active: false, packSizeMl: 1000 },
];
test('customer references retain the existing ID and do not truncate', () => {
  assert.equal(customerReference(41), 'CUS-0041');
  assert.equal(customerReference(10001), 'CUS-10001');
});
test('duplicate candidates are advisory, including inactive customers', () => {
  const customers = [{ id: 1, name: 'Asha Devi', phone: '', active: true }, { id: 2, name: 'Other', phone: '123 456', active: false }, { id: 3, name: 'Unrelated', phone: null }];
  assert.deepEqual(findDuplicateCandidates(customers, ' ASHA   devi ', '123456').map(item => item.id), [1, 2]);
  assert.deepEqual(findDuplicateCandidates(customers, 'Someone else', ''), []);
});
test('packet requests contain only IDs and counts, and derive exact volume', () => {
  assert.deepEqual(packetRequest({ 1: '2', 2: '5', 3: '0' }, presets), { items: [{ presetId: 1, quantityCount: 2 }, { presetId: 2, quantityCount: 5 }], totalMl: 1825 });
  assert.deepEqual(initialCounts([{ presetId: 2, quantityCount: 5 }]), { 2: '5' });
});
test('invalid, inactive, empty and oversized packet selections are rejected', () => {
  for (const counts of [{}, { 1: '0' }, { 1: '-1' }, { 1: '1.5' }, { 3: '1' }, { 1: '201' }, { 2: '1001' }]) assert.throws(() => packetRequest(counts, presets));
});

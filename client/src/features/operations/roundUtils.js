export const steps = ['absences', 'extra-sale', 'return', 'review'];

export function countsFromPackets(packets = []) {
  return Object.fromEntries((packets || []).map(packet => [packet.presetId, packet.quantityCount]));
}

export function selections(counts, limits) {
  const allowed = new Map(limits.map(packet => [String(packet.presetId), packet.quantityCount]));
  const result = [];
  for (const [id, raw] of Object.entries(counts)) {
    const count = raw === '' ? 0 : Number(raw);
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Enter whole, non-negative packet counts.');
    if (count === 0) continue;
    if (!allowed.has(id) || count > allowed.get(id)) throw new Error('Packet count exceeds the available quantity.');
    result.push({ presetId: Number(id), quantityCount: count });
  }
  return result;
}

export function absenceEntries(customers, counts) {
  return customers.flatMap(customer => {
    const packetItems = selections(counts[customer.customerId] || {}, customer.regularPacketItems || []);
    return packetItems.length ? [{ customerId: customer.customerId, packetItems }] : [];
  });
}

export function poolFromEntries(customers, entries) {
  const pool = new Map();
  for (const entry of entries) {
    const customer = customers.find(item => item.customerId === entry.customerId);
    for (const selection of entry.packetItems) {
      const packet = customer.regularPacketItems.find(item => item.presetId === selection.presetId);
      const quantityCount = (pool.get(packet.presetId)?.quantityCount || 0) + selection.quantityCount;
      pool.set(packet.presetId, { ...packet, quantityCount });
    }
  }
  return [...pool.values()];
}

export function volumeOf(items, catalogue) {
  return items.reduce((sum, item) => {
    const preset = catalogue.find(packet => packet.presetId === item.presetId);
    if (!preset) throw new Error('Packet information is unavailable.');
    return sum + item.quantityCount * preset.unitVolumeMl;
  }, 0);
}

export function salesOptions(pool, savedSales) {
  const options = new Map(pool.map(packet => [packet.presetId, packet]));
  // Keep invalid downstream values visible even if their product is no longer in the pool.
  for (const packet of savedSales || []) {
    if (!options.has(packet.presetId)) options.set(packet.presetId, { ...packet, quantityCount: 0 });
  }
  return [...options.values()];
}

export function returnOptions(presets, state, correction) {
  const options = new Map();
  for (const preset of presets.filter(item => item.active && !item.retiredAt)) {
    options.set(preset.id, { presetId: preset.id, productName: preset.productName,
      unitVolumeMl: preset.packSizeMl, quantityCount: 1000 });
  }
  if (correction) {
    const historical = [...(state.returnItems || []), ...state.customers.flatMap(customer => customer.regularPacketItems || [])];
    for (const packet of historical) options.set(packet.presetId, { ...packet, quantityCount: 1000 });
  }
  return [...options.values()];
}

export function reportFilters(mode, month, territoryId, customerId) {
  return { ...(mode === 'collection' ? { collectionStart: `${month}-16` } : { referenceMonth: month }), territoryId, customerId };
}

// Compare packet identities and counts, not the display order or snapshot labels.
export function sameSelections(first, second) {
  if (first == null || second == null) return first === second;
  const normalize = items => JSON.stringify(items.map(({ presetId, quantityCount }) => ({ presetId, quantityCount })).sort((a, b) => a.presetId - b.presetId));
  return normalize(first) === normalize(second);
}

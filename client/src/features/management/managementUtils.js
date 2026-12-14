export function customerReference(id) {
  return `CUS-${String(id).padStart(4, '0')}`;
}

export function normalizeName(value) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findDuplicateCandidates(customers, name, phone) {
  const normalizedName = normalizeName(name);
  const normalizedPhone = phone.replace(/\s/g, '');
  return customers.filter(customer =>
    (normalizedName && normalizeName(customer.name) === normalizedName) ||
    (normalizedPhone && (customer.phone || '').replace(/\s/g, '') === normalizedPhone));
}

// Request only catalogue IDs and integer counts. The server resolves product identity.
export function packetRequest(counts, presets) {
  const items = [];
  let totalMl = 0;
  for (const preset of presets) {
    const raw = counts[preset.id] ?? '';
    if (raw === '') continue;
    const quantityCount = Number(raw);
    if (!Number.isSafeInteger(quantityCount) || quantityCount < 0 || quantityCount > 1000) {
      throw new Error('Packet counts must be whole numbers between 0 and 1000.');
    }
    if (!quantityCount) continue;
    if (!preset.active || preset.retiredAt) throw new Error('Choose an active packet preset.');
    items.push({ presetId: preset.id, quantityCount });
    totalMl += quantityCount * preset.packSizeMl;
  }
  if (!items.length || totalMl > 100000) throw new Error('Choose a regular milk requirement between 1 and 100,000 ml.');
  return { items, totalMl };
}

export function initialCounts(packets) {
  return Object.fromEntries((packets || []).map(packet => [packet.presetId, String(packet.quantityCount)]));
}

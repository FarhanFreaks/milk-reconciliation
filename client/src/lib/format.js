export function formatMl(value) {
  if (value == null) return '—';
  if (value === 0) return '0 ml';
  const sign = value < 0 ? '−' : '';
  return `${sign}${(Math.abs(value) / 1000).toLocaleString('en-IN', {
    maximumFractionDigits: 3,
  })} L`;
}
export function formatDifference(value) {
  if (value == null) return '—';
  if (value === 0) return '0 ml';
  const sign = value < 0 ? '−' : '+';
  const magnitude = Math.abs(value);
  return sign + (magnitude < 1000 ? `${magnitude} ml` : formatMl(magnitude));
}
export function formatDate(date) {
  if (!date) return '—';
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}
export function previousReferenceMonth(date) {
  const [year, month, day] = date.split('-').map(Number);
  // Collection starting on the 16th refers to the preceding calendar month.
  return new Date(Date.UTC(year, month - (day >= 16 ? 2 : 3), 1))
    .toISOString().slice(0, 7);
}
export function statusLabel(value) {
  return ({ not_started: 'Not started', draft: 'In progress', reopened: 'Reopened',
    submitted: 'Submitted', missing: 'Missing', matched: 'Matched',
    mismatch: 'Mismatch', pending: 'Pending' })[value] || '—';
}

export function assignedDeliveryman(row) {
  if (!row.linemanName) return 'Unassigned';
  return row.linemanUsername ? `${row.linemanName} (${row.linemanUsername})` : row.linemanName;
}

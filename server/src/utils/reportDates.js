import { dateOnly, invalid } from './authValidation.js';

export function addDays(day, count) {
  const date = new Date(`${dateOnly(day)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return dateOnly(date.toISOString().slice(0, 10));
}

function moveMonth(day, count) {
  const date = new Date(`${dateOnly(day)}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + count, 1);
  return dateOnly(date.toISOString().slice(0, 10));
}

export function monthRange(month) {
  if (typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month)) throw invalid('Use YYYY-MM for the reference month.');
  const start = dateOnly(`${month}-01`);
  return { start, end: addDays(moveMonth(start, 1), -1) };
}

export function collectionForDate(day) {
  dateOnly(day);
  const startMonth = moveMonth(day, Number(day.slice(8)) < 16 ? -1 : 0);
  const start = `${startMonth.slice(0, 7)}-16`;
  return collectionMapping(start);
}

export function collectionMapping(start) {
  dateOnly(start);
  if (!start.endsWith('-16')) throw invalid('Collection period must start on the 16th.');
  return {
    collectionPeriod: { start, end: `${moveMonth(start, 1).slice(0, 7)}-15` },
    referenceMonth: monthRange(moveMonth(start, -1).slice(0, 7)),
  };
}

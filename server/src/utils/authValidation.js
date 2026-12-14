import { AppError } from './errors.js';
export const invalid = message => new AppError('VALIDATION_ERROR', 400, message);
export function exactBody(body, keys) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).length !== keys.length || keys.some(k => !Object.hasOwn(body,k)))
    throw invalid('Unexpected or missing request fields.');
  return body;
}
export function text(value, label, min, max, trim = true) {
  if (typeof value !== 'string') throw invalid(`${label} is required.`);
  const result = trim ? value.trim() : value;
  if ([...result].length < min || [...result].length > max || result.includes('\0'))
    throw invalid(`${label} must contain ${min} to ${max} characters.`);
  return result;
}
export function positiveId(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) throw invalid('Invalid resource ID.');
    return value;
  }
  if (typeof value === 'string') {
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw invalid('Invalid resource ID.');
    }
    return Number(value);
  }
  throw invalid('Invalid resource ID.');
}
export function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value)
    throw invalid('Invalid business date.');
  return value;
}
export function businessDate(now = Date.now(), zone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get = type => parts.find(p=>p.type===type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

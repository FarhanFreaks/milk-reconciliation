let currentActorId = null;

export function setApiActor(userId) {
  currentActorId = userId == null ? null : String(userId);
}

export function actorHeaders() {
  return currentActorId ? { 'X-DairyTrack-Actor': currentActorId } : {};
}

export class ApiError extends Error {
  constructor(status, error = {}) {
    super(error.message || 'The request could not be completed.');
    this.status = status;
    this.code = error.code;
    this.details = error.details;
  }
}

const PUBLIC_AUTH_PATHS = new Set(['/auth/owner/login', '/auth/lineman/login', '/auth/logout']);

export async function api(path, { method = 'GET', body, signal, headers } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (currentActorId && method !== 'GET' && method !== 'HEAD' && !PUBLIC_AUTH_PATHS.has(path)) {
    requestHeaders['X-DairyTrack-Actor'] = currentActorId;
  }
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    ...(Object.keys(requestHeaders).length ? { headers: requestHeaders } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error);
  if (data === null) throw new Error('Unexpected server response. Check the API proxy.');
  return data;
}

export function withQuery(path, filters) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value !== '' && value !== null && value !== undefined) query.set(name, value);
  }
  return query.size ? `${path}?${query}` : path;
}

export function boothApi(boothId, resource) {
  return `/booths/${encodeURIComponent(boothId)}/${resource}`;
}

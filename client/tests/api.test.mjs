import test from 'node:test';
import assert from 'node:assert/strict';
import { api, boothApi, setApiActor, withQuery } from '../src/lib/api.js';

test('api attaches X-DairyTrack-Actor on authenticated mutations and omits on GET/public auth', async t => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    setApiActor(null);
  });

  setApiActor(42);

  await api('/workspace/booths', { method: 'GET' });
  assert.equal(calls.at(-1).init.headers, undefined);

  await api('/workspace/booths', { method: 'POST', body: { name: 'Booth A' }, headers: { 'Idempotency-Key': 'key-1' } });
  assert.equal(calls.at(-1).init.headers['X-DairyTrack-Actor'], '42');
  assert.equal(calls.at(-1).init.headers['Idempotency-Key'], 'key-1');
  assert.equal(calls.at(-1).init.headers['Content-Type'], 'application/json');

  await api('/auth/owner/login', { method: 'POST', body: { username: 'u', password: 'p' } });
  assert.equal(calls.at(-1).init.headers['X-DairyTrack-Actor'], undefined);

  await api('/auth/logout', { method: 'POST' });
  assert.equal(calls.at(-1).init.headers, undefined);
});

test('withQuery and boothApi build expected URLs', () => {
  assert.equal(boothApi(3, 'customers'), '/booths/3/customers');
  assert.equal(withQuery('/booths/3/customers', { search: 'Asha', territoryId: '', status: 'active' }), '/booths/3/customers?search=Asha&status=active');
});

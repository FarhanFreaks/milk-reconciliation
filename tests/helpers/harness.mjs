import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import app from '../../server/src/app.js';
import { openDatabase } from '../../server/src/db/connection.js';
import { runMigrations } from '../../server/src/db/migrate.js';
import { hashPassword } from '../../server/src/services/passwordService.js';
import { seedTenantDemo } from '../../server/scripts/seed-demo.js';

export const DEFAULT_PASSWORD = 'Fixture-Secret-2026';
export const NEXT_PASSWORD = 'Fixture-New-2026';

export async function createTestServer(t, options = {}) {
  const {
    seed = true,
    password = DEFAULT_PASSWORD,
    clearMustChangePassword = false,
    initialNow = null,
  } = options;

  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-e2e-'));
  const dbPath = path.join(dir, 'test.db');
  const backupDir = path.join(dir, 'backups');
  const db = openDatabase(dbPath);

  let currentNow = initialNow == null ? null : (typeof initialNow === 'string' ? Date.parse(initialNow) : initialNow);
  if (currentNow != null) {
    t.mock.method(Date, 'now', () => currentNow);
  }

  let server;
  t.after(async () => {
    try {
      if (server) {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      }
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  runMigrations(db, { backupDir, allowTenantMigration: true });

  if (seed) {
    db.transaction(() => seedTenantDemo(db)).immediate();
    const hashed = await hashPassword(password);
    db.prepare('UPDATE users SET password_hash = ?').run(hashed);
    if (clearMustChangePassword) {
      db.prepare('UPDATE users SET must_change_password = 0').run();
    }
  }

  app.locals.db = db;

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function api(route, { method = 'GET', body, cookie, origin = baseUrl, headers: extraHeaders = {} } = {}) {
    const headers = { ...extraHeaders };
    if (body !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (cookie) {
      headers.Cookie = cookie;
    }
    if (origin !== null && origin !== undefined && !headers.Origin) {
      headers.Origin = origin;
    }

    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    });

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    const setCookie = response.headers.get('set-cookie');
    return {
      status: response.status,
      data,
      text,
      headers: response.headers,
      setCookie,
      cookie: setCookie ? setCookie.split(';')[0] : null,
    };
  }

  async function loginAs(role, username, secret = password, { newPassword = NEXT_PASSWORD } = {}) {
    const res = await api(`/api/auth/${role}/login`, {
      method: 'POST',
      body: { username, password: secret },
    });
    if (res.status !== 200) {
      throw new Error(`Login failed for ${username} (${role}): ${res.status} ${res.text}`);
    }
    let cookie = res.cookie;
    let user = res.data.user;
    if (user.mustChangePassword && newPassword) {
      const changed = await api('/api/auth/change-password', {
        method: 'POST',
        cookie,
        body: { currentPassword: secret, newPassword },
      });
      if (changed.status !== 204) {
        throw new Error(`Forced password change failed for ${username}: ${changed.status} ${changed.text}`);
      }
      cookie = changed.cookie;
      const me = await api('/api/auth/me', { cookie });
      user = me.data.user;
    }
    return { cookie, user };
  }

  function setNow(isoOrMs) {
    currentNow = typeof isoOrMs === 'string' ? Date.parse(isoOrMs) : isoOrMs;
  }

  return {
    dir,
    dbPath,
    backupDir,
    db,
    baseUrl,
    api,
    loginAs,
    setNow,
  };
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.exceptions = [];
    this.consoleErrors = [];
    this.dialogs = [];
    this.nextDialogAccept = true;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onError = (err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error('WebSocket error'));
      };
      const cleanup = () => {
        this.ws.removeEventListener('open', onOpen);
        this.ws.removeEventListener('error', onError);
      };
      this.ws.addEventListener('open', onOpen);
      this.ws.addEventListener('error', onError);
    });

    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
        }
        return;
      }
      const handlers = this.listeners.get(msg.method);
      if (handlers) {
        for (const fn of handlers) fn(msg.params);
      }
    });

    this.on('Runtime.exceptionThrown', (params) => {
      const text = params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text || 'Uncaught exception';
      this.exceptions.push(text);
    });
    this.on('Runtime.consoleAPICalled', (params) => {
      if (params?.type === 'error') {
        const msg = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        this.consoleErrors.push(msg);
      }
    });

    this.on('Page.javascriptDialogOpening', (params) => {
      this.dialogs.push(params.message);
      const accept = this.nextDialogAccept;
      this.nextDialogAccept = true;
      this.send('Page.handleJavaScriptDialog', { accept }).catch(() => {});
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('DOM.enable');
    await this.send('Network.enable');
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed';
      throw new Error(`Page eval error: ${msg}`);
    }
    return res.result?.value;
  }

  async goto(url) {
    const loaded = new Promise((resolve) => {
      const off = this.on('Page.loadEventFired', () => {
        off();
        resolve();
      });
    });
    await this.send('Page.navigate', { url });
    await Promise.race([
      loaded,
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  }

  async waitFor(expression, { timeoutMs = 8000, intervalMs = 50, label = expression } = {}) {
    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      const val = await this.eval(expression);
      if (val) return val;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    const url = await this.eval('location.href').catch(() => 'unknown');
    const body = await this.eval('document.body?.innerText?.slice(0, 400)').catch(() => '');
    throw new Error(`Timed out waiting for (${label}) at ${url}. Body: ${body}`);
  }

  async waitForText(text, opts = {}) {
    return this.waitFor(
      `Boolean(document.body && document.body.innerText.includes(${JSON.stringify(text)}))`,
      { ...opts, label: `text "${text}"` }
    );
  }

  async click(selector) {
    await this.waitFor(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, { label: `click ${selector}` });
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing element: ' + ${JSON.stringify(selector)});
      el.scrollIntoView({ block: 'center' });
      el.click();
    })()`);
  }

  async clickButtonByText(text) {
    await this.waitFor(
      `Array.from(document.querySelectorAll('button, a')).some(el => el.innerText.trim().includes(${JSON.stringify(text)}) && !el.disabled)`,
      { label: `button/link "${text}"` }
    );
    await this.eval(`(() => {
      const el = Array.from(document.querySelectorAll('button, a')).find(el => el.innerText.trim().includes(${JSON.stringify(text)}) && !el.disabled);
      if (!el) throw new Error('Missing button/link: ' + ${JSON.stringify(text)});
      el.scrollIntoView({ block: 'center' });
      el.click();
    })()`);
  }

  async fill(selector, value) {
    await this.waitFor(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, { label: `fill ${selector}` });
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing input: ' + ${JSON.stringify(selector)});
      el.focus();
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(String(value))});
      else el.value = ${JSON.stringify(String(value))};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    })()`);
  }

  async fillByLabel(labelText, value) {
    await this.waitFor(
      `Array.from(document.querySelectorAll('label')).some(l => l.innerText.includes(${JSON.stringify(labelText)}) && l.querySelector('input, textarea'))`,
      { label: `fillByLabel "${labelText}"` }
    );
    await this.eval(`(() => {
      const label = Array.from(document.querySelectorAll('label')).find(l => l.innerText.includes(${JSON.stringify(labelText)}) && l.querySelector('input, textarea'));
      const el = label.querySelector('input, textarea');
      el.focus();
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(String(value))});
      else el.value = ${JSON.stringify(String(value))};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    })()`);
  }

  async select(selector, value) {
    await this.waitFor(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, { label: `select ${selector}` });
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing select: ' + ${JSON.stringify(selector)});
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(String(value))});
      else el.value = ${JSON.stringify(String(value))};
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  }

  async setOffline(offline) {
    await this.send('Network.emulateNetworkConditions', {
      offline,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }

  async setViewport(width, height) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
  }

  close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close();
    }
  }
}

export async function launchBrowser(t, { chromePath = '/usr/bin/google-chrome', width = 1440, height = 960 } = {}) {
  const profileDir = mkdtempSync(path.join(tmpdir(), 'dairytrack-chrome-'));
  const chrome = spawn(chromePath, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const sessions = [];

  t.after(async () => {
    for (const s of sessions) {
      s.close();
    }
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const closed = once(chrome, 'close');
      chrome.kill('SIGTERM');
      await Promise.race([
        closed,
        new Promise((r) => setTimeout(r, 2000)),
      ]);
      if (chrome.exitCode === null && chrome.signalCode === null) {
        chrome.kill('SIGKILL');
        await Promise.race([
          closed,
          new Promise((r) => setTimeout(r, 1000)),
        ]);
      }
    }
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome failed to start. stderr: ${stderr}`)), 10000);
    chrome.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    chrome.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}). stderr: ${stderr}`));
    });
  });

  const debugBase = wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');

  async function openPage() {
    const res = await fetch(`${debugBase}/json/new?about:blank`, { method: 'PUT' });
    const target = await res.json();
    const session = new CdpSession(target.webSocketDebuggerUrl);
    await session.connect();
    sessions.push(session);
    return session;
  }

  const initialList = await fetch(`${debugBase}/json/list`).then((r) => r.json());
  const firstTarget = initialList.find((item) => item.type === 'page');
  const page = new CdpSession(firstTarget.webSocketDebuggerUrl);
  await page.connect();
  sessions.push(page);

  return {
    page,
    openPage,
    debugBase,
  };
}

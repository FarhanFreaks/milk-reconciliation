import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer, launchBrowser, DEFAULT_PASSWORD } from './helpers/harness.mjs';

async function login(page, baseUrl) {
  await page.goto(`${baseUrl}/owner/login`);
  await page.fill('input[placeholder="Enter username"]', 'owner');
  await page.fill('input[placeholder="Password"]', DEFAULT_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForText('Booth 1');
}

async function openDirectory(t) {
  const server = await createTestServer(t, {
    initialNow: '2026-12-14T06:00:00Z', clearMustChangePassword: true,
  });
  const { db, baseUrl } = server;
  const { page, openPage } = await launchBrowser(t);
  await login(page, baseUrl);
  const booth = db.prepare("SELECT id FROM booths WHERE name = 'Booth 1' ORDER BY id LIMIT 1").get();
  const directory = `${baseUrl}/owner/booths/${booth.id}/customers`;
  await page.goto(directory);
  await page.waitForText('Murugan');
  return { ...server, page, openPage, booth, directory };
}

const submit = 'dialog .editor-actions .primary';

test('Customer registration recovers a lost response, rechecks duplicate consent, and permits a distinct twin', async t => {
  const { page, openPage, db, booth, setNow, baseUrl } = await openDirectory(t);
  const territory = db.prepare('SELECT id FROM territories WHERE booth_id = ? AND active = 1 ORDER BY id').get(booth.id);
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM customers WHERE name = 'Registration Test'").get().n;
  async function fillRegistration() {
    await page.clickButtonByText('Add customer');
    await page.fill('dialog [name=name]', 'Registration Test');
    await page.select('dialog select[name=territoryId]', territory.id);
    await page.fill('dialog input[type=number]', '1');
  }
  await fillRegistration();
  await page.setOffline(true);
  await page.click(submit);
  await page.waitForText('Retry duplicate check');
  await page.setOffline(false);
  assert.equal(count(), 0);
  // Deliver the first POST to Express, then lose its response before React sees it.
  await page.eval(`(() => {
    const send = window.fetch.bind(window);
    window.registrationKeys = [];
    window.fetch = async (url, options) => {
      const response = await send(url, options);
      if (url.endsWith('/customers') && options.method === 'POST') {
        window.registrationKeys.push(options.headers['Idempotency-Key']);
        if (window.registrationKeys.length === 1) throw new TypeError('Interrupted response');
      }
      return response;
    };
  })()`);
  await page.eval(`(() => {
    const button = document.querySelector('${submit}');
    button.click();
    button.click();
  })()`);
  await page.waitForText('Retry same registration');
  assert.equal(count(), 1);
  setNow('2026-12-14T14:01:00Z');
  await page.click(submit);
  await page.waitForText('Retry session');
  await login(await openPage(), baseUrl);
  await page.waitFor("!document.querySelector('dialog').innerText.includes('Retry session')");
  await page.click(submit);
  await page.waitForText('Customer saved successfully');
  const keys = await page.eval('window.registrationKeys');
  assert.equal(keys.length, 3);
  assert.ok(keys[0]);
  assert.equal(new Set(keys).size, 1);
  assert.equal(count(), 1);
  await fillRegistration();
  await page.click(submit);
  await page.waitForText('Possible duplicate customers');
  await page.click('dialog input[type=checkbox]');
  await page.fill('dialog input[type=number]', '2');
  await page.click(submit);
  await page.waitForText('Possible duplicate customers');
  assert.equal(await page.eval("document.querySelector('dialog input[type=checkbox]').checked"), false);
  await page.click('dialog input[type=checkbox]');
  await page.click(submit);
  await page.waitForText('Customer saved successfully');
  assert.equal(count(), 2);
  assert.deepEqual(page.exceptions, []);
});

test('Concurrent customer editors compare stale contacts and reload, then schedule service resumption', async t => {
  const { page, openPage, db, directory, baseUrl, setNow } = await openDirectory(t);
  await page.goto(directory + '?search=Murugan');
  await page.clickButtonByText('View / manage');
  await page.clickButtonByText('Edit customer details');
  const detail = await page.eval('location.href');
  const second = await openPage();
  await second.goto(detail);
  await second.clickButtonByText('Edit customer details');
  await page.fill('dialog [name=name]', 'Edited customer');
  await page.click(submit);
  await page.waitForText('Changes saved successfully');
  await second.fill('dialog [name=phone]', '1234567890');
  await second.click(submit);
  await second.waitForText('Latest contact: Edited customer');
  assert.equal(await second.eval("document.querySelector('dialog [name=phone]').value"), '1234567890');
  await second.clickButtonByText('Reload latest record');
  await second.waitFor("document.querySelector('h1')?.innerText === 'Edited customer'");
  const customer = db.prepare("SELECT * FROM customers WHERE name = 'Edited customer'").get();
  assert.notEqual(customer.phone, '1234567890');
  await second.clickButtonByText('Deactivate service');
  await second.click('dialog input[type=checkbox]');
  await second.click(submit);
  await second.waitForText('scheduled end');
  setNow('2026-12-15T06:00:00Z');
  await login(second, baseUrl);
  await second.goto(detail);
  await second.clickButtonByText('Reactivate service');
  await second.fill('dialog [name=reactivationDate]', '2026-12-16');
  await second.click('dialog input[type=checkbox]');
  await second.click(submit);
  await second.waitForText('Reactivation scheduled for 16 December 2026');
  assert.equal(await second.eval("document.body.innerText.includes('Deactivate service')"), false);
  assert.equal(await second.eval("[...document.querySelectorAll('button')].find(b => b.innerText === 'Reactivate service').disabled"), true);
  setNow('2026-12-16T06:00:00Z');
  await login(second, baseUrl);
  await second.goto(detail);
  await second.waitForText('Deactivate service');
  assert.deepEqual(second.exceptions, []);
});

test('Customer quantity change and cross-booth transfer preserve past membership and identity', async t => {
  const { page, db, directory, booth } = await openDirectory(t);
  const destination = db.prepare(`
    SELECT id, booth_id, name FROM territories
    WHERE workspace_id = (SELECT workspace_id FROM booths WHERE id = ?)
      AND booth_id <> ? AND active = 1 ORDER BY id
  `).get(booth.id, booth.id);
  await page.goto(directory + '?search=Murugan');
  await page.clickButtonByText('View / manage');
  await page.clickButtonByText('Change daily requirement');
  const id = Number(await page.eval("location.pathname.split('/').at(-2)"));
  const history = () => db.prepare('SELECT * FROM customer_quantity_history WHERE customer_id = ? ORDER BY effective_from').all(id);
  const before = history();
  await page.fill('dialog input[type=number]', '3');
  await page.click(submit);
  await page.waitForText('Changes saved successfully');
  assert.equal(history().length, before.length + 1);
  assert.equal(history().at(-2).effective_to, '2026-12-13');
  await page.clickButtonByText('Transfer territory');
  await page.select('dialog select', destination.booth_id);
  await page.waitFor(`Boolean(document.querySelector('dialog select[required] option[value="${destination.id}"]'))`);
  await page.select('dialog select[required]', destination.id);
  await page.click('dialog input[type=checkbox]');
  await page.click(submit);
  await page.waitFor(`location.pathname === '/owner/booths/${destination.booth_id}/customers/${id}/quantity'`);
  await page.waitForText(destination.name);
  const memberships = db.prepare('SELECT * FROM customer_territory_history WHERE customer_id = ? ORDER BY effective_from').all(id);
  assert.equal(memberships.at(-2).effective_to, '2026-12-13');
  assert.equal(memberships.at(-1).territory_id, destination.id);
  assert.deepEqual(page.exceptions, []);
});

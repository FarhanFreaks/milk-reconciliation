import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer, launchBrowser, DEFAULT_PASSWORD, NEXT_PASSWORD } from './helpers/harness.mjs';

const NOW_DEC_14 = '2026-12-14T06:00:00Z';

async function uiLogin(page, baseUrl, role, username, password = DEFAULT_PASSWORD, newPassword = NEXT_PASSWORD) {
  await page.goto(`${baseUrl}/${role}/login`);
  await page.fill('input[placeholder="Enter username"]', username);
  await page.fill('input[placeholder="Password"]', password);
  await page.click('button[type="submit"]');

  // Wait for either forced password change modal or landing route
  await page.waitFor(
    `Boolean(document.querySelector('input[placeholder="Current password"]')) || !location.pathname.endsWith('/login')`
  );
  const needsChange = await page.eval(`Boolean(document.querySelector('input[placeholder="Current password"]'))`);
  if (needsChange) {
    await page.fill('input[placeholder="Current password"]', password);
    await page.fill('input[placeholder="New password"]', newPassword);
    await page.fill('input[placeholder="Confirm new password"]', newPassword);
    await page.click('dialog button[type="submit"], [role="dialog"] button[type="submit"]');
    await page.waitFor(`!document.querySelector('input[placeholder="Current password"]') && !location.pathname.endsWith('/login')`);
  }
}

test('Browser E2E: F01 customer detail, F21 blank eligibility date, and F10 filter preservation', async (t) => {
  const { db, baseUrl } = await createTestServer(t, { initialNow: NOW_DEC_14 });
  const { page } = await launchBrowser(t);

  await uiLogin(page, baseUrl, 'owner', 'owner');
  await page.waitForText('Booth 1');
  await page.clickButtonByText('Open');
  await page.waitFor(`location.pathname.includes('/owner/booths/')`);

  const boothA1 = db.prepare("SELECT id FROM booths WHERE name = 'Booth 1' ORDER BY id LIMIT 1").get().id;
  await page.goto(`${baseUrl}/owner/booths/${boothA1}/customers`);
  await page.waitForText('Murugan');

  // F21: Clearing eligibility date must not render "Dated view" lock on current customers
  await page.eval(`(() => {
    const dateInput = document.querySelector('input[type="date"]');
    if (dateInput) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(dateInput, '');
      dateInput.dispatchEvent(new Event('input', { bubbles: true }));
      dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  await page.waitForText('Murugan');

  // Search for Murugan, open View / manage (F01), verify no crash and quantity history loads
  await page.fillByLabel('Search', 'Murugan');
  await page.waitForText('Murugan');
  await page.clickButtonByText('View / manage');

  await page.waitFor(`location.pathname.includes('/customers/') && location.pathname.includes('/quantity')`);
  await page.waitForText('Murugan');
  assert.equal(page.exceptions.length, 0, `Unexpected page exceptions: ${page.exceptions.join('; ')}`);

  // F10: Return to directory and verify search filter is preserved
  await page.clickButtonByText('Customer directory');
  await page.waitFor(`location.pathname.endsWith('/customers')`);
  await page.waitForText('Search name, phone or reference');
  const searchVal = await page.eval(`(() => {
    const l = Array.from(document.querySelectorAll('label')).find(x => x.innerText.includes('Search'));
    return l?.querySelector('input')?.value || '';
  })()`);
  assert.match(searchVal, /Murugan/i);
});

test('Browser E2E: F13 two-tab shared-browser actor switch blocks stale Tab A booth creation', async (t) => {
  const { db, baseUrl } = await createTestServer(t, { initialNow: NOW_DEC_14, clearMustChangePassword: true });
  const { page: tabA, openPage } = await launchBrowser(t);
  const tabB = await openPage();

  // Tab A signs in as Owner A and opens Add booth modal with unsaved name
  await uiLogin(tabA, baseUrl, 'owner', 'owner', DEFAULT_PASSWORD);
  await tabA.goto(`${baseUrl}/owner/workspace`);
  await tabA.waitForText('Booth 1');
  await tabA.clickButtonByText('Add booth');
  await tabA.waitFor('Boolean(document.querySelector(\'dialog input, [role="dialog"] input\'))');
  await tabA.fill('dialog input, [role="dialog"] input', 'Stale Cross-Tenant Booth');

  // Tab B signs out Owner A via Account menu and signs in as Owner B (b1-owner)
  await tabB.goto(`${baseUrl}/owner/workspace`);
  await tabB.waitForText('Booth 1');
  await tabB.click('button[aria-label="Account"]');
  await tabB.clickButtonByText('Sign out');
  await tabB.waitFor(`location.pathname.includes('/owner/login')`);
  await uiLogin(tabB, baseUrl, 'owner', 'b1-owner', DEFAULT_PASSWORD);
  await tabB.waitForText('Demo Workspace B');

  // Tab A attempts to save its stale Add booth form -> must NOT create a booth in Owner B's workspace
  const beforeCount = db.prepare('SELECT COUNT(*) AS n FROM booths').get().n;
  const submitExists = await tabA.eval(`Boolean(document.querySelector('dialog button[type="submit"], [role="dialog"] button[type="submit"]'))`);
  assert.ok(submitExists, 'The stale form must actually attempt a save');
  if (submitExists) {
    await tabA.click('dialog button[type="submit"], [role="dialog"] button[type="submit"]');
  }
  await tabA.waitFor(
    `Boolean(document.body.innerText.match(/changed|refresh|mismatch|session|sign in/i))`,
    { timeoutMs: 5000, label: 'actor mismatch or re-auth warning' }
  );
  await tabA.waitFor("document.querySelector('dialog')?.innerText.includes('Signed-in account changed')");
  const afterCount = db.prepare('SELECT COUNT(*) AS n FROM booths').get().n;
  assert.equal(afterCount, beforeCount, 'Stale Tab A must not create a booth in Owner B workspace');
});

test('Browser E2E: F05 settings integrity, F06 inactive booth report, F19 dashboard isolation, and mobile viewport', async (t) => {
  const { db, baseUrl } = await createTestServer(t, { initialNow: NOW_DEC_14, clearMustChangePassword: true });
  const { page } = await launchBrowser(t);

  await uiLogin(page, baseUrl, 'owner', 'owner', DEFAULT_PASSWORD);
  const ownerA = db.prepare("SELECT id, workspace_id FROM users WHERE username = 'owner'").get();
  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.workspace_id).id;
  const boothA2 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 2'").get(ownerA.workspace_id).id;

  // F05: Settings integrity panel calls API-038 and displays scoped check results
  await page.goto(`${baseUrl}/owner/booths/${boothA1}/settings`);
  await page.waitForText('Data integrity');
  await page.waitFor(
    `Boolean(document.body.innerText.match(/passed|healthy|checks|ok/i))`,
    { timeoutMs: 5000, label: 'scoped integrity status' }
  );

  // F06: Inactive booth A2 report still loads historical territory choices
  db.prepare('UPDATE booths SET active = 0 WHERE id = ?').run(boothA2);
  await page.goto(`${baseUrl}/owner/booths/${boothA2}/report`);
  await page.waitForText('North Street');

  // F19: Corrupting November aggregate isolates monthly error while keeping daily dashboard totals visible
  db.prepare("UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE booth_id = ? AND delivery_date = '2026-11-03'").run(boothA1);
  await page.goto(`${baseUrl}/owner/booths/${boothA1}/dashboard`);
  await page.waitFor(`Boolean(document.querySelector('input[type="date"]'))`);
  await page.fill('input[type="date"]', '2026-12-06');
  await page.fill('input[type="month"]', '2026-11');
  await page.waitForText('14.825');
  assert.equal(page.exceptions.length, 0, `Unexpected dashboard exceptions: ${page.exceptions.join('; ')}`);

  // Mobile viewport (390x844) reconciliation renders cleanly
  await page.setViewport(390, 844);
  await page.goto(`${baseUrl}/owner/booths/${boothA1}/reconciliation?date=2026-12-06`);
  await page.waitForText('North Street');
  await page.waitFor("document.querySelector('.mobile-ledger')?.innerText.includes('Submitted by: Deliveryman One')");
  assert.equal(page.exceptions.length, 0, `Unexpected mobile exceptions: ${page.exceptions.join('; ')}`);
});

test('Browser E2E: F02, F03, F04, F16 round blur autosave, offline retry, Back/Forward block, and cross-actor return recheck', async (t) => {
  const { db, baseUrl, api, loginAs } = await createTestServer(t, { initialNow: NOW_DEC_14, clearMustChangePassword: true });
  const { page } = await launchBrowser(t);

  const ownerA = await loginAs('owner', 'owner', DEFAULT_PASSWORD);
  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.user.workspaceId).id;
  const northId = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(boothA1).id;

  // Deliveryman logs in and opens North Street round on 2026-12-14
  await uiLogin(page, baseUrl, 'lineman', 'lineman1', DEFAULT_PASSWORD);
  await page.waitForText('North Street');
  await page.goto(`${baseUrl}/lineman/round/${northId}/2026-12-14/absences`);
  await page.waitForText('Start daily round');
  await page.clickButtonByText('Start daily round');
  await page.waitForText('Murugan');

  // F16: Open Partial / Edit on first customer, change packet input, and blur -> autosave -> Saved server state
  await page.clickButtonByText('Partial');
  await page.waitFor(`Boolean(document.querySelector('input[type="number"]'))`);
  await page.fill('input[type="number"]', '1');
  await page.waitForText('Saved server state');

  // F16: Go offline, mark Full on second customer -> Save and continue fails cleanly without losing edits
  await page.setOffline(true);
  await page.eval(`(() => {
    const btns = Array.from(document.querySelectorAll('button')).filter(b => b.innerText.trim() === 'Full' && !b.disabled);
    if (btns[1]) btns[1].click();
  })()`);
  await page.clickButtonByText('Save and continue');
  await page.waitFor(`Boolean(document.body.innerText.match(/failed|network|offline|error/i))`);

  // Reconnect and save
  await page.setOffline(false);
  await page.clickButtonByText('Save and continue');
  await page.waitFor(`location.pathname.endsWith('/extra-sale')`);

  // Continue to return step and save explicit zero return
  await page.clickButtonByText('Save and continue');
  await page.waitFor(`location.pathname.endsWith('/return')`);
  await page.click('input[type="checkbox"]');
  await page.clickButtonByText('Save and continue');
  await page.waitFor(`location.pathname.endsWith('/review')`);

  // F02: Owner modifies absence in a separate API session -> expected return changes -> Reload in browser must disable Submit
  const roundRow = db.prepare("SELECT id, row_version FROM daily_rounds WHERE territory_id = ? AND delivery_date = '2026-12-14'").get(northId);
  const ownerPut = await api(`/api/booths/${boothA1}/daily-rounds/${roundRow.id}`, {
    method: 'PUT',
    cookie: ownerA.cookie,
    body: { rowVersion: roundRow.row_version, entries: [], extraSaleItems: [] },
  });
  assert.equal(ownerPut.status, 200);
  assert.equal(ownerPut.data.round.returnRecheckRequired, true);

  await page.clickButtonByText('Reload saved round');
  await page.waitFor(`Boolean(document.body.innerText.match(/recheck|confirm/i))`);
  const submitDisabled = await page.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Submit round'));
    return Boolean(btn && btn.disabled);
  })()`);
  assert.equal(submitDisabled, true, 'Submit round must be disabled until return recheck is completed');

  // F04: Save a nonzero return, then clear it to explicit zero and verify erase confirmation
  await page.clickButtonByText('3. Return');
  await page.waitFor(`location.pathname.endsWith('/return')`);
  await page.fill('input[type="number"]', '1');
  await page.eval(`(() => { const cb = document.querySelector('input[type="checkbox"]'); if (cb && !cb.checked) cb.click(); })()`);
  await page.clickButtonByText('Save and continue');
  await page.waitFor(`location.pathname.endsWith('/review')`);

  await page.clickButtonByText('3. Return');
  await page.waitFor(`location.pathname.endsWith('/return')`);
  await page.fill('input[type="number"]', '0');
  await page.eval(`(() => { const cb = document.querySelector('input[type="checkbox"]'); if (cb && !cb.checked) cb.click(); })()`);
  const dialogsBeforeClear = page.dialogs.length;
  page.nextDialogAccept = true;
  await page.clickButtonByText('Save and continue');
  await page.waitFor(`location.pathname.endsWith('/review')`);
  assert.ok(page.dialogs.length > dialogsBeforeClear, 'Clearing a saved nonzero return must prompt confirmation (F04)');

  // F03: Navigate via in-SPA stepper to absences, edit, and test browser Back with cancel (stays on absences)
  await page.clickButtonByText('1. Absences');
  await page.waitFor(`location.pathname.endsWith('/absences')`);
  await page.waitForText('Murugan');
  await page.setOffline(true); // prevent autosave so dirty state remains
  await page.clickButtonByText('Full');
  await page.waitForText('Unsaved changes');

  const dialogsBeforeBack = page.dialogs.length;
  page.nextDialogAccept = false;
  await page.eval('history.back()');
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(
    page.dialogs.slice(dialogsBeforeBack).some((d) => /discard/i.test(d)),
    `Expected discard confirm dialog, got: ${page.dialogs.slice(dialogsBeforeBack).join('; ')}`
  );
  const stillOnAbsences = await page.eval(`location.pathname.endsWith('/absences')`);
  assert.equal(stillOnAbsences, true, 'Cancelling discard dialog must keep user on absences');
  await page.setOffline(false);
});

async function ownerBrowser(t) {
  const { db, baseUrl, dir, setNow } = await createTestServer(t, { initialNow: NOW_DEC_14, clearMustChangePassword: true });
  const { page, openPage } = await launchBrowser(t);
  await uiLogin(page, baseUrl, 'owner', 'owner');
  await page.waitForText('Booth 1');
  const booth = db.prepare("SELECT id FROM booths WHERE name='Booth 1' ORDER BY id LIMIT 1").get();
  return { db, page, openPage, setNow, dir, base: baseUrl + '/owner/booths/' + booth.id, booth };
}

test('Owner reopens and corrects a submitted round, prints and downloads a monthly report', async t => {
  const { db, page, dir, base, booth } = await ownerBrowser(t);
  const round = db.prepare("SELECT * FROM daily_rounds WHERE booth_id=? AND delivery_date='2026-12-06' AND status='submitted' LIMIT 1").get(booth.id);
  await page.goto(base + '/reconciliation/' + round.id + '/correct');
  await page.clickButtonByText('Reopen submitted round');
  await page.click('dialog .editor-actions button.primary');
  await page.waitForText('Proposed correction');
  await page.clickButtonByText('Note');
  await page.fill('textarea', 'Verified in browser');
  await page.clickButtonByText('Review and confirm correction');
  await page.clickButtonByText('Confirm and resubmit');
  await page.waitForText('Reopen submitted round');
  const saved = db.prepare('SELECT * FROM daily_rounds WHERE id=?').get(round.id);
  assert.equal(saved.extra_sales_note, 'Verified in browser');
  assert.equal(saved.lineman_user_id, round.lineman_user_id);
  assert.equal(saved.status, 'submitted');

  await page.goto(base + '/report?referenceMonth=2026-11');
  await page.waitFor("!!document.querySelector('.print-report')");
  assert.deepEqual(await page.eval("Array.from(document.querySelectorAll('.overview-metrics strong'), el => el.innerText)"), ['7', '7 L', '2 L', '9 L', '5']);
  await page.fillByLabel('Find customer in report', 'Lakshmi');
  await page.waitFor("document.querySelector('.ledger-item summary')?.innerText.includes('1.5 L combined')");
  await page.send('Emulation.setEmulatedMedia', { media: 'print' });
  assert.match(await page.eval("document.querySelector('.print-report').innerText"), /Full: 1.5 L .*Combined: 1.5 L .*Customers: 1/);
  assert.equal(await page.eval("document.querySelector('.print-report').innerText.includes('Booth 1') && document.querySelector('.print-report').offsetHeight > 0"), true);
  const pdf = await page.send('Page.printToPDF');
  assert.ok(pdf.data.length > 1000);
  await page.send('Emulation.setEmulatedMedia', { media: 'screen' });
  await page.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  await page.clickButtonByText('Export CSV');
  const { readFileSync, existsSync } = await import('node:fs');
  const file = dir + '/absences-booth-' + booth.id + '-2026-11.csv';
  for (let i = 0; i < 100 && !existsSync(file); i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.match(readFileSync(file, 'utf8'), /Booth 1.*CUS-/);
  assert.deepEqual(page.exceptions, []);
});

test('Owner creates a territory and deliveryman and assigns the territory', async t => {
  const { db, page, base } = await ownerBrowser(t);
  await page.goto(base + '/territories');
  await page.clickButtonByText('Add territory');
  await page.fill('input[name=name]', 'Test lane');
  await page.click('dialog .editor-actions button.primary');
  await page.waitForText('Test lane');
  await page.goto(base + '/linemen');
  await page.clickButtonByText('Add deliveryman');
  for (const [key, value] of Object.entries({ displayName: 'Test courier', username: 'test.courier', temporaryPassword: DEFAULT_PASSWORD, confirmPassword: DEFAULT_PASSWORD })) {
    await page.fill('input[name=' + key + ']', value);
  }
  await page.click('dialog .editor-actions button.primary');
  await page.waitForText('Test courier');
  await page.clickButtonByText('Assign territory');
  for (const [name, table, condition] of [['linemanUserId','users',"username='test.courier'"], ['territoryId','territories',"name='Test lane'"]]) {
    const { id } = db.prepare('SELECT id FROM ' + table + ' WHERE ' + condition).get();
    await page.select('select[name=' + name + ']', String(id));
  }
  await page.click('dialog .editor-actions button.primary');
  await page.waitFor("!document.querySelector('dialog[open]')");
  await page.waitForText('Test lane');
  assert.deepEqual(page.exceptions, []);
});

test('Browser E2E: round save queue preserves later edits, step navigation and explicit zero through submission', async (t) => {
  const { db, baseUrl } = await createTestServer(t, { initialNow: NOW_DEC_14, clearMustChangePassword: true });
  const { page } = await launchBrowser(t);
  const territory = db.prepare("SELECT id FROM territories WHERE name = 'North Street' ORDER BY id LIMIT 1").get();
  const readRound = db.prepare(`
    SELECT status, row_version, extra_sales_note, return_entered, actual_return_ml, total_undelivered_ml
    FROM daily_rounds WHERE territory_id = ? AND delivery_date = '2026-12-14'
  `);
  await uiLogin(page, baseUrl, 'lineman', 'lineman1');
  await page.goto(`${baseUrl}/lineman/round/${territory.id}/2026-12-14/absences`);
  await page.clickButtonByText('Start daily round');
  await page.clickButtonByText('Full');
  await page.clickButtonByText('2. Extra sold');
  await page.waitForText('Extra milk sold');
  const initial = readRound.get(territory.id);
  assert.ok(initial.total_undelivered_ml > 0);

  // Hold the first successful response after SQLite commits, then edit again.
  await page.eval(`(() => {
    const request = window.fetch;
    let delayed = false;
    window.fetch = async (...args) => {
      const response = await request(...args);
      if (!delayed && args[1]?.method === 'PUT') {
        delayed = true;
        await new Promise(resolve => { window.releaseSave = resolve; });
      }
      return response;
    };
  })()`);
  await page.fill('textarea', 'First note');
  await page.waitFor('Boolean(window.releaseSave)');
  assert.equal(readRound.get(territory.id).extra_sales_note, 'First note');
  await page.fill('textarea', 'Latest note');
  await page.clickButtonByText('Save and continue');
  await page.eval('window.releaseSave()');
  await page.waitForText('No milk returned');
  const edited = readRound.get(territory.id);
  assert.equal(edited.extra_sales_note, 'Latest note');
  assert.equal(edited.row_version, initial.row_version + 2);
  assert.equal(edited.return_entered, 0);
  await page.clickButtonByText('No milk returned');
  await page.clickButtonByText('Save and continue');
  await page.clickButtonByText('Submit round');
  await page.clickButtonByText('Confirm submission');
  await page.waitForText('Submitted by:');
  const submitted = readRound.get(territory.id);
  assert.equal(submitted.status, 'submitted');
  assert.equal(submitted.return_entered, 1);
  assert.equal(submitted.actual_return_ml, 0);
  assert.equal(submitted.extra_sales_note, 'Latest note');
});

test('Catalogue creation persists a workspace preset and expiry retry keeps the editor bound to its owner', async t => {
  const { db, page, openPage, setNow, base } = await ownerBrowser(t);
  const origin = new URL(base).origin;
  await page.goto(origin + '/owner/workspace/catalogue');
  await page.clickButtonByText('Add packet preset');
  await page.fill('input[name=productName]', 'Test packet');
  await page.fill('input[name=packSizeMl]', '250');
  await page.click('dialog .editor-actions button.primary');
  await page.waitForText('Test packet');
  assert.equal(db.prepare("SELECT COUNT(*) FROM return_product_presets WHERE product_name='Test packet'").pluck().get(), 1);
  setNow('2026-12-14T14:01:00Z');
  await page.clickButtonByText('Add packet preset');
  await page.fill('input[name=productName]', 'Pending');
  await page.fill('input[name=packSizeMl]', '200');
  await page.click('dialog .editor-actions button.primary');
  await page.waitForText('Retry session');
  const retry = await page.eval(`(() => {
    const button = Array.from(document.querySelectorAll('dialog button')).find(el => el.textContent === 'Retry session');
    button.scrollIntoView({ block: 'center' });
    const rect = button.getBoundingClientRect();
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    return document.elementFromPoint(point.x, point.y) === button ? point : null;
  })()`);
  assert.ok(retry, 'Retry must be reachable inside the active modal');
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...retry });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...retry });
  await page.waitFor("document.querySelector('dialog input[name=productName]')?.value === 'Pending'");
  await page.waitForText('Retry session');
  await uiLogin(await openPage(), origin, 'owner', 'owner');
  await page.waitFor("!document.querySelector('dialog').innerText.includes('Retry session')");
  const pendingCount = () => db.prepare("SELECT COUNT(*) FROM return_product_presets WHERE product_name='Pending'").pluck().get();
  assert.equal(pendingCount(), 0);
  await page.click('dialog .editor-actions button.primary');
  await page.waitForText('Pending');
  assert.equal(pendingCount(), 1);
  assert.deepEqual(page.exceptions, []);
});

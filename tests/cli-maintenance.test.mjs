import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { openDatabase } from '../server/src/db/connection.js';

const execFileAsync = promisify(execFile);
const ROOT_DIR = fileURLToPath(new URL('../', import.meta.url));
const SERVER_DIR = path.join(ROOT_DIR, 'server');

function makeTempWorkspace(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('CLI maintenance: seed-demo, check-integrity, backup-db, and restore-db on isolated temp paths', async (t) => {
  const dir = makeTempWorkspace(t);
  const dbPath = path.join(dir, 'demo-fixture.db');
  const backupDir = path.join(dir, 'backups');
  const env = { ...process.env, DB_PATH: dbPath, BACKUP_DIR: backupDir };

  // Non-demo DB_PATH must be refused by seed-demo.js
  await assert.rejects(
    () => execFileAsync('node', ['scripts/seed-demo.js'], {
      cwd: SERVER_DIR,
      env: { ...process.env, DB_PATH: path.join(dir, 'production.db'), BACKUP_DIR: backupDir },
    }),
    (err) => err.code !== 0
  );

  // Seed fresh isolated demo DB
  const seedRes = await execFileAsync('node', ['scripts/seed-demo.js'], { cwd: SERVER_DIR, env });
  assert.match(seedRes.stdout, /Development fixture created/i);
  assert.equal(existsSync(dbPath), true);

  // check-integrity.js passes on clean DB
  const checkClean = await execFileAsync('node', ['scripts/check-integrity.js'], { cwd: SERVER_DIR, env });
  assert.match(checkClean.stdout, /Implemented integrity checks passed/i);

  // backup-db.js creates a verified backup in backupDir
  await execFileAsync('node', ['scripts/backup-db.js'], { cwd: SERVER_DIR, env });
  const backups = readdirSync(backupDir).filter((f) => f.endsWith('.db'));
  assert.ok(backups.length >= 1, 'Expected at least one backup .db file');

  // Corrupt DB and verify check-integrity.js exits non-zero
  const db = openDatabase(dbPath);
  try {
    db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE id = (SELECT MIN(id) FROM daily_rounds)').run();
  } finally {
    db.close();
  }
  await assert.rejects(
    () => execFileAsync('node', ['scripts/check-integrity.js'], { cwd: SERVER_DIR, env }),
    (err) => err.code !== 0
  );

  // If restore-db.js exists, verify restoring the backup to a fresh target path
  const restoreScript = path.join(SERVER_DIR, 'scripts', 'restore-db.js');
  if (existsSync(restoreScript)) {
    const restoredPath = path.join(dir, 'restored-demo.db');
    await execFileAsync('node', ['scripts/restore-db.js', path.join(backupDir, backups[0]), restoredPath], {
      cwd: SERVER_DIR,
      env: { ...process.env, DB_PATH: restoredPath, BACKUP_DIR: backupDir },
    });
    assert.equal(existsSync(restoredPath), true);
    const checkRestored = await execFileAsync('node', ['scripts/check-integrity.js'], {
      cwd: SERVER_DIR,
      env: { ...process.env, DB_PATH: restoredPath, BACKUP_DIR: backupDir },
    });
    assert.match(checkRestored.stdout, /Implemented integrity checks passed/i);
  }
});

test('F07: Server startup reports occupied port cleanly instead of TypeError on server.address()', async (t) => {
  const dir = makeTempWorkspace(t);
  const dbPath = path.join(dir, 'demo-port.db');
  const backupDir = path.join(dir, 'backups');

  // Seed first so initializeDatabase() succeeds
  await execFileAsync('node', ['scripts/seed-demo.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, DB_PATH: dbPath, BACKUP_DIR: backupDir },
  });

  // Occupy an ephemeral port
  const blocker = net.createServer();
  blocker.listen(0, '127.0.0.1');
  await once(blocker, 'listening');
  t.after(() => blocker.close());
  const occupiedPort = blocker.address().port;

  const child = spawn('node', ['src/index.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: String(occupiedPort), DB_PATH: dbPath, BACKUP_DIR: backupDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const [code] = await once(child, 'exit');
  assert.notEqual(code, 0);
  assert.doesNotMatch(stdout, /Server running/);
  assert.equal(readdirSync(backupDir).some(name => name.startsWith('auto-')), false);
  assert.doesNotMatch(stderr, /Cannot read properties of null \(reading 'port'\)/);
  assert.match(stderr, /EADDRINUSE|already in use|startup failed|listen/i);
});

test('TC-142 production process serves deep links and API with automatic startup backup', { timeout: 15000 }, async t => {
  const dir = makeTempWorkspace(t);
  const backupDir = path.join(dir, 'backups');
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env, PORT: '0', NODE_ENV: 'production',
      DB_PATH: path.join(dir, 'production-test.db'), BACKUP_DIR: backupDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) {
      const stopped = once(child, 'exit');
      child.kill();
      await stopped;
    }
  });
  let output = '';
  let port;
  for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
    output += chunk;
    port = output.match(/Server running at http:\/\/localhost:(\d+)/)?.[1];
    if (port) break;
  }
  assert.ok(port);
  const base = 'http://127.0.0.1:' + port;
  const home = await fetch(base);
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /id="root"/);
  const report = await fetch(base + '/owner/booths/1/report');
  assert.equal(await report.text(), html);
  const health = await fetch(base + '/api/system/health');
  assert.deepEqual(await health.json(), { status: 'ok' });
  const unknown = await fetch(base + '/api/system/backups');
  assert.equal(unknown.status, 404);
  assert.match(unknown.headers.get('content-type'), /application\/json/);
  assert.equal(readdirSync(backupDir).filter(name => name.startsWith('auto-')).length, 1);
});

test('Invalid startup configuration is refused before opening SQLite', async t => {
  const dir = makeTempWorkspace(t);
  const dbPath = path.join(dir, 'startup-test.db');
  for (const invalid of [{ PORT: '65536' }, { BUSINESS_TZ: 'Invalid/TimeZone' }]) {
    await assert.rejects(execFileAsync(process.execPath, ['src/index.js'], {
      cwd: SERVER_DIR,
      env: { ...process.env, DB_PATH: dbPath, BACKUP_DIR: path.join(dir, 'backups'), ...invalid },
    }), error => error.code === 1 && /Server startup failed:/.test(error.stderr));
    assert.equal(existsSync(dbPath), false);
  }
});

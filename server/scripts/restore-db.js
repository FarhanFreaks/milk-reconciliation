// Trusted OS administrator CLI only. Stop the server before restoring a database.
import { chmodSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { config } from '../src/config/index.js';
import { prepareBackupDirectory } from '../src/services/backupService.js';
import { runIntegrityChecks } from '../src/db/integrity.js';

function prepareSnapshot(file) {
  const backup = new Database(file, { fileMustExist: true });
  try {
    const known = readdirSync(new URL('../src/db/migrations/', import.meta.url))
      .filter(name => /^\d{3}_.+\.sql$/.test(name)).sort();
    const applied = backup.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all();
    if (!applied.length || applied.some(({ version, name }, i) => version !== i + 1 || known[i] !== name)) {
      throw new Error('Unknown or incomplete migration history in backup.');
    }
    if (applied.length >= 4) {
      backup.prepare('SELECT row_version FROM customers LIMIT 0');
      backup.prepare('SELECT return_recheck_required FROM daily_rounds LIMIT 0');
      backup.prepare('SELECT request_hash FROM idempotency_keys LIMIT 0');
    }
    // A session may have been revoked since this snapshot was taken.
    // Change only the staging copy, and keep all writes in the main file.
    backup.pragma('journal_mode = DELETE');
    const revokedSessions = backup.prepare('DELETE FROM sessions').run().changes;
    const report = runIntegrityChecks(backup);
    if (!report.ok) {
      const failures = report.checks.filter(c => !c.passed).map(c => c.id);
      throw new Error(`Backup integrity failed: ${failures.join(', ')}`);
    }
    return {
      schemaVersion: applied.length,
      revokedSessions,
      customers: backup.prepare('SELECT COUNT(*) AS n FROM customers').get().n,
      rounds: backup.prepare('SELECT COUNT(*) AS n FROM daily_rounds').get().n,
    };
  } finally {
    backup.close();
  }
}

function preserveTarget(target, backupDir) {
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error('Target must be a regular database file without links.');
  }
  const safetyPath = path.join(prepareBackupDirectory(backupDir), 'before-restore-' + randomUUID() + '.db');
  const db = new Database(target, { fileMustExist: true, timeout: 0 });
  try {
    // An idle WAL connection still holds a shared lock. Require exclusive
    // access before checkpointing or preserving any current data.
    db.pragma('locking_mode = EXCLUSIVE');
    db.exec('BEGIN EXCLUSIVE; ROLLBACK;');
    db.prepare('VACUUM INTO ?').run(safetyPath);
    chmodSync(safetyPath, 0o600);
  } catch (error) {
    if (error.code === 'SQLITE_BUSY' || error.code === 'SQLITE_LOCKED') {
      throw new Error('Target database is busy or in use. Stop the server before restoring.');
    }
    throw error;
  } finally {
    db.close();
  }
  return safetyPath;
}

function assertNoJournal(file) {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    if (lstatSync(file + suffix, { throwIfNoEntry: false })) {
      throw new Error('Database has journal files. Stop the server and check SQLite recovery before restoring.');
    }
  }
}

export function restoreBackup({ backupPath, targetDbPath = config.dbPath, backupDir = config.backupDir } = {}) {
  if (!backupPath || !existsSync(backupPath) || !lstatSync(backupPath).isFile()) {
    throw new Error('Backup path must be an existing regular file.');
  }
  const source = path.resolve(backupPath);
  const target = path.resolve(targetDbPath);
  if (source === target) throw new Error('Backup and target must be different files.');
  assertNoJournal(source);
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const staging = target + '.restore-' + randomUUID() + '.tmp';
  try {
    copyFileSync(source, staging, constants.COPYFILE_EXCL);
    chmodSync(staging, 0o600);
    const counts = prepareSnapshot(staging);
    const safetyPath = preserveTarget(target, backupDir);
    assertNoJournal(target);
    renameSync(staging, target);
    return {
      restoredFrom: source,
      targetDbPath: target,
      safetyPath,
      restoredAt: new Date().toISOString(),
      ...counts,
    };
  } finally {
    for (const suffix of ['', '-wal', '-shm']) rmSync(staging + suffix, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const backupArg = process.argv[2];
  if (!backupArg || !process.env.DB_PATH) {
    console.error('Usage: DB_PATH=/path/to/target.db node scripts/restore-db.js /path/to/backup.db');
    process.exitCode = 1;
  } else {
    try {
      const result = restoreBackup({ backupPath: backupArg, targetDbPath: config.dbPath });
      console.log('Database restored successfully');
      console.table(result);
    } catch (error) {
      console.error('Restore failed:', error.message);
      process.exitCode = 1;
    }
  }
}

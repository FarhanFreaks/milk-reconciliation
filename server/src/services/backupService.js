import { chmodSync, mkdirSync, readdirSync, statSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import Database from 'better-sqlite3';

import { config } from '../config/index.js';
import { businessDate } from '../utils/authValidation.js';

const projectRoot = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
const autoPattern = /^auto-[a-f0-9]{16}-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9-]{36}\.db$/;

export function prepareBackupDirectory(directory) {
  const backupDir = path.resolve(directory);
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const relative = path.relative(projectRoot, realpathSync(backupDir));
  if (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
    throw new Error('Backup directory must be outside the project');
  }
  return backupDir;
}

// A shared operator directory may contain backups for other databases.
function automaticPrefix(db) {
  const id = createHash('sha256').update(realpathSync(db.name)).digest('hex').slice(0, 16);
  return `auto-${id}-`;
}

function automaticFiles(backupDir, prefix) {
  return readdirSync(backupDir, { withFileTypes: true })
    .filter(file => file.isFile() && file.name.startsWith(prefix) && autoPattern.test(file.name))
    .map(file => file.name).sort().reverse();
}

function verifySnapshot(file) {
  const backup = new Database(file, { readonly: true, fileMustExist: true });
  try {
    if (backup.pragma('integrity_check', { simple: true }) !== 'ok' ||
        backup.pragma('foreign_key_check').length > 0) {
      throw new Error('Backup verification failed');
    }
  } finally {
    backup.close();
  }
}

export function createBackup(db, {
  kind = 'manual', retention = 14, backupDir = config.backupDir, now = Date.now(),
} = {}) {
  if (!['manual', 'auto'].includes(kind) || !Number.isSafeInteger(retention) || retention < 1) {
    throw new Error('Invalid backup kind or retention');
  }
  const dir = prepareBackupDirectory(backupDir);
  const createdAt = new Date(now).toISOString();
  const timestamp = createdAt.replace(/[:.]/g, '-');
  const prefix = kind === 'auto'
    ? automaticPrefix(db) + businessDate(now, config.businessTimeZone) + '-'
    : 'manual-';
  const fileName = `${prefix}${timestamp}-${randomUUID()}.db`;
  const destination = path.join(dir, fileName);
  const staging = destination + '.tmp';
  try {
    db.prepare('VACUUM INTO ?').run(staging);
    chmodSync(staging, 0o600);
    verifySnapshot(staging);
    renameSync(staging, destination);
  } finally {
    rmSync(staging, { force: true });
  }
  const result = { fileName, kind, createdAt, sizeBytes: statSync(destination).size };
  if (kind === 'auto') {
    for (const oldFile of automaticFiles(dir, automaticPrefix(db)).slice(retention)) {
      rmSync(path.join(dir, oldFile), { force: true });
    }
  }
  return result;
}

export function ensureDailyBackup(db, { backupDir = config.backupDir, now = Date.now() } = {}) {
  const day = businessDate(now, config.businessTimeZone);
  const prefix = automaticPrefix(db) + day + '-';
  if (automaticFiles(prepareBackupDirectory(backupDir), prefix).length) return;
  return createBackup(db, { kind: 'auto', backupDir, now });
}

export function startDailyBackups(db) {
  function check() {
    try {
      ensureDailyBackup(db);
    } catch (error) {
      console.error('Automatic backup failed. Retrying in 15 minutes.', error.message);
    }
  }
  check();
  return setInterval(check, 15 * 60 * 1000).unref();
}

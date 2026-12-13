
import { readdirSync, readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

import { config } from "../config/index.js";
import { openDatabase } from "./connection.js";
import { withTransaction } from "./transaction.js";

const migrationsDir = fileURLToPath(
  new URL("./migrations/", import.meta.url)
);

function verifyIntegrity(db) {
  if (db.pragma("integrity_check", { simple: true }) !== "ok") {
    throw new Error("Database integrity check failed");
  }

  if (db.pragma("foreign_key_check").length > 0) {
    throw new Error("Foreign key integrity check failed");
  }
}

function backupBeforeMigration(db, version) {
  mkdirSync(config.backupDir, { recursive: true });

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const backupPath = path.join(
    config.backupDir,
    `pre-migration-${version}-${timestamp}.db`
  );

  db.prepare("VACUUM INTO ?").run(backupPath);

  const backup = new Database(backupPath, {
    readonly: true,
    fileMustExist: true,
  });

  try {
    verifyIntegrity(backup);
  } finally {
    backup.close();
  }

  console.log(`Backup created: ${backupPath}`);
}

export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);

  const files = readdirSync(migrationsDir)
    .filter((file) => /^\d{3}_.+\.sql$/.test(file))
    .sort();

  const versions = files.map(
    (file) => Number(file.split("_")[0])
  );

  if (new Set(versions).size !== versions.length) {
    throw new Error("Duplicate migration version");
  }

  const applied = db.prepare(`
    SELECT version, name
    FROM schema_migrations
    ORDER BY version
  `).all();

  const appliedVersions = new Set(
    applied.map((row) => row.version)
  );

  for (const row of applied) {
    if (!files.includes(row.name) ||
        Number(row.name.split("_")[0]) !== row.version) {
      throw new Error(`Applied migration missing: ${row.name}`);
    }
  }

  const latestVersion = Math.max(
    0,
    ...appliedVersions
  );

  const recordMigration = db.prepare(`
    INSERT INTO schema_migrations
      (version, name, applied_at)
    VALUES (?, ?, ?)
  `);

  let count = 0;

  for (const file of files) {
    const version = Number(file.split("_")[0]);

    if (appliedVersions.has(version)) {
      continue;
    }

    if (version <= latestVersion) {
      throw new Error(`Out-of-order migration: ${file}`);
    }

    const sql = readFileSync(
      path.join(migrationsDir, file),
      "utf8"
    );

    backupBeforeMigration(db, version);

    withTransaction(db, () => {
      db.exec(sql);

      recordMigration.run(
        version,
        file,
        new Date().toISOString()
      );

      verifyIntegrity(db);
    });

    count++;

    console.log(`Migration applied: ${file}`);
  }

  console.log(
    count === 0
      ? "No pending migrations."
      : `${count} migration(s) applied.`
  );
}

// Allow this file to run directly from the terminal.
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const db = openDatabase();

  try {
    runMigrations(db);
  } finally {
    db.close();
  }
}

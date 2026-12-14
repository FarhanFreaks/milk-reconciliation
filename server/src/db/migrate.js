import { readdirSync, readFileSync, mkdirSync, chmodSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

import { config } from "../config/index.js";
import { openDatabase } from "./connection.js";
import { randomUUID, createHash } from "node:crypto";
import { runIntegrityChecks } from "./integrity.js";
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

function backupBeforeMigration(db, version, backupDir) {
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const relative = path.relative(realpathSync(fileURLToPath(new URL("../../../", import.meta.url))), realpathSync(backupDir));
  if (relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))) {
    throw new Error("Migration backup directory must be outside the project");
  }

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const backupPath = path.join(
    backupDir,
    `pre-migration-${version}-${timestamp}-${randomUUID()}.db`
  );

  db.prepare("VACUUM INTO ?").run(backupPath);
  chmodSync(backupPath, 0o600);

  const backup = new Database(backupPath, {
    readonly: true,
    fileMustExist: true,
  });

  try {
    verifyIntegrity(backup);
  } finally {
    backup.close();
  }

  console.log(`Backup created: ${backupPath} (SHA-256 ${createHash("sha256").update(readFileSync(backupPath)).digest("hex")})`);
}

// Populated v0.7 databases require explicit single-business mapping and offline maintenance.
const legacyTables = ["users", "territories", "territory_assignments", "customers", "customer_territory_history", "customer_active_periods", "customer_quantity_history", "customer_quantity_packets", "daily_rounds", "daily_round_customers", "daily_round_customer_packets", "daily_customer_entries", "daily_absence_packets", "daily_extra_sale_items", "daily_return_items"];
function legacyMapping(db, mapping) {
  const original=readFileSync(path.join(migrationsDir,'001_core_schema.sql'),'utf8');
  const definitions=[...original.matchAll(/CREATE TABLE (\w+) \([\s\S]*?\n\);/g), ...original.matchAll(/CREATE (?:UNIQUE )?INDEX (\w+) .*?;/g)];
  const normalize = text => text.trim().replace(/;$/, '').replace(/\s+/g,' ');
  const expected=new Map(definitions.map(m=>[m[1],normalize(m[0])]));
  const actual=db.prepare("SELECT name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name<>'schema_migrations'").all();
  if (actual.length!==expected.size || actual.some(o=>!expected.has(o.name)||normalize(o.sql)!==expected.get(o.name))) {
    throw new Error("Legacy schema differs from 001; review before reconstruction");
  }
  const ownerCount = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='owner'").get().n;
  const populated = legacyTables.some(t => db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get()) || !!db.prepare("SELECT 1 FROM sessions LIMIT 1").get();
  const report = runIntegrityChecks(db);
  if (!report.ok) throw new Error("Legacy business integrity failed: " + report.checks.filter(c=>!c.passed).map(c=>c.id).join(", "));
  if (!populated) {
    const expected = [["Delite",500,20],["Full Cream Milk (FCM)",165,30],["Full Cream Milk (FCM)",500,40],["Full Cream Milk (FCM)",1000,50],["Green Magic (GM)",500,10]];
    const actual = db.prepare("SELECT product_name,pack_size_ml,sort_order,active,retired_at,retired_by_user_id FROM return_product_presets ORDER BY product_name COLLATE BINARY,pack_size_ml").all();
    if (actual.length !== expected.length || actual.some((r,i)=>r.product_name!==expected[i][0] || r.pack_size_ml!==expected[i][1] || r.sort_order!==expected[i][2] || r.active!==1 || r.retired_at!==null || r.retired_by_user_id!==null)) throw new Error("Unowned catalogue differs from the original five seed rows; explicit review required");
    return { populated:0, workspaceName:null, boothName:null };
  }
  if (ownerCount!==1) throw new Error("Legacy migration requires exactly one verified owner; manual mapping required");
  const workspaceName = mapping?.workspaceName?.trim();
  const boothName = mapping?.boothName?.trim();
  if (!workspaceName || workspaceName.length>80 || !boothName || boothName.length>60) throw new Error("Populated legacy database: explicit offline workspace/booth mapping required");
  return { populated:1, workspaceName, boothName };
}

export function runMigrations(db, { targetVersion=Infinity, backupDir=config.backupDir, legacyScope=null, allowTenantMigration=false } = {}) {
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

  if (applied.some(row => row.version > targetVersion)) throw new Error("Database already exceeds requested migration version");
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

    if (version > targetVersion) continue;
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

    verifyIntegrity(db);
    // 003 rebuilds tables. FK enforcement can only change OUTSIDE a transaction.
    const rebuild = version === 3;
    if (rebuild && !allowTenantMigration && latestVersion > 0) throw new Error("Tenant migration requires explicit offline maintenance; run migrate.js with the server stopped");
    if (rebuild && db.inTransaction) throw new Error("Migration 003 requires its own connection/transaction");
    const mapping = rebuild ? legacyMapping(db, legacyScope) : null;
    backupBeforeMigration(db, version, backupDir);
    if (rebuild) db.pragma("foreign_keys = OFF");
    try {
      if (rebuild && db.pragma("foreign_keys", {simple:true}) !== 0) throw new Error("Could not disable FK enforcement for reconstruction");
      withTransaction(db, () => {
        if (rebuild) {
          // Recheck mapping and integrity inside the write lock.
          const current=legacyMapping(db, legacyScope);
          if (JSON.stringify(current)!==JSON.stringify(mapping)) throw new Error("Legacy mapping changed during migration");
          db.exec("CREATE TEMP TABLE tenant_migration_mapping(populated INTEGER,workspace_name TEXT,booth_name TEXT,stamp TEXT)");
          db.prepare("INSERT INTO temp.tenant_migration_mapping VALUES (?,?,?,?)").run(mapping.populated,mapping.workspaceName,mapping.boothName,new Date().toISOString());
        }
        db.exec(sql);
        recordMigration.run(version,file,new Date().toISOString());
        verifyIntegrity(db);
        if (rebuild) {
          const report=runIntegrityChecks(db);
          if (!report.ok) throw new Error("Tenant migration integrity failed: "+report.checks.filter(c=>!c.passed).map(c=>c.id).join(", "));
          db.exec("DROP TABLE temp.tenant_migration_mapping");
        }
      });
    } finally {
      if (rebuild) {
        db.pragma("foreign_keys = ON");
        if (db.pragma("foreign_keys", {simple:true}) !== 1) throw new Error("Foreign keys not restored; close database");
      }
    }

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
    runMigrations(db, { allowTenantMigration:true, legacyScope: process.env.DAIRYTRACK_LEGACY_MIGRATION === "1" ? {
      workspaceName: process.env.DAIRYTRACK_LEGACY_WORKSPACE,
      boothName: process.env.DAIRYTRACK_LEGACY_BOOTH,
    } : null });
  } finally {
    db.close();
  }
}

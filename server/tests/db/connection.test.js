
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "../../src/db/connection.js";

test("Database connection uses required settings", () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), "dairytrack-")
  );

  const dbPath = path.join(directory, "test.db");

  let db;

  try {
    db = openDatabase(dbPath);

    assert.equal(
      db.pragma("foreign_keys", { simple: true }),
      1
    );

    assert.equal(
      db.pragma("journal_mode", { simple: true }),
      "wal"
    );

    assert.equal(
      db.pragma("busy_timeout", { simple: true }),
      5000
    );
  } finally {
    db?.close();

    rmSync(directory, {
      recursive: true,
      force: true,
    });
  }
});

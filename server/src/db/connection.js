
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { config } from "../config/index.js";

export function openDatabase(dbPath = config.dbPath) {
  mkdirSync(path.dirname(dbPath), {
    recursive: true,
  });

  const db = new Database(dbPath);

  try {
    db.pragma("busy_timeout = 5000");
    db.pragma("foreign_keys = ON");
    db.pragma("journal_mode = WAL");

    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

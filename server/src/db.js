import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

const dbPath = path.resolve(currentDir, "../../data/milk.db");

const db = new Database(dbPath);

db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");

db.prepare("SELECT 1").get();

console.log("SQLite database connected successfully");

export default db;
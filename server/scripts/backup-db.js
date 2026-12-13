import { openDatabase } from "../src/db/connection.js";
import { runIntegrityChecks } from "../src/db/integrity.js";
import { createBackup } from "../src/services/backupService.js";

const db = openDatabase();

try {
  const report = runIntegrityChecks(db);

  if (!report.ok) {
    throw new Error("Database integrity checks failed");
  }

  const backup = createBackup(db);

  console.log("Backup created successfully");
  console.table(backup);
} finally {
  db.close();
}
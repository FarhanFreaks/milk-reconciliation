import { openDatabase } from "../src/db/connection.js";
import { runIntegrityChecks } from "../src/db/integrity.js";

const db = openDatabase();

try {
  const report = runIntegrityChecks(db);

  console.table(report.checks);

  console.log(
    report.ok
      ? "Implemented integrity checks passed."
      : "Database integrity violations detected."
  );

  process.exitCode = report.ok ? 0 : 1;
} finally {
  db.close();
}
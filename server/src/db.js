
import { openDatabase } from "./db/connection.js";
import { runMigrations } from "./db/migrate.js";

export function initializeDatabase() {
  const db = openDatabase();

  try {
    runMigrations(db);

    console.log("SQLite database initialized successfully");

    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

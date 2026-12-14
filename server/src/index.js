import { startDailyBackups } from "./services/backupService.js";

import app from "./app.js";
import { config } from "./config/index.js";
import { initializeDatabase } from "./db.js";

let db;
let backupTimer;

try {
  if (!Number.isInteger(config.port) || config.port < 0 || config.port > 65535) {
    throw new Error("Invalid PORT. Use an integer from 0 to 65535.");
  }
  // Validate the time zone before opening or migrating an operator database.
  new Intl.DateTimeFormat("en-GB", { timeZone: config.businessTimeZone });
  db = initializeDatabase();

  app.locals.db = db;

  const server = app.listen(config.port, '127.0.0.1');
  // Express 5 also calls a listen callback on bind errors.
  server.once("listening", () => {
    backupTimer = startDailyBackups(db);
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : config.port;
    console.log(
      `Server running at http://localhost:${port}`
    );
  });

  server.on("error", (error) => {
    console.error("Server startup failed:", error.code === "EADDRINUSE"
      ? `Port ${config.port} is already in use.`
      : error.message);
    try {
      db?.close();
    } catch {}
    process.exit(1);
  });

  const shutdown = () => {
    clearInterval(backupTimer);
    server.close(() => {
      try {
        db?.close();
      } catch {}
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch (error) {
  console.error("Server startup failed:", error.message);
  try {
    db?.close();
  } catch {}
  process.exit(1);
}

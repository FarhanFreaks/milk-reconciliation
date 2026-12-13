
import app from "./app.js";
import { config } from "./config/index.js";
import { initializeDatabase } from "./db.js";

try {
  const db = initializeDatabase();

  app.locals.db = db;

  const server = app.listen(config.port, () => {
    console.log(
      `Server running at http://localhost:${server.address().port}`
    );
  });
} catch (error) {
  console.error("Server startup failed:", error.message);
  process.exit(1);
}

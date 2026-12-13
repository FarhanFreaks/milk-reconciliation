import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));

export const config = {
  port: Number(process.env.PORT || 3000),
  dbPath: path.resolve(root, process.env.DB_PATH || "data/milk.db"),
  backupDir: path.resolve(root, process.env.BACKUP_DIR || "../milk-backups"),
  businessTimeZone: process.env.BUSINESS_TZ || "Asia/Kolkata",
  sessionSecret: process.env.SESSION_SECRET,
};


import { mkdirSync, statSync, realpathSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import Database from "better-sqlite3";

import { config } from "../config/index.js";

const projectRoot = fileURLToPath(
  new URL("../../../", import.meta.url)
);

function isInside(parent, child) {
  const relative = path.relative(parent, child);

  return relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative));
}

export function createBackup(db) {
  const backupDir = path.resolve(config.backupDir);

  if (isInside(projectRoot, backupDir)) {
    throw new Error("Backup directory must be outside the project");
  }

  mkdirSync(backupDir, { recursive: true });

  if (isInside(realpathSync(projectRoot), realpathSync(backupDir))) {
    throw new Error("Invalid backup directory");
  }

  const createdAt = new Date().toISOString();
  const timestamp = createdAt.replace(/[:.]/g, "-");

  const fileName =
    `manual-${timestamp}-${randomUUID()}.db`;

  const backupPath = path.join(backupDir, fileName);

  try {
    db.prepare("VACUUM INTO ?").run(backupPath);

    const backup = new Database(backupPath, {
      readonly: true,
      fileMustExist: true,
    });

    try {
      const integrity = backup.pragma(
        "integrity_check", { simple: true }
      );

      if (
        integrity !== "ok" ||
        backup.pragma("foreign_key_check").length > 0
      ) {
        throw new Error("Backup verification failed");
      }
    } finally {
      backup.close();
    }

    return {
      fileName,
      createdAt,
      sizeBytes: statSync(backupPath).size,
    };
  } catch (error) {
    rmSync(backupPath, { force: true });
    throw error;
  }
}

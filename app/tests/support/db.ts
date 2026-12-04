// Test helpers: the shared seeded lab.db and a fresh app.db per test file (ADR-006 §3.3).
import { mkdtempSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openAppRead, openAppWrite, openLabRead } from "@/server/db/connections";

export const APP_ROOT = path.resolve(__dirname, "..", "..");
export const MIGRATIONS_DIR = path.join(APP_ROOT, "db", "migrations");

export function testDataDir(): string {
  const dir = process.env.TEST_DATA_DIR;
  if (!dir) throw new Error("TEST_DATA_DIR is not set (global setup did not run)");
  return dir;
}

export function labDbPath(): string {
  return path.join(testDataDir(), "lab.db");
}

export function openTestLab(): DatabaseSync {
  return openLabRead(labDbPath());
}

/** A fresh migrated app.db in its own temp folder under the test data dir. */
export function freshAppDb(prefix = "app-"): { dir: string; appDb: string; appWrite: DatabaseSync; appRead: DatabaseSync } {
  const dir = mkdtempSync(path.join(testDataDir(), prefix));
  const appDb = path.join(dir, "app.db");
  const appWrite = openAppWrite(appDb, MIGRATIONS_DIR);
  const appRead = openAppRead(appDb);
  return { dir, appDb, appWrite, appRead };
}

export const EXAMPLE_IMAGES_DIR = path.resolve(APP_ROOT, "..", "assets", "example-images");
export const KB_DIR = path.resolve(APP_ROOT, "..", "course-materials", "exercise-data", "kb");

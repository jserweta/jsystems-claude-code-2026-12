import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

/** Default location of the numbered SQL migrations (ADR-003 §3.5, DB-03). */
export function defaultMigrationsDir(appRoot = process.cwd()): string {
  return path.join(appRoot, "db", "migrations");
}

export interface MigrationFile {
  version: number;
  name: string;
  file: string;
}

export function listMigrations(dir: string): MigrationFile[] {
  return readdirSync(dir)
    .map((name) => {
      const m = /^(\d{3})_[a-z0-9_-]+\.sql$/i.exec(name);
      return m ? { version: Number(m[1]), name, file: path.join(dir, name) } : null;
    })
    .filter((m): m is MigrationFile => m !== null)
    .sort((a, b) => a.version - b.version);
}

/**
 * Applies every migration newer than PRAGMA user_version, each in its own transaction.
 * A failing migration rolls back entirely and leaves user_version unchanged.
 * Returns the versions applied (empty on a second run).
 */
export function migrate(db: DatabaseSync, dir = defaultMigrationsDir()): number[] {
  const current = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  const applied: number[] = [];
  for (const m of listMigrations(dir)) {
    if (m.version <= current) continue;
    const sql = readFileSync(m.file, "utf8");
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`Migration ${m.name} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    applied.push(m.version);
  }
  return applied;
}

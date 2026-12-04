import "server-only";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./migrate";

// The only runtime place that opens SQLite (ADR-003 §3.3, TAC-03, TAC-003-01).

export const REQUIRED_LAB_INDEXES = [
  "idx_order_items_order",
  "idx_orders_customer",
  "idx_complaints_order",
  "idx_complaints_product_created",
] as const;

export class LabDbMissingError extends Error {
  constructor(detail: string) {
    super(`${detail}. Run npm run db:seed`);
    this.name = "LabDbMissingError";
  }
}

/** Opens lab.db strictly read-only and checks tables + seed-time indexes. */
export function openLabRead(labPath: string): DatabaseSync {
  if (!existsSync(labPath)) throw new LabDbMissingError(`lab.db not found at ${labPath}`);
  const db = new DatabaseSync(labPath, { readOnly: true, timeout: 5000 });
  const names = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','index')").all() as { name: string }[]).map(
      (r) => r.name,
    ),
  );
  const missing = ["products", "customers", "orders", "order_items", "complaints", ...REQUIRED_LAB_INDEXES].filter(
    (n) => !names.has(n),
  );
  if (missing.length > 0) {
    db.close();
    throw new LabDbMissingError(`lab.db is missing ${missing.join(", ")}`);
  }
  return db;
}

/** Opens (and creates) app.db read-write in WAL mode and applies pending migrations. */
export function openAppWrite(appPath: string, migrationsDir?: string): DatabaseSync {
  mkdirSync(path.dirname(appPath), { recursive: true });
  const db = new DatabaseSync(appPath, { timeout: 5000, enableForeignKeyConstraints: true });
  db.exec("PRAGMA journal_mode = WAL");
  migrate(db, migrationsDir);
  return db;
}

/**
 * Read-only app.db connection. ADR-007 C-20: a read-only handle on a WAL database needs the
 * -wal/-shm files, so callers open appWrite first (getDb does this).
 */
export function openAppRead(appPath: string): DatabaseSync {
  return new DatabaseSync(appPath, { readOnly: true, timeout: 5000 });
}

export interface Connections {
  labRead: DatabaseSync;
  appWrite: DatabaseSync;
  appRead: DatabaseSync;
}

export function openConnections(paths: { labDb: string; appDb: string }, migrationsDir?: string): Connections {
  const labRead = openLabRead(paths.labDb);
  const appWrite = openAppWrite(paths.appDb, migrationsDir);
  const appRead = openAppRead(paths.appDb);
  return { labRead, appWrite, appRead };
}

export function closeConnections(c: Connections): void {
  for (const db of [c.appRead, c.appWrite, c.labRead]) {
    try {
      if (db.isOpen) db.close();
    } catch {
      // already closed
    }
  }
}

// Process-wide singletons, keyed by data dir so tests with their own DATA_DIR stay isolated.
const globalKey = Symbol.for("hsdc.db.connections");
type Registry = Map<string, Connections>;
const g = globalThis as unknown as Record<symbol, Registry | undefined>;

export function getConnections(paths: { dataDir: string; labDb: string; appDb: string }): Connections {
  const registry = (g[globalKey] ??= new Map());
  let c = registry.get(paths.dataDir);
  if (!c || !c.appWrite.isOpen) {
    c = openConnections(paths);
    registry.set(paths.dataDir, c);
  }
  return c;
}

export function closeAllConnections(): void {
  const registry = g[globalKey];
  if (!registry) return;
  for (const c of registry.values()) closeConnections(c);
  registry.clear();
}

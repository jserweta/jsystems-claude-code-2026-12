#!/usr/bin/env node
// npm run db:seed (ADR-003 §3.2, DB-02): run the course loader unchanged with cwd = DATA_DIR,
// then add the 4 indexes, ANALYZE, print row counts and query plans.
// Usage: node scripts/db-seed.mjs [--data-dir <dir>] [--quiet]
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function env() {
  const file = path.join(appRoot, ".env.local");
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  return { ...fromFile, ...process.env };
}

export const INDEXES = [
  "CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)",
  "CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id)",
  "CREATE INDEX IF NOT EXISTS idx_complaints_order ON complaints(order_id)",
  "CREATE INDEX IF NOT EXISTS idx_complaints_product_created ON complaints(product_id, created_at)",
];

export const PLAN_QUERIES = {
  orderItems:
    "SELECT oi.id, p.name FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?",
  customerHistory:
    "SELECT c.id FROM complaints c JOIN orders o ON o.id = c.order_id WHERE o.customer_id = ? AND c.created_at >= ?",
  productPeriod:
    "SELECT COUNT(*) FROM complaints WHERE product_id = ? AND created_at > ? AND created_at < ?",
  supplierMonthly:
    "SELECT p.supplier, substr(c.created_at,1,7) AS m, COUNT(*) FROM complaints c JOIN products p ON p.id = c.product_id WHERE c.created_at > ? GROUP BY p.supplier, m",
};

export const EXPECTED_COUNTS = {
  products: 60,
  customers: 800,
  orders: 5042,
  order_items: 6880,
  complaints: 435,
};

export function seed({ dataDir, exerciseDataDir, quiet = false }) {
  const log = quiet ? () => {} : (...a) => console.log(...a);
  mkdirSync(dataDir, { recursive: true });
  const loader = path.join(exerciseDataDir, "load-sqlite.mjs");
  if (!existsSync(loader)) throw new Error(`Course loader not found: ${loader} (EXERCISE_DATA_DIR)`);

  const run = spawnSync(process.execPath, [loader], { cwd: dataDir, encoding: "utf8" });
  if (run.status !== 0) {
    const msg = `${run.stderr || ""}${run.stdout || ""}`;
    if (/EBUSY|EPERM|resource busy|locked/i.test(msg)) {
      throw new Error(
        "lab.db is locked. Stop the dev server first (npm run dev holds the file open on Windows). " +
          "/ lab.db jest zablokowany - zatrzymaj serwer deweloperski i uruchom ponownie.",
      );
    }
    throw new Error(`Course loader failed:\n${msg}`);
  }
  log(run.stdout.trim());

  const labPath = path.join(dataDir, "lab.db");
  const db = new DatabaseSync(labPath); // seed script only: read-write for index creation
  try {
    for (const sql of INDEXES) db.exec(sql);
    db.exec("ANALYZE");
    const counts = {};
    for (const t of Object.keys(EXPECTED_COUNTS)) {
      counts[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    }
    const plans = {};
    const params = {
      orderItems: [27],
      customerHistory: [1, "2025-07-01"],
      productPeriod: [1, "2026-01-01", "2026-04-01"],
      supplierMonthly: ["2025-07-01"],
    };
    for (const [k, sql] of Object.entries(PLAN_QUERIES)) {
      plans[k] = db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...params[k])
        .map((r) => r.detail);
    }
    log("Row counts:", JSON.stringify(counts));
    for (const [k, p] of Object.entries(plans)) log(`Plan ${k}: ${p.join(" | ")}`);
    return { labPath, counts, plans };
  } finally {
    db.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const e = env();
  const argDir = process.argv.indexOf("--data-dir");
  const dataDir = path.resolve(appRoot, argDir > 0 ? process.argv[argDir + 1] : e.DATA_DIR || "./data");
  const exerciseDataDir = path.resolve(appRoot, e.EXERCISE_DATA_DIR || "../course-materials/exercise-data");
  try {
    const { counts } = seed({ dataDir, exerciseDataDir, quiet: process.argv.includes("--quiet") });
    for (const [t, n] of Object.entries(EXPECTED_COUNTS)) {
      if (counts[t] !== n) throw new Error(`Unexpected row count for ${t}: ${counts[t]} (expected ${n})`);
    }
    console.log(`OK -> ${path.join(dataDir, "lab.db")}`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

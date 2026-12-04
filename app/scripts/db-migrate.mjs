#!/usr/bin/env node
// npm run db:migrate (ADR-003 §3.5): applies db/migrations/*.sql to DATA_DIR/app.db.
// Runs the TypeScript migration runner through tsx so there is one implementation.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync(
  process.execPath,
  ["--conditions=react-server", "--import", "tsx", path.join("scripts", "ts", "db-migrate.ts"), ...process.argv.slice(2)],
  { cwd: appRoot, stdio: "inherit" },
);
process.exit(r.status ?? 1);

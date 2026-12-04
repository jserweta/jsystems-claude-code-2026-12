#!/usr/bin/env node
// Called only by scripts/test-all.mjs stage 4 (ADR-006 §5). No npm script points here.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync(
  process.execPath,
  ["--conditions=react-server", "--import", "tsx", path.join("scripts", "ts", "eval.ts"), ...process.argv.slice(2)],
  { cwd: appRoot, stdio: "inherit" },
);
process.exit(r.status ?? 1);

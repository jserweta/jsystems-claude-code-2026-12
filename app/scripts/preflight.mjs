#!/usr/bin/env node
// Stage 1 live preflight (ADR-006 §3.1): one real call per distinct model id, an image call for
// VISION_MODEL and one real Jev call. Runs scripts/ts/preflight.ts through tsx (one implementation).
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync(
  process.execPath,
  ["--conditions=react-server", "--import", "tsx", path.join("scripts", "ts", "preflight.ts"), ...process.argv.slice(2)],
  { cwd: appRoot, stdio: "inherit" },
);
process.exit(r.status ?? 1);

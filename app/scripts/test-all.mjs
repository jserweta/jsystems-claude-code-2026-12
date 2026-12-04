#!/usr/bin/env node
// The only test command (ADR-000 D-07, ADR-006 §3.1, ADR-007 A-01). Stages run in order and stop
// at the first failure. Every model-touching stage calls the real OpenRouter LLM and Jev endpoints.
//   0 Environment   1 Preflight (live)   2 Lint + types   3 Vitest (unit + live integration)
//   4 Evaluation (live; exists once eval/cases.jsonl exists)   5 E2E (live; exists once tests/e2e has specs)
//   6 Report
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runId = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
const runDir = path.join(appRoot, ".test-data", runId);
const resultsDir = path.join(appRoot, "test-results");
const report = { runId, startedAt: new Date().toISOString(), models: null, jevSnapshot: null, stages: [], eval: null, costUsd: 0 };
const TSX = ["--conditions=react-server", "--import", "tsx"];

function loadEnv() {
  const file = path.join(appRoot, ".env.local");
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  return { ...fromFile, ...process.env };
}
const env = loadEnv();

function run(cmd, args, extraEnv = {}, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: appRoot,
    stdio: opts.capture ? ["inherit", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    shell: opts.shell ?? false,
    env: { ...env, ...extraEnv },
  });
  if (opts.capture) {
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
  }
  return r;
}

function stage(name, fn) {
  const t0 = Date.now();
  console.log(`\n=== Stage ${name} ===`);
  let result;
  try {
    result = fn() ?? {};
  } catch (err) {
    result = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const entry = { name, passed: result.passed ?? (result.ok === false ? 0 : 1), failed: result.ok === false ? (result.failed ?? 1) : 0, durationMs: Date.now() - t0 };
  if (result.skipped !== undefined) entry.skipped = result.skipped;
  report.stages.push(entry);
  if (result.ok === false) {
    console.error(`\nFAILED at stage "${name}"${result.error ? `: ${result.error}` : ""}`);
    finish(1);
  }
  return result;
}

function sumCostsFromAppDbs(dir) {
  let total = 0;
  const visit = (d) => {
    if (!existsSync(d)) return;
    for (const name of readdirSync(d)) {
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) visit(p);
      else if (name === "app.db") {
        const db = new DatabaseSync(p, { readOnly: true });
        try {
          total += Number(db.prepare("SELECT COALESCE(SUM(llm_cost_usd),0) AS c FROM cases").get().c);
        } catch {
          // a db created before migrations ran
        } finally {
          db.close();
        }
      }
    }
  };
  visit(dir);
  return total;
}

function readCostLedger() {
  const f = path.join(runDir, "cost-ledger.jsonl");
  if (!existsSync(f)) return 0;
  return readFileSync(f, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .reduce((s, l) => s + (Number(JSON.parse(l).costUsd) || 0), 0);
}

function finish(code) {
  report.finishedAt = new Date().toISOString();
  report.costUsd = Number((sumCostsFromAppDbs(runDir) + readCostLedger()).toFixed(6));
  mkdirSync(resultsDir, { recursive: true });
  const file = path.join(resultsDir, `run-${runId}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  console.log("\n=== Report ===");
  for (const s of report.stages) {
    console.log(`${s.failed ? "FAIL" : "PASS"}  ${s.name.padEnd(18)} passed ${s.passed}  failed ${s.failed}${s.skipped !== undefined ? `  skipped ${s.skipped}` : ""}  ${(s.durationMs / 1000).toFixed(1)} s`);
  }
  if (report.eval) console.log(`Eval: ${JSON.stringify(report.eval.summary ?? report.eval)}`);
  console.log(`Jev snapshot: ${report.jevSnapshot ?? "n/a"}`);
  console.log(`OpenRouter cost (USD): ${report.costUsd}`);
  console.log(`Report: ${path.relative(appRoot, file)}`);
  if (code === 0 && !(report.costUsd > 0)) {
    console.error("FAILED: total cost is 0 — a live stage did not run (TAC-006-03)");
    code = 1;
  }
  const pinned = env.JEV_MODEL;
  const snapshotOk = Boolean(report.jevSnapshot && pinned && (report.jevSnapshot === pinned || report.jevSnapshot.startsWith(`${pinned}-`)));
  if (code === 0 && !snapshotOk) {
    console.error("FAILED: report has no Jev snapshot starting with JEV_MODEL (TAC-006-03)");
    code = 1;
  }
  process.exit(code);
}

const commonEnv = { TEST_DATA_DIR: runDir, COST_LEDGER: path.join(runDir, "cost-ledger.jsonl"), NEXT_TELEMETRY_DISABLED: "1" };

// --- 0 Environment ---------------------------------------------------------------------------
stage("0 environment", () => {
  const r = run(process.execPath, [...TSX, "scripts/ts/check-env.ts"], {}, { capture: true });
  if (r.status !== 0) return { ok: false, error: "configuration invalid (see message above; variables are read from the process environment and app/.env.local)" };
  mkdirSync(runDir, { recursive: true });
  console.log(`Test DATA_DIR: ${path.relative(appRoot, runDir)}`);
  return { ok: true };
});

// --- 1 Preflight -----------------------------------------------------------------------------
stage("1 preflight", () => {
  const seed = run(process.execPath, ["scripts/db-seed.mjs", "--data-dir", runDir]);
  if (seed.status !== 0) return { ok: false, error: "db:seed failed" };
  const mig = run(process.execPath, ["scripts/db-migrate.mjs", "--data-dir", runDir]);
  if (mig.status !== 0) return { ok: false, error: "db:migrate failed" };
  const out = path.join(runDir, "preflight.json");
  const r = run(process.execPath, ["scripts/preflight.mjs", "--out", out], commonEnv);
  if (r.status !== 0) return { ok: false, error: "a live preflight call failed" };
  const pre = JSON.parse(readFileSync(out, "utf8"));
  report.models = pre.models;
  report.jevSnapshot = pre.jevSnapshot;
  return { ok: true, passed: pre.calls?.length ?? 1 };
});

// --- 2 Lint + types --------------------------------------------------------------------------
stage("2 lint + types", () => {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const lint = run(npm, ["run", "lint"], {}, { shell: process.platform === "win32" });
  if (lint.status !== 0) return { ok: false, error: "lint errors or warnings" };
  const tsc = run(npm, ["run", "typecheck"], {}, { shell: process.platform === "win32" });
  if (tsc.status !== 0) return { ok: false, error: "type errors" };
  return { ok: true, passed: 2 };
});

// --- 3 Vitest --------------------------------------------------------------------------------
stage("3 vitest", () => {
  const json = path.join(runDir, "vitest.json");
  const vitest = path.join(appRoot, "node_modules", "vitest", "vitest.mjs");
  const r = run(process.execPath, [vitest, "run", "--reporter=default", "--reporter=json", `--outputFile.json=${json}`], { ...commonEnv, DATA_DIR: runDir });
  if (!existsSync(json)) return { ok: false, error: "Vitest produced no report" };
  const res = JSON.parse(readFileSync(json, "utf8"));
  const skipped = (res.numPendingTests ?? 0) + (res.numTodoTests ?? 0);
  const passed = res.numPassedTests ?? 0;
  const failed = res.numFailedTests ?? 0;
  console.log(`Vitest: ${res.numTotalTests} tests in ${res.numTotalTestSuites} files — passed ${passed}, failed ${failed}, skipped/todo ${skipped}`);
  if (r.status !== 0 || failed > 0) return { ok: false, passed, failed: Math.max(failed, 1), skipped, error: "test failures" };
  if (skipped > 0) return { ok: false, passed, failed: skipped, skipped, error: "skipped or todo tests are not allowed (TAC-006-05)" };
  if (passed === 0) return { ok: false, error: "no tests ran" };
  return { ok: true, passed, skipped };
});

// --- 4 Evaluation (Phase 2, ADR-007 A-01) ----------------------------------------------------
if (existsSync(path.join(appRoot, "eval", "cases.jsonl"))) {
  stage("4 evaluation", () => {
    const out = path.join(runDir, "eval-report.json");
    const r = run(process.execPath, ["scripts/eval.mjs", "--data-dir", runDir, "--run-id", runId, "--out", out], commonEnv);
    if (existsSync(out)) report.eval = JSON.parse(readFileSync(out, "utf8"));
    if (r.status !== 0) return { ok: false, error: "an evaluation quality gate was missed", passed: report.eval?.summary?.correctDecisions ?? 0 };
    return { ok: true, passed: report.eval?.summary?.total ?? 0 };
  });
}

// --- 5 E2E -----------------------------------------------------------------------------------
const e2eDir = path.join(appRoot, "tests", "e2e");
if (existsSync(e2eDir) && readdirSync(e2eDir).some((f) => f.endsWith(".spec.ts"))) {
  stage("5 e2e", () => {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const e2eData = path.join(runDir, "e2e");
    mkdirSync(e2eData, { recursive: true });
    const seed = run(process.execPath, ["scripts/db-seed.mjs", "--data-dir", e2eData, "--quiet"]);
    if (seed.status !== 0) return { ok: false, error: "seeding the E2E data dir failed" };
    const build = run(npm, ["run", "build"], { DATA_DIR: e2eData, NEXT_TELEMETRY_DISABLED: "1", ENABLE_ANALYTICS: "true" }, { shell: process.platform === "win32" });
    if (build.status !== 0) return { ok: false, error: "next build failed" };
    const json = path.join(runDir, "playwright.json");
    const pw = path.join(appRoot, "node_modules", "@playwright", "test", "cli.js");
    const r = run(process.execPath, [pw, "test"], { ...commonEnv, DATA_DIR: e2eData, E2E_DATA_DIR: e2eData, ENABLE_ANALYTICS: "true", PLAYWRIGHT_JSON_OUTPUT_NAME: json });
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    if (existsSync(json)) {
      const s = JSON.parse(readFileSync(json, "utf8")).stats ?? {};
      passed = s.expected ?? 0;
      failed = (s.unexpected ?? 0) + (s.flaky ?? 0);
      skipped = s.skipped ?? 0;
    }
    if (r.status !== 0 || failed > 0) return { ok: false, passed, failed: Math.max(failed, 1), skipped, error: "E2E failures" };
    if (skipped > 0) return { ok: false, passed, failed: skipped, skipped, error: "skipped E2E tests are not allowed" };
    if (passed === 0) return { ok: false, error: "no E2E tests ran (missing Playwright report?)" };
    return { ok: true, passed, skipped };
  });
}

// --- 6 Report --------------------------------------------------------------------------------
finish(0);

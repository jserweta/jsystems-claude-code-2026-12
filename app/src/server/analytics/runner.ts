import "server-only";
import { spawn } from "node:child_process";
import path from "node:path";
import { pl } from "@/lib/i18n/pl";

// Read-only SQL runner (ADR-004 §3.3; AN-02 as amended in ADR-004 §9): one short-lived CHILD
// PROCESS per query, killed on timeout. A worker thread cannot be stopped while it runs a native
// node:sqlite call, so terminate() would leave a CPU-bound query running (Phase 3 review).

export type RunOutcome = "success" | "truncated" | "error" | "timeout";

export interface RunSqlOptions {
  labDb: string;
  appDb: string;
  sql: string;
  rowLimit: number;
  timeoutMs: number;
  workerFile?: string;
  /** Test-only: disable one defence layer at a time (TAC-004-02). */
  layers?: { authorizer?: boolean; readOnly?: boolean };
  /** Test hook: receives the child pid so tests can prove the process is gone after a timeout. */
  onSpawn?: (pid: number | undefined) => void;
}

export interface RunSqlResult {
  outcome: RunOutcome;
  columns: string[];
  rows: (string | number | null)[][];
  rowCount: number;
  truncated: boolean;
  durationMs: number;
  error?: string;
}

interface WorkerMessage {
  ok: boolean;
  columns?: string[];
  rows?: (string | number | null)[][];
  rowCount?: number;
  truncated?: boolean;
  durationMs?: number;
  error?: string;
}

const MAX_STDOUT_BYTES = 8 * 1024 * 1024;

export function runReadOnlySql(opts: RunSqlOptions): Promise<RunSqlResult> {
  // Loaded at runtime by absolute path; turbopackIgnore keeps Next from bundling it.
  const workerFile = opts.workerFile ?? path.join(/* turbopackIgnore: true */ process.cwd(), "scripts", "sql-worker.mjs");
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const fail = (outcome: "error" | "timeout", error: string): RunSqlResult => ({
    outcome,
    columns: [],
    rows: [],
    rowCount: 0,
    truncated: false,
    durationMs: elapsed(),
    error,
  });

  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(process.execPath, ["--max-old-space-size=256", /* turbopackIgnore: true */ workerFile], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    opts.onSpawn?.(child.pid);
    let stdout = "";
    let stderr = "";
    const finish = (result: RunSqlResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish(fail("timeout", pl.analytics.timeout(opts.timeoutMs / 1000)));
    }, opts.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > MAX_STDOUT_BYTES) finish(fail("error", pl.analytics.sqlError));
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk.slice(0, 2000);
    });
    child.once("error", (e) => finish(fail("error", e.message)));
    child.once("close", (code) => {
      const line = stdout.trim().split("\n").at(-1);
      if (!line) return finish(fail("error", stderr.trim() || `exit code ${code}`));
      let m: WorkerMessage;
      try {
        m = JSON.parse(line) as WorkerMessage;
      } catch {
        return finish(fail("error", stderr.trim() || "invalid worker output"));
      }
      if (!m.ok) return finish(fail("error", m.error ?? pl.analytics.sqlError));
      const truncated = Boolean(m.truncated);
      finish({
        outcome: truncated ? "truncated" : "success",
        columns: m.columns ?? [],
        rows: m.rows ?? [],
        rowCount: m.rowCount ?? 0,
        truncated,
        durationMs: m.durationMs ?? elapsed(),
        ...(truncated ? { error: pl.analytics.truncated(opts.rowLimit) } : {}),
      });
    });

    child.stdin.end(
      JSON.stringify({
        labDb: opts.labDb,
        appDb: opts.appDb,
        sql: opts.sql,
        rowLimit: opts.rowLimit,
        enableAuthorizer: opts.layers?.authorizer ?? true,
        readOnly: opts.layers?.readOnly ?? true,
      }),
    );
  });
}

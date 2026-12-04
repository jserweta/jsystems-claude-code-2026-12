// Read-only SQL executor for the analytics runner (ADR-004 §3.3, AN-02 as amended in ADR-004 §9).
// Runs as a SHORT-LIVED CHILD PROCESS, one per query: the runner kills the process on timeout.
// (A worker thread cannot be stopped while it is inside a native node:sqlite call.)
// Input: one JSON object on stdin. Output: one JSON line on stdout.
// This file (like scripts/ and tests) may open SQLite directly (TAC-003-01).
import { DatabaseSync, constants } from "node:sqlite";
import { pathToFileURL } from "node:url";

const ALLOWED_TABLES = new Set([
  "main.products",
  "main.customers",
  "main.orders",
  "main.order_items",
  "main.complaints",
  "app.cases",
  "app.proposals",
  "app.final_decisions",
  "app.rule_results",
  "app.jev_judgments",
]);
const ALLOWED_BARE = new Set([...ALLOWED_TABLES].map((t) => t.split(".")[1]));
const MAX_CELL_CHARS = 2000;

function convert(v) {
  if (typeof v === "bigint") return Number(v);
  if (v instanceof Uint8Array) return "[binary]";
  if (typeof v === "number") return Number.isInteger(v) ? v : Math.round(v * 10000) / 10000;
  if (typeof v === "string" && v.length > MAX_CELL_CHARS) return `${v.slice(0, MAX_CELL_CHARS)}…`;
  return v;
}

function execute({ labDb, appDb, sql, rowLimit, enableAuthorizer = true, readOnly = true }) {
  const started = performance.now();
  try {
    const db = new DatabaseSync(labDb, { readOnly });
    // ATTACH honours `file:` URIs in node:sqlite; pathToFileURL escapes Windows paths.
    const appUri = `${pathToFileURL(appDb).href}?mode=ro`.replaceAll("'", "''");
    db.exec(`ATTACH DATABASE '${appUri}' AS app`);

    if (enableAuthorizer) {
      // Real table names in either database, collected BEFORE the authorizer exists.
      const realTables = new Set(
        ["main", "app"].flatMap((d) =>
          db.prepare(`SELECT name FROM ${d}.sqlite_master WHERE type IN ('table','view')`).all().map((r) => r.name),
        ),
      );
      const { SQLITE_OK, SQLITE_DENY, SQLITE_SELECT, SQLITE_READ, SQLITE_FUNCTION, SQLITE_RECURSIVE } = constants;
      // Installed AFTER the ATTACH, which the authorizer would otherwise deny.
      db.setAuthorizer((action, arg1, _arg2, arg3) => {
        if (action === SQLITE_SELECT || action === SQLITE_FUNCTION || action === SQLITE_RECURSIVE) return SQLITE_OK;
        if (action === SQLITE_READ) {
          if (arg3) return ALLOWED_TABLES.has(`${arg3}.${arg1}`) ? SQLITE_OK : SQLITE_DENY;
          // A null database name is reported for CTE / subquery reads (e.g. `FROM c` in a recursive
          // CTE). Allow those, but never a real non-allowlisted table or schema-introspection names.
          // Table-valued functions such as json_each are reported as main.<name> and are denied above.
          if (ALLOWED_BARE.has(arg1)) return SQLITE_OK;
          if (realTables.has(arg1) || /^(sqlite_|pragma_)/i.test(arg1)) return SQLITE_DENY;
          return SQLITE_OK;
        }
        return SQLITE_DENY;
      });
    }

    const stmt = db.prepare(sql);
    const columns = stmt.columns().map((c) => c.name);
    stmt.setReturnArrays(true);
    const rows = [];
    let truncated = false;
    for (const row of stmt.iterate()) {
      if (rows.length >= rowLimit) {
        truncated = true;
        break;
      }
      rows.push(row.map(convert));
    }
    return { ok: true, columns, rows, rowCount: rows.length, truncated, durationMs: Math.round(performance.now() - started) };
  } catch (e) {
    let error = e instanceof Error ? e.message : String(e);
    // A denied SQLITE_READ surfaces as "access to X is prohibited"; normalise to the other denials' wording.
    if (/is prohibited/.test(error)) error = `not authorized: ${error}`;
    return { ok: false, error };
  }
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  input += chunk;
});
process.stdin.on("end", () => {
  let result;
  try {
    result = execute(JSON.parse(input));
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0));
});

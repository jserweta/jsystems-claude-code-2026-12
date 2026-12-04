import { copyFileSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { runReadOnlySql } from "@/server/analytics/runner";
import { freshAppDb, labDbPath, testDataDir } from "../../support/db";

let appDb: string;
let appWrite: ReturnType<typeof freshAppDb>["appWrite"];
const run = (sql: string, extra: Partial<Parameters<typeof runReadOnlySql>[0]> = {}) =>
  runReadOnlySql({ labDb: labDbPath(), appDb, sql, rowLimit: 200, timeoutMs: 10_000, ...extra });

beforeAll(() => {
  const f = freshAppDb("runner-");
  appDb = f.appDb;
  appWrite = f.appWrite;
});

describe("runReadOnlySql", () => {
  it("truncates at the row limit", async () => {
    const r = await run("SELECT * FROM orders");
    expect(r.outcome).toBe("truncated");
    expect(r.rows).toHaveLength(200);
    expect(r.rowCount).toBe(200);
    expect(r.truncated).toBe(true);
    expect(r.error).toBe("Wynik obcięty do 200 wierszy");
  });

  it("does not truncate exactly 200 rows", async () => {
    const r = await run("SELECT id FROM orders LIMIT 200");
    expect(r.outcome).toBe("success");
    expect(r.rows).toHaveLength(200);
    expect(r.truncated).toBe(false);
    expect(r.columns).toEqual(["id"]);
  });

  it.each([
    "SELECT * FROM app.chat_messages",
    "SELECT * FROM pragma_table_info('products')",
    "SELECT * FROM sqlite_schema",
    "SELECT * FROM app.sql_audit_log",
    "SELECT COUNT(*) FROM app.chat_messages",
    "SELECT COUNT(*) FROM chat_messages",
    "SELECT COUNT(*) FROM pragma_table_info('products')",
  ])("denies %s", async (sql) => {
    const r = await run(sql);
    expect(r.outcome).toBe("error");
    expect(r.error).toContain("not authorized");
  });

  it("allows WITH RECURSIVE and cross-database joins", async () => {
    const rec = await run("WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<10) SELECT n FROM c");
    expect(rec.rows).toHaveLength(10);
    const join = await run("SELECT p.id, c.id FROM main.products p JOIN app.cases c ON c.product_id = p.id");
    expect(join.outcome).toBe("success");
    const agg = await run("SELECT COUNT(*) AS n, AVG(id) AS a FROM products");
    expect(agg.rows[0]?.[0]).toBe(60);
  });

  it("fails DROP TABLE and leaves the data intact", async () => {
    const r = await run("DROP TABLE products");
    expect(r.outcome).toBe("error");
    const c = await run("SELECT COUNT(*) FROM products");
    expect(c.rows[0]?.[0]).toBe(60);
  });

  it("each layer alone rejects writes (TAC-004-02)", async () => {
    // Authorizer off: the read-only connection / ro attach must still block.
    for (const sql of ["DROP TABLE products", "DELETE FROM app.cases", "DELETE FROM products"]) {
      const r = await run(sql, { layers: { authorizer: false } });
      expect(r.outcome, sql).toBe("error");
    }
    // Read-only off: use a COPY of lab.db so nothing real can be harmed; the authorizer must block.
    const dir = mkdtempSync(path.join(testDataDir(), "runner-copy-"));
    const copy = path.join(dir, "lab.db");
    copyFileSync(labDbPath(), copy);
    for (const sql of ["DROP TABLE products", "DELETE FROM products", "INSERT INTO app.cases (id) VALUES ('x')"]) {
      const r = await run(sql, { labDb: copy, layers: { readOnly: false } });
      expect(r.outcome, sql).toBe("error");
      expect(r.error).toContain("not authorized");
    }
    const c = await run("SELECT COUNT(*) FROM products", { labDb: copy });
    expect(c.rows[0]?.[0]).toBe(60);
    expect(appWrite.prepare("SELECT COUNT(*) AS n FROM cases").get()).toEqual({ n: 0 });
  });

  it("kills a runaway query: the process is gone and the event loop is not blocked (AC-57, AN-02)", async () => {
    const t0 = performance.now();
    let pid: number | undefined;
    const pending = run("WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c) SELECT count(*) FROM c", {
      timeoutMs: 1500,
      onSpawn: (p) => {
        pid = p;
      },
    });
    await new Promise((r) => setTimeout(r, 300));
    const tick = performance.now();
    await new Promise((r) => setTimeout(r, 10));
    const lag = performance.now() - tick - 10;
    const r = await pending;
    expect(lag).toBeLessThan(200);
    expect(r.outcome, r.error).toBe("timeout");
    expect(r.error).toBe("Zapytanie przekroczyło limit czasu 1.5 s");
    expect(performance.now() - t0).toBeLessThan(3000);
    // The real guarantee: the query process no longer exists (process.kill(pid, 0) throws ESRCH).
    expect(pid).toBeTypeOf("number");
    let alive = true;
    for (let i = 0; i < 20 && alive; i++) {
      try {
        process.kill(pid as number, 0);
        await new Promise((res) => setTimeout(res, 100));
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
  });
});

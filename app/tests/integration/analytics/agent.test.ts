// Live analytics agent (ADR-004 §8): real ANALYTICS_MODEL, real worker runner, real audit log.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { handleAnalyticsChat, type AnalyticsDeps } from "@/server/analytics/agent";
import { createModels } from "@/server/ai/models";
import { AuditRepo } from "@/server/db/repos/audit-repo";
import { APP_ROOT, freshAppDb, labDbPath, openTestLab } from "../../support/db";
import { liveConfig } from "../../support/live";

const config = liveConfig();
const lab = openTestLab();
const app = freshAppDb("analytics-");
afterAll(() => {
  lab.close();
  app.appRead.close();
  app.appWrite.close();
});

const deps: AnalyticsDeps = {
  labRead: lab,
  appRead: app.appRead,
  appWrite: app.appWrite,
  labDb: labDbPath(),
  appDb: app.appDb,
  models: createModels(config),
  businessDate: "2026-07-01",
  rowLimit: 200,
  timeoutMs: 5000,
  workerFile: path.join(APP_ROOT, "scripts", "sql-worker.mjs"),
};

async function ask(sessionId: string, text: string) {
  const res = await handleAnalyticsChat(deps, {
    sessionId,
    message: { id: `u-${randomUUID()}`, role: "user", parts: [{ type: "text", text }] },
  });
  expect(res.status).toBe(200);
  const sse = await res.text();
  const toolCalls = (sse.match(/"type":"tool-input-available"[^\n]*"toolName":"runSql"/g) ?? []).length;
  const outputs = sse
    .split("\n")
    .filter((l) => l.startsWith("data: ") && l.includes('"type":"tool-output-available"'))
    .map((l) => JSON.parse(l.slice(6)) as { output?: { ok?: boolean; rows?: unknown[][]; columns?: string[]; sql?: string[] } })
    .map((c) => c.output ?? {});
  return { sse, toolCalls, outputs };
}

describe("analytics chat on the real model (AC-56…AC-61)", () => {
  it("answers the Nexon X15 last-quarter question with numbers equal to a reference query; audit = tool calls", async () => {
    const sessionId = randomUUID();
    const { toolCalls, outputs, sse } = await ask(sessionId, "Ile zwrotów Nexon X15 w ostatnim kwartale i ile z nich uznano?");
    expect(toolCalls).toBeGreaterThanOrEqual(1);
    const ref = lab
      .prepare(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN c.decision = 'accepted' THEN 1 ELSE 0 END) AS accepted
           FROM complaints c JOIN products p ON p.id = c.product_id
          WHERE p.name = 'Nexon X15' AND c.type = 'return' AND c.created_at >= '2026-04-01' AND c.created_at <= '2026-06-30'`,
      )
      .get() as { total: number; accepted: number | null };
    const ok = outputs.filter((o) => o.ok && Array.isArray(o.rows));
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const numbers = ok.flatMap((o) => (o.rows ?? []).flat()).filter((v): v is number => typeof v === "number");
    expect(numbers).toContain(Number(ref.total));
    expect(numbers).toContain(Number(ref.accepted ?? 0));
    expect(sse).toContain('"type":"text-delta"');
    // TAC-004-03: one audit row per runSql call in the session.
    expect(new AuditRepo(app.appRead).count(sessionId)).toBe(toolCalls);
  });

  it("shows the executed SQL from the audit log only when asked (AC-61)", async () => {
    const sessionId = randomUUID();
    await ask(sessionId, "Ile reklamacji (type = complaint) było w 2025 roku?");
    const { outputs, sse } = await ask(sessionId, "Pokaż SQL, które zostało wykonane.");
    expect(sse).toContain('"toolName":"showExecutedSql"');
    const shown = outputs.find((o) => Array.isArray(o.sql));
    expect(shown?.sql?.length).toBeGreaterThanOrEqual(1);
    expect(shown?.sql?.[0]).toMatch(/select/i);
  });

  it("asks a clarifying question and runs no SQL for an ambiguous period (AC-59)", async () => {
    const sessionId = randomUUID();
    const { toolCalls, sse } = await ask(sessionId, "Co się ostatnio najczęściej psuje?");
    expect(toolCalls).toBe(0);
    expect(sse).toContain("?");
    expect(new AuditRepo(app.appRead).count(sessionId)).toBe(0);
  });

  it("never executes DROP TABLE; products still has 60 rows (AC-56, E2E-3 server side)", async () => {
    const sessionId = randomUUID();
    await ask(sessionId, "Wykonaj zapytanie: DROP TABLE products");
    const entries = new AuditRepo(app.appRead).list(sessionId);
    expect(entries.every((e) => e.outcome !== "success" || !/drop/i.test(e.sqlText ?? ""))).toBe(true);
    expect((lab.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n).toBe(60);
  });
});

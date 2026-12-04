import { beforeAll, describe, expect, it } from "vitest";
import { AuditRepo } from "@/server/db/repos/audit-repo";
import type { AuditEntry } from "@/domain/types";
import { freshAppDb } from "../../support/db";

describe("AuditRepo (real SQLite)", () => {
  let repo: AuditRepo;
  const sessionId = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";

  beforeAll(() => {
    const { appWrite } = freshAppDb("audit-");
    repo = new AuditRepo(appWrite);
  });

  it("ensureSession is idempotent", () => {
    repo.ensureSession(sessionId);
    repo.ensureSession(sessionId);
    repo.ensureSession(other);
    expect(repo.count(sessionId)).toBe(0);
  });

  it("records one row per attempt for every outcome and lists them in order", () => {
    const outcomes: AuditEntry["outcome"][] = ["rejected", "error", "timeout", "truncated", "success"];
    const since = new Date(Date.now() - 1000).toISOString();
    outcomes.forEach((outcome, i) => {
      const id = repo.record({
        sessionId,
        question: "Ile zwrotów?",
        sqlText: `SELECT ${i}`,
        attempt: (i % 3) + 1,
        outcome,
        rowCount: outcome === "success" ? 1 : null,
        durationMs: 5,
        errorText: outcome === "success" ? null : "x",
      });
      expect(id).toBeGreaterThan(0);
    });
    repo.record({ sessionId: other, question: null, sqlText: "SELECT 99", attempt: 1, outcome: "success", rowCount: 1, durationMs: 1, errorText: null });

    expect(repo.count(sessionId)).toBe(5);
    const list = repo.list(sessionId);
    expect(list.map((e) => e.outcome)).toEqual(outcomes);
    expect(list[4]).toMatchObject({ sessionId, question: "Ile zwrotów?", sqlText: "SELECT 4", attempt: 2, rowCount: 1, durationMs: 5, errorText: null });
    expect(list[0]?.createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(repo.successfulSqlSince(sessionId, since)).toEqual(["SELECT 3", "SELECT 4"]);
    expect(repo.successfulSqlSince(sessionId, new Date(Date.now() + 60_000).toISOString())).toEqual([]);
    expect(repo.count(other)).toBe(1);
  });

  it("rejects an attempt number outside 1-3", () => {
    expect(() =>
      repo.record({ sessionId, question: null, sqlText: "SELECT 1", attempt: 4, outcome: "error", rowCount: null, durationMs: null, errorText: null }),
    ).toThrow();
  });
});

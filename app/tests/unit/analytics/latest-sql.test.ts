import { describe, expect, it } from "vitest";
import type { AuditEntry } from "@/domain/types";
import { latestAnswerSql } from "@/server/analytics/agent";

let id = 0;
const e = (question: string, outcome: AuditEntry["outcome"], sqlText: string): AuditEntry => ({
  id: ++id,
  sessionId: "s",
  question,
  sqlText,
  attempt: 1,
  outcome,
  rowCount: null,
  durationMs: 1,
  errorText: null,
  createdAt: new Date(id * 1000).toISOString(),
});

describe("latestAnswerSql (AC-61, Phase 3 review)", () => {
  it("returns the successful SQL of the latest answered turn only", () => {
    const log = [e("A", "success", "SELECT a"), e("B", "error", "SELEC b"), e("B", "success", "SELECT b")];
    expect(latestAnswerSql(log, "Pokaż SQL")).toEqual(["SELECT b"]);
  });

  it("does not fall back to an older turn when the latest turn only failed", () => {
    const log = [e("A", "success", "SELECT a"), e("B", "error", "SELEC b")];
    expect(latestAnswerSql(log, "Pokaż SQL")).toEqual([]);
  });

  it("does not merge two turns with the same question", () => {
    const log = [e("A", "success", "SELECT 1"), e("C", "success", "SELECT c"), e("A", "success", "SELECT 2")];
    expect(latestAnswerSql(log, "Pokaż SQL")).toEqual(["SELECT 2"]);
  });

  it("ignores audit rows written by the current turn itself", () => {
    const log = [e("A", "success", "SELECT a"), e("Pokaż SQL", "rejected", "x")];
    expect(latestAnswerSql(log, "Pokaż SQL")).toEqual(["SELECT a"]);
  });
});

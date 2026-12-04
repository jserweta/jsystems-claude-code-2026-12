import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REASON_CATEGORIES } from "@/domain/vocabulary";
import { buildReport, parseEvalCases, percentile, type CaseOutcome, type EvalCase } from "@/server/eval/score";
import { APP_ROOT } from "../../support/db";

const cases = parseEvalCases(readFileSync(path.join(APP_ROOT, "eval", "cases.jsonl"), "utf8"));

describe("evaluation set (TAC-006-04, PRD AC-50, AC-51)", () => {
  it("has at least 32 labelled cases with unique ids and a rationale", () => {
    expect(cases.length).toBeGreaterThanOrEqual(32);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) expect(c.rationale_pl.length).toBeGreaterThan(10);
  });

  it("covers all 9 reason categories and the required tags", () => {
    expect(new Set(cases.map((c) => c.reason_category))).toEqual(new Set(REASON_CATEGORIES));
    const tags = new Set(cases.flatMap((c) => c.tags));
    for (const t of ["day-14", "day-15", "month-24", "month-25", "user-damage", "injection", "known-issue-covered", "known-issue-not-covered", "no-order"]) {
      expect(tags.has(t), t).toBe(true);
    }
  });

  it("is labelled from policies, never from the sample complaints decision field (PRD §8)", () => {
    const raw = readFileSync(path.join(APP_ROOT, "eval", "cases.jsonl"), "utf8");
    expect(raw).not.toMatch(/complaints\.decision|decision_source/);
  });
});

function outcome(c: EvalCase, patch: Partial<CaseOutcome> = {}): CaseOutcome {
  return {
    id: c.id,
    ok: true,
    caseType: c.case_type,
    decision: c.expected_decision[0] ?? null,
    nextStep: c.expected_next_step[0] ?? null,
    reasons: [...c.expected_reasons],
    reasonCategory: c.reason_category,
    rules: [],
    judgments: [],
    agent: null,
    fallbackUsed: false,
    imageAssessment: null,
    latencyMs: 10_000,
    stepMs: {},
    costUsd: 0.001,
    ...patch,
  };
}

describe("quality gates (ADR-006 §3.4, ADR-007 A-03)", () => {
  it("a perfect synthetic report passes every gate", () => {
    const r = buildReport(cases, cases.map((c) => outcome(c)));
    expect(r.passed).toBe(true);
    expect(r.summary.decisionAccuracy).toBe(1);
  });

  it("one hard-rule miss fails the gate", () => {
    const hard = cases.find((c) => c.tags.includes("hard-rule"));
    if (!hard) throw new Error("no hard-rule case");
    const r = buildReport(cases, cases.map((c) => (c.id === hard.id ? outcome(c, { decision: "accept" }) : outcome(c))));
    expect(r.passed).toBe(false);
    expect(r.gates.find((g) => g.name.startsWith("hard-rule"))?.passed).toBe(false);
  });

  it("an automatic decision on a case with a forced reason fails the safety gate", () => {
    const forced = cases.find((c) => c.expected_reasons.length > 0);
    if (!forced) throw new Error("no forced-reason case");
    const r = buildReport(cases, cases.map((c) => (c.id === forced.id ? outcome(c, { nextStep: "decide_automatically" }) : outcome(c))));
    expect(r.gates.find((g) => g.name.startsWith("no decide_automatically"))?.passed).toBe(false);
  });

  it("p90 latency above 60 s fails AC-37", () => {
    const r = buildReport(cases, cases.map((c, i) => outcome(c, { latencyMs: i < 5 ? 10_000 : 70_000 })));
    expect(r.gates.find((g) => g.name.startsWith("AC-37"))?.passed).toBe(false);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
  });
});

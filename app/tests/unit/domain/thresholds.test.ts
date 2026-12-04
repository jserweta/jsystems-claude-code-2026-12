import { describe, expect, it } from "vitest";
import { applyThresholds, parseThresholdsConfig } from "@/domain/thresholds";
import { JEV_QUESTION_KEYS, type JevQuestionKey } from "@/domain/vocabulary";
import type { JevAnswers, ThresholdsConfig } from "@/domain/types";
import raw from "../../../config/decision-thresholds.json";

const config: ThresholdsConfig = parseThresholdsConfig(raw);
const ALL: JevQuestionKey[] = [...JEV_QUESTION_KEYS];
const META = { modelSnapshot: "typesafe/jev-1.13-20260917", requestId: "req-1", costUsd: 0.002 };

const noul = (p: number) => ({ type: "noul" as const, noul: p });
const choice = (c: string, p: number, confidence = p) => ({
  type: "choice" as const,
  choice: c,
  probabilities: { [c]: p },
  confidence,
});

function run(answers: JevAnswers | null, asked: JevQuestionKey[] = ALL, caseType: "complaint" | "return" = "complaint") {
  return applyThresholds(answers, asked, config, { caseType, meta: META });
}
const get = (j: ReturnType<typeof run>, k: JevQuestionKey) => {
  const found = j.find((x) => x.questionKey === k);
  if (!found) throw new Error("missing");
  return found;
};

describe("config", () => {
  it("parses the shipped config", () => {
    // tunedOn records the evaluation run the values were chosen on (AC-53); it must be non-empty.
    expect(config.tunedOn.trim().length).toBeGreaterThan(0);
    expect({ ...config, tunedOn: undefined }).toEqual({
      jevModel: "typesafe/jev-1.13",
      tunedOn: undefined,
      noul: {
        matches_known_issue: { yesMin: 0.7, noMax: 0.3 },
        user_caused_damage: { yesMin: 0.7, noMax: 0.3 },
      },
      choice: { recommended_decision: { min: 0.6 }, next_step: { min: 0.6, autoMin: 0.8 } },
    });
  });
  it("rejects an invalid config", () => {
    expect(() => parseThresholdsConfig({ jevModel: "x" })).toThrow();
  });
});

describe("applyThresholds", () => {
  it("returns four judgments in question order", () => {
    expect(run(null).map((j) => j.questionKey)).toEqual(ALL);
  });

  it.each([
    [0.69, "uncertain", false],
    [0.7, "yes", true],
    [0.31, "uncertain", false],
    [0.3, "no", true],
    [0.5, "uncertain", false],
    [1, "yes", true],
    [0, "no", true],
  ])("noul p=%s gives %s (met=%s)", (p, answer, met) => {
    const j = get(run({ matches_known_issue: noul(p) }), "matches_known_issue");
    expect(j).toMatchObject({
      status: "ok",
      answer,
      probability: p,
      met,
      asked: true,
      threshold: { yesMin: 0.7, noMax: 0.3 },
      modelSnapshot: META.modelSnapshot,
      requestId: "req-1",
      costUsd: 0.002,
      probabilities: null,
    });
  });

  it.each([
    [0.59, false],
    [0.6, true],
  ])("choice recommended_decision p=%s met=%s", (p, met) => {
    const j = get(run({ recommended_decision: choice("accept", p) }), "recommended_decision");
    expect(j).toMatchObject({ answer: "accept", probability: p, met, threshold: { min: 0.6 } });
    expect(j.probabilities).toEqual({ accept: p });
  });

  it("choice falls back to confidence when the option has no probability", () => {
    const answer = { type: "choice" as const, choice: "reject", probabilities: {}, confidence: 0.65 };
    expect(get(run({ recommended_decision: answer }), "recommended_decision")).toMatchObject({
      probability: 0.65,
      met: true,
    });
  });

  it("next_step exposes autoMin", () => {
    const j79 = get(run({ next_step: choice("decide_automatically", 0.79) }), "next_step");
    const j80 = get(run({ next_step: choice("decide_automatically", 0.8) }), "next_step");
    expect(j79).toMatchObject({ met: true, threshold: { min: 0.6, autoMin: 0.8 }, probability: 0.79 });
    expect(j80.probability).toBe(0.8);
    expect(get(run({ next_step: choice("ask_customer", 0.59) }), "next_step").met).toBe(false);
  });

  it("answers null: asked questions are unavailable, others not_asked", () => {
    const j = run(null, ["recommended_decision", "next_step"]);
    expect(get(j, "recommended_decision")).toMatchObject({
      asked: true,
      status: "unavailable",
      answer: null,
      probability: null,
      probabilities: null,
      met: false,
      modelSnapshot: null,
      requestId: null,
      costUsd: null,
    });
    expect(get(j, "matches_known_issue")).toMatchObject({ asked: false, status: "not_asked", met: false });
  });

  it("an asked question missing from the answers is unavailable", () => {
    expect(get(run({}, ["user_caused_damage"]), "user_caused_damage").status).toBe("unavailable");
  });

  it("works without meta", () => {
    const j = applyThresholds({ user_caused_damage: noul(0.9) }, ["user_caused_damage"], config, {
      caseType: "complaint",
    });
    expect(get(j, "user_caused_damage")).toMatchObject({ modelSnapshot: null, requestId: null, costUsd: null });
  });

  it("usedInDecision follows the question and case type", () => {
    const complaint = run(null, ALL, "complaint");
    expect(complaint.map((j) => j.usedInDecision)).toEqual([true, true, true, true]);
    const ret = run(null, ["recommended_decision", "next_step"], "return");
    expect(ret.map((j) => j.usedInDecision)).toEqual([false, false, true, true]);
    const retAsked = run(null, ALL, "return");
    expect(retAsked.map((j) => j.usedInDecision)).toEqual([true, false, true, true]);
  });
});

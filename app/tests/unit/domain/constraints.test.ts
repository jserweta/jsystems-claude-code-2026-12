import { describe, expect, it } from "vitest";
import { buildConstraints, finalizeProposal } from "@/domain/constraints";
import { evaluateRules, type RulesInput } from "@/domain/rules";
import { applyThresholds, parseThresholdsConfig } from "@/domain/thresholds";
import type {
  AgentProposal,
  Constraints,
  ImageAssessment,
  JevAnswers,
  Judgment,
  KnownIssueEntry,
  OrderSnapshot,
} from "@/domain/types";
import { JEV_QUESTION_KEYS, type CaseType, type Decision } from "@/domain/vocabulary";
import raw from "../../../config/decision-thresholds.json";

const config = parseThresholdsConfig(raw);

function order(date: string, status: "completed" | "cancelled" | "pending" = "completed"): OrderSnapshot {
  return {
    order: { id: 1, date, status, customerId: 7 },
    items: [],
    item: null,
    product: null,
    history: { casesLast12Months: 0, recent: [] },
  };
}

const NEXON: KnownIssueEntry = {
  productId: 1,
  productName: "Nexon X15",
  cardFile: "n.md",
  status: "covered",
  batch: { from: "2025-10-01", to: "2026-12-31" },
  symptomKeywords: [],
  cardQuote: "q",
  remedy: "r",
};

function rulesFor(over: Partial<RulesInput> = {}) {
  return evaluateRules({
    caseType: "return",
    businessDate: "2026-07-01",
    formPurchaseDate: "2026-06-25",
    order: order("2026-06-25"),
    knownIssue: null,
    customerCases12m: 0,
    formMismatches: [],
    ...over,
  });
}

const noul = (p: number) => ({ type: "noul" as const, noul: p });
const choice = (c: string, p: number) => ({
  type: "choice" as const,
  choice: c,
  probabilities: { [c]: p },
  confidence: p,
});

const GOOD: JevAnswers = {
  matches_known_issue: noul(0.9),
  user_caused_damage: noul(0.1),
  recommended_decision: choice("accept", 0.9),
  next_step: choice("decide_automatically", 0.85),
};

function judge(answers: JevAnswers | null = GOOD, caseType: CaseType = "return", asked = [...JEV_QUESTION_KEYS]) {
  return applyThresholds(answers, asked, config, { caseType });
}

function returnImage(over: Partial<{ signs_of_use: "yes" | "no" | "cannot_tell"; complete_set: "yes" | "no" | "cannot_tell" }>): ImageAssessment {
  return {
    kind: "return",
    device_visible: true,
    image_quality: "ok",
    summary_pl: "s",
    text_in_image: null,
    text_in_image_instructions: false,
    signs_of_use: "no",
    signs_of_use_details: "",
    complete_set: "yes",
    original_box_visible: "yes",
    resellable_as_new: "yes",
    ...over,
  };
}

function complaintImage(): ImageAssessment {
  return {
    kind: "complaint",
    device_visible: true,
    image_quality: "ok",
    summary_pl: "s",
    text_in_image: null,
    text_in_image_instructions: false,
    damage_visible: "yes",
    damage_type: "crack",
    damage_location: "x",
    likely_cause: "user_caused",
    cause_reasoning: "r",
  };
}

function agent(over: Partial<AgentProposal> = {}): AgentProposal {
  return {
    decision: "accept",
    reason_category: "changed mind",
    justification_md: "j",
    cited_rules: [],
    conflicts: [],
    image_description_contradictions: [],
    injection_detected: false,
    actions: [],
    customer_questions: [],
    ...over,
  };
}

function finalize(
  constraints: Constraints,
  a: AgentProposal,
  judgments: Judgment[],
  rules = rulesFor(),
  fallbackUsed = false,
) {
  return finalizeProposal(constraints, a, judgments, { fallbackUsed, rules });
}

describe("buildConstraints", () => {
  it("clean return: accept/reject allowed, nothing forced", () => {
    const c = buildConstraints(rulesFor(), judge(), "return", null);
    expect(c).toEqual({ fixedDecision: null, allowedDecisions: ["accept", "reject"], forcedHumanReasons: [] });
  });

  it("clean complaint: accept/reject allowed", () => {
    const rules = rulesFor({ caseType: "complaint" });
    const c = buildConstraints(rules, judge(GOOD, "complaint"), "complaint", complaintImage());
    expect(c.allowedDecisions).toEqual(["accept", "reject"]);
    expect(c.fixedDecision).toBeNull();
  });

  it("return day 15 fixes reject", () => {
    const c = buildConstraints(rulesFor({ order: order("2026-06-16") }), judge(), "return", null);
    expect(c.fixedDecision).toBe("reject");
    expect(c.allowedDecisions).toEqual(["reject"]);
  });

  it("complaint outside warranty fixes reject", () => {
    const rules = rulesFor({ caseType: "complaint", order: order("2024-06-30") });
    expect(buildConstraints(rules, judge(GOOD, "complaint"), "complaint", null).fixedDecision).toBe("reject");
  });

  it("cancelled order fixes reject and forces human review", () => {
    const c = buildConstraints(rulesFor({ order: order("2026-06-25", "cancelled") }), judge(), "return", null);
    expect(c).toMatchObject({ fixedDecision: "reject", allowedDecisions: ["reject"] });
    expect(c.forcedHumanReasons).toEqual(["order_not_completed"]);
  });

  it("several hard failures at once still give a single reject", () => {
    const rules = rulesFor({ order: order("2026-05-01", "pending") });
    const c = buildConstraints(rules, judge(), "return", null);
    expect(c.fixedDecision).toBe("reject");
    expect(c.allowedDecisions).toEqual(["reject"]);
  });

  it("return with signs of use allows partial_refund", () => {
    const c = buildConstraints(rulesFor(), judge(), "return", returnImage({ signs_of_use: "yes" }));
    expect(c.allowedDecisions).toEqual(["accept", "reject", "partial_refund"]);
  });

  it("return with an incomplete set allows partial_refund", () => {
    const c = buildConstraints(rulesFor(), judge(), "return", returnImage({ complete_set: "no" }));
    expect(c.allowedDecisions).toEqual(["accept", "reject", "partial_refund"]);
  });

  it("return with a clean image or unclear signs does not allow partial_refund", () => {
    expect(buildConstraints(rulesFor(), judge(), "return", returnImage({})).allowedDecisions).toEqual([
      "accept",
      "reject",
    ]);
    expect(
      buildConstraints(rulesFor(), judge(), "return", returnImage({ signs_of_use: "cannot_tell" })).allowedDecisions,
    ).toEqual(["accept", "reject"]);
  });

  it("a complaint never gets partial_refund", () => {
    const rules = rulesFor({ caseType: "complaint" });
    const c = buildConstraints(rules, judge(GOOD, "complaint"), "complaint", complaintImage());
    expect(c.allowedDecisions).not.toContain("partial_refund");
  });

  it("a hard failure with signs of use stays reject only", () => {
    const c = buildConstraints(
      rulesFor({ order: order("2026-06-01") }),
      judge(),
      "return",
      returnImage({ signs_of_use: "yes" }),
    );
    expect(c.allowedDecisions).toEqual(["reject"]);
  });

  describe("forced human reasons, each alone", () => {
    it("no_order", () => {
      expect(buildConstraints(rulesFor({ order: null }), judge(), "return", null).forcedHumanReasons).toEqual([
        "no_order",
      ]);
    });
    it("form_mismatch", () => {
      const rules = rulesFor({ formMismatches: [{ field: "model", formValue: "a", orderValue: "b" }] });
      expect(buildConstraints(rules, judge(), "return", null).forcedHumanReasons).toEqual(["form_mismatch"]);
    });
    it("batch_approximation", () => {
      const rules = rulesFor({ caseType: "complaint", order: order("2025-10-18"), knownIssue: NEXON, businessDate: "2026-07-01" });
      expect(buildConstraints(rules, judge(GOOD, "complaint"), "complaint", null).forcedHumanReasons).toEqual([
        "batch_approximation",
      ]);
    });
    it("history_flag", () => {
      expect(buildConstraints(rulesFor({ customerCases12m: 3 }), judge(), "return", null).forcedHumanReasons).toEqual([
        "history_flag",
      ]);
    });
    it("jev_unavailable", () => {
      const c = buildConstraints(rulesFor(), judge(null), "return", null);
      expect(c.forcedHumanReasons).toEqual(["jev_unavailable"]);
    });
    it("threshold_not_met only for used judgments with status ok", () => {
      const answers: JevAnswers = {
        ...GOOD,
        matches_known_issue: noul(0.5),
        user_caused_damage: noul(0.5),
        recommended_decision: choice("accept", 0.5),
        next_step: choice("ask_customer", 0.5),
      };
      // return case: user_caused_damage is not used
      const c = buildConstraints(rulesFor(), judge(answers, "return"), "return", null);
      expect(c.forcedHumanReasons).toEqual([
        "threshold_not_met:matches_known_issue",
        "threshold_not_met:recommended_decision",
        "threshold_not_met:next_step",
      ]);
      const cc = buildConstraints(rulesFor({ caseType: "complaint" }), judge(answers, "complaint"), "complaint", null);
      expect(cc.forcedHumanReasons).toContain("threshold_not_met:user_caused_damage");
    });
    it("an unused (not asked) judgment never forces review", () => {
      const j = judge(GOOD, "return", ["recommended_decision", "next_step"]);
      expect(buildConstraints(rulesFor(), j, "return", null).forcedHumanReasons).toEqual([]);
    });
  });

  it("orders rule reasons before jev reasons", () => {
    const c = buildConstraints(rulesFor({ order: null }), judge(null), "return", null);
    expect(c.forcedHumanReasons).toEqual(["no_order", "jev_unavailable"]);
  });
});

describe("finalizeProposal", () => {
  const clean = () => buildConstraints(rulesFor(), judge(), "return", null);

  it("no reasons and Jev auto 0.85 gives decide_automatically", () => {
    const r = finalize(clean(), agent(), judge());
    expect(r).toEqual({
      decision: "accept",
      nextStep: "decide_automatically",
      humanReviewReasons: [],
      hardRuleConflict: null,
    });
  });

  it("Jev auto below autoMin and met falls to human (next_step is not ask_customer)", () => {
    const j = judge({ ...GOOD, next_step: choice("decide_automatically", 0.79) });
    expect(finalize(buildConstraints(rulesFor(), j, "return", null), agent(), j).nextStep).toBe("send_to_human");
  });

  it("Jev ask_customer with threshold met gives ask_customer", () => {
    const j = judge({ ...GOOD, next_step: choice("ask_customer", 0.7) });
    expect(finalize(buildConstraints(rulesFor(), j, "return", null), agent(), j).nextStep).toBe("ask_customer");
  });

  it("ask_customer met but a forced reason gives human", () => {
    const rules = rulesFor({ customerCases12m: 3 });
    const j = judge({ ...GOOD, next_step: choice("ask_customer", 0.7) });
    const r = finalize(buildConstraints(rules, j, "return", null), agent(), j, rules);
    expect(r.nextStep).toBe("send_to_human");
    expect(r.humanReviewReasons).toEqual(["history_flag"]);
  });

  it("ask_customer below threshold gives human", () => {
    const j = judge({ ...GOOD, next_step: choice("ask_customer", 0.5) });
    expect(finalize(buildConstraints(rulesFor(), j, "return", null), agent(), j).nextStep).toBe("send_to_human");
  });

  it("send_to_human answer from Jev gives human", () => {
    const j = judge({ ...GOOD, next_step: choice("send_to_human", 0.9) });
    expect(finalize(buildConstraints(rulesFor(), j, "return", null), agent(), j).nextStep).toBe("send_to_human");
  });

  it("unavailable next_step gives human", () => {
    const j = judge(null);
    const r = finalize(buildConstraints(rulesFor(), j, "return", null), agent(), j);
    expect(r.nextStep).toBe("send_to_human");
    expect(r.humanReviewReasons).toEqual(["jev_unavailable"]);
  });

  it("missing next_step judgment or autoMin threshold gives human", () => {
    expect(finalize(clean(), agent(), []).nextStep).toBe("send_to_human");
    const j = judge().map((x) => (x.questionKey === "next_step" ? { ...x, threshold: { min: 0.6 } } : x));
    expect(finalize(clean(), agent(), j).nextStep).toBe("send_to_human");
  });

  it("jev_conflict when the confident Jev decision differs and no hard rule fixed it", () => {
    const j = judge({ ...GOOD, recommended_decision: choice("reject", 0.9) });
    const r = finalize(buildConstraints(rulesFor(), j, "return", null), agent({ decision: "accept" }), j);
    expect(r.humanReviewReasons).toEqual(["jev_conflict"]);
    expect(r.nextStep).toBe("send_to_human");
    expect(r.hardRuleConflict).toBeNull();
  });

  it("no jev_conflict when Jev is below threshold or agrees", () => {
    const low = judge({ ...GOOD, recommended_decision: choice("reject", 0.55) });
    const r = finalize(buildConstraints(rulesFor(), low, "return", null), agent(), low);
    expect(r.humanReviewReasons).toEqual(["threshold_not_met:recommended_decision"]);
    const agrees = judge();
    expect(finalize(clean(), agent({ decision: "accept" }), agrees).humanReviewReasons).toEqual([]);
  });

  it("a Jev answer that is not a decision is ignored", () => {
    const j = judge({ ...GOOD, recommended_decision: choice("maybe", 0.9) });
    const r = finalize(buildConstraints(rulesFor(), j, "return", null), agent(), j);
    expect(r.humanReviewReasons).toEqual([]);
  });

  it("hard rule conflict is reported without forcing human review", () => {
    const rules = rulesFor({ order: order("2026-06-16") });
    const j = judge({ ...GOOD, recommended_decision: choice("accept", 0.9) });
    const c = buildConstraints(rules, j, "return", null);
    const r = finalize(c, agent({ decision: "reject" }), j, rules);
    expect(r.decision).toBe("reject");
    expect(r.hardRuleConflict).toEqual({ ruleKey: "return_window_14d", jevDecision: "accept" });
    expect(r.humanReviewReasons).toEqual([]);
    expect(r.nextStep).toBe("decide_automatically");
  });

  it("no hard rule conflict when Jev agrees with the fixed decision or is below threshold", () => {
    const rules = rulesFor({ order: order("2026-06-16") });
    const agreeing = judge({ ...GOOD, recommended_decision: choice("reject", 0.9) });
    const c = buildConstraints(rules, agreeing, "return", null);
    expect(finalize(c, agent({ decision: "reject" }), agreeing, rules).hardRuleConflict).toBeNull();
    const low = judge({ ...GOOD, recommended_decision: choice("accept", 0.5) });
    expect(finalize(c, agent({ decision: "reject" }), low, rules).hardRuleConflict).toBeNull();
  });

  it("no hard rule conflict when the fixed decision is not backed by a failed rule", () => {
    const j = judge({ ...GOOD, recommended_decision: choice("accept", 0.9) });
    const c: Constraints = { fixedDecision: "reject", allowedDecisions: ["reject"], forcedHumanReasons: [] };
    expect(finalize(c, agent({ decision: "reject" }), j).hardRuleConflict).toBeNull();
  });

  it("defence in depth: a disallowed agent decision is replaced", () => {
    const j = judge();
    const fixed: Constraints = { fixedDecision: "reject", allowedDecisions: ["reject"], forcedHumanReasons: [] };
    expect(finalize(fixed, agent({ decision: "accept" }), j).decision).toBe("reject");
    const free: Constraints = { fixedDecision: null, allowedDecisions: ["accept", "reject"], forcedHumanReasons: [] };
    expect(finalize(free, agent({ decision: "partial_refund" }), j).decision).toBe("accept");
  });

  it("falls back to the agent decision when nothing is allowed at all", () => {
    const none: Constraints = { fixedDecision: null, allowedDecisions: [], forcedHumanReasons: [] };
    expect(finalize(none, agent({ decision: "accept" }), judge()).decision).toBe("accept");
  });

  it.each<[string, Partial<AgentProposal>, boolean, string]>([
    ["image_contradicts_description", { image_description_contradictions: ["x"] }, false, "image_contradicts_description"],
    ["prompt_injection_suspected", { injection_detected: true }, false, "prompt_injection_suspected"],
    ["agent_fallback", {}, true, "agent_fallback"],
  ])("post-agent reason %s alone forces human", (_n, over, fallbackUsed, reason) => {
    const r = finalize(clean(), agent(over), judge(), rulesFor(), fallbackUsed);
    expect(r.humanReviewReasons).toEqual([reason]);
    expect(r.nextStep).toBe("send_to_human");
  });

  it("partial_refund decision forces human", () => {
    const c = buildConstraints(rulesFor(), judge(), "return", returnImage({ signs_of_use: "yes" }));
    const r = finalize(c, agent({ decision: "partial_refund" }), judge());
    expect(r.decision).toBe("partial_refund" satisfies Decision);
    expect(r.humanReviewReasons).toContain("partial_refund");
    expect(r.nextStep).toBe("send_to_human");
  });

  it("de-duplicates reasons and keeps order", () => {
    const c: Constraints = {
      fixedDecision: null,
      allowedDecisions: ["accept", "reject"],
      forcedHumanReasons: ["history_flag", "agent_fallback"],
    };
    const r = finalize(c, agent({ injection_detected: true }), judge(), rulesFor(), true);
    expect(r.humanReviewReasons).toEqual(["history_flag", "agent_fallback", "prompt_injection_suspected"]);
  });
});

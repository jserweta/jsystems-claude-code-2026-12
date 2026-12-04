// Decision constraints and next-step resolution (ADR-001 §3.7). Pure.
import { forcedReasonsFromRules, hardRuleFailures } from "./rules";
import type { AgentProposal, Constraints, ImageAssessment, Judgment, RuleResult } from "./types";
import {
  DECISIONS,
  type CaseType,
  type Decision,
  type HumanReviewReason,
  type JevQuestionKey,
  type NextStep,
  type ThresholdReason,
} from "./vocabulary";

function partialRefundAllowed(image: ImageAssessment | null): boolean {
  return image?.kind === "return" && (image.signs_of_use === "yes" || image.complete_set === "no");
}

export function buildConstraints(
  rules: RuleResult[],
  judgments: Judgment[],
  caseType: CaseType,
  imageAssessment: ImageAssessment | null,
): Constraints {
  const fixedDecision: Decision | null = hardRuleFailures(rules).length > 0 ? "reject" : null;

  let allowedDecisions: Decision[];
  if (fixedDecision) {
    allowedDecisions = [fixedDecision];
  } else if (caseType === "return" && partialRefundAllowed(imageAssessment)) {
    allowedDecisions = ["accept", "reject", "partial_refund"];
  } else {
    allowedDecisions = ["accept", "reject"];
  }

  const forcedHumanReasons: HumanReviewReason[] = forcedReasonsFromRules(rules);
  if (judgments.some((j) => j.status === "unavailable")) forcedHumanReasons.push("jev_unavailable");
  for (const j of judgments) {
    if (j.usedInDecision && j.status === "ok" && !j.met) {
      const reason: ThresholdReason = `threshold_not_met:${j.questionKey}`;
      forcedHumanReasons.push(reason);
    }
  }
  return { fixedDecision, allowedDecisions, forcedHumanReasons };
}

function judgment(judgments: Judgment[], key: JevQuestionKey): Judgment | undefined {
  return judgments.find((j) => j.questionKey === key);
}

/** The Jev recommended decision when it answered and met its threshold; otherwise null. */
function confidentJevDecision(judgments: Judgment[]): Decision | null {
  const j = judgment(judgments, "recommended_decision");
  if (!j || j.status !== "ok" || !j.met) return null;
  return DECISIONS.find((d) => d === j.answer) ?? null;
}

function resolveNextStep(judgments: Judgment[], hasReasons: boolean): NextStep {
  if (hasReasons) return "send_to_human";
  const next = judgment(judgments, "next_step");
  if (!next || next.status !== "ok") return "send_to_human";
  const autoMin = next.threshold["autoMin"];
  if (
    next.answer === "decide_automatically" &&
    autoMin !== undefined &&
    next.probability !== null &&
    next.probability >= autoMin
  ) {
    return "decide_automatically";
  }
  if (next.answer === "ask_customer" && next.met) return "ask_customer";
  return "send_to_human";
}

export function finalizeProposal(
  constraints: Constraints,
  agent: AgentProposal,
  judgments: Judgment[],
  opts: { fallbackUsed: boolean; rules: RuleResult[] },
): {
  decision: Decision;
  nextStep: NextStep;
  humanReviewReasons: HumanReviewReason[];
  hardRuleConflict: { ruleKey: string; jevDecision: Decision } | null;
} {
  const decision = constraints.allowedDecisions.includes(agent.decision)
    ? agent.decision
    : (constraints.fixedDecision ?? constraints.allowedDecisions[0] ?? agent.decision);

  const jev = confidentJevDecision(judgments);
  const reasons: HumanReviewReason[] = [...constraints.forcedHumanReasons];
  if (jev && jev !== decision && !constraints.fixedDecision) reasons.push("jev_conflict");
  if (agent.image_description_contradictions.length > 0) reasons.push("image_contradicts_description");
  if (decision === "partial_refund") reasons.push("partial_refund");
  if (agent.injection_detected) reasons.push("prompt_injection_suspected");
  if (opts.fallbackUsed) reasons.push("agent_fallback");
  const humanReviewReasons = [...new Set(reasons)];

  const [failedRule] = hardRuleFailures(opts.rules);
  const hardRuleConflict =
    constraints.fixedDecision && jev && jev !== constraints.fixedDecision && failedRule
      ? { ruleKey: failedRule, jevDecision: jev }
      : null;

  return {
    decision,
    nextStep: resolveNextStep(judgments, humanReviewReasons.length > 0),
    humanReviewReasons,
    hardRuleConflict,
  };
}

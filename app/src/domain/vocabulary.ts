// Shared vocabulary (PRD §8 Functional, ADR-001 §3.7, ADR-003 §3.4). Pure, no imports.

export const CASE_TYPES = ["complaint", "return"] as const;
export type CaseType = (typeof CASE_TYPES)[number];

export const DECISIONS = ["accept", "reject", "partial_refund"] as const;
export type Decision = (typeof DECISIONS)[number];

export const NEXT_STEPS = ["decide_automatically", "send_to_human", "ask_customer"] as const;
export type NextStep = (typeof NEXT_STEPS)[number];

/** Distinct `products.category` values (ADR-003 §3.7), in display order. */
export const CATEGORIES = [
  "laptop",
  "smartphone",
  "tablet",
  "monitor",
  "headphones",
  "smartwatch",
  "router",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const COMPLAINT_REASON_CATEGORIES = [
  "battery issue",
  "connectivity issues",
  "damaged in transport",
  "manufacturing defect",
  "performance issues",
  "screen defect",
] as const;
export const RETURN_REASON_CATEGORIES = [
  "changed mind",
  "does not meet expectations",
  "wrong item delivered",
] as const;
export const REASON_CATEGORIES = [...COMPLAINT_REASON_CATEGORIES, ...RETURN_REASON_CATEGORIES] as const;
export type ReasonCategory = (typeof REASON_CATEGORIES)[number];

export function reasonCategoriesFor(caseType: CaseType): readonly ReasonCategory[] {
  return caseType === "complaint" ? COMPLAINT_REASON_CATEGORIES : RETURN_REASON_CATEGORIES;
}

export function isReasonCategoryFor(caseType: CaseType, category: string): category is ReasonCategory {
  return (reasonCategoriesFor(caseType) as readonly string[]).includes(category);
}

export const PIPELINE_STEPS = ["image", "rules", "jev", "agent"] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];

export const CASE_STATUSES = ["processing", "failed", "proposed", "decided"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const ORDER_STATUSES = ["completed", "cancelled", "pending"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Pre-agent forced reasons (ADR-001 §3.7). `threshold_not_met:<question>` is built per question. */
export const FORCED_REASONS = [
  "no_order",
  "order_not_completed",
  "form_mismatch",
  "batch_approximation",
  "history_flag",
  "jev_unavailable",
] as const;
/** Post-agent reasons added by finalizeProposal. */
export const POST_AGENT_REASONS = [
  "jev_conflict",
  "image_contradicts_description",
  "partial_refund",
  "prompt_injection_suspected",
  "agent_fallback",
] as const;

export const JEV_QUESTION_KEYS = [
  "matches_known_issue",
  "user_caused_damage",
  "recommended_decision",
  "next_step",
] as const;
export type JevQuestionKey = (typeof JEV_QUESTION_KEYS)[number];

export type ThresholdReason = `threshold_not_met:${JevQuestionKey}`;
export type HumanReviewReason =
  | (typeof FORCED_REASONS)[number]
  | (typeof POST_AGENT_REASONS)[number]
  | ThresholdReason;

// --- Stored vocabulary (lab.complaints / app.db) ------------------------------------------

export type StoredDecision = "accepted" | "rejected" | "partial refund";
export type StoredNextStep = "auto" | "human" | "ask_customer";
export type DecisionSource = "ai" | "human";

const DECISION_TO_STORED: Record<Decision, StoredDecision> = {
  accept: "accepted",
  reject: "rejected",
  partial_refund: "partial refund",
};
const STORED_TO_DECISION: Record<StoredDecision, Decision> = {
  accepted: "accept",
  rejected: "reject",
  "partial refund": "partial_refund",
};
const NEXT_TO_STORED: Record<NextStep, StoredNextStep> = {
  decide_automatically: "auto",
  send_to_human: "human",
  ask_customer: "ask_customer",
};
const STORED_TO_NEXT: Record<StoredNextStep, NextStep> = {
  auto: "decide_automatically",
  human: "send_to_human",
  ask_customer: "ask_customer",
};

export function toStoredDecision(d: Decision): StoredDecision {
  return DECISION_TO_STORED[d];
}

export function fromStoredDecision(d: string): Decision {
  const v = STORED_TO_DECISION[d as StoredDecision];
  if (!v) throw new Error(`Unknown stored decision: ${d}`);
  return v;
}

export function toStoredNextStep(n: NextStep): StoredNextStep {
  return NEXT_TO_STORED[n];
}

export function fromStoredNextStep(n: string): NextStep {
  const v = STORED_TO_NEXT[n as StoredNextStep];
  if (!v) throw new Error(`Unknown stored next step: ${n}`);
  return v;
}

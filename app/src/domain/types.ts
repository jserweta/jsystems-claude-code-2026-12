// Shared contracts (ADR-003 §4, ADR-001 §4). Orchestrator-owned after P1-01: change only via review.
import { z } from "zod";
import {
  CASE_STATUSES,
  CASE_TYPES,
  CATEGORIES,
  DECISIONS,
  JEV_QUESTION_KEYS,
  NEXT_STEPS,
  ORDER_STATUSES,
  PIPELINE_STEPS,
  REASON_CATEGORIES,
  type HumanReviewReason,
} from "./vocabulary";

export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// --- Order data (lab.db) ------------------------------------------------------------------

export const OrderItemSchema = z.object({
  itemId: z.number().int(),
  productId: z.number().int(),
  name: z.string(),
  category: z.string(),
  quantity: z.number().int(),
  unitPrice: z.number(),
});
export type OrderItem = z.infer<typeof OrderItemSchema>;

export const HistoryLineSchema = z.object({
  source: z.enum(["sample", "app"]),
  type: z.enum(CASE_TYPES),
  reasonCategory: z.string().nullable(),
  createdAt: z.string(),
  productName: z.string().nullable(),
  /** Historical decision; shown to the agent only, labelled as not a reference. */
  decision: z.string().nullable(),
  decisionSource: z.string().nullable(),
});
export type HistoryLine = z.infer<typeof HistoryLineSchema>;

export const OrderSnapshotSchema = z.object({
  order: z.object({
    id: z.number().int(),
    date: IsoDate,
    status: z.enum(ORDER_STATUSES),
    customerId: z.number().int(),
  }),
  items: z.array(OrderItemSchema),
  /** The item the case is about (the only item, or the one picked). */
  item: OrderItemSchema.nullable(),
  product: z
    .object({ id: z.number().int(), name: z.string(), category: z.string(), supplier: z.string() })
    .nullable(),
  history: z.object({
    casesLast12Months: z.number().int(),
    recent: z.array(HistoryLineSchema).max(5),
  }),
});
export type OrderSnapshot = z.infer<typeof OrderSnapshotSchema>;

export const FormMismatchSchema = z.object({
  field: z.enum(["category", "model", "purchaseDate"]),
  formValue: z.string(),
  orderValue: z.string(),
});
export type FormMismatch = z.infer<typeof FormMismatchSchema>;

// --- Knowledge base -----------------------------------------------------------------------

export const KnownIssueStatus = z.enum(["covered", "not_covered", "no_known_defect"]);
export type KnownIssueStatus = z.infer<typeof KnownIssueStatus>;

export const KnownIssueEntrySchema = z.object({
  productId: z.number().int(),
  productName: z.string(),
  cardFile: z.string(),
  status: KnownIssueStatus,
  batch: z.object({ from: IsoDate.nullable(), to: IsoDate.nullable() }).nullable(),
  symptomKeywords: z.array(z.string()),
  cardQuote: z.string().min(1),
  remedy: z.string(),
});
export type KnownIssueEntry = z.infer<typeof KnownIssueEntrySchema>;

// --- Rules --------------------------------------------------------------------------------

export const RULE_KEYS = [
  "order_found",
  "order_completed",
  "days_since_purchase",
  "return_window_14d",
  "warranty_24m",
  "known_issue",
  "known_issue_batch",
  "customer_history_12m",
  "form_mismatch",
] as const;
export type RuleKey = (typeof RULE_KEYS)[number];

export const RuleResultSchema = z.object({
  key: z.enum(RULE_KEYS),
  /** JSON value: boolean, "not_verified", integer, status string or mismatch list. */
  value: z.unknown(),
  /** true = rule satisfied, false = failed, null = informational / not verified / not applicable. */
  passed: z.boolean().nullable(),
  hard: z.boolean(),
  approximation: z.boolean(),
  /** Full Polish line for the panel, e.g. "Dni od zakupu: 12". */
  labelPl: z.string(),
});
export type RuleResult = z.infer<typeof RuleResultSchema>;

// --- Image assessment (ADR-001 §4.1) ------------------------------------------------------

const YesNoUnknown = z.enum(["yes", "no", "cannot_tell"]);

const CommonAssessment = {
  device_visible: z.boolean(),
  image_quality: z.enum(["ok", "poor"]),
  summary_pl: z.string().max(400),
  text_in_image: z.string().nullable(),
  text_in_image_instructions: z.boolean(),
};

export const ReturnAssessmentSchema = z.object({
  ...CommonAssessment,
  signs_of_use: YesNoUnknown,
  signs_of_use_details: z.string(),
  complete_set: YesNoUnknown,
  original_box_visible: YesNoUnknown,
  resellable_as_new: YesNoUnknown,
});
export type ReturnAssessment = z.infer<typeof ReturnAssessmentSchema>;

export const ComplaintAssessmentSchema = z.object({
  ...CommonAssessment,
  damage_visible: YesNoUnknown,
  damage_type: z.enum(["none", "crack", "scratch", "dent", "liquid", "burn", "screen_defect", "missing_part", "other"]),
  damage_location: z.string(),
  likely_cause: z.enum(["manufacturing_defect", "user_caused", "transport", "cannot_tell"]),
  cause_reasoning: z.string(),
});
export type ComplaintAssessment = z.infer<typeof ComplaintAssessmentSchema>;

/** Stored form: the validated model output tagged with the prompt kind. */
export const ImageAssessmentSchema = z.discriminatedUnion("kind", [
  ReturnAssessmentSchema.extend({ kind: z.literal("return") }),
  ComplaintAssessmentSchema.extend({ kind: z.literal("complaint") }),
]);
export type ImageAssessment = z.infer<typeof ImageAssessmentSchema>;

// --- Jev ----------------------------------------------------------------------------------

export const JevQuestionKey = z.enum(JEV_QUESTION_KEYS);

/** Validated raw answers (ADR-001 §4.3). Missing key = not asked. */
export const JevNoulAnswerSchema = z.object({ type: z.literal("noul"), noul: z.number().min(0).max(1) });
export const JevChoiceAnswerSchema = z.object({
  type: z.literal("choice"),
  choice: z.string(),
  probabilities: z.record(z.string(), z.number().min(0).max(1)),
  confidence: z.number().min(0).max(1),
});
export type JevNoulAnswer = z.infer<typeof JevNoulAnswerSchema>;
export type JevChoiceAnswer = z.infer<typeof JevChoiceAnswerSchema>;

export interface JevAnswers {
  matches_known_issue?: JevNoulAnswer;
  user_caused_damage?: JevNoulAnswer;
  recommended_decision?: JevChoiceAnswer;
  next_step?: JevChoiceAnswer;
}

export interface JevEnvelope {
  model: string;
  id: string | null;
  costUsd: number | null;
  inputTokens: number | null;
  latencyMs: number;
}

export type JevResult =
  | { ok: true; answers: JevAnswers; envelope: JevEnvelope; asked: JevQuestionKeyT[] }
  | { ok: false; unavailable: string; asked: JevQuestionKeyT[] };
export type JevQuestionKeyT = z.infer<typeof JevQuestionKey>;

export const ThresholdsConfigSchema = z.object({
  jevModel: z.string(),
  tunedOn: z.string(),
  noul: z.object({
    matches_known_issue: z.object({ yesMin: z.number(), noMax: z.number() }),
    user_caused_damage: z.object({ yesMin: z.number(), noMax: z.number() }),
  }),
  choice: z.object({
    recommended_decision: z.object({ min: z.number() }),
    next_step: z.object({ min: z.number(), autoMin: z.number() }),
  }),
});
export type ThresholdsConfig = z.infer<typeof ThresholdsConfigSchema>;

export const JudgmentSchema = z.object({
  questionKey: JevQuestionKey,
  asked: z.boolean(),
  status: z.enum(["ok", "unavailable", "not_asked"]),
  /** yes | no | uncertain for noul; the option for choice; null when unavailable/not asked. */
  answer: z.string().nullable(),
  /** P(yes) for noul; chosen option probability for choice. */
  probability: z.number().nullable(),
  probabilities: z.record(z.string(), z.number()).nullable(),
  threshold: z.record(z.string(), z.number()),
  met: z.boolean(),
  usedInDecision: z.boolean(),
  modelSnapshot: z.string().nullable(),
  requestId: z.string().nullable(),
  costUsd: z.number().nullable(),
});
export type Judgment = z.infer<typeof JudgmentSchema>;

// --- Constraints and proposal -------------------------------------------------------------

export interface Constraints {
  fixedDecision: (typeof DECISIONS)[number] | null;
  allowedDecisions: (typeof DECISIONS)[number][];
  forcedHumanReasons: HumanReviewReason[];
}

export const CitedRuleSchema = z.object({
  source: z.enum(["polityka-zwrotow", "polityka-reklamacji", "karta-produktu"]),
  ruleId: z.string().nullable(),
  quote: z.string().min(1),
});
export type CitedRule = z.infer<typeof CitedRuleSchema>;

/** Decision agent structured output (ADR-001 §4.5). */
export const AgentProposalSchema = z.object({
  decision: z.enum(DECISIONS),
  reason_category: z.enum(REASON_CATEGORIES),
  justification_md: z.string().max(1200),
  cited_rules: z.array(CitedRuleSchema),
  conflicts: z.array(z.string()),
  image_description_contradictions: z.array(z.string()),
  injection_detected: z.boolean(),
  actions: z.array(z.string()),
  customer_questions: z.array(z.string()),
});
export type AgentProposal = z.infer<typeof AgentProposalSchema>;

export const ProposalSchema = AgentProposalSchema.extend({
  nextStep: z.enum(NEXT_STEPS),
  humanReviewReasons: z.array(z.string()),
  fallbackUsed: z.boolean(),
  /** A hard rule fixed the decision and Jev's recommendation (met) disagreed (AC-33). */
  hardRuleConflict: z.object({ ruleKey: z.string(), jevDecision: z.enum(DECISIONS) }).nullable(),
  firstMessageMd: z.string(),
  model: z.string().nullable(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

export const FinalDecisionSchema = z.object({
  decision: z.enum(DECISIONS),
  source: z.enum(["ai", "human"]),
  justification: z.string().nullable(),
  decidedAt: z.string(),
});
export type FinalDecision = z.infer<typeof FinalDecisionSchema>;

// --- Case record --------------------------------------------------------------------------

export const CaseRecordSchema = z.object({
  id: z.uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
  businessDate: IsoDate,
  status: z.enum(CASE_STATUSES),
  failedStep: z.enum(PIPELINE_STEPS).nullable(),
  caseType: z.enum(CASE_TYPES),
  orderId: z.number().int().nullable(),
  orderItemId: z.number().int().nullable(),
  productId: z.number().int().nullable(),
  customerId: z.number().int().nullable(),
  category: z.enum(CATEGORIES),
  modelText: z.string(),
  purchaseDateForm: IsoDate,
  reasonText: z.string().nullable(),
  purchaseDateUsed: IsoDate.nullable(),
  purchaseDateSource: z.enum(["order", "form"]).nullable(),
  orderSnapshot: OrderSnapshotSchema.nullable(),
  formMismatches: z.array(FormMismatchSchema),
  unverified: z.boolean(),
  reasonCategory: z.string().nullable(),
  imagePath: z.string().nullable(),
  imageOriginalFormat: z.string().nullable(),
  imageBytesIn: z.number().int().nullable(),
  imageBytesOut: z.number().int().nullable(),
  imageAssessment: ImageAssessmentSchema.nullable(),
  llmCostUsd: z.number(),
});
export type CaseRecord = z.infer<typeof CaseRecordSchema>;

export interface StoredMessage {
  id: string;
  role: "user" | "assistant" | "system";
  /** Full AI SDK UIMessage JSON. */
  message: unknown;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  sessionId: string;
  question: string | null;
  sqlText: string | null;
  attempt: number;
  outcome: "success" | "error" | "rejected" | "timeout" | "truncated";
  rowCount: number | null;
  durationMs: number | null;
  errorText: string | null;
  createdAt: string;
}

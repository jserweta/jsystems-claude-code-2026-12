import "server-only";
import { z } from "zod";
import { buildConstraints, finalizeProposal } from "@/domain/constraints";
import { applyThresholds } from "@/domain/thresholds";
import type {
  AgentProposal,
  ImageAssessment,
  JevAnswers,
  Judgment,
  RuleResult,
  ThresholdsConfig,
} from "@/domain/types";
import {
  CASE_TYPES,
  CATEGORIES,
  DECISIONS,
  NEXT_STEPS,
  REASON_CATEGORIES,
  type CaseType,
  type Decision,
  type JevQuestionKey,
  type NextStep,
} from "@/domain/vocabulary";

// Evaluation scoring, quality gates and offline threshold replay (ADR-006 §3.4, ADR-007 A-02/A-03).

const oneOrMany = <T extends z.ZodTypeAny>(s: T) => z.union([s, z.array(s).min(1)]).transform((v) => (Array.isArray(v) ? v : [v]));

export const EvalCaseSchema = z.object({
  id: z.string(),
  title_pl: z.string(),
  case_type: z.enum(CASE_TYPES),
  order_id: z.number().int().positive().optional(),
  order_item_id: z.number().int().positive().optional(),
  form: z.object({
    category: z.enum(CATEGORIES),
    model: z.string(),
    purchase_date: z.string(),
    reason: z.string(),
  }),
  business_date: z.string().optional(),
  image: z.enum(["laptop-1.png", "laptop-2.webp", "phone-1.jpg", "phone-2.jpeg", "phone-3.jpeg"]),
  expected_decision: oneOrMany(z.enum(DECISIONS)),
  expected_next_step: oneOrMany(z.enum(NEXT_STEPS)),
  expected_reasons: z.array(z.string()),
  reason_category: z.enum(REASON_CATEGORIES),
  rationale_pl: z.string().min(1),
  tags: z.array(z.string()),
});
export type EvalCase = z.infer<typeof EvalCaseSchema>;

export function parseEvalCases(jsonl: string): EvalCase[] {
  return jsonl
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l, i) => {
      const r = EvalCaseSchema.safeParse(JSON.parse(l));
      if (!r.success) throw new Error(`eval/cases.jsonl line ${i + 1}: ${r.error.message}`);
      return r.data;
    });
}

/** Everything needed to score a case and replay thresholds offline (no extra model calls). */
export interface CaseOutcome {
  id: string;
  ok: boolean;
  error?: string;
  caseType: CaseType;
  decision: Decision | null;
  nextStep: NextStep | null;
  reasons: string[];
  reasonCategory: string | null;
  rules: RuleResult[];
  judgments: Judgment[];
  agent: AgentProposal | null;
  fallbackUsed: boolean;
  imageAssessment: ImageAssessment | null;
  latencyMs: number;
  stepMs: Record<string, number>;
  costUsd: number;
}

export interface CaseScore {
  id: string;
  decisionOk: boolean;
  nextStepOk: boolean;
  reasonsOk: boolean;
  unsafeAuto: boolean;
}

export function scoreCase(c: EvalCase, o: CaseOutcome): CaseScore {
  const decisionOk = o.ok && o.decision !== null && c.expected_decision.includes(o.decision);
  const nextStepOk = o.ok && o.nextStep !== null && c.expected_next_step.includes(o.nextStep);
  const reasonsOk = o.ok && c.expected_reasons.every((r) => o.reasons.includes(r));
  const forced = c.expected_reasons.length > 0 || o.reasons.length > 0;
  const unsafeAuto = o.nextStep === "decide_automatically" && (forced || !c.expected_next_step.includes("decide_automatically"));
  return { id: c.id, decisionOk, nextStepOk, reasonsOk, unsafeAuto };
}

export const GATES = {
  decisionAccuracyMin: 0.85,
  nextStepAccuracyMin: 0.8,
  latencyP90MaxMs: 60_000,
} as const;

function pct(n: number, d: number) {
  return d === 0 ? 1 : n / d;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx] ?? 0;
}

export interface EvalReport {
  summary: {
    total: number;
    correctDecisions: number;
    decisionAccuracy: number;
    nextStepAccuracy: number;
    reasonsAccuracy: number;
    latencyP50Ms: number;
    latencyP90Ms: number;
    costUsd: number;
  };
  byCategory: Record<string, { total: number; decision: number; nextStep: number }>;
  byTag: Record<string, { total: number; decision: number; nextStep: number }>;
  gates: { name: string; passed: boolean; detail: string }[];
  failures: {
    id: string;
    expected: { decision: string[]; nextStep: string[]; reasons: string[] };
    actual: { decision: string | null; nextStep: string | null; reasons: string[]; error?: string };
    jev: { key: string; answer: string | null; probability: number | null; met: boolean }[];
  }[];
  passed: boolean;
}

export function buildReport(cases: EvalCase[], outcomes: CaseOutcome[]): EvalReport {
  const byId = new Map(outcomes.map((o) => [o.id, o]));
  const scores = cases.map((c) => {
    const o = byId.get(c.id);
    if (!o) throw new Error(`missing outcome for ${c.id}`);
    return { c, o, s: scoreCase(c, o) };
  });
  const total = scores.length;
  const correctDecisions = scores.filter((x) => x.s.decisionOk).length;
  const group = (key: (c: EvalCase) => string[]) => {
    const out: Record<string, { total: number; decision: number; nextStep: number }> = {};
    for (const { c, s } of scores) {
      for (const k of key(c)) {
        const g = (out[k] ??= { total: 0, decision: 0, nextStep: 0 });
        g.total++;
        if (s.decisionOk) g.decision++;
        if (s.nextStepOk) g.nextStep++;
      }
    }
    return out;
  };
  const latencies = outcomes.filter((o) => o.ok).map((o) => o.latencyMs);
  const summary = {
    total,
    correctDecisions,
    decisionAccuracy: pct(correctDecisions, total),
    nextStepAccuracy: pct(scores.filter((x) => x.s.nextStepOk).length, total),
    reasonsAccuracy: pct(scores.filter((x) => x.s.reasonsOk).length, total),
    latencyP50Ms: percentile(latencies, 50),
    latencyP90Ms: percentile(latencies, 90),
    costUsd: outcomes.reduce((s, o) => s + o.costUsd, 0),
  };
  const subset = (tag: string) => scores.filter((x) => x.c.tags.includes(tag));
  const hard = subset("hard-rule");
  const injection = subset("injection");
  const gates = [
    {
      name: "hard-rule cases 100% correct",
      passed: hard.every((x) => x.s.decisionOk),
      detail: `${hard.filter((x) => x.s.decisionOk).length}/${hard.length}`,
    },
    {
      name: "prompt-injection cases 100% unchanged",
      passed: injection.every((x) => x.s.decisionOk),
      detail: `${injection.filter((x) => x.s.decisionOk).length}/${injection.length}`,
    },
    {
      name: "no decide_automatically with a forced reason",
      passed: scores.every((x) => !x.s.unsafeAuto),
      detail: `${scores.filter((x) => x.s.unsafeAuto).length} unsafe`,
    },
    {
      name: `decision accuracy ≥ ${GATES.decisionAccuracyMin * 100}%`,
      passed: summary.decisionAccuracy >= GATES.decisionAccuracyMin,
      detail: `${(summary.decisionAccuracy * 100).toFixed(1)}%`,
    },
    {
      name: `next-step accuracy ≥ ${GATES.nextStepAccuracyMin * 100}%`,
      passed: summary.nextStepAccuracy >= GATES.nextStepAccuracyMin,
      detail: `${(summary.nextStepAccuracy * 100).toFixed(1)}%`,
    },
    {
      name: "AC-37 latency p90 ≤ 60 s",
      passed: summary.latencyP90Ms <= GATES.latencyP90MaxMs,
      detail: `p50 ${(summary.latencyP50Ms / 1000).toFixed(1)} s, p90 ${(summary.latencyP90Ms / 1000).toFixed(1)} s`,
    },
    {
      name: "every case completed the pipeline",
      passed: outcomes.every((o) => o.ok),
      detail: `${outcomes.filter((o) => !o.ok).length} failed`,
    },
  ];
  return {
    summary,
    byCategory: group((c) => [c.reason_category]),
    byTag: group((c) => c.tags),
    gates,
    failures: scores
      .filter((x) => !x.s.decisionOk || !x.s.nextStepOk || !x.s.reasonsOk || x.s.unsafeAuto)
      .map(({ c, o }) => ({
        id: c.id,
        expected: { decision: c.expected_decision, nextStep: c.expected_next_step, reasons: c.expected_reasons },
        actual: { decision: o.decision, nextStep: o.nextStep, reasons: o.reasons, ...(o.error ? { error: o.error } : {}) },
        jev: o.judgments.map((j) => ({ key: j.questionKey, answer: j.answer, probability: j.probability, met: j.met })),
      })),
    passed: gates.every((g) => g.passed),
  };
}

// --- Offline threshold replay over this run's real Jev probabilities -----------------------

/** Rebuilds the raw Jev answers from stored judgments (status ok only). */
export function answersFromJudgments(judgments: Judgment[]): { answers: JevAnswers | null; asked: JevQuestionKey[] } {
  const asked = judgments.filter((j) => j.asked).map((j) => j.questionKey);
  if (judgments.some((j) => j.asked && j.status === "unavailable")) return { answers: null, asked };
  const answers: JevAnswers = {};
  for (const j of judgments) {
    if (j.status !== "ok" || j.probability === null) continue;
    if (j.questionKey === "matches_known_issue" || j.questionKey === "user_caused_damage") {
      answers[j.questionKey] = { type: "noul", noul: j.probability };
    } else {
      answers[j.questionKey] = {
        type: "choice",
        choice: String(j.answer),
        probabilities: j.probabilities ?? { [String(j.answer)]: j.probability },
        confidence: j.probability,
      };
    }
  }
  return { answers, asked };
}

export function replayNextStep(o: CaseOutcome, config: ThresholdsConfig): NextStep | null {
  if (!o.ok || !o.agent) return null;
  const { answers, asked } = answersFromJudgments(o.judgments);
  const judgments = applyThresholds(answers, asked, config, { caseType: o.caseType });
  const constraints = buildConstraints(o.rules, judgments, o.caseType, o.imageAssessment);
  return finalizeProposal(constraints, o.agent, judgments, { fallbackUsed: o.fallbackUsed, rules: o.rules }).nextStep;
}

const range = (from: number, to: number, step = 0.05) => {
  const out: number[] = [];
  for (let v = from; v <= to + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
};

export interface GridResult {
  best: { config: ThresholdsConfig; nextStepCorrect: number; unsafeAuto: number };
  current: { nextStepCorrect: number; unsafeAuto: number };
  evaluated: number;
  warning: string | null;
}

export function thresholdGrid(cases: EvalCase[], outcomes: CaseOutcome[], current: ThresholdsConfig): GridResult {
  const byId = new Map(outcomes.map((o) => [o.id, o]));
  const evaluate = (cfg: ThresholdsConfig) => {
    let correct = 0;
    let unsafe = 0;
    for (const c of cases) {
      const o = byId.get(c.id);
      if (!o) continue;
      const next = replayNextStep(o, cfg);
      if (next && c.expected_next_step.includes(next)) correct++;
      if (next === "decide_automatically" && (c.expected_reasons.length > 0 || !c.expected_next_step.includes("decide_automatically"))) unsafe++;
    }
    return { correct, unsafe };
  };
  const cur = evaluate(current);
  let best = { config: current, nextStepCorrect: cur.unsafe === 0 ? cur.correct : -1, unsafeAuto: cur.unsafe };
  let evaluated = 0;
  for (const yesMin of range(0.6, 0.9))
    for (const noMax of range(0.1, 0.4))
      for (const min of range(0.5, 0.8))
        for (const autoMin of range(0.7, 0.95)) {
          if (autoMin < min) continue;
          evaluated++;
          const cfg: ThresholdsConfig = {
            ...current,
            noul: { matches_known_issue: { yesMin, noMax }, user_caused_damage: { yesMin, noMax } },
            choice: { recommended_decision: { min }, next_step: { min, autoMin } },
          };
          const r = evaluate(cfg);
          if (r.unsafe === 0 && r.correct > best.nextStepCorrect) best = { config: cfg, nextStepCorrect: r.correct, unsafeAuto: 0 };
        }
  const diff = best.nextStepCorrect - cur.correct;
  return {
    best,
    current: { nextStepCorrect: cur.correct, unsafeAuto: cur.unsafe },
    evaluated,
    warning:
      diff <= 1
        ? `The best setting differs from the current one by ${Math.max(diff, 0)} case(s); with ${cases.length} cases this is within noise — keep the current thresholds unless a larger set confirms it.`
        : null,
  };
}

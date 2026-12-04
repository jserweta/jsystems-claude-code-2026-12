// Applies the tuned thresholds to raw Jev answers (ADR-001 §3.6, §4.4, §4.6). Pure.
import {
  ThresholdsConfigSchema,
  type JevAnswers,
  type JevChoiceAnswer,
  type JevNoulAnswer,
  type Judgment,
  type ThresholdsConfig,
} from "./types";
import { JEV_QUESTION_KEYS, type CaseType, type JevQuestionKey } from "./vocabulary";

export interface JudgmentMeta {
  modelSnapshot: string | null;
  requestId: string | null;
  costUsd: number | null;
}

export function parseThresholdsConfig(json: unknown): ThresholdsConfig {
  return ThresholdsConfigSchema.parse(json);
}

const NO_META: JudgmentMeta = { modelSnapshot: null, requestId: null, costUsd: null };

function usedInDecision(key: JevQuestionKey, caseType: CaseType, asked: boolean): boolean {
  switch (key) {
    case "matches_known_issue":
      return asked;
    case "user_caused_damage":
      return caseType === "complaint";
    default:
      return true;
  }
}

function base(key: JevQuestionKey, asked: boolean, used: boolean, threshold: Record<string, number>): Judgment {
  return {
    questionKey: key,
    asked,
    status: asked ? "unavailable" : "not_asked",
    answer: null,
    probability: null,
    probabilities: null,
    threshold,
    met: false,
    usedInDecision: used,
    ...NO_META,
  };
}

function noulJudgment(j: Judgment, a: JevNoulAnswer, t: { yesMin: number; noMax: number }, meta: JudgmentMeta) {
  const answer = a.noul >= t.yesMin ? "yes" : a.noul <= t.noMax ? "no" : "uncertain";
  return { ...j, ...meta, status: "ok" as const, answer, probability: a.noul, met: answer !== "uncertain" };
}

function choiceJudgment(j: Judgment, a: JevChoiceAnswer, min: number, meta: JudgmentMeta) {
  const probability = a.probabilities[a.choice] ?? a.confidence;
  return {
    ...j,
    ...meta,
    status: "ok" as const,
    answer: a.choice,
    probability,
    probabilities: a.probabilities,
    met: probability >= min,
  };
}

export function applyThresholds(
  answers: JevAnswers | null,
  asked: JevQuestionKey[],
  config: ThresholdsConfig,
  opts: { caseType: CaseType; meta?: JudgmentMeta },
): Judgment[] {
  const meta = opts.meta ?? NO_META;
  return JEV_QUESTION_KEYS.map((key): Judgment => {
    const wasAsked = asked.includes(key);
    const used = usedInDecision(key, opts.caseType, wasAsked);
    switch (key) {
      case "matches_known_issue":
      case "user_caused_damage": {
        const t = config.noul[key];
        const j = base(key, wasAsked, used, { yesMin: t.yesMin, noMax: t.noMax });
        const a = answers?.[key];
        return wasAsked && a ? noulJudgment(j, a, t, meta) : j;
      }
      case "recommended_decision": {
        const t = config.choice[key];
        const j = base(key, wasAsked, used, { min: t.min });
        const a = answers?.[key];
        return wasAsked && a ? choiceJudgment(j, a, t.min, meta) : j;
      }
      case "next_step": {
        const t = config.choice[key];
        const j = base(key, wasAsked, used, { min: t.min, autoMin: t.autoMin });
        const a = answers?.[key];
        return wasAsked && a ? choiceJudgment(j, a, t.min, meta) : j;
      }
    }
  });
}

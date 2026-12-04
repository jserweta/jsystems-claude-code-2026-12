import "server-only";
import { PIPELINE_STEPS, type PipelineStep } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { LlmError, toLlmError } from "../ai/errors";
import { STEP_RUNNERS, type PipelineDeps } from "./steps";

// runCase / resumeCase (ADR-001 §3.1, ADR-002 §3.2, §4.1, D-06).

export type PipelineEvent =
  | { type: "case-created"; caseId: string }
  | { type: "step-started"; step: PipelineStep; at: string }
  | { type: "step-finished"; step: PipelineStep; at: string; summary?: string; durationMs: number }
  | { type: "done"; caseId: string }
  | {
      type: "error";
      step: PipelineStep;
      code: "LLM_UNAVAILABLE" | "LLM_INVALID_OUTPUT" | "INTERNAL";
      message: string;
      retryable: boolean;
      caseId: string;
    };

export type Emit = (e: PipelineEvent) => void;

const MESSAGES = {
  LLM_UNAVAILABLE: pl.errors.serviceUnavailable,
  LLM_INVALID_OUTPUT: pl.errors.invalidOutput,
  INTERNAL: pl.errors.internal,
} as const;

export interface RunResult {
  ok: boolean;
  failedStep?: PipelineStep;
  error?: LlmError;
  stepDurationsMs: Partial<Record<PipelineStep, number>>;
}

/** Runs the steps from `from` to the end. Never throws: a failure sets the case to `failed`. */
export async function runCase(
  deps: PipelineDeps,
  caseId: string,
  emit: Emit = () => {},
  from: PipelineStep = "image",
): Promise<RunResult> {
  const durations: Partial<Record<PipelineStep, number>> = {};
  const startIndex = PIPELINE_STEPS.indexOf(from);
  deps.cases.setProcessing(caseId);
  for (const step of PIPELINE_STEPS.slice(startIndex)) {
    const t0 = Date.now();
    emit({ type: "step-started", step, at: new Date().toISOString() });
    try {
      const r = await STEP_RUNNERS[step](deps, caseId);
      durations[step] = Date.now() - t0;
      emit({ type: "step-finished", step, at: new Date().toISOString(), durationMs: durations[step], ...(r.summary ? { summary: r.summary } : {}) });
    } catch (err) {
      durations[step] = Date.now() - t0;
      const e = toLlmError(err);
      if (e.code === "INTERNAL") console.error(`[pipeline] case ${caseId} step ${step} failed:`, err);
      deps.cases.setFailed(caseId, step);
      emit({ type: "error", step, code: e.code, message: MESSAGES[e.code], retryable: e.retryable, caseId });
      return { ok: false, failedStep: step, error: e, stepDurationsMs: durations };
    }
  }
  emit({ type: "done", caseId });
  return { ok: true, stepDurationsMs: durations };
}

/** Resumes a failed case from its failed step (AC-64). */
export async function resumeCase(deps: PipelineDeps, caseId: string, emit: Emit = () => {}): Promise<RunResult> {
  const c = deps.cases.get(caseId);
  if (!c) throw new Error("case not found");
  return runCase(deps, caseId, emit, c.failedStep ?? "image");
}

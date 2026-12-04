import "server-only";
import { generateText, Output } from "ai";
import { ComplaintAssessmentSchema, ReturnAssessmentSchema, type ImageAssessment } from "@/domain/types";
import type { CaseType } from "@/domain/vocabulary";
import { LlmError, toLlmError } from "./errors";
import { costOfSteps, type Models } from "./models";
import { visionPrompt } from "./prompts";

// Vision analysis (ADR-001 §3.3, P-02): the model sees only the image, never the form description.

export interface AnalyzeImageArgs {
  caseType: CaseType;
  jpeg: Buffer;
  models: Models;
  timeoutMs?: number;
}

export interface AnalyzeImageResult {
  assessment: ImageAssessment;
  costUsd: number;
  model: string;
}

async function callOnce(args: AnalyzeImageArgs): Promise<{ assessment: ImageAssessment; costUsd: number }> {
  const { caseType, jpeg, models, timeoutMs = 30_000 } = args;
  const content = [
    { type: "text" as const, text: visionPrompt(caseType) },
    { type: "file" as const, mediaType: "image/jpeg", data: jpeg },
  ];
  const abortSignal = AbortSignal.timeout(timeoutMs);
  if (caseType === "return") {
    const r = await generateText({
      model: models.vision,
      output: Output.object({ schema: ReturnAssessmentSchema }),
      messages: [{ role: "user", content }],
      abortSignal,
      maxRetries: 2,
    });
    return { assessment: { kind: "return", ...r.output }, costUsd: costOfSteps(r.steps) };
  }
  const r = await generateText({
    model: models.vision,
    output: Output.object({ schema: ComplaintAssessmentSchema }),
    messages: [{ role: "user", content }],
    abortSignal,
    maxRetries: 2,
  });
  return { assessment: { kind: "complaint", ...r.output }, costUsd: costOfSteps(r.steps) };
}

/** Throws LlmError. One app-level retry when the structured output is invalid. */
export async function analyzeImage(args: AnalyzeImageArgs): Promise<AnalyzeImageResult> {
  const model = args.models.ids.vision;
  let lastInvalid: LlmError | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { assessment, costUsd } = await callOnce(args);
      return { assessment, costUsd, model };
    } catch (err) {
      const llmErr = toLlmError(err);
      if (llmErr.code !== "LLM_INVALID_OUTPUT") throw llmErr;
      lastInvalid = llmErr;
    }
  }
  throw lastInvalid ?? new LlmError("LLM_INVALID_OUTPUT", "Invalid image assessment", true);
}

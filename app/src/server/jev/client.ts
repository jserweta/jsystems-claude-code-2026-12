import "server-only";
import { TypeSafeClient } from "@typesafe-ai/sdk";
import { z } from "zod";
import {
  JevChoiceAnswerSchema,
  JevNoulAnswerSchema,
  type JevAnswers,
  type JevResult,
} from "@/domain/types";
import type { JevQuestionKey } from "@/domain/vocabulary";
import { JEV_QUESTIONS } from "./questions";
import type { JevState } from "./state";

// The only module that imports the TypeSafe SDK (ADR-001 §3.6, J-01). Spike 2026-12-04: the SDK
// with baseURL https://openrouter.ai/api and model "typesafe/jev-1.13" answers through OpenRouter
// and reports the snapshot "typesafe/jev-1.13-20260917".

export interface JevClientOptions {
  apiKey: string;
  baseURL: string;
  model: string;
  timeoutMs: number;
  maxRetries?: number;
}

const EnvelopeSchema = z.object({
  model: z.string(),
  answers: z.record(z.string(), z.unknown()),
  id: z.string().optional(),
  usage: z
    .object({
      cost: z.number().nullable().optional(),
      cost_details: z.object({ upstream_inference_cost: z.number().nullable().optional() }).partial().optional(),
      input_tokens: z.number().nullable().optional(),
    })
    .partial()
    .optional(),
});

const ANSWER_SCHEMAS = {
  matches_known_issue: JevNoulAnswerSchema,
  user_caused_damage: JevNoulAnswerSchema,
  recommended_decision: JevChoiceAnswerSchema.refine((a) => ["accept", "reject", "partial_refund"].includes(a.choice)),
  next_step: JevChoiceAnswerSchema.refine((a) =>
    ["decide_automatically", "send_to_human", "ask_customer"].includes(a.choice),
  ),
} as const;

/** `typesafe/jev-1.13-20260917` is a snapshot of `typesafe/jev-1.13`; `typesafe/jev-1.13` is not one of `typesafe/jev-1.1`. */
export function isSnapshotOf(snapshot: string, pinned: string): boolean {
  return snapshot === pinned || snapshot.startsWith(`${pinned}-`);
}

export class JevClient {
  private readonly client: TypeSafeClient;
  constructor(private readonly opts: JevClientOptions) {
    this.client = new TypeSafeClient({
      apiKey: opts.apiKey,
      baseURL: opts.baseURL,
      defaultModel: opts.model,
      timeout: opts.timeoutMs,
      retry: { maxRetries: opts.maxRetries ?? 1, respectRetryAfter: true },
      logLevel: "off",
    });
  }

  get model(): string {
    return this.opts.model;
  }

  /** Never throws: any error, timeout, schema mismatch or snapshot mismatch → `{ ok: false }` (AC-28). */
  async decide(state: JevState, asked: JevQuestionKey[], signal?: AbortSignal): Promise<JevResult> {
    if (asked.length === 0) return { ok: false, unavailable: "no questions", asked };
    const questions = Object.fromEntries(asked.map((k) => [k, JEV_QUESTIONS[k]]));
    const t0 = Date.now();
    try {
      const raw: unknown = await this.client.systemOne(
        { model: this.opts.model, state: state as unknown as Record<string, never>, questions },
        signal ? { signal } : undefined,
      );
      const env = EnvelopeSchema.parse(raw);
      if (!isSnapshotOf(env.model, this.opts.model)) {
        return { ok: false, unavailable: `snapshot mismatch: ${env.model}`, asked };
      }
      const answers: JevAnswers = {};
      for (const key of asked) {
        const parsed = ANSWER_SCHEMAS[key].safeParse(env.answers[key]);
        if (!parsed.success) return { ok: false, unavailable: `invalid answer for ${key}`, asked };
        (answers as Record<string, unknown>)[key] = parsed.data;
      }
      const cost = Math.max(Number(env.usage?.cost ?? 0), Number(env.usage?.cost_details?.upstream_inference_cost ?? 0));
      return {
        ok: true,
        answers,
        asked,
        envelope: {
          model: env.model,
          id: env.id ?? null,
          costUsd: Number.isFinite(cost) ? cost : null,
          inputTokens: env.usage?.input_tokens ?? null,
          latencyMs: Date.now() - t0,
        },
      };
    } catch (err) {
      const name = err instanceof Error ? err.constructor.name : "Error";
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, unavailable: `${name}: ${message}`.slice(0, 300), asked };
    }
  }
}

export function createJevClient(config: {
  OPENROUTER_API_KEY: string;
  JEV_BASE_URL: string;
  JEV_MODEL: string;
  JEV_TIMEOUT_MS: number;
}, overrides: Partial<JevClientOptions> = {}): JevClient {
  return new JevClient({
    apiKey: config.OPENROUTER_API_KEY,
    baseURL: config.JEV_BASE_URL,
    model: config.JEV_MODEL,
    timeoutMs: config.JEV_TIMEOUT_MS,
    ...overrides,
  });
}

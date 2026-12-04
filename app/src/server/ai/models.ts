import "server-only";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { getConfig, resolveModelIds, type AppConfig } from "../config";

// Model registry (ADR-002 §3.1, D-02): one OpenRouter provider, one model id per role.

export type ModelRole = "vision" | "decision" | "chat" | "analytics";

export function createModels(config: AppConfig, overrides: Partial<Record<ModelRole, string>> = {}) {
  const provider = createOpenRouter({ apiKey: config.OPENROUTER_API_KEY });
  const ids = { ...resolveModelIds(config), ...overrides };
  const make = (id: string) => provider(id, { usage: { include: true } });
  return {
    ids,
    vision: make(ids.vision),
    decision: make(ids.decision),
    chat: make(ids.chat),
    analytics: make(ids.analytics),
    /** Only the decision role sets reasoning (chat and analytics run without it, ADR-002 §3.1). */
    providerOptions: {
      decision: { openrouter: { reasoning: { effort: config.DECISION_REASONING_EFFORT } } },
    },
  };
}

export type Models = ReturnType<typeof createModels>;

let cached: Models | undefined;
export function getModels(): Models {
  cached ??= createModels(getConfig());
  return cached;
}

interface OpenRouterUsageMeta {
  cost?: number;
  costDetails?: { upstreamInferenceCost?: number };
}

/**
 * USD cost of one call from OpenRouter usage accounting. BYOK calls report cost 0 and the real
 * spend as upstreamInferenceCost, so the larger of the two is used.
 */
export function costFromProviderMetadata(meta: unknown): number {
  const usage = (meta as { openrouter?: { usage?: OpenRouterUsageMeta } } | undefined)?.openrouter?.usage;
  if (!usage) return 0;
  const cost = Number(usage.cost ?? 0);
  const upstream = Number(usage.costDetails?.upstreamInferenceCost ?? 0);
  return Math.max(Number.isFinite(cost) ? cost : 0, Number.isFinite(upstream) ? upstream : 0);
}

/** Sums the cost across all steps of a multi-step result. */
export function costOfSteps(steps: ReadonlyArray<{ providerMetadata?: unknown }>): number {
  return steps.reduce((s, step) => s + costFromProviderMetadata(step.providerMetadata), 0);
}

// Pure configuration parsing (ADR-000 §7, TAC-05, ADR-007 A-05).
// Scripts load this through tsx with the `react-server` condition; Vitest aliases `server-only`.
import "server-only";
import { z } from "zod";
import { isIsoDate } from "@/domain/dates";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Empty strings count as unset (ADR-002 §8 model registry edge case). */
const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : v.trim()));

const requiredString = (name: string) =>
  z
    .string({ error: `${name} is required` })
    .transform((v) => v.trim())
    .refine((v) => v.length > 0, { message: `${name} is required` });

const intWithDefault = (def: number, min: number) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === "") return def;
      const n = Number(v);
      if (!Number.isInteger(n) || n < min) {
        ctx.addIssue({ code: "custom", message: `must be an integer >= ${min}` });
        return z.NEVER;
      }
      return n;
    });

/** A Jev model is pinned when it is a versioned id, never an alias such as `jev-latest` or `...-preview` (TAC-05). */
export function isPinnedJevModel(model: string): boolean {
  const m = model.trim();
  if (m === "" || m.startsWith("~")) return false;
  if (/(latest|preview)$/i.test(m)) return false;
  return /jev-\d+\.\d+/.test(m);
}

export const ConfigSchema = z.object({
  OPENROUTER_API_KEY: requiredString("OPENROUTER_API_KEY"),
  LLM_MODEL: requiredString("LLM_MODEL"),
  VISION_MODEL: optionalString,
  DECISION_MODEL: optionalString,
  CHAT_MODEL: optionalString,
  ANALYTICS_MODEL: optionalString,
  DECISION_REASONING_EFFORT: z
    .enum(["minimal", "low", "medium", "high"])
    .optional()
    .default("medium"),
  JEV_MODEL: requiredString("JEV_MODEL").refine(isPinnedJevModel, {
    message: "JEV_MODEL must be a pinned version such as typesafe/jev-1.13, not an alias (latest/preview)",
  }),
  JEV_BASE_URL: z.url().optional().default("https://openrouter.ai/api"),
  JEV_TIMEOUT_MS: intWithDefault(10000, 1),
  BUSINESS_DATE: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? "2026-07-01" : v.trim()))
    .refine((v) => ISO_DATE.test(v) && isIsoDate(v), {
      message: "BUSINESS_DATE must be an ISO date YYYY-MM-DD",
    }),
  DATA_DIR: optionalString.transform((v) => v ?? "./data"),
  KB_DIR: optionalString.transform((v) => v ?? "../course-materials/exercise-data/kb"),
  EXERCISE_DATA_DIR: optionalString.transform((v) => v ?? "../course-materials/exercise-data"),
  ANALYTICS_ROW_LIMIT: intWithDefault(200, 1),
  ANALYTICS_TIMEOUT_MS: intWithDefault(5000, 1),
  UPLOAD_MAX_BYTES: intWithDefault(10 * 1024 * 1024, 1),
  ENABLE_ANALYTICS: z
    .string()
    .optional()
    // Phase 3 is delivered, so analytics is on unless explicitly disabled (ADR-000 §7).
    .transform((v) => (v === undefined || v.trim() === "" ? true : v.trim().toLowerCase() === "true")),
});

export type AppConfig = z.output<typeof ConfigSchema>;

export class ConfigError extends Error {
  readonly variables: string[];
  constructor(variables: string[], details: string[]) {
    super(
      `Invalid configuration: ${details.join("; ")}. ` +
        "Set the variable in the process environment or in app/.env.local (see app/.env.example).",
    );
    this.name = "ConfigError";
    this.variables = variables;
  }
}

/** Parses an environment record; throws ConfigError naming every invalid variable. */
export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const result = ConfigSchema.safeParse(env);
  if (result.success) return result.data;
  const variables: string[] = [];
  const details: string[] = [];
  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? "unknown");
    variables.push(name);
    details.push(issue.message.includes(name) ? issue.message : `${name}: ${issue.message}`);
  }
  throw new ConfigError([...new Set(variables)], details);
}

/** Model id per role, each falling back to LLM_MODEL (ADR-002 §3.1, D-02). */
export function resolveModelIds(config: AppConfig) {
  return {
    vision: config.VISION_MODEL ?? config.LLM_MODEL,
    decision: config.DECISION_MODEL ?? config.LLM_MODEL,
    chat: config.CHAT_MODEL ?? config.LLM_MODEL,
    analytics: config.ANALYTICS_MODEL ?? config.LLM_MODEL,
  };
}

import { describe, expect, it } from "vitest";
import { ConfigError, isPinnedJevModel, parseConfig, resolveModelIds } from "@/server/config-schema";

const valid = { OPENROUTER_API_KEY: "sk-or-test", LLM_MODEL: "openai/gpt-6-luna", JEV_MODEL: "typesafe/jev-1.13" };

function errorOf(env: Record<string, string | undefined>): ConfigError {
  try {
    parseConfig(env);
  } catch (e) {
    if (e instanceof ConfigError) return e;
    throw e;
  }
  throw new Error("expected ConfigError");
}

describe("config parsing (ADR-000 §7, TAC-05, TAC-08)", () => {
  it("applies the documented defaults", () => {
    const c = parseConfig(valid);
    expect(c.BUSINESS_DATE).toBe("2026-07-01");
    expect(c.JEV_BASE_URL).toBe("https://openrouter.ai/api");
    expect(c.JEV_TIMEOUT_MS).toBe(10000);
    expect(c.UPLOAD_MAX_BYTES).toBe(10485760);
    expect(c.DECISION_REASONING_EFFORT).toBe("medium");
    expect(c.ENABLE_ANALYTICS).toBe(true);
    expect(parseConfig({ ...valid, ENABLE_ANALYTICS: "false" }).ENABLE_ANALYTICS).toBe(false);
    expect(c.DATA_DIR).toBe("./data");
  });

  it("names a missing or empty OPENROUTER_API_KEY", () => {
    expect(errorOf({ ...valid, OPENROUTER_API_KEY: undefined }).variables).toEqual(["OPENROUTER_API_KEY"]);
    const e = errorOf({ ...valid, OPENROUTER_API_KEY: "  " });
    expect(e.variables).toEqual(["OPENROUTER_API_KEY"]);
    expect(e.message).toContain("OPENROUTER_API_KEY");
  });

  it("refuses a missing or alias JEV_MODEL", () => {
    expect(errorOf({ ...valid, JEV_MODEL: undefined }).variables).toContain("JEV_MODEL");
    for (const alias of ["typesafe/jev-latest", "jev-latest", "~typesafe/jev-latest", "typesafe/jev-preview"]) {
      expect(errorOf({ ...valid, JEV_MODEL: alias }).variables).toContain("JEV_MODEL");
    }
    expect(isPinnedJevModel("typesafe/jev-1.13")).toBe(true);
    expect(isPinnedJevModel("jev-1.13")).toBe(true);
  });

  it("validates BUSINESS_DATE and integer variables", () => {
    expect(errorOf({ ...valid, BUSINESS_DATE: "2026-02-30" }).variables).toEqual(["BUSINESS_DATE"]);
    expect(errorOf({ ...valid, JEV_TIMEOUT_MS: "abc" }).variables).toEqual(["JEV_TIMEOUT_MS"]);
    expect(parseConfig({ ...valid, BUSINESS_DATE: "2026-07-02" }).BUSINESS_DATE).toBe("2026-07-02");
  });

  it("resolves role models with LLM_MODEL fallback; empty string counts as unset", () => {
    const ids = resolveModelIds(parseConfig({ ...valid, VISION_MODEL: "", DECISION_MODEL: "x/decider" }));
    expect(ids).toEqual({
      vision: "openai/gpt-6-luna",
      decision: "x/decider",
      chat: "openai/gpt-6-luna",
      analytics: "openai/gpt-6-luna",
    });
  });
});

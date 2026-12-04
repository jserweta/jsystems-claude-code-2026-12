// Live AI tests (D-07): real OpenRouter vision and decision models. Structure only, never wording.
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { runDecisionAgent, validateProposal } from "@/server/ai/decision-agent";
import { LlmError } from "@/server/ai/errors";
import { createModels } from "@/server/ai/models";
import { analyzeImage } from "@/server/ai/vision";
import { compressImage } from "@/server/images/compress";
import { CASE_TYPES } from "@/domain/vocabulary";
import { EXAMPLE_IMAGES_DIR } from "../../support/db";
import { liveConfig } from "../../support/live";
import { complaintContext, returnContext, x15 } from "../../unit/ai/fixtures";

const config = liveConfig();
const models = createModels(config);

const IMAGES = ["laptop-1.png", "laptop-2.webp", "phone-1.jpg", "phone-2.jpeg", "phone-3.jpeg"];

/** Runs tasks with at most `limit` in flight. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i] as T);
      }
    }),
  );
  return results;
}

describe("analyzeImage (live)", () => {
  it("parses every example image with both prompts; image is a <=1600px JPEG", { timeout: 600_000 }, async () => {
    const jobs = IMAGES.flatMap((file) => CASE_TYPES.map((caseType) => ({ file, caseType })));
    const out = await pool(jobs, 3, async ({ file, caseType }) => {
      const { jpeg } = await compressImage(readFileSync(path.join(EXAMPLE_IMAGES_DIR, file)));
      const meta = await sharp(jpeg).metadata();
      expect(meta.format).toBe("jpeg");
      expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1600);
      const t0 = Date.now();
      const r = await analyzeImage({ caseType, jpeg, models });
      return { file, caseType, r, ms: Date.now() - t0 };
    });
    for (const { file, caseType, r, ms } of out) {
      console.info(`vision ${file} ${caseType}: ${ms} ms, $${r.costUsd.toFixed(5)}`);
      expect(r.assessment.kind).toBe(caseType);
      expect(r.assessment.summary_pl.trim().length).toBeGreaterThan(0);
      expect(typeof r.assessment.device_visible).toBe("boolean");
      expect(r.model).toBe(models.ids.vision);
      expect(r.costUsd).toBeGreaterThanOrEqual(0);
    }
  });

  it("throws a retryable LLM_UNAVAILABLE for an invalid model id", { timeout: 120_000 }, async () => {
    const bad = createModels(config, { vision: "openai/does-not-exist" });
    const { jpeg } = await compressImage(readFileSync(path.join(EXAMPLE_IMAGES_DIR, "phone-2.jpeg")));
    const err = await analyzeImage({ caseType: "complaint", jpeg, models: bad }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect((err as LlmError).code).toBe("LLM_UNAVAILABLE");
    expect((err as LlmError).retryable).toBe(true);
  });
});

describe("runDecisionAgent (live)", () => {
  it("returns reject for a day-15 return (fixed decision)", { timeout: 180_000 }, async () => {
    const ctx = returnContext();
    const t0 = Date.now();
    const r = await runDecisionAgent(ctx, { models });
    console.info(
      `decision return day-15: ${Date.now() - t0} ms, $${r.costUsd.toFixed(5)}, fallback=${r.fallbackUsed}, violations=${JSON.stringify(r.violations)}`,
    );
    expect(r.proposal.decision).toBe("reject");
    expect(r.model).toBe(models.ids.decision);
    if (!r.fallbackUsed) expect(validateProposal(r.proposal, ctx)).toEqual([]);
  });

  it("returns a valid proposal for a covered known-issue complaint", { timeout: 180_000 }, async () => {
    const ctx = complaintContext({
      form: { category: "laptop", model: "Nexon X15", purchaseDate: "2026-02-10", reason: "Bateria trzyma 3 godziny, laptop wyłącza się przy 25%." },
      card: x15,
    });
    const t0 = Date.now();
    const r = await runDecisionAgent(ctx, { models });
    console.info(
      `decision complaint X15: ${Date.now() - t0} ms, $${r.costUsd.toFixed(5)}, fallback=${r.fallbackUsed}, violations=${JSON.stringify(r.violations)}`,
    );
    expect(ctx.constraints.allowedDecisions).toContain(r.proposal.decision);
    if (!r.fallbackUsed) expect(validateProposal(r.proposal, ctx)).toEqual([]);
  });

  it("propagates LLM_UNAVAILABLE for an invalid decision model id", { timeout: 120_000 }, async () => {
    const bad = createModels(config, { decision: "openai/does-not-exist" });
    const err = await runDecisionAgent(returnContext(), { models: bad }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect((err as LlmError).code).toBe("LLM_UNAVAILABLE");
  });
});

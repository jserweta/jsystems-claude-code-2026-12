// Real pipeline wiring for integration tests: real SQLite files, real OpenRouter models and Jev (D-07).
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeCaseFormSchema } from "@/domain/case-form";
import { createModels } from "@/server/ai/models";
import { CaseRepo } from "@/server/db/repos/case-repo";
import { HistoryRepo, OrderRepo } from "@/server/db/repos/order-repo";
import { createJevClient } from "@/server/jev/client";
import { getKb } from "@/server/kb";
import type { PipelineDeps } from "@/server/pipeline/steps";
import { intakeCase } from "@/server/pipeline/intake";
import { loadThresholds } from "@/server/thresholds";
import { APP_ROOT, EXAMPLE_IMAGES_DIR, KB_DIR, freshAppDb, openTestLab } from "./db";
import { liveConfig } from "./live";

export function livePipelineDeps(opts: { visionModel?: string; jevTimeoutMs?: number } = {}) {
  const config = liveConfig();
  const lab = openTestLab();
  const app = freshAppDb("pipeline-");
  const deps: PipelineDeps = {
    cases: new CaseRepo(app.appWrite),
    orders: new OrderRepo(lab, app.appRead),
    history: new HistoryRepo(lab, app.appRead),
    models: createModels(config, opts.visionModel ? { vision: opts.visionModel } : {}),
    jev: createJevClient(config, opts.jevTimeoutMs ? { timeoutMs: opts.jevTimeoutMs, maxRetries: 0 } : {}),
    kb: getKb({ kbDir: KB_DIR, contentDir: path.join(APP_ROOT, "content") }),
    thresholds: loadThresholds(config, path.join(APP_ROOT, "config", "decision-thresholds.json")),
  };
  return {
    config,
    deps,
    app,
    uploadsDir: path.join(app.dir, "uploads"),
    close() {
      lab.close();
      app.appRead.close();
      app.appWrite.close();
    },
  };
}

export async function createTestCase(
  ctx: ReturnType<typeof livePipelineDeps>,
  form: Record<string, unknown>,
  image: string,
  businessDate = "2026-07-01",
): Promise<string> {
  const values = makeCaseFormSchema(businessDate).parse(form);
  return intakeCase({
    cases: ctx.deps.cases,
    uploadsDir: ctx.uploadsDir,
    businessDate,
    values,
    imageBytes: readFileSync(path.join(EXAMPLE_IMAGES_DIR, image)),
    maxBytes: 10 * 1024 * 1024,
  });
}

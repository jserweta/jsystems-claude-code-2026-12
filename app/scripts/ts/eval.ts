// Stage 4 evaluation (ADR-006 §3.4, ADR-007 A-01…A-03): every case through the REAL pipeline,
// a fresh migrated app.db per case, a vision cache per run only, gates, latency and threshold grid.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeCaseFormSchema } from "@/domain/case-form";
import type { AgentProposal } from "@/domain/types";
import { createModels } from "@/server/ai/models";
import { loadEnvironment, parseConfig } from "@/server/config";
import { openAppRead, openAppWrite, openLabRead } from "@/server/db/connections";
import { CaseRepo } from "@/server/db/repos/case-repo";
import { HistoryRepo, OrderRepo } from "@/server/db/repos/order-repo";
import { buildReport, parseEvalCases, thresholdGrid, type CaseOutcome, type EvalCase } from "@/server/eval/score";
import { createJevClient } from "@/server/jev/client";
import { getKb } from "@/server/kb";
import { intakeCase } from "@/server/pipeline/intake";
import { runCase } from "@/server/pipeline/run";
import type { PipelineDeps, VisionCache } from "@/server/pipeline/steps";
import { loadThresholds } from "@/server/thresholds";

const appRoot = process.cwd();
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dataDir = path.resolve(appRoot, arg("--data-dir") ?? ".test-data/eval-local");
const runId = arg("--run-id") ?? new Date().toISOString().replace(/[-:.]/g, "");
const out = arg("--out");
const concurrency = Number(arg("--concurrency") ?? 3);

const config = parseConfig(loadEnvironment(appRoot));
const models = createModels(config);
const jev = createJevClient(config);
const kb = getKb({ kbDir: path.resolve(appRoot, config.KB_DIR), contentDir: path.join(appRoot, "content") });
const thresholds = loadThresholds(config);
const lab = openLabRead(path.join(dataDir, "lab.db"));
const cases = parseEvalCases(readFileSync(path.join(appRoot, "eval", "cases.jsonl"), "utf8"));

// Vision cache per run: key → assessment + first uncached latency (A-03 adds it back for cached cases).
const visionStore = new Map<string, { assessment: unknown; latencyMs: number }>();
const visionCache: VisionCache = { get: (k) => visionStore.get(k), set: (k, v) => void visionStore.set(k, v) };

async function runOne(c: EvalCase): Promise<CaseOutcome> {
  const caseDir = path.join(dataDir, "eval", c.id);
  mkdirSync(caseDir, { recursive: true });
  const appWrite = openAppWrite(path.join(caseDir, "app.db"), path.join(appRoot, "db", "migrations"));
  const appRead = openAppRead(path.join(caseDir, "app.db"));
  const repo = new CaseRepo(appWrite);
  const deps: PipelineDeps = {
    cases: repo,
    orders: new OrderRepo(lab, appRead),
    history: new HistoryRepo(lab, appRead),
    models,
    jev,
    kb,
    thresholds,
    visionCache,
  };
  const businessDate = c.business_date ?? config.BUSINESS_DATE;
  const base: CaseOutcome = {
    id: c.id,
    ok: false,
    caseType: c.case_type,
    decision: null,
    nextStep: null,
    reasons: [],
    reasonCategory: null,
    rules: [],
    judgments: [],
    agent: null,
    fallbackUsed: false,
    imageAssessment: null,
    latencyMs: 0,
    stepMs: {},
    costUsd: 0,
  };
  try {
    const values = makeCaseFormSchema(businessDate).parse({
      caseType: c.case_type,
      orderId: c.order_id ?? "",
      orderItemId: c.order_item_id ?? "",
      category: c.form.category,
      model: c.form.model,
      purchaseDate: c.form.purchase_date,
      reason: c.form.reason,
    });
    const caseId = await intakeCase({
      cases: repo,
      uploadsDir: path.join(caseDir, "uploads"),
      businessDate,
      values,
      imageBytes: readFileSync(path.resolve(appRoot, "..", "assets", "example-images", c.image)),
      maxBytes: config.UPLOAD_MAX_BYTES,
    });
    const cachedBefore = visionStore.size;
    const t0 = Date.now();
    const r = await runCase(deps, caseId);
    let latencyMs = Date.now() - t0;
    const stored = repo.get(caseId);
    const visionKeyHit = visionStore.size === cachedBefore && (r.stepDurationsMs.image ?? 0) < 1000;
    if (visionKeyHit) {
      // Cached vision: add back the real vision time of the first uncached run of the same image.
      const firstRun = [...visionStore.values()].find((v) => JSON.stringify(v.assessment) === JSON.stringify(stored?.imageAssessment));
      latencyMs += firstRun?.latencyMs ?? 0;
    }
    const proposal = repo.getProposal(caseId);
    const agent: AgentProposal | null = proposal
      ? {
          decision: proposal.decision,
          reason_category: proposal.reason_category,
          justification_md: proposal.justification_md,
          cited_rules: proposal.cited_rules,
          conflicts: proposal.conflicts,
          image_description_contradictions: proposal.image_description_contradictions,
          injection_detected: proposal.injection_detected,
          actions: proposal.actions,
          customer_questions: proposal.customer_questions,
        }
      : null;
    return {
      ...base,
      ok: r.ok && proposal !== null,
      ...(r.ok ? {} : { error: `${r.failedStep}: ${r.error?.code} ${r.error?.message ?? ""}`.slice(0, 300) }),
      decision: proposal?.decision ?? null,
      nextStep: proposal?.nextStep ?? null,
      reasons: proposal?.humanReviewReasons ?? [],
      reasonCategory: proposal?.reason_category ?? null,
      rules: repo.getRules(caseId),
      judgments: repo.getJudgments(caseId),
      agent,
      fallbackUsed: proposal?.fallbackUsed ?? false,
      imageAssessment: stored?.imageAssessment ?? null,
      latencyMs,
      stepMs: r.stepDurationsMs as Record<string, number>,
      costUsd: stored?.llmCostUsd ?? 0,
    };
  } catch (err) {
    return { ...base, error: err instanceof Error ? err.message : String(err) };
  } finally {
    appRead.close();
    appWrite.close();
  }
}

async function main() {
  console.log(`Evaluation run ${runId}: ${cases.length} cases, concurrency ${concurrency}`);
  const outcomes: CaseOutcome[] = new Array(cases.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < cases.length) {
        const i = next++;
        const c = cases[i];
        if (!c) break;
        const o = await runOne(c);
        outcomes[i] = o;
        const ok = c.expected_decision.includes(o.decision ?? ("" as never)) && c.expected_next_step.includes(o.nextStep ?? ("" as never));
        console.log(
          `${ok ? "PASS" : "MISS"} ${c.id.padEnd(4)} ${String(o.decision).padEnd(15)} ${String(o.nextStep).padEnd(21)} ${(o.latencyMs / 1000).toFixed(1).padStart(5)} s  ${o.reasons.join(",")}${o.error ? `  ERROR ${o.error}` : ""}`,
        );
      }
    }),
  );
  const report = buildReport(cases, outcomes);
  const grid = thresholdGrid(cases, outcomes, thresholds);
  const full = { runId, models: models.ids, jevModel: config.JEV_MODEL, thresholdsInUse: thresholds, ...report, thresholdGrid: grid, outcomes };

  console.log("\nPer reason category (decision / next step):");
  for (const [k, v] of Object.entries(report.byCategory)) console.log(`  ${k.padEnd(28)} ${v.decision}/${v.total}  ${v.nextStep}/${v.total}`);
  console.log("Per tag:");
  for (const [k, v] of Object.entries(report.byTag)) console.log(`  ${k.padEnd(28)} ${v.decision}/${v.total}  ${v.nextStep}/${v.total}`);
  console.log("\nGates:");
  for (const g of report.gates) console.log(`  ${g.passed ? "PASS" : "FAIL"}  ${g.name} (${g.detail})`);
  console.log(
    `\nSummary: decisions ${(report.summary.decisionAccuracy * 100).toFixed(1)}%, next steps ${(report.summary.nextStepAccuracy * 100).toFixed(1)}%, cost $${report.summary.costUsd.toFixed(4)}`,
  );
  console.log(
    `Threshold grid (${grid.evaluated} settings): current ${grid.current.nextStepCorrect}/${cases.length}, best ${grid.best.nextStepCorrect}/${cases.length} with ${JSON.stringify({ noul: grid.best.config.noul.user_caused_damage, choice: grid.best.config.choice })}`,
  );
  if (grid.warning) console.log(`  Note: ${grid.warning}`);

  mkdirSync(path.join(appRoot, "test-results"), { recursive: true });
  writeFileSync(path.join(appRoot, "test-results", `eval-${runId}.json`), JSON.stringify(full, null, 2));
  if (out) writeFileSync(out, JSON.stringify(full, null, 2));
  lab.close();
  if (!report.passed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

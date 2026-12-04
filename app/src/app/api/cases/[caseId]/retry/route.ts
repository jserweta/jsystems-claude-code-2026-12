import { pl } from "@/lib/i18n/pl";
import { isUuid } from "@/server/images/compress";
import { jsonError } from "@/server/http";
import { getPipelineDeps } from "@/server/pipeline/deps";
import { runCase } from "@/server/pipeline/run";
import { ndjsonResponse } from "@/server/pipeline/stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// POST /api/cases/{id}/retry (ADR-002 §5, AC-64): resume a failed case from its failed step.
export async function POST(_req: Request, ctx: RouteContext<"/api/cases/[caseId]/retry">) {
  const { caseId } = await ctx.params;
  if (!isUuid(caseId)) return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
  const deps = getPipelineDeps();
  const c = deps.cases.get(caseId);
  if (!c) return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
  // Claim atomically so two near-simultaneous retries cannot both run paid steps.
  if (c.status !== "failed" || !deps.cases.claimForRetry(caseId)) return jsonError(409, "NOT_FAILED", pl.errors.notFailed);
  const failedStep = c.failedStep ?? "image";
  return ndjsonResponse((emit) => runCase(deps, caseId, emit, failedStep), { type: "case-created", caseId });
}

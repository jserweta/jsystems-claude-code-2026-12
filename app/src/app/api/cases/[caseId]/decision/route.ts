import { z } from "zod";
import { DECISIONS } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { getRepos } from "@/server/db/repos";
import { DecisionError } from "@/server/db/repos/decision-repo";
import { jsonError } from "@/server/http";
import { isUuid } from "@/server/images/compress";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({
    action: z.literal("override"),
    decision: z.enum(DECISIONS),
    justification: z.string().trim().min(10).max(2000),
  }),
]);

// POST /api/cases/{id}/decision (ADR-000 §6, PRD AC-45…AC-47).
export async function POST(req: Request, ctx: RouteContext<"/api/cases/[caseId]/decision">) {
  const { caseId } = await ctx.params;
  if (!isUuid(caseId)) return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "VALIDATION", pl.errors.validation);
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    const short = (body as { action?: string })?.action === "override";
    return jsonError(400, "VALIDATION", short ? pl.decisionBar.justificationTooShort : pl.errors.validation);
  }
  try {
    const final = getRepos().decisions.decide(caseId, parsed.data);
    return Response.json({ finalDecision: final }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof DecisionError) {
      if (err.code === "NOT_FOUND") return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
      if (err.code === "ALREADY_DECIDED") return jsonError(409, "ALREADY_DECIDED", pl.errors.alreadyDecided);
      if (err.code === "NOT_PROPOSED") return jsonError(409, "NOT_PROPOSED", pl.errors.notProposed);
      return jsonError(400, "VALIDATION", pl.decisionBar.justificationTooShort);
    }
    throw err;
  }
}

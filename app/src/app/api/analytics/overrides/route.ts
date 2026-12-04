import { pl } from "@/lib/i18n/pl";
import { overrideStats } from "@/server/analytics/overrides";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/analytics/overrides (ADR-004 §3.5, AC-62). Disabled unless ENABLE_ANALYTICS=true.
export async function GET() {
  if (!getConfig().ENABLE_ANALYTICS) return jsonError(404, "NOT_FOUND", pl.errors.validation);
  const { appRead, labRead } = getDb();
  return Response.json(overrideStats(appRead, labRead, pl.analytics.noOrder, pl.analytics.unknownCategory), {
    headers: { "Cache-Control": "no-store" },
  });
}

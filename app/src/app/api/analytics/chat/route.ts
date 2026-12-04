import { pl } from "@/lib/i18n/pl";
import { handleAnalyticsChat } from "@/server/analytics/agent";
import { getAnalyticsDeps } from "@/server/analytics/deps";
import { getConfig } from "@/server/config";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// POST /api/analytics/chat (ADR-004 §5). Disabled unless ENABLE_ANALYTICS=true.
export async function POST(req: Request) {
  if (!getConfig().ENABLE_ANALYTICS) return jsonError(404, "NOT_FOUND", pl.errors.validation);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "VALIDATION", pl.errors.validation);
  }
  return handleAnalyticsChat(getAnalyticsDeps(), body);
}

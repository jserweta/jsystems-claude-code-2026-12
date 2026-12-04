import { pl } from "@/lib/i18n/pl";
import { getModels } from "@/server/ai/models";
import { handleCaseChat } from "@/server/ai/case-chat";
import { getConfig, resolvePaths } from "@/server/config";
import { getRepos } from "@/server/db/repos";
import { jsonError } from "@/server/http";
import { isUuid } from "@/server/images/compress";
import { getKb } from "@/server/kb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// POST /api/cases/{id}/chat (ADR-002 §3.3, §5): send-last-message pattern, UI message stream.
export async function POST(req: Request, ctx: RouteContext<"/api/cases/[caseId]/chat">) {
  const { caseId } = await ctx.params;
  if (!isUuid(caseId)) return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "VALIDATION", pl.errors.validation);
  }
  const repos = getRepos();
  return handleCaseChat(
    {
      cases: repos.cases,
      chat: repos.chat,
      orders: repos.orders,
      history: repos.history,
      kb: getKb({ kbDir: resolvePaths(getConfig()).kbDir }),
      models: getModels(),
    },
    caseId,
    body,
  );
}

import { readFile } from "node:fs/promises";
import { pl } from "@/lib/i18n/pl";
import { getConfig, resolvePaths } from "@/server/config";
import { caseImagePath } from "@/server/images/compress";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/cases/{id}/image (ADR-003 §3.8): the id is validated as a UUID before any path is built.
export async function GET(_req: Request, ctx: RouteContext<"/api/cases/[caseId]/image">) {
  const { caseId } = await ctx.params;
  const file = caseImagePath(resolvePaths(getConfig()).uploadsDir, caseId);
  if (!file) return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
  try {
    const bytes = await readFile(file);
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" },
    });
  } catch {
    return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
  }
}

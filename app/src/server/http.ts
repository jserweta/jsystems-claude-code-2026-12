import "server-only";

// Error envelope for every route: { error: { code, message } } with a safe Polish message (ADR-000 §6).
export function jsonError(status: number, code: string, message: string, extra: Record<string, unknown> = {}): Response {
  return Response.json({ error: { code, message, ...extra } }, { status, headers: { "Cache-Control": "no-store" } });
}

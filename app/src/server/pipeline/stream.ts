import "server-only";
import type { PipelineEvent } from "./run";

/**
 * NDJSON response (ADR-002 §3.2). The work runs to completion even if the client disconnects,
 * so no paid step is wasted and the result is stored.
 */
export function ndjsonResponse(work: (emit: (e: PipelineEvent) => void) => Promise<unknown>, first?: PipelineEvent): Response {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let open = true;
  const emit = (e: PipelineEvent) => {
    if (!open || !controller) return;
    try {
      controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
    } catch {
      open = false;
    }
  };
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      if (first) emit(first);
      void work(emit)
        .catch((err) => console.error("[pipeline] unexpected", err))
        .finally(() => {
          if (open) {
            open = false;
            try {
              c.close();
            } catch {
              // already closed
            }
          }
        });
    },
    cancel() {
      open = false; // client went away; the pipeline keeps running
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

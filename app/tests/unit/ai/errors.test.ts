import { APICallError, NoObjectGeneratedError, RetryError } from "ai";
import { describe, expect, it } from "vitest";
import { LlmError, toLlmError } from "@/server/ai/errors";

function api(statusCode?: number, message = "boom"): APICallError {
  return new APICallError({ message, url: "https://openrouter.ai/api/v1/chat/completions", requestBodyValues: {}, statusCode });
}

describe("toLlmError", () => {
  it.each([408, 429, 500, 502, 503, 401, 402, 403, 404])("maps HTTP %i to a retryable LLM_UNAVAILABLE", (status) => {
    const e = toLlmError(api(status));
    expect(e).toBeInstanceOf(LlmError);
    expect(e.code).toBe("LLM_UNAVAILABLE");
    expect(e.retryable).toBe(true);
  });

  it("maps an APICallError without a status (network failure) to LLM_UNAVAILABLE", () => {
    expect(toLlmError(api(undefined)).code).toBe("LLM_UNAVAILABLE");
  });

  it("maps 400 'not a valid model ID' to LLM_UNAVAILABLE but other 400s to INTERNAL", () => {
    expect(toLlmError(api(400, "openai/x is not a valid model ID")).code).toBe("LLM_UNAVAILABLE");
    const other = toLlmError(api(400, "bad request body"));
    expect(other.code).toBe("INTERNAL");
    expect(other.retryable).toBe(false);
  });

  it("maps timeouts and aborts to LLM_UNAVAILABLE", () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const timeout = new DOMException("timed out", "TimeoutError");
    expect(toLlmError(abort).code).toBe("LLM_UNAVAILABLE");
    expect(toLlmError(timeout).code).toBe("LLM_UNAVAILABLE");
  });

  it("maps network errors, including wrapped causes", () => {
    expect(toLlmError(Object.assign(new Error("x"), { code: "ECONNRESET" })).code).toBe("LLM_UNAVAILABLE");
    expect(toLlmError(new TypeError("fetch failed")).code).toBe("LLM_UNAVAILABLE");
    expect(toLlmError(new Error("outer", { cause: new TypeError("fetch failed") })).code).toBe("LLM_UNAVAILABLE");
  });

  it("unwraps RetryError to the last error", () => {
    const retry = new RetryError({ message: "failed after 3 attempts", reason: "maxRetriesExceeded", errors: [api(503), api(503)] });
    expect(toLlmError(retry).code).toBe("LLM_UNAVAILABLE");
  });

  it("maps NoObjectGeneratedError to a retryable LLM_INVALID_OUTPUT", () => {
    const e = toLlmError(
      new NoObjectGeneratedError({
        message: "bad",
        text: "{}",
        response: { id: "x", timestamp: new Date(), modelId: "m" },
        usage: {} as ConstructorParameters<typeof NoObjectGeneratedError>[0]["usage"],
        finishReason: "stop",
      }),
    );
    expect(e.code).toBe("LLM_INVALID_OUTPUT");
    expect(e.retryable).toBe(true);
  });

  it("maps anything else to a non-retryable INTERNAL and passes LlmError through", () => {
    const e = toLlmError(new Error("kaboom"));
    expect(e.code).toBe("INTERNAL");
    expect(e.retryable).toBe(false);
    const same = new LlmError("LLM_UNAVAILABLE", "x", true);
    expect(toLlmError(same)).toBe(same);
    expect(toLlmError("string").code).toBe("INTERNAL");
  });
});

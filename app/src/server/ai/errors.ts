import "server-only";
import {
  APICallError,
  JSONParseError,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  RetryError,
  TypeValidationError,
} from "ai";

// Error mapping for LLM calls (ADR-002 §3.2, PRD AC-64): the pipeline only sees LlmError.

export type LlmErrorCode = "LLM_UNAVAILABLE" | "LLM_INVALID_OUTPUT" | "INTERNAL";

export class LlmError extends Error {
  code: LlmErrorCode;
  retryable: boolean;
  constructor(code: LlmErrorCode, message: string, retryable: boolean, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "LlmError";
    this.code = code;
    this.retryable = retryable;
  }
}

const NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/** 401/402/403/404 mean a misconfigured key or model; AC-64 expects a retry banner for those too. */
function isUnavailableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500 || [401, 402, 403, 404].includes(status);
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function classify(err: unknown, depth = 0): LlmErrorCode | null {
  if (depth > 5 || err === null || typeof err !== "object") return null;
  if (NoObjectGeneratedError.isInstance(err) || NoOutputGeneratedError.isInstance(err)) return "LLM_INVALID_OUTPUT";
  if (TypeValidationError.isInstance(err) || JSONParseError.isInstance(err)) return "LLM_INVALID_OUTPUT";
  if (RetryError.isInstance(err)) return classify(err.lastError, depth + 1);
  if (APICallError.isInstance(err)) {
    if (err.statusCode === undefined) return "LLM_UNAVAILABLE"; // no HTTP response: network failure
    if (isUnavailableStatus(err.statusCode)) return "LLM_UNAVAILABLE";
    // OpenRouter answers an unknown model id with 400 "... is not a valid model ID".
    if (err.statusCode === 400 && /model/i.test(err.message)) return "LLM_UNAVAILABLE";
    return null;
  }
  const e = err as { name?: string; code?: string; cause?: unknown };
  if (e.name === "AbortError" || e.name === "TimeoutError") return "LLM_UNAVAILABLE";
  if (typeof e.code === "string" && NETWORK_CODES.has(e.code)) return "LLM_UNAVAILABLE";
  if (err instanceof TypeError && /fetch failed|network|terminated/i.test(err.message)) return "LLM_UNAVAILABLE";
  return e.cause ? classify(e.cause, depth + 1) : null;
}

export function toLlmError(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  const code = classify(err);
  if (code === "LLM_UNAVAILABLE") return new LlmError(code, `LLM unavailable: ${message(err)}`, true, err);
  if (code === "LLM_INVALID_OUTPUT") return new LlmError(code, `LLM returned invalid output: ${message(err)}`, true, err);
  return new LlmError("INTERNAL", `Internal LLM error: ${message(err)}`, false, err);
}

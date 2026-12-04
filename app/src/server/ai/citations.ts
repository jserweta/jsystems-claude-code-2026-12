import "server-only";
import type { CitedRule } from "@/domain/types";
import { verifyQuote } from "@/server/kb/search";

export interface CitationSources {
  policies: { "polityka-zwrotow": string; "polityka-reklamacji": string };
  card: string | null;
}

/** Every quote must be a substring (after folding) of the document it names (ADR-001 §3.8). */
export function verifyCitations(cited: CitedRule[], sources: CitationSources): { ok: boolean; invalid: CitedRule[] } {
  const invalid = cited.filter((c) => {
    const text = c.source === "karta-produktu" ? sources.card : sources.policies[c.source];
    return text === null || !verifyQuote(c.quote, text);
  });
  return { ok: invalid.length === 0, invalid };
}

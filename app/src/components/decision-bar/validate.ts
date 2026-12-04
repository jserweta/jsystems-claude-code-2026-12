import { DECISIONS } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";

export const MIN_JUSTIFICATION = 10;

/** Client-side override validation (AC-46). Returns a Polish message or null when valid. */
export function validateOverride(decision: string | null, justification: string): string | null {
  if (!decision || !(DECISIONS as readonly string[]).includes(decision)) return pl.decisionBar.chooseRequired;
  if (justification.trim().length < MIN_JUSTIFICATION) return pl.decisionBar.justificationTooShort;
  return null;
}

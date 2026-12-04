// Polish labels for domain codes (pure). Strings live in src/lib/i18n/pl.ts.
import { pl } from "@/lib/i18n/pl";
import type { CitedRule } from "./types";
import type { CaseType, Category, Decision, NextStep, ReasonCategory } from "./vocabulary";

const THRESHOLD_PREFIX = "threshold_not_met:";

export function humanReasonLabel(reason: string): string {
  if (reason.startsWith(THRESHOLD_PREFIX)) {
    const key = reason.slice(THRESHOLD_PREFIX.length);
    const question = (pl.jevQuestion as Record<string, string>)[key];
    return question ? pl.humanReason.threshold(question) : reason;
  }
  if (reason === "threshold") return reason;
  const label = (pl.humanReason as Record<string, unknown>)[reason];
  return typeof label === "string" ? label : reason;
}

export const decisionLabel = (d: Decision): string => pl.decision[d];
export const nextStepLabel = (n: NextStep): string => pl.nextStep[n];
export const categoryLabel = (c: Category): string => pl.category[c];
export const reasonCategoryLabel = (c: ReasonCategory): string => pl.reasonCategory[c];
export const caseTypeLabel = (t: CaseType): string => pl.caseType[t];

export function citationSourceLabel(c: CitedRule, productName: string | null): string {
  const base = pl.firstMessage.sources[c.source];
  if (c.source === "karta-produktu") return productName ? `${base}: ${productName}` : base;
  return c.ruleId ? `${base} ${c.ruleId}` : base;
}

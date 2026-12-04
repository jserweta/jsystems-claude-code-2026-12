// Polish first-message renderer (ADR-001 §3.9, AC-31, AC-36). Pure: structure is guaranteed by code.
import { pl } from "@/lib/i18n/pl";
import { caseTypeLabel, citationSourceLabel, decisionLabel, humanReasonLabel, nextStepLabel } from "./labels";
import type { Proposal } from "./types";
import type { CaseType, Decision } from "./vocabulary";

const NOTICE = pl.firstMessage.notice;
const CONFLICT_HEADING = pl.firstMessage.conflictHeading;

export const FIRST_MESSAGE_SECTIONS = ["### Decyzja:", "### Uzasadnienie", "### Następne kroki"] as const;

type RenderInput = {
  proposal: Omit<Proposal, "firstMessageMd">;
  caseType: CaseType;
  productName: string;
  orderId: number | null;
  unverified: boolean;
  hardRuleLabel?: string | null;
};

/** Removes the notice sentence and leading heading markers from model-written text. */
function sanitize(text: string): string {
  return text
    .split(NOTICE)
    .join("")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*#+\s*/, "").trimEnd())
    .join("\n")
    .trim();
}

function remedyLine(decision: Decision, caseType: CaseType): string {
  const r = pl.firstMessage.remedy;
  if (decision === "reject") return r.reject;
  if (decision === "partial_refund") return r.partialRefund;
  return caseType === "return" ? r.acceptReturn : r.acceptComplaint;
}

function bullets(items: string[]): string[] {
  return items.map((s) => sanitize(s)).filter((s) => s.length > 0).map((s) => `- ${s.replace(/\n+/g, " ")}`);
}

export function renderFirstMessage(input: RenderInput): string {
  const { proposal, caseType, productName, orderId, unverified, hardRuleLabel } = input;
  const fm = pl.firstMessage;
  const out: string[] = [];

  // (1) greeting
  out.push(fm.greeting, "", fm.intro(caseTypeLabel(caseType), productName, orderId === null ? null : String(orderId)));
  if (unverified) out.push("", fm.unverified);

  // (2) decision
  out.push("", fm.decisionHeading(decisionLabel(proposal.decision)), "", remedyLine(proposal.decision, caseType));

  // (3) justification
  out.push("", fm.justificationHeading, "");
  if (proposal.fallbackUsed) out.push(fm.fallbackNotice, "");
  const justification = sanitize(proposal.justification_md);
  if (justification) out.push(justification, "");
  for (const c of proposal.cited_rules) {
    const quote = sanitize(c.quote).replace(/\n+/g, " ");
    if (!quote) continue;
    out.push(`> „${quote}”`, `> — ${citationSourceLabel(c, productName)}`, "");
  }
  while (out[out.length - 1] === "") out.pop();

  // (4) conflict
  if (proposal.hardRuleConflict) {
    const { ruleKey, jevDecision } = proposal.hardRuleConflict;
    const rule = hardRuleLabel ?? fm.ruleKeyLabels[ruleKey] ?? ruleKey;
    out.push("", CONFLICT_HEADING, "", fm.conflict(rule, decisionLabel(jevDecision)));
  }

  // (5) next steps
  out.push("", fm.nextStepsHeading, "", fm.nextStepLine(nextStepLabel(proposal.nextStep)));
  if (proposal.humanReviewReasons.length > 0) {
    out.push("", fm.reasonsLabel, ...proposal.humanReviewReasons.map((r) => `- ${humanReasonLabel(r)}`));
  }
  const actions = bullets(proposal.actions);
  if (actions.length > 0) out.push("", fm.actionsLabel, ...actions);
  if (proposal.nextStep === "ask_customer") {
    const questions = bullets(proposal.customer_questions);
    if (questions.length > 0) out.push("", fm.questionsLabel, ...questions);
  }

  // (6) mandatory notice, always last
  out.push("", NOTICE);
  return out.join("\n");
}

/** Returns structural violations of a first message (empty list = valid). */
export function assertFirstMessageStructure(md: string): string[] {
  const violations: string[] = [];
  const lines = md.split("\n");
  const indexOf = (prefix: string) => {
    const hits = lines.flatMap((l, i) => (l.startsWith(prefix) ? [i] : []));
    return hits;
  };

  const positions: number[] = [];
  for (const section of FIRST_MESSAGE_SECTIONS) {
    const hits = indexOf(section);
    if (hits.length === 0) violations.push(`Brak sekcji: ${section}`);
    else if (hits.length > 1) violations.push(`Sekcja występuje wielokrotnie: ${section}`);
    positions.push(hits[0] ?? -1);
  }
  const present = positions.filter((p) => p >= 0);
  if (present.some((p, i) => i > 0 && p <= present[i - 1]!)) {
    violations.push("Sekcje w złej kolejności (oczekiwano: Decyzja, Uzasadnienie, Następne kroki)");
  }

  const conflicts = indexOf(CONFLICT_HEADING);
  if (conflicts.length > 1) violations.push("Sekcja Konflikt występuje wielokrotnie");
  if (conflicts.length > 0) {
    const [, just, next] = positions as [number, number, number];
    const c = conflicts[0]!;
    if (just < 0 || next < 0 || c <= just || c >= next) {
      violations.push("Sekcja Konflikt musi być między Uzasadnieniem a Następnymi krokami");
    }
  }

  if (md.split(NOTICE).length - 1 !== 1) violations.push("Zawiadomienie musi wystąpić dokładnie raz");
  const trimmed = md.replace(/\s+$/, "");
  if (trimmed.split("\n").pop() !== NOTICE) violations.push("Zawiadomienie musi być ostatnią linią");

  return violations;
}

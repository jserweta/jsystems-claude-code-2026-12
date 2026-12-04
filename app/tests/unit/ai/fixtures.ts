import path from "node:path";
import type { DecisionContext } from "@/server/ai/decision-agent";
import { findCard, loadCards } from "@/server/kb/cards";
import { loadPolicies } from "@/server/kb/policies";
import type { AgentProposal } from "@/domain/types";
import { KB_DIR } from "../../support/db";

export const CONTENT_DIR = path.resolve(__dirname, "..", "..", "..", "content");
export const policies = loadPolicies(CONTENT_DIR);
const x15Card = findCard(1, loadCards(KB_DIR));
if (!x15Card) throw new Error("Nexon X15 card (id 1) missing from KB_DIR");
export const x15 = { file: x15Card.file, text: x15Card.text };

/** First sentence of a policy rule line, used as a verbatim quote. */
export const R2_QUOTE = "Uszkodzenia mechaniczne z winy użytkownika nie podlegają gwarancji";
export const Z1_QUOTE = "14 dni";

export function returnContext(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return {
    caseType: "return",
    constraints: { fixedDecision: "reject", allowedDecisions: ["reject"], forcedHumanReasons: [] },
    rules: [
      { key: "days_since_purchase", value: 15, passed: null, hard: false, approximation: false, labelPl: "Dni od zakupu: 15" },
      { key: "return_window_14d", value: false, passed: false, hard: true, approximation: false, labelPl: "Okno zwrotu 14 dni: przekroczone" },
    ],
    judgments: [],
    imageAssessment: null,
    form: { category: "laptop", model: "Nexon X15", purchaseDate: "2026-06-16", reason: "Zmieniłem zdanie." },
    orderFound: false,
    customerHistory: { count: 0, recent: [] },
    knownIssueStatus: "no_card",
    productName: "Nexon X15",
    card: null,
    policies,
    ...overrides,
  };
}

export function complaintContext(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return returnContext({
    caseType: "complaint",
    constraints: { fixedDecision: null, allowedDecisions: ["accept", "reject"], forcedHumanReasons: [] },
    knownIssueStatus: "covered",
    card: x15,
    ...overrides,
  });
}

export function proposal(overrides: Partial<AgentProposal> = {}): AgentProposal {
  return {
    decision: "reject",
    reason_category: "changed mind",
    justification_md: "Okno zwrotu zostało przekroczone.",
    cited_rules: [{ source: "polityka-zwrotow", ruleId: "Z1", quote: policies.zwroty.rules[0]?.text.slice(0, 40) ?? "" }],
    conflicts: [],
    image_description_contradictions: [],
    injection_detected: false,
    actions: [],
    customer_questions: [],
    ...overrides,
  };
}

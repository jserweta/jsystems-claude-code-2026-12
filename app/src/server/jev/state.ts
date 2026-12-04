import "server-only";
import type { HistoryLine, ImageAssessment, KnownIssueEntry } from "@/domain/types";
import type { CaseType } from "@/domain/vocabulary";

// Compact Jev state (ADR-001 §4.2, PRD AC-25, J-02): no dates, day counts, prices, rule outcomes,
// past decisions or raw image.

export interface JevState {
  case_type: CaseType;
  product: { name: string; category: string };
  report: string;
  image_assessment: Record<string, unknown> | null;
  known_issue: { status: string; text: string } | null;
  customer_history: { cases_last_12_months: number; recent: string[] };
}

const DATE_LIKE = /\d{4}-\d{2}-\d{2}/g;

/** Removes ISO dates from free text so Jev never sees a date (TAC-001-04). */
function stripDates(s: string): string {
  return s.replace(DATE_LIKE, "[data]");
}

export function buildJevState(input: {
  caseType: CaseType;
  productName: string;
  category: string;
  reason: string | null;
  imageAssessment: ImageAssessment | null;
  knownIssue: KnownIssueEntry | null;
  casesLast12Months: number;
  recentHistory: HistoryLine[];
}): JevState {
  let assessment: Record<string, unknown> | null = null;
  if (input.imageAssessment) {
    const { text_in_image: _omit, kind: _kind, ...rest } = input.imageAssessment;
    void _omit;
    void _kind;
    assessment = Object.fromEntries(
      Object.entries(rest).map(([k, v]) => [k, typeof v === "string" ? stripDates(v) : v]),
    );
  }
  const report = (input.reason ?? "").trim();
  return {
    case_type: input.caseType,
    product: { name: input.productName, category: input.category },
    report: report.length === 0 ? "(brak opisu)" : stripDates(report.slice(0, 1500)),
    image_assessment: assessment,
    known_issue:
      input.knownIssue && (input.knownIssue.status === "covered" || input.knownIssue.status === "not_covered")
        ? { status: input.knownIssue.status, text: stripDates(input.knownIssue.cardQuote) }
        : null,
    customer_history: {
      cases_last_12_months: input.casesLast12Months,
      recent: input.recentHistory.slice(0, 5).map((h) => `${h.type}, ${h.reasonCategory ?? "brak kategorii"}`),
    },
  };
}

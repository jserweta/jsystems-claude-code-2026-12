// Deterministic rules engine (ADR-001 §3.4). Pure: no I/O, no model output, all date math on UTC day numbers.
import { pl } from "@/lib/i18n/pl";
import { addCalendarMonths, compareDates, daysBetween } from "./dates";
import type { FormMismatch, KnownIssueEntry, OrderSnapshot, RuleResult } from "./types";
import { RULE_KEYS, type RuleKey } from "./types";
import type { CaseType, HumanReviewReason } from "./vocabulary";

export interface RulesInput {
  caseType: CaseType;
  /** ISO plain date stored on the case at creation. */
  businessDate: string;
  formPurchaseDate: string;
  /** null = no order number given (or not found). */
  order: OrderSnapshot | null;
  /** null = the product has no knowledge-base card. */
  knownIssue: KnownIssueEntry | null;
  customerCases12m: number;
  formMismatches: FormMismatch[];
}

const V = pl.rules.values;
const RETURN_WINDOW_DAYS = 14;
const WARRANTY_MONTHS = 24;
const HISTORY_FLAG_COUNT = 3;

export function purchaseDateUsed(input: RulesInput): { date: string; source: "order" | "form" } {
  return input.order
    ? { date: input.order.order.date, source: "order" }
    : { date: input.formPurchaseDate, source: "form" };
}

type RuleBody = Omit<RuleResult, "key" | "approximation"> & { approximation?: boolean };

function make(key: RuleKey, body: RuleBody): RuleResult {
  return { key, approximation: false, ...body };
}

function yesNo(v: boolean): string {
  return v ? V.yes : V.no;
}

function orderRules(order: OrderSnapshot | null): [RuleResult, RuleResult] {
  if (!order) {
    return [
      make("order_found", {
        value: "not_verified",
        passed: null,
        hard: false,
        labelPl: pl.rules.orderFound(V.notVerified),
      }),
      make("order_completed", {
        value: "not_verified",
        passed: null,
        hard: false,
        labelPl: pl.rules.orderCompleted(V.notVerified),
      }),
    ];
  }
  const completed = order.order.status === "completed";
  return [
    make("order_found", { value: true, passed: true, hard: false, labelPl: pl.rules.orderFound(V.yes) }),
    make("order_completed", {
      value: completed,
      passed: completed,
      hard: true,
      labelPl: pl.rules.orderCompleted(yesNo(completed)),
    }),
  ];
}

function batchRule(input: RulesInput, purchase: string): RuleResult {
  const batch = input.knownIssue?.batch ?? null;
  if (input.caseType !== "complaint" || !batch) {
    return make("known_issue_batch", {
      value: "not_applicable",
      passed: null,
      hard: false,
      labelPl: pl.rules.knownIssueBatch(V.batch.not_applicable),
    });
  }
  const afterStart = batch.from === null || compareDates(purchase, batch.from) >= 0;
  const beforeEnd = batch.to === null || compareDates(purchase, batch.to) <= 0;
  const value = afterStart && beforeEnd ? "inside" : "outside";
  return make("known_issue_batch", {
    value,
    passed: null,
    hard: false,
    approximation: true,
    labelPl: `${pl.rules.knownIssueBatch(V.batch[value])}, ${V.approximation}`,
  });
}

export function evaluateRules(input: RulesInput): RuleResult[] {
  const { date: purchase } = purchaseDateUsed(input);
  const days = daysBetween(purchase, input.businessDate);
  const isReturn = input.caseType === "return";

  const inWindow = days <= RETURN_WINDOW_DAYS;
  const returnWindow: RuleResult = isReturn
    ? make("return_window_14d", {
        value: inWindow,
        passed: inWindow,
        hard: true,
        labelPl: pl.rules.returnWindow(inWindow ? V.met : V.notMet),
      })
    : make("return_window_14d", {
        value: "not_applicable",
        passed: null,
        hard: false,
        labelPl: pl.rules.returnWindow(V.notApplicable),
      });

  const inWarranty = compareDates(input.businessDate, addCalendarMonths(purchase, WARRANTY_MONTHS)) <= 0;
  const warranty: RuleResult = isReturn
    ? make("warranty_24m", {
        value: "not_applicable",
        passed: null,
        hard: false,
        labelPl: pl.rules.warranty(V.notApplicable),
      })
    : make("warranty_24m", {
        value: inWarranty,
        passed: inWarranty,
        hard: true,
        labelPl: pl.rules.warranty(inWarranty ? V.metWarranty : V.notMetWarranty),
      });

  const issueValue = input.knownIssue ? input.knownIssue.status : "no_card";
  const flagged = input.customerCases12m >= HISTORY_FLAG_COUNT;
  const mismatchFields = input.formMismatches.map((m) => pl.rules.fieldNames[m.field]).join(", ");

  const [orderFound, orderCompleted] = orderRules(input.order);
  const results: Record<RuleKey, RuleResult> = {
    order_found: orderFound,
    order_completed: orderCompleted,
    days_since_purchase: make("days_since_purchase", {
      value: days,
      passed: null,
      hard: false,
      labelPl: pl.rules.daysSincePurchase(days),
    }),
    return_window_14d: returnWindow,
    warranty_24m: warranty,
    known_issue: make("known_issue", {
      value: issueValue,
      passed: null,
      hard: false,
      labelPl: pl.rules.knownIssue(V.knownIssue[issueValue]),
    }),
    known_issue_batch: batchRule(input, purchase),
    customer_history_12m: make("customer_history_12m", {
      value: input.customerCases12m,
      passed: !flagged,
      hard: false,
      labelPl: flagged ? pl.rules.historyFlagged(input.customerCases12m) : pl.rules.history(input.customerCases12m),
    }),
    form_mismatch: make("form_mismatch", {
      value: input.formMismatches,
      passed: input.formMismatches.length === 0,
      hard: false,
      labelPl: pl.rules.formMismatch(mismatchFields ? V.mismatch(mismatchFields) : V.consistent),
    }),
  };
  return RULE_KEYS.map((key) => results[key]);
}

/** Keys of hard rules that failed, in RULE_KEYS order. */
export function hardRuleFailures(rules: RuleResult[]): RuleKey[] {
  return rules.filter((r) => r.hard && r.passed === false).map((r) => r.key);
}

/** Pre-agent forced human-review reasons derived from the rules (ADR-001 §3.7). */
export function forcedReasonsFromRules(rules: RuleResult[]): HumanReviewReason[] {
  const has = (key: RuleKey, test: (r: RuleResult) => boolean) => rules.some((r) => r.key === key && test(r));
  const reasons: HumanReviewReason[] = [];
  if (has("order_found", (r) => r.value === "not_verified")) reasons.push("no_order");
  if (has("order_completed", (r) => r.passed === false)) reasons.push("order_not_completed");
  if (has("form_mismatch", (r) => r.passed === false)) reasons.push("form_mismatch");
  if (has("known_issue_batch", (r) => r.value === "inside" || r.value === "outside")) {
    reasons.push("batch_approximation");
  }
  if (has("customer_history_12m", (r) => r.passed === false)) reasons.push("history_flag");
  return reasons;
}

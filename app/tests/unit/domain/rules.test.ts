import { describe, expect, it } from "vitest";
import {
  evaluateRules,
  forcedReasonsFromRules,
  hardRuleFailures,
  purchaseDateUsed,
  type RulesInput,
} from "@/domain/rules";
import { RULE_KEYS, type FormMismatch, type KnownIssueEntry, type OrderSnapshot } from "@/domain/types";
import { pl } from "@/lib/i18n/pl";

function order(date: string, status: "completed" | "cancelled" | "pending" = "completed"): OrderSnapshot {
  return {
    order: { id: 1, date, status, customerId: 7 },
    items: [],
    item: null,
    product: null,
    history: { casesLast12Months: 0, recent: [] },
  };
}

function issue(over: Partial<KnownIssueEntry>): KnownIssueEntry {
  return {
    productId: 1,
    productName: "Nexon X15",
    cardFile: "nexon-x15.md",
    status: "covered",
    batch: null,
    symptomKeywords: [],
    cardQuote: "q",
    remedy: "r",
    ...over,
  };
}

const NEXON = issue({ batch: { from: "2025-10-01", to: "2026-12-31" } });
const ANC = issue({ productId: 9, productName: "ANC 700", batch: { from: null, to: "2024-10-31" } });

function input(over: Partial<RulesInput> = {}): RulesInput {
  return {
    caseType: "return",
    businessDate: "2026-07-01",
    formPurchaseDate: "2026-06-20",
    order: order("2026-06-20"),
    knownIssue: null,
    customerCases12m: 0,
    formMismatches: [],
    ...over,
  };
}

function rule(r: RulesInput, key: (typeof RULE_KEYS)[number]) {
  const found = evaluateRules(r).find((x) => x.key === key);
  if (!found) throw new Error("missing rule");
  return found;
}

describe("evaluateRules", () => {
  it("returns all rules in RULE_KEYS order", () => {
    expect(evaluateRules(input()).map((r) => r.key)).toEqual([...RULE_KEYS]);
  });

  it("uses the order date over the form date and records the source", () => {
    expect(purchaseDateUsed(input({ order: order("2026-06-10"), formPurchaseDate: "2026-06-20" }))).toEqual({
      date: "2026-06-10",
      source: "order",
    });
    expect(purchaseDateUsed(input({ order: null }))).toEqual({ date: "2026-06-20", source: "form" });
  });

  describe("return window 14 days", () => {
    it("day 14 is inside", () => {
      const r = rule(input({ order: order("2026-06-17") }), "return_window_14d");
      expect(r).toMatchObject({ passed: true, hard: true, value: true });
      expect(r.labelPl).toBe(pl.rules.returnWindow("spełnione"));
      expect(rule(input({ order: order("2026-06-17") }), "days_since_purchase").value).toBe(14);
    });
    it("day 15 is outside and hard", () => {
      const r = rule(input({ order: order("2026-06-16") }), "return_window_14d");
      expect(r).toMatchObject({ passed: false, hard: true, value: false });
      expect(r.labelPl).toBe(pl.rules.returnWindow("niespełnione"));
    });
    it("is not applicable for a complaint", () => {
      const r = rule(input({ caseType: "complaint", order: order("2026-01-01") }), "return_window_14d");
      expect(r).toMatchObject({ passed: null, hard: false, value: "not_applicable" });
      expect(r.labelPl).toBe(pl.rules.returnWindow("nie dotyczy"));
    });
  });

  describe("warranty 24 months", () => {
    const c = (purchase: string, businessDate: string) =>
      rule(input({ caseType: "complaint", businessDate, order: order(purchase) }), "warranty_24m");
    it("2024-07-01 is inside at 2026-07-01", () => {
      const r = c("2024-07-01", "2026-07-01");
      expect(r).toMatchObject({ passed: true, hard: true });
      expect(r.labelPl).toBe(pl.rules.warranty("spełniona"));
    });
    it("2024-07-01 is outside at 2026-07-02", () => {
      const r = c("2024-07-01", "2026-07-02");
      expect(r).toMatchObject({ passed: false, hard: true });
      expect(r.labelPl).toBe(pl.rules.warranty("niespełniona"));
    });
    it("clamps 2024-02-29 + 24 months to 2026-02-28", () => {
      expect(c("2024-02-29", "2026-02-28").passed).toBe(true);
      expect(c("2024-02-29", "2026-03-01").passed).toBe(false);
    });
    it("is not applicable for a return", () => {
      const r = rule(input(), "warranty_24m");
      expect(r).toMatchObject({ passed: null, hard: false, value: "not_applicable" });
      expect(r.labelPl).toBe(pl.rules.warranty("nie dotyczy"));
    });
  });

  describe("order rules", () => {
    it("completed order", () => {
      expect(rule(input(), "order_found")).toMatchObject({ value: true, passed: true, hard: false });
      const r = rule(input(), "order_completed");
      expect(r).toMatchObject({ value: true, passed: true });
      expect(r.labelPl).toBe(pl.rules.orderCompleted("tak"));
    });
    it.each(["cancelled", "pending"] as const)("%s order is a hard failure", (status) => {
      const r = rule(input({ order: order("2026-06-20", status) }), "order_completed");
      expect(r).toMatchObject({ value: false, passed: false, hard: true });
      expect(r.labelPl).toBe(pl.rules.orderCompleted("nie"));
    });
    it("no order gives not_verified, never a hard failure", () => {
      const rules = evaluateRules(input({ order: null }));
      expect(rules.find((x) => x.key === "order_found")).toMatchObject({
        value: "not_verified",
        passed: null,
        hard: false,
        labelPl: pl.rules.orderFound("niezweryfikowane"),
      });
      expect(rules.find((x) => x.key === "order_completed")).toMatchObject({
        value: "not_verified",
        passed: null,
        hard: false,
        labelPl: pl.rules.orderCompleted("niezweryfikowane"),
      });
      expect(hardRuleFailures(rules)).toEqual([]);
      expect(forcedReasonsFromRules(rules)).toEqual(["no_order"]);
    });
    it("labels days since purchase from the form date when there is no order", () => {
      const r = rule(input({ order: null, formPurchaseDate: "2026-06-19" }), "days_since_purchase");
      expect(r).toMatchObject({ value: 12, passed: null, hard: false, labelPl: pl.rules.daysSincePurchase(12) });
    });
  });

  describe("known issue", () => {
    it("no card", () => {
      const r = rule(input({ caseType: "complaint" }), "known_issue");
      expect(r).toMatchObject({ value: "no_card", passed: null, hard: false });
      expect(r.labelPl).toBe("Znany problem: brak karty produktu");
    });
    it("covered / not_covered / no_known_defect", () => {
      for (const status of ["covered", "not_covered", "no_known_defect"] as const) {
        expect(rule(input({ knownIssue: issue({ status }) }), "known_issue").value).toBe(status);
      }
      expect(rule(input({ knownIssue: issue({ status: "not_covered" }) }), "known_issue").labelPl).toBe(
        "Znany problem: nieobjęty gwarancją",
      );
    });
  });

  describe("known issue batch", () => {
    const b = (knownIssue: KnownIssueEntry | null, date: string, caseType: "complaint" | "return" = "complaint") =>
      rule(input({ caseType, knownIssue, order: order(date) }), "known_issue_batch");
    it("Nexon X15 order 2025-10-18 is inside with approximation", () => {
      const r = b(NEXON, "2025-10-18");
      expect(r).toMatchObject({ value: "inside", passed: null, hard: false, approximation: true });
      expect(r.labelPl).toContain(pl.rules.values.approximation);
      expect(r.labelPl).toContain(pl.rules.values.batch.inside);
    });
    it("Nexon X15 outside the window", () => {
      expect(b(NEXON, "2025-09-30").value).toBe("outside");
      expect(b(NEXON, "2027-01-01").value).toBe("outside");
    });
    it("bounds are inclusive", () => {
      expect(b(NEXON, "2025-10-01").value).toBe("inside");
      expect(b(NEXON, "2026-12-31").value).toBe("inside");
    });
    it("ANC 700 open lower bound", () => {
      expect(b(ANC, "2024-09-10").value).toBe("inside");
      expect(b(ANC, "2024-11-05")).toMatchObject({ value: "outside", approximation: true });
    });
    it("open upper bound", () => {
      expect(b(issue({ batch: { from: "2025-01-01", to: null } }), "2030-01-01").value).toBe("inside");
      expect(b(issue({ batch: { from: "2025-01-01", to: null } }), "2024-12-31").value).toBe("outside");
    });
    it("is not applicable without a batch window, without a card, or for a return", () => {
      const noBatch = b(issue({ status: "no_known_defect" }), "2025-10-18");
      expect(noBatch).toMatchObject({ value: "not_applicable", approximation: false, passed: null });
      expect(noBatch.labelPl).toBe(pl.rules.knownIssueBatch(pl.rules.values.batch.not_applicable));
      expect(b(null, "2025-10-18").value).toBe("not_applicable");
      expect(b(NEXON, "2025-10-18", "return").value).toBe("not_applicable");
    });
  });

  describe("customer history", () => {
    it("2 cases pass", () => {
      const r = rule(input({ customerCases12m: 2 }), "customer_history_12m");
      expect(r).toMatchObject({ value: 2, passed: true, hard: false, labelPl: pl.rules.history(2) });
    });
    it("3 cases fail", () => {
      const r = rule(input({ customerCases12m: 3 }), "customer_history_12m");
      expect(r).toMatchObject({ value: 3, passed: false, hard: false, labelPl: pl.rules.historyFlagged(3) });
    });
  });

  describe("form mismatch", () => {
    it("empty list is consistent", () => {
      const r = rule(input(), "form_mismatch");
      expect(r).toMatchObject({ value: [], passed: true, hard: false });
      expect(r.labelPl).toBe(pl.rules.formMismatch(pl.rules.values.consistent));
    });
    it("lists mismatched fields", () => {
      const m: FormMismatch[] = [
        { field: "model", formValue: "a", orderValue: "b" },
        { field: "purchaseDate", formValue: "2026-01-01", orderValue: "2026-01-02" },
      ];
      const r = rule(input({ formMismatches: m }), "form_mismatch");
      expect(r).toMatchObject({ value: m, passed: false });
      expect(r.labelPl).toBe(pl.rules.formMismatch(pl.rules.values.mismatch("model, data zakupu")));
    });
  });
});

describe("hardRuleFailures and forcedReasonsFromRules", () => {
  it("lists failed hard rules in rule order", () => {
    const rules = evaluateRules(input({ order: order("2026-06-01", "cancelled") }));
    expect(hardRuleFailures(rules)).toEqual(["order_completed", "return_window_14d"]);
  });
  it("collects every forced reason in order", () => {
    const rules = evaluateRules(
      input({
        caseType: "complaint",
        order: order("2025-10-18", "pending"),
        knownIssue: NEXON,
        customerCases12m: 3,
        formMismatches: [{ field: "model", formValue: "a", orderValue: "b" }],
      }),
    );
    expect(forcedReasonsFromRules(rules)).toEqual([
      "order_not_completed",
      "form_mismatch",
      "batch_approximation",
      "history_flag",
    ]);
  });
  it("is empty for a clean case", () => {
    expect(forcedReasonsFromRules(evaluateRules(input()))).toEqual([]);
  });
});

import { afterAll, describe, expect, it } from "vitest";
import { overrideStats } from "@/server/analytics/overrides";
import { CaseRepo } from "@/server/db/repos/case-repo";
import { DecisionRepo } from "@/server/db/repos/decision-repo";
import type { Proposal } from "@/domain/types";
import { freshAppDb, openTestLab } from "../../support/db";

const lab = openTestLab();
const app = freshAppDb("overrides-");
afterAll(() => {
  lab.close();
  app.appRead.close();
  app.appWrite.close();
});

const proposal: Proposal = {
  decision: "reject",
  reason_category: "battery issue",
  justification_md: "x",
  cited_rules: [],
  conflicts: [],
  image_description_contradictions: [],
  injection_detected: false,
  actions: [],
  customer_questions: [],
  nextStep: "send_to_human",
  humanReviewReasons: [],
  fallbackUsed: false,
  hardRuleConflict: null,
  firstMessageMd: "x",
  model: null,
};

function decidedCase(opts: { orderId: number | null; productId: number | null; human: boolean }) {
  const cases = new CaseRepo(app.appWrite);
  const id = cases.create({
    businessDate: "2026-07-01",
    caseType: "complaint",
    orderId: opts.orderId,
    orderItemId: null,
    category: "laptop",
    modelText: "Nexon X15",
    purchaseDateForm: "2025-10-18",
    reasonText: "bateria",
  });
  cases.saveRules(id, { snapshot: null, productId: opts.productId, customerId: null, purchaseDateUsed: "2025-10-18", purchaseDateSource: "form", mismatches: [], rules: [] });
  cases.saveProposal(id, proposal, { id: `m-${id}`, message: { id: `m-${id}`, role: "assistant", parts: [] } });
  new DecisionRepo(app.appWrite).decide(
    id,
    opts.human ? { action: "override", decision: "accept", justification: "Klient dosłał dowód zakupu" } : { action: "confirm" },
  );
}

describe("override statistics (AC-62, ADR-004 §3.5)", () => {
  it("returns empty lists before any final decision", () => {
    expect(overrideStats(app.appRead, lab, "brak zamówienia", "brak kategorii")).toEqual({ byCategory: [], byProduct: [] });
  });

  it("3 ai + 1 human decisions → 25.0 % per category and per product; no-order cases grouped", () => {
    for (let i = 0; i < 3; i++) decidedCase({ orderId: 3223, productId: 1, human: false });
    decidedCase({ orderId: 3223, productId: 1, human: true });
    decidedCase({ orderId: null, productId: null, human: true });
    const s = overrideStats(app.appRead, lab, "brak zamówienia", "brak kategorii");
    expect(s.byCategory).toEqual([{ reasonCategory: "battery issue", total: 5, human: 2, ratePct: 40 }]);
    expect(s.byProduct).toEqual([
      { productId: null, productName: "brak zamówienia", total: 1, human: 1, ratePct: 100 },
      { productId: 1, productName: "Nexon X15", total: 4, human: 1, ratePct: 25 },
    ]);
  });
});

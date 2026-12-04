import { afterAll, describe, expect, it } from "vitest";
import { CaseRepo } from "@/server/db/repos/case-repo";
import { ChatRepo } from "@/server/db/repos/chat-repo";
import { DecisionError, DecisionRepo } from "@/server/db/repos/decision-repo";
import { HistoryRepo, OrderRepo } from "@/server/db/repos/order-repo";
import { freshAppDb, openTestLab } from "../../support/db";

const lab = openTestLab();
const app = freshAppDb("repos-");
afterAll(() => {
  lab.close();
  app.appRead.close();
  app.appWrite.close();
});

const BD = "2026-07-01";

describe("OrderRepo on the real seeded lab.db (ADR-003 §3.7)", () => {
  const orders = new OrderRepo(lab, app.appRead);

  it("loads a one-item order (4903) with its date and product", () => {
    const o = orders.getOrder(4903, BD);
    expect(o?.order).toEqual({ id: 4903, date: "2026-06-17", status: "completed", customerId: 244 });
    expect(o?.items).toHaveLength(1);
    expect(o?.items[0]).toMatchObject({ productId: 1, name: "Nexon X15", category: "laptop", quantity: 1 });
  });

  it("loads a multi-item order (27) with 3 items", () => {
    const o = orders.getOrder(27, BD);
    expect(o?.items.map((i) => i.name)).toEqual(["Iberia Go 3", "Nexon Tab S8", "Iberia Mini 23"]);
  });

  it("reports cancelled order 15 and returns null for 999999", () => {
    expect(orders.getOrder(15, BD)?.order.status).toBe("cancelled");
    expect(orders.getOrder(999999, BD)).toBeNull();
  });

  it("lists exactly the 7 product categories", () => {
    expect(orders.categories()).toEqual(["headphones", "laptop", "monitor", "router", "smartphone", "smartwatch", "tablet"]);
  });
});

describe("HistoryRepo window [BD − 12 months, BD) (AC-24)", () => {
  const history = new HistoryRepo(lab, app.appRead);

  it("counts only complaints strictly before the business date and inside 12 months", () => {
    // Pick a real customer with sample complaints and check the boundaries against a direct query.
    const row = lab
      .prepare(
        "SELECT o.customer_id AS cid, c.created_at AS d FROM complaints c JOIN orders o ON o.id = c.order_id ORDER BY c.created_at DESC LIMIT 1",
      )
      .get() as { cid: number; d: string };
    const atDay = history.count12m(row.cid, row.d); // created_at == BD is excluded
    const dayAfter = history.count12m(row.cid, new Date(Date.parse(`${row.d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
    expect(dayAfter).toBe(atDay + 1);
    expect(history.recent(row.cid, "2026-07-01").length).toBeLessThanOrEqual(5);
  });

  it("includes app cases only when proposed or decided", () => {
    const cases = new CaseRepo(app.appWrite);
    const before = history.count12m(244, BD);
    const id = cases.create({
      businessDate: BD,
      caseType: "return",
      orderId: 4903,
      orderItemId: null,
      category: "laptop",
      modelText: "Nexon X15",
      purchaseDateForm: "2026-06-17",
      reasonText: null,
    });
    cases.saveRules(id, {
      snapshot: null,
      productId: 1,
      customerId: 244,
      purchaseDateUsed: "2026-06-17",
      purchaseDateSource: "order",
      mismatches: [],
      rules: [],
    });
    expect(history.count12m(244, BD)).toBe(before); // processing: not counted
    app.appWrite.prepare("UPDATE cases SET status = 'proposed' WHERE id = ?").run(id);
    expect(history.count12m(244, BD)).toBe(before + 1);
    expect(history.count12m(244, BD, id)).toBe(before); // the case itself is excluded
  });
});

describe("read-only connections (TAC-03, ADR-002 tool safety)", () => {
  it("rejects writes on lab.db and on the read-only app.db handle", () => {
    expect(() => lab.exec("DROP TABLE products")).toThrow(/readonly/i);
    expect(() => lab.prepare("INSERT INTO products (id,name,category,price,supplier) VALUES (999,'x','x',1,'x')").run()).toThrow(/readonly/i);
    expect(() => app.appRead.exec("DELETE FROM cases")).toThrow(/readonly/i);
  });
});

describe("CaseRepo, ChatRepo and DecisionRepo", () => {
  const cases = new CaseRepo(app.appWrite);
  const chat = new ChatRepo(app.appWrite);
  const decisions = new DecisionRepo(app.appWrite);

  function proposedCase(): string {
    const id = cases.create({
      businessDate: BD,
      caseType: "complaint",
      orderId: null,
      orderItemId: null,
      category: "smartphone",
      modelText: "Pixelon P9 Pro",
      purchaseDateForm: "2025-01-11",
      reasonText: "pęknięte szkło",
    });
    cases.saveProposal(
      id,
      {
        decision: "reject",
        reason_category: "manufacturing defect",
        justification_md: "Uzasadnienie",
        cited_rules: [],
        conflicts: [],
        image_description_contradictions: [],
        injection_detected: false,
        actions: [],
        customer_questions: [],
        nextStep: "send_to_human",
        humanReviewReasons: ["no_order"],
        fallbackUsed: false,
        hardRuleConflict: null,
        firstMessageMd: "### Decyzja: Odrzucono",
        model: "test",
      },
      { id: `first-${id}`, message: { id: `first-${id}`, role: "assistant", parts: [{ type: "text", text: "x" }] } },
    );
    return id;
  }

  it("stores a case, its proposal and first message; unverified without an order", () => {
    const id = proposedCase();
    const c = cases.get(id);
    expect(c?.status).toBe("proposed");
    expect(c?.unverified).toBe(true);
    expect(cases.getProposal(id)?.decision).toBe("reject");
    expect(chat.count(id)).toBe(1);
    chat.append(id, [
      { id: "u1", role: "user", parts: [{ type: "text", text: "pytanie" }] },
      { id: "a1", role: "assistant", parts: [{ type: "text", text: "odpowiedź" }] },
    ]);
    expect(chat.list(id).map((m) => m.id)).toEqual([`first-${id}`, "u1", "a1"]);
  });

  it("only one request can claim a failed case for retry", () => {
    const id = proposedCase();
    cases.setFailed(id, "agent");
    expect(cases.claimForRetry(id)).toBe(true);
    expect(cases.claimForRetry(id)).toBe(false);
    expect(cases.get(id)?.status).toBe("processing");
  });

  it("confirms once; the second decision is ALREADY_DECIDED (AC-45, AC-47)", () => {
    const id = proposedCase();
    expect(decisions.decide(id, { action: "confirm" })).toMatchObject({ decision: "reject", source: "ai", justification: null });
    expect(() => decisions.decide(id, { action: "confirm" })).toThrow(DecisionError);
    expect(cases.get(id)?.status).toBe("decided");
    expect(cases.getFinalDecision(id)?.source).toBe("ai");
  });

  it("overrides with a justification of at least 10 characters (AC-46)", () => {
    const id = proposedCase();
    try {
      decisions.decide(id, { action: "override", decision: "accept", justification: "za krótko" });
      throw new Error("expected VALIDATION");
    } catch (e) {
      expect((e as DecisionError).code).toBe("VALIDATION");
    }
    const r = decisions.decide(id, { action: "override", decision: "accept", justification: "Klient dosłał paragon" });
    expect(r).toMatchObject({ decision: "accept", source: "human" });
    expect(cases.list({ limit: 100 }).find((x) => x.id === id)).toMatchObject({ finalDecision: "accept", decisionSource: "human" });
  });
});

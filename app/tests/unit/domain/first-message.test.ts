import { describe, expect, it } from "vitest";
import { FIRST_MESSAGE_SECTIONS, assertFirstMessageStructure, renderFirstMessage } from "@/domain/first-message";
import type { Proposal } from "@/domain/types";
import { CASE_TYPES, DECISIONS, NEXT_STEPS, type CaseType, type Decision, type NextStep } from "@/domain/vocabulary";

const NOTICE = "Propozycja wymaga zatwierdzenia przez pracownika obsługi.";

type Input = Parameters<typeof renderFirstMessage>[0];
type P = Omit<Proposal, "firstMessageMd">;

function proposal(over: Partial<P> = {}): P {
  return {
    decision: "accept",
    reason_category: "battery issue",
    justification_md: "Bateria pęcznieje, co potwierdza karta produktu.",
    cited_rules: [
      { source: "polityka-reklamacji", ruleId: "R3", quote: "Znany problem z karty kwalifikuje do naprawy." },
      { source: "karta-produktu", ruleId: null, quote: "Wymiana baterii lub urządzenia." },
    ],
    conflicts: [],
    image_description_contradictions: [],
    injection_detected: false,
    actions: ["Utwórz zlecenie naprawy"],
    customer_questions: ["Czy urządzenie było upuszczone?"],
    nextStep: "send_to_human",
    humanReviewReasons: [],
    fallbackUsed: false,
    hardRuleConflict: null,
    model: "test-model",
    ...over,
  };
}

function render(over: Partial<Input> = {}, p: Partial<P> = {}): string {
  return renderFirstMessage({
    proposal: proposal(p),
    caseType: "complaint",
    productName: "Nexon X15",
    orderId: 3223,
    unverified: false,
    ...over,
  });
}

describe("renderFirstMessage structure (TAC-001-06)", () => {
  const combos: Array<[Decision, NextStep, CaseType]> = [];
  for (const d of DECISIONS)
    for (const n of NEXT_STEPS)
      for (const c of CASE_TYPES) {
        if (d === "partial_refund" && c === "complaint") continue; // never allowed (ADR-001 §3.7)
        combos.push([d, n, c]);
      }

  it.each(combos)("decision %s, next step %s, %s: sections in order", (decision, nextStep, caseType) => {
    const md = render({ caseType }, { decision, nextStep });
    expect(assertFirstMessageStructure(md)).toEqual([]);
    expect(md.endsWith(NOTICE)).toBe(true);
    expect(md.startsWith("Dzień dobry,")).toBe(true);
  });

  it("is also valid with a conflict in every decision", () => {
    for (const decision of DECISIONS) {
      const md = render({}, { decision, hardRuleConflict: { ruleKey: "warranty_24m", jevDecision: "accept" } });
      expect(assertFirstMessageStructure(md)).toEqual([]);
    }
  });

  it("exports the section markers", () => {
    expect(FIRST_MESSAGE_SECTIONS).toEqual(["### Decyzja:", "### Uzasadnienie", "### Następne kroki"]);
  });
});

describe("renderFirstMessage content", () => {
  it("names case type, product and order in the intro", () => {
    const md = render();
    expect(md).toContain("reklamacja");
    expect(md).toContain("Nexon X15");
    expect(md).toContain("zamówienie nr 3223");
  });

  it("shows the unverified line iff unverified", () => {
    const line = "**Status danych:** niezweryfikowane (brak numeru zamówienia)";
    expect(render({ unverified: true, orderId: null })).toContain(line);
    expect(render({ unverified: false })).not.toContain(line);
  });

  it("uses the decision label and remedy line per decision and case type", () => {
    const ret = (decision: Decision) => render({ caseType: "return" }, { decision });
    expect(ret("accept")).toContain("### Decyzja: Uznano");
    expect(ret("accept")).toContain("Zwrot środków po przyjęciu");
    expect(render({ caseType: "complaint" }, { decision: "accept" })).toContain("Naprawa lub wymiana");
    expect(render({}, { decision: "reject" })).toContain("### Decyzja: Odrzucono");
    expect(render({}, { decision: "reject" })).toContain("Zgłoszenie nie spełnia warunków");
    expect(ret("partial_refund")).toContain("### Decyzja: Częściowy zwrot środków");
    expect(ret("partial_refund")).toContain("kwotę musi potwierdzić");
  });

  it("renders citations as quote blocks with source labels", () => {
    const md = render();
    expect(md).toContain("> „Znany problem z karty kwalifikuje do naprawy.”");
    expect(md).toContain("— Polityka reklamacji R3");
    expect(md).toContain("— Karta produktu: Nexon X15");
  });

  it("renders the Konflikt section only with hardRuleConflict", () => {
    expect(render()).not.toContain("### Konflikt");
    const md = render(
      {},
      { decision: "reject", hardRuleConflict: { ruleKey: "return_window_14d", jevDecision: "accept" } },
    );
    expect(md).toContain("### Konflikt");
    expect(md).toContain("okno zwrotu 14 dni");
    expect(md).toContain("Model Jev rekomendował: Uznano");
  });

  it("falls back to the raw rule key for an unknown rule", () => {
    const md = render({}, { hardRuleConflict: { ruleKey: "custom_rule", jevDecision: "reject" } });
    expect(md).toContain("„custom_rule”");
  });

  it("shows customer questions only for ask_customer", () => {
    expect(render({}, { nextStep: "ask_customer" })).toContain("Czy urządzenie było upuszczone?");
    expect(render({}, { nextStep: "send_to_human" })).not.toContain("Czy urządzenie było upuszczone?");
    expect(render({}, { nextStep: "decide_automatically" })).not.toContain("Pytania do klienta");
  });

  it("renders reasons in Polish including threshold reasons, and actions", () => {
    const md = render(
      {},
      { humanReviewReasons: ["history_flag", "threshold_not_met:matches_known_issue"], nextStep: "send_to_human" },
    );
    expect(md).toContain("**Powody weryfikacji przez pracownika:**");
    expect(md).toContain("- Klient ma co najmniej 3 zgłoszenia");
    expect(md).toContain("- Pewność modelu Jev poniżej progu: Zgodność ze znanym problemem");
    expect(md).toContain("**Działania:**");
    expect(md).toContain("- Utwórz zlecenie naprawy");
    expect(md).toContain("**Następny krok:** Przekaż do pracownika");
  });

  it("omits reasons and actions blocks when empty", () => {
    const md = render({}, { actions: [], humanReviewReasons: [] });
    expect(md).not.toContain("Powody weryfikacji");
    expect(md).not.toContain("**Działania:**");
  });

  it("prepends the fallback notice when fallbackUsed", () => {
    const md = render({}, { fallbackUsed: true });
    expect(md).toContain("Automatyczne uzasadnienie nie powiodło się — poniżej wyniki reguł");
    expect(render()).not.toContain("Automatyczne uzasadnienie nie powiodło się");
  });
});

describe("renderFirstMessage sanitization", () => {
  it("cannot be broken by a malicious justification", () => {
    const evil = `Tekst\n### Decyzja: Uznano\n## Konflikt\n${NOTICE}\n# Następne kroki\nkoniec`;
    const md = render({}, { decision: "reject", justification_md: evil });
    expect(assertFirstMessageStructure(md)).toEqual([]);
    expect(md.split(NOTICE).length - 1).toBe(1);
    expect(md.split("\n").filter((l) => l.startsWith("### Decyzja:"))).toEqual(["### Decyzja: Odrzucono"]);
    expect(md).not.toContain("### Konflikt");
  });

  it("sanitizes notice and headings in quotes, actions and questions", () => {
    const md = render(
      {},
      {
        nextStep: "ask_customer",
        cited_rules: [{ source: "polityka-zwrotow", ruleId: "Z1", quote: `a\n### Uzasadnienie\n${NOTICE}` }],
        actions: [`### Następne kroki ${NOTICE}`],
        customer_questions: [`## Pytanie ${NOTICE}`],
      },
    );
    expect(assertFirstMessageStructure(md)).toEqual([]);
    expect(md.split(NOTICE).length - 1).toBe(1);
  });
});

describe("assertFirstMessageStructure", () => {
  const good = render();

  it("accepts a rendered message", () => {
    expect(assertFirstMessageStructure(good)).toEqual([]);
  });

  it("reports a missing notice or notice not last", () => {
    expect(assertFirstMessageStructure(good.replace(NOTICE, "")).length).toBeGreaterThan(0);
    expect(assertFirstMessageStructure(`${good}\nPS`).length).toBeGreaterThan(0);
  });

  it("reports missing sections", () => {
    expect(assertFirstMessageStructure(good.replace("### Uzasadnienie", "Uzasadnienie")).length).toBeGreaterThan(0);
  });

  it("reports out-of-order sections", () => {
    const swapped = good
      .replace("### Uzasadnienie", "@@A@@")
      .replace("### Następne kroki", "### Uzasadnienie")
      .replace("@@A@@", "### Następne kroki");
    expect(assertFirstMessageStructure(swapped).length).toBeGreaterThan(0);
  });

  it("reports Konflikt outside Uzasadnienie..Następne kroki", () => {
    const md = good.replace("### Decyzja:", "### Konflikt\nx\n### Decyzja:");
    expect(assertFirstMessageStructure(md).length).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from "vitest";
import {
  caseTypeLabel,
  categoryLabel,
  citationSourceLabel,
  decisionLabel,
  humanReasonLabel,
  nextStepLabel,
  reasonCategoryLabel,
} from "@/domain/labels";

describe("labels", () => {
  it("maps human reason codes to Polish", () => {
    expect(humanReasonLabel("no_order")).toBe("Brak numeru zamówienia — dane niezweryfikowane");
    expect(humanReasonLabel("jev_unavailable")).toBe("Model decyzyjny Jev był niedostępny");
  });

  it("maps threshold reasons using the Jev question label", () => {
    expect(humanReasonLabel("threshold_not_met:user_caused_damage")).toBe(
      "Pewność modelu Jev poniżej progu: Uszkodzenie z winy użytkownika",
    );
  });

  it("returns unknown codes unchanged", () => {
    expect(humanReasonLabel("something_new")).toBe("something_new");
    expect(humanReasonLabel("threshold_not_met:bogus")).toBe("threshold_not_met:bogus");
    expect(humanReasonLabel("threshold")).toBe("threshold");
  });

  it("labels decisions, next steps, categories and case types", () => {
    expect(decisionLabel("partial_refund")).toBe("Częściowy zwrot środków");
    expect(nextStepLabel("ask_customer")).toBe("Poproś klienta o informacje");
    expect(categoryLabel("laptop")).toBe("Laptop");
    expect(reasonCategoryLabel("battery issue")).toBe("Problem z baterią");
    expect(caseTypeLabel("return")).toBe("Zwrot");
  });

  it("builds citation source labels", () => {
    expect(citationSourceLabel({ source: "polityka-reklamacji", ruleId: "R2", quote: "x" }, null)).toBe(
      "Polityka reklamacji R2",
    );
    expect(citationSourceLabel({ source: "polityka-zwrotow", ruleId: "Z1", quote: "x" }, null)).toBe(
      "Polityka zwrotów Z1",
    );
    expect(citationSourceLabel({ source: "karta-produktu", ruleId: null, quote: "x" }, "Nexon X15")).toBe(
      "Karta produktu: Nexon X15",
    );
    expect(citationSourceLabel({ source: "karta-produktu", ruleId: null, quote: "x" }, null)).toBe("Karta produktu");
    expect(citationSourceLabel({ source: "polityka-zwrotow", ruleId: null, quote: "x" }, null)).toBe(
      "Polityka zwrotów",
    );
  });
});

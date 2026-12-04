import { describe, expect, it } from "vitest";
import { validateOverride } from "@/components/decision-bar/validate";
import { pl } from "@/lib/i18n/pl";

describe("validateOverride", () => {
  it("requires a decision", () => {
    expect(validateOverride(null, "Wystarczająco długie uzasadnienie")).toBe(pl.decisionBar.chooseRequired);
    expect(validateOverride("", "Wystarczająco długie uzasadnienie")).toBe(pl.decisionBar.chooseRequired);
  });

  it("requires at least 10 trimmed characters of justification", () => {
    expect(validateOverride("accept", "")).toBe(pl.decisionBar.justificationTooShort);
    expect(validateOverride("accept", "krótkie")).toBe(pl.decisionBar.justificationTooShort);
    expect(validateOverride("reject", "         x         ")).toBe(pl.decisionBar.justificationTooShort);
  });

  it("accepts a valid override", () => {
    expect(validateOverride("accept", "1234567890")).toBeNull();
    expect(validateOverride("partial_refund", "  Klient dostarczył dowód zakupu  ")).toBeNull();
  });

  it("rejects an unknown decision", () => {
    expect(validateOverride("maybe", "1234567890")).toBe(pl.decisionBar.chooseRequired);
  });
});

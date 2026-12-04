import { describe, expect, it } from "vitest";
import { firstInvalidField, validateCaseForm, validateImageFile } from "@/domain/case-form";

const BD = "2026-07-01";
const img = { name: "phone-1.jpg", size: 200_000, type: "image/jpeg" };
const base = { caseType: "return", orderId: "", category: "laptop", model: "Nexon X15", purchaseDate: "2026-06-20", reason: "" };

describe("CaseFormSchema (AC-01, AC-08–AC-11)", () => {
  it("accepts a return without a reason and purchase date equal to the business date", () => {
    const r = validateCaseForm({ ...base, purchaseDate: BD }, img, BD);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.values.orderId).toBeNull();
      expect(r.values.reason).toBe("");
    }
  });

  it("requires a reason for a complaint with the PRD message", () => {
    const r = validateCaseForm({ ...base, caseType: "complaint" }, img, BD);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors.reason).toBe("Opis problemu jest wymagany dla reklamacji");
  });

  it("rejects a purchase date after the business date", () => {
    const r = validateCaseForm({ ...base, purchaseDate: "2026-07-02" }, img, BD);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors.purchaseDate).toBe("Data zakupu nie może być późniejsza niż 2026-07-01");
  });

  it("requires a case type and exactly one valid image", () => {
    const r = validateCaseForm({ ...base, caseType: undefined as unknown as string }, null, BD);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fieldErrors.caseType).toBe("Wybierz typ sprawy");
      expect(r.fieldErrors.image).toBe("Dodaj zdjęcie urządzenia");
      expect(firstInvalidField(r.fieldErrors)).toBe("caseType");
    }
  });

  it("parses the order number and rejects a non-numeric one", () => {
    const ok = validateCaseForm({ ...base, orderId: " 4903 " }, img, BD);
    expect(ok.ok && ok.values.orderId).toBe(4903);
    const bad = validateCaseForm({ ...base, orderId: "abc" }, img, BD);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.fieldErrors.orderId).toBe("Numer zamówienia musi być liczbą całkowitą");
  });

  it("requires an item when the order has several", () => {
    const r = validateCaseForm({ ...base, orderId: "27" }, img, BD, { requireOrderItem: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors.orderItemId).toBe("Wybierz produkt z zamówienia");
  });
});

describe("validateImageFile (AC-10, AC-11)", () => {
  const msg = "Dozwolone formaty: JPEG, PNG, WebP, maks. 10 MB";
  it("accepts jpeg, png and webp up to 10 MB", () => {
    expect(validateImageFile(img)).toBeNull();
    expect(validateImageFile({ name: "laptop-2.webp", size: 10 * 1024 * 1024, type: "image/webp" })).toBeNull();
  });
  it("rejects other formats and oversized files", () => {
    expect(validateImageFile({ name: "doc.pdf", size: 10, type: "application/pdf" })).toBe(msg);
    expect(validateImageFile({ name: "big.jpg", size: 10 * 1024 * 1024 + 1, type: "image/jpeg" })).toBe(msg);
    expect(validateImageFile({ name: "a.gif", size: 10, type: "image/gif" })).toBe(msg);
  });
});

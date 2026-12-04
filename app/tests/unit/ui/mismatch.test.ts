import { describe, expect, it } from "vitest";
import { computeMismatches, type LoadedOrder } from "@/components/case-form/mismatch";

const single: LoadedOrder = {
  order: { id: 7, date: "2026-05-10", status: "completed" },
  items: [{ itemId: 1, productId: 3, name: "Dell XPS 13", category: "laptop", quantity: 1 }],
  customerId: 5,
  customerCases12m: 0,
  warnings: [],
};

const multi: LoadedOrder = {
  ...single,
  items: [
    { itemId: 1, productId: 3, name: "Dell XPS 13", category: "laptop", quantity: 1 },
    { itemId: 2, productId: 4, name: "Sony WH-1000XM5", category: "headphones", quantity: 2 },
  ],
};

const form = { category: "laptop", model: "Dell XPS 13", purchaseDate: "2026-05-10", orderItemId: null };

describe("computeMismatches", () => {
  it("returns nothing when no order is loaded", () => {
    expect(computeMismatches(form, null)).toEqual({});
  });

  it("returns nothing when the form matches the single item", () => {
    expect(computeMismatches(form, single)).toEqual({});
  });

  it("compares the model case-insensitively and trimmed", () => {
    expect(computeMismatches({ ...form, model: "  dell xps 13 " }, single)).toEqual({});
  });

  it("reports category, model and date differences with both values", () => {
    const result = computeMismatches(
      { category: "tablet", model: "iPad", purchaseDate: "2026-05-11", orderItemId: null },
      single,
    );
    expect(result).toEqual({
      category: { form: "tablet", order: "laptop" },
      model: { form: "iPad", order: "Dell XPS 13" },
      purchaseDate: { form: "2026-05-11", order: "2026-05-10" },
    });
  });

  it("ignores empty form fields", () => {
    expect(computeMismatches({ category: "", model: "  ", purchaseDate: "", orderItemId: null }, single)).toEqual({});
  });

  it("compares nothing for a multi-item order until an item is chosen (AC-04)", () => {
    expect(computeMismatches({ ...form, model: "Other" }, multi)).toEqual({});
  });

  it("compares against the chosen item of a multi-item order", () => {
    const result = computeMismatches({ ...form, orderItemId: 2 }, multi);
    expect(result.category).toEqual({ form: "laptop", order: "headphones" });
    expect(result.model).toEqual({ form: "Dell XPS 13", order: "Sony WH-1000XM5" });
    expect(result.purchaseDate).toBeUndefined();
  });
});

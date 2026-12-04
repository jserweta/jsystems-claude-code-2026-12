import { describe, expect, it } from "vitest";
import { periodDefinitions } from "@/server/analytics/schema";

describe("period definitions (ADR-004 §3.4)", () => {
  it("last full quarter, month and this year for the default business date", () => {
    expect(periodDefinitions("2026-07-01")).toEqual({
      lastQuarter: { from: "2026-04-01", to: "2026-06-30" },
      lastMonth: { from: "2026-06-01", to: "2026-06-30" },
      thisYear: { from: "2026-01-01", to: "2026-07-01" },
    });
  });
  it("crosses a year boundary", () => {
    expect(periodDefinitions("2026-02-15")).toMatchObject({
      lastQuarter: { from: "2025-10-01", to: "2025-12-31" },
      lastMonth: { from: "2026-01-01", to: "2026-01-31" },
    });
  });
});

import { describe, expect, it } from "vitest";
import { addCalendarMonths, addDays, dayNumber, daysBetween, fromDayNumber, isIsoDate } from "@/domain/dates";

describe("ISO plain-date math (AC-17)", () => {
  it("counts calendar days between business date and purchase date", () => {
    expect(daysBetween("2026-06-17", "2026-07-01")).toBe(14);
    expect(daysBetween("2026-06-16", "2026-07-01")).toBe(15);
    expect(daysBetween("2026-07-01", "2026-07-01")).toBe(0);
  });

  it("adds calendar months with end-of-month clamping (ADR-001 §3.4)", () => {
    expect(addCalendarMonths("2024-02-29", 24)).toBe("2026-02-28");
    expect(addCalendarMonths("2024-07-01", 24)).toBe("2026-07-01");
    expect(addCalendarMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addCalendarMonths("2026-07-01", -12)).toBe("2025-07-01");
    expect(addCalendarMonths("2025-12-15", 1)).toBe("2026-01-15");
  });

  it("round-trips day numbers in UTC and validates ISO dates", () => {
    expect(fromDayNumber(dayNumber("2026-03-29"))).toBe("2026-03-29");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("26-01-01")).toBe(false);
    expect(() => dayNumber("nope")).toThrow(RangeError);
  });
});

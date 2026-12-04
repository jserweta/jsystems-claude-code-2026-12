import { describe, expect, it } from "vitest";
import { formatCell, runSqlNote } from "@/components/analytics-chat/parts";
import { pl } from "@/lib/i18n/pl";

const ok = { ok: true as const, outcome: "success" as const, columns: ["a"], rows: [[1]], rowCount: 1, truncated: false, durationMs: 3, notice: null, attemptsLeft: 3 };

describe("formatCell", () => {
  it("renders null as a dash and everything else as text", () => {
    expect(formatCell(null)).toBe("—");
    expect(formatCell(42)).toBe("42");
    expect(formatCell(3.5)).toBe("3.5");
    expect(formatCell("abc")).toBe("abc");
    expect(formatCell("")).toBe("");
  });
});

describe("runSqlNote", () => {
  it("returns null when a table should render", () => {
    expect(runSqlNote(ok)).toBeNull();
    expect(runSqlNote({ ...ok, outcome: "truncated", truncated: true })).toBeNull();
  });
  it("maps failures to one-line Polish notes", () => {
    const base = { ok: false as const, attemptsLeft: 1 };
    expect(runSqlNote({ ...base, outcome: "rejected", error: "x" })).toBe(pl.analytics.rejected);
    expect(runSqlNote({ ...base, outcome: "error", error: "x" })).toBe(pl.analytics.sqlError);
    expect(runSqlNote({ ...base, outcome: "retry_limit", error: "x" })).toBe(pl.analytics.retryLimit);
    expect(runSqlNote({ ...base, outcome: "timeout", error: "Przekroczono czas" })).toBe("Przekroczono czas");
  });
});

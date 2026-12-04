import { describe, expect, it } from "vitest";
import { detectAmbiguousPeriod } from "@/server/analytics/ambiguity";

describe("detectAmbiguousPeriod (AC-59, ADR-004 §8)", () => {
  it.each([
    "Co się ostatnio psuje?",
    "Które produkty niedawno były reklamowane?",
    "Jakie zwroty mieliśmy ostatnimi czasy?",
    "Ile reklamacji w ostatnim czasie dotyczyło baterii?",
    // Review finding: verbs that start like month names must not count as an explicit period.
    "Jakie produkty mają ostatnio najwięcej reklamacji?",
    "Co ostatnio najczęściej marce szkodzi? Niedawno lipa.",
    "OSTATNIO rośnie liczba zwrotów?",
  ])("flags %s", (q) => {
    expect(detectAmbiguousPeriod(q)).toBe(true);
  });

  it.each([
    "Ile zwrotów w ostatnim kwartale?",
    "Ile zwrotów Nexon X15 w ostatnim kwartale i ile uznano?",
    "ostatnio, w Q2 2026",
    "Co się ostatnio psuło w marcu?",
    "Ostatnio, czyli w ostatnich 30 dniach — ile reklamacji?",
    "Ostatnio w tym roku ile było zwrotów?",
    "Ostatnio od 2026-05-01 ile zwrotów?",
    "Który dostawca ma najwięcej reklamacji?",
    "Ile reklamacji w 2025?",
  ])("does not flag %s", (q) => {
    expect(detectAmbiguousPeriod(q)).toBe(false);
  });
});

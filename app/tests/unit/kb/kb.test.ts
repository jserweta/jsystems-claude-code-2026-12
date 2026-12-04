import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findCard, findKnownIssue, knownIssueSectionText, loadCards, loadKnownIssues } from "@/server/kb/cards";
import { loadPolicies } from "@/server/kb/policies";
import { foldText, searchProductCards, verifyQuote } from "@/server/kb/search";
import { getKb } from "@/server/kb";
import { KB_DIR } from "../../support/db";

const CONTENT_DIR = path.resolve(__dirname, "..", "..", "..", "content");
const cards = loadCards(KB_DIR);
const issues = loadKnownIssues(CONTENT_DIR);

describe("known-issue table", () => {
  it("has 12 cards and 12 entries", () => {
    expect(cards).toHaveLength(12);
    expect(issues).toHaveLength(12);
  });

  it("every cardQuote is a substring of its card file and the id matches 'ID w bazie'", () => {
    for (const e of issues) {
      const text = readFileSync(path.join(KB_DIR, e.cardFile), "utf8");
      expect(text, e.cardFile).toContain(e.cardQuote);
      const m = /\*\*ID w bazie:\*\*\s*(\d+)/.exec(text);
      expect(Number(m?.[1]), e.cardFile).toBe(e.productId);
    }
    expect(new Set(issues.map((e) => e.productId)).size).toBe(12);
  });

  it("every cardQuote comes from the Znane problemy section", () => {
    for (const e of issues) {
      const card = findCard(e.productId, cards);
      expect(card, e.cardFile).toBeDefined();
      expect(knownIssueSectionText(card!)).toContain(e.cardQuote);
    }
  });

  it("matches the ADR statuses", () => {
    const x15 = findKnownIssue(1, issues)!;
    expect(x15.status).toBe("covered");
    expect(x15.batch).toEqual({ from: "2025-10-01", to: "2026-12-31" });
    const anc = findKnownIssue(9, issues)!;
    expect(anc.status).toBe("covered");
    expect(anc.batch).toEqual({ from: null, to: "2024-10-31" });
    for (const id of [3, 5, 8, 10]) expect(findKnownIssue(id, issues)!.status).toBe("not_covered");
    for (const id of [2, 4, 6, 7, 11, 12]) expect(findKnownIssue(id, issues)!.status).toBe("no_known_defect");
    expect(findKnownIssue(99, issues)).toBeUndefined();
  });

  it("getKb returns cards, known issues and policies", () => {
    const kb = getKb({ kbDir: KB_DIR, contentDir: CONTENT_DIR });
    expect(kb.cards).toHaveLength(12);
    expect(kb.knownIssues).toHaveLength(12);
    expect(kb.policies.zwroty.rules).toHaveLength(4);
  });
});

describe("cards", () => {
  it("parses title, id and sections", () => {
    const card = findCard(1, cards)!;
    expect(card.productName).toBe("Nexon X15");
    expect(card.file).toBe("nexon-x15.md");
    expect(card.sections.map((s) => s.heading)).toContain("Gwarancja i zwroty");
  });
});

describe("policies", () => {
  const p = loadPolicies(CONTENT_DIR);
  it("parses Z1-Z4 and R1-R5", () => {
    expect(p.zwroty.file).toBe("polityka-zwrotow");
    expect(p.zwroty.rules.map((r) => r.id)).toEqual(["Z1", "Z2", "Z3", "Z4"]);
    expect(p.reklamacje.file).toBe("polityka-reklamacji");
    expect(p.reklamacje.rules.map((r) => r.id)).toEqual(["R1", "R2", "R3", "R4", "R5"]);
    expect(p.zwroty.rules[0]!.text).toContain("14 dni");
  });
  it("R2 carries the PRD phrase", () => {
    const r2 = p.reklamacje.rules.find((r) => r.id === "R2")!;
    expect(r2.text.toLowerCase()).toContain("uszkodzenia mechaniczne z winy użytkownika nie podlegają gwarancji");
  });
});

describe("search", () => {
  it("folds diacritics and punctuation", () => {
    expect(foldText("Słuchawki, TRZESZCZĄ!")).toBe("sluchawki  trzeszcza ");
  });
  it("'bateria' returns a Nexon X15 section first", () => {
    const hits = searchProductCards("bateria", cards);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(3);
    expect(hits[0]!.product).toContain("Nexon X15");
    expect(hits[0]!).toHaveProperty("file");
    expect(hits[0]!).toHaveProperty("heading");
  });
  it("finds the SonicWave card with diacritics", () => {
    const hits = searchProductCards("słuchawki trzeszczą", cards);
    expect(hits[0]!.product).toBe("SonicWave ANC 700");
  });
  it("product name tokens get a bonus", () => {
    const hits = searchProductCards("SonicWave", cards);
    expect(hits[0]!.file).toBe("sonicwave-anc-700.md");
  });
  it("returns [] when nothing matches or tokens are too short", () => {
    expect(searchProductCards("zzzqqq", cards)).toEqual([]);
    expect(searchProductCards("a is", cards)).toEqual([]);
  });
});

describe("verifyQuote", () => {
  const src = "Znany problem: spadek do <60% pojemnosci.\n**Reklamacje** z tym objawem\n> kwalifikuja sie do wymiany baterii.";
  it("accepts exact, diacritic and line-break variants", () => {
    expect(verifyQuote("Reklamacje z tym objawem kwalifikują się do wymiany baterii", src)).toBe(true);
    expect(verifyQuote("„spadek do <60% pojemności”...", src)).toBe(true);
    expect(verifyQuote('"Reklamacje z tym objawem   kwalifikuja\nsie do wymiany"', src)).toBe(true);
  });
  it("rejects fabricated or empty quotes", () => {
    expect(verifyQuote("Reklamacje kwalifikują się do zwrotu pieniędzy", src)).toBe(false);
    expect(verifyQuote("", src)).toBe(false);
  });
});

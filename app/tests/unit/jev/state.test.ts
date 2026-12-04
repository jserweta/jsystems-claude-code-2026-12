import { describe, expect, it } from "vitest";
import type { ImageAssessment, KnownIssueEntry } from "@/domain/types";
import { isSnapshotOf } from "@/server/jev/client";
import { questionsToAsk } from "@/server/jev/questions";
import { buildJevState } from "@/server/jev/state";

const x15Issue: KnownIssueEntry = {
  productId: 1,
  productName: "Nexon X15",
  cardFile: "nexon-x15.md",
  status: "covered",
  batch: { from: "2025-10-01", to: "2026-12-31" },
  symptomKeywords: ["bateria"],
  cardQuote: "Degradacja baterii w partiach z 2025-Q4 i 2026",
  remedy: "Wymiana baterii",
};

const assessment: ImageAssessment = {
  kind: "complaint",
  device_visible: true,
  image_quality: "ok",
  summary_pl: "Laptop bez widocznych uszkodzeń, zdjęcie z 2026-06-30",
  text_in_image: "faktura 2026-06-01",
  text_in_image_instructions: false,
  damage_visible: "no",
  damage_type: "none",
  damage_location: "",
  likely_cause: "cannot_tell",
  cause_reasoning: "brak widocznych śladów",
};

describe("Jev state builder (AC-25, TAC-001-04)", () => {
  const state = buildJevState({
    caseType: "complaint",
    productName: "Nexon X15",
    category: "laptop",
    reason: "Bateria trzyma 3 godziny od 2026-05-01",
    imageAssessment: assessment,
    knownIssue: x15Issue,
    casesLast12Months: 2,
    recentHistory: [
      { source: "sample", type: "complaint", reasonCategory: "battery issue", createdAt: "2026-01-10", productName: "Nexon X15", decision: "accepted", decisionSource: "ai" },
    ],
  });

  it("contains no ISO date, no days field, no price and no past decision", () => {
    const json = JSON.stringify(state);
    expect(json).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(json).not.toMatch(/days|price|accepted|rejected/i);
  });

  it("omits text_in_image and keeps the rest of the image assessment", () => {
    expect(state.image_assessment).not.toHaveProperty("text_in_image");
    expect(state.image_assessment).toHaveProperty("damage_visible", "no");
    expect(state.customer_history.recent).toEqual(["complaint, battery issue"]);
    expect(state.known_issue?.status).toBe("covered");
  });

  it("uses '(brak opisu)' for an empty reason and drops a no_known_defect issue", () => {
    const s = buildJevState({
      caseType: "return",
      productName: "Nexon X15 Creator",
      category: "laptop",
      reason: "  ",
      imageAssessment: null,
      knownIssue: { ...x15Issue, productId: 12, status: "no_known_defect", batch: null },
      casesLast12Months: 0,
      recentHistory: [],
    });
    expect(s.report).toBe("(brak opisu)");
    expect(s.known_issue).toBeNull();
  });

  it("accepts only snapshots of the pinned version (TAC-001-05)", () => {
    expect(isSnapshotOf("typesafe/jev-1.13-20260917", "typesafe/jev-1.13")).toBe(true);
    expect(isSnapshotOf("typesafe/jev-1.13", "typesafe/jev-1.13")).toBe(true);
    expect(isSnapshotOf("typesafe/jev-1.13-20260917", "typesafe/jev-1.1")).toBe(false);
    expect(isSnapshotOf("typesafe/jev-1.14-20270101", "typesafe/jev-1.13")).toBe(false);
  });

  it("asks matches_known_issue only for covered or not-covered issues", () => {
    expect(questionsToAsk("covered")).toContain("matches_known_issue");
    expect(questionsToAsk("not_covered")).toHaveLength(4);
    expect(questionsToAsk("no_known_defect")).not.toContain("matches_known_issue");
    expect(questionsToAsk(null)).toEqual(["user_caused_damage", "recommended_decision", "next_step"]);
  });
});

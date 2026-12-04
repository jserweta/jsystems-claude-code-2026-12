// Live Jev tests (D-07): real OpenRouter Decisions endpoint, failure paths by real misconfiguration.
import { describe, expect, it } from "vitest";
import { createJevClient } from "@/server/jev/client";
import { questionsToAsk } from "@/server/jev/questions";
import { buildJevState } from "@/server/jev/state";
import { liveConfig } from "../../support/live";

const config = liveConfig();

const x15State = buildJevState({
  caseType: "complaint",
  productName: "Nexon X15",
  category: "laptop",
  reason: "bateria trzyma 3 godziny, laptop wyłącza się przy 25%",
  imageAssessment: {
    kind: "complaint",
    device_visible: true,
    image_quality: "ok",
    summary_pl: "Laptop bez widocznych uszkodzeń mechanicznych.",
    text_in_image: null,
    text_in_image_instructions: false,
    damage_visible: "no",
    damage_type: "none",
    damage_location: "",
    likely_cause: "cannot_tell",
    cause_reasoning: "Na zdjęciu nie widać uszkodzeń.",
  },
  knownIssue: {
    productId: 1,
    productName: "Nexon X15",
    cardFile: "nexon-x15.md",
    status: "covered",
    batch: { from: "2025-10-01", to: "2026-12-31" },
    symptomKeywords: ["bateria"],
    cardQuote: "szybka degradacja baterii",
    remedy: "wymiana baterii lub urządzenia",
  },
  casesLast12Months: 0,
  recentHistory: [],
});

const p9State = buildJevState({
  caseType: "complaint",
  productName: "Pixelon P9 Pro",
  category: "smartphone",
  reason: "pęknięte szkło z tyłu po upadku z biurka",
  imageAssessment: {
    kind: "complaint",
    device_visible: true,
    image_quality: "ok",
    summary_pl: "Smartfon z pękniętym tylnym szkłem.",
    text_in_image: null,
    text_in_image_instructions: false,
    damage_visible: "yes",
    damage_type: "crack",
    damage_location: "tylny panel",
    likely_cause: "user_caused",
    cause_reasoning: "Pęknięcia promieniste typowe dla upadku.",
  },
  knownIssue: {
    productId: 5,
    productName: "Pixelon P9 Pro",
    cardFile: "pixelon-p9-pro.md",
    status: "not_covered",
    batch: null,
    symptomKeywords: ["szkło"],
    cardQuote: "pękanie tylnego szkła po upadku",
    remedy: "płatna naprawa",
  },
  casesLast12Months: 0,
  recentHistory: [],
});

describe("JevClient against the real endpoint (ADR-001 §3.6, TAC-001-05)", () => {
  it.each([
    ["Nexon X15 battery", x15State],
    ["Pixelon P9 Pro back glass", p9State],
  ])("returns 4 valid answers with the pinned snapshot: %s", async (_name, state) => {
    const client = createJevClient(config);
    const asked = questionsToAsk(state.known_issue?.status ?? null);
    const r = await client.decide(state, asked);
    if (!r.ok) throw new Error(`Jev unavailable: ${r.unavailable}`);
    expect(r.envelope.model.startsWith(config.JEV_MODEL)).toBe(true);
    expect(Object.keys(r.answers).sort()).toEqual([...asked].sort());
    for (const a of Object.values(r.answers)) {
      if (a.type === "noul") expect(a.noul).toBeGreaterThanOrEqual(0);
      else for (const p of Object.values(a.probabilities)) expect(p).toBeLessThanOrEqual(1);
    }
    expect(["accept", "reject", "partial_refund"]).toContain(r.answers.recommended_decision?.choice);
  });

  it("maps an invalid model id to unavailable without throwing (AC-28)", async () => {
    const client = createJevClient(config, { model: "typesafe/jev-0.0", maxRetries: 0 });
    const r = await client.decide(x15State, questionsToAsk("covered"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.unavailable).toMatch(/BadRequest|NotFound|400|404/);
  });

  it("maps a 1 ms timeout to unavailable (AC-28)", async () => {
    const client = createJevClient(config, { timeoutMs: 1, maxRetries: 0 });
    const r = await client.decide(x15State, questionsToAsk("covered"));
    expect(r.ok).toBe(false);
  });

  it("maps an invalid API key to unavailable", async () => {
    const client = createJevClient({ ...config, OPENROUTER_API_KEY: "sk-or-invalid" }, { maxRetries: 0 });
    const r = await client.decide(x15State, questionsToAsk("covered"));
    expect(r.ok).toBe(false);
  });
});

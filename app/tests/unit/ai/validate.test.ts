import { describe, expect, it } from "vitest";
import { buildFallbackProposal, validateProposal } from "@/server/ai/decision-agent";
import { verifyCitations } from "@/server/ai/citations";
import { complaintContext, policies, proposal, returnContext, x15 } from "./fixtures";

const sources = {
  policies: { "polityka-zwrotow": policies.zwroty.text, "polityka-reklamacji": policies.reklamacje.text },
  card: x15.text,
};

describe("validateProposal", () => {
  it("accepts a valid return proposal", () => {
    expect(validateProposal(proposal(), returnContext())).toEqual([]);
  });

  it("flags a decision outside allowedDecisions", () => {
    const v = validateProposal(proposal({ decision: "accept" }), returnContext());
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(/not allowed/);
  });

  it("flags a fabricated quote", () => {
    const p = proposal({
      cited_rules: [{ source: "polityka-zwrotow", ruleId: "Z9", quote: "Zwrot jest mozliwy w ciagu 90 dni bez podania przyczyny" }],
    });
    const v = validateProposal(p, returnContext());
    expect(v.some((x) => /verbatim/.test(x))).toBe(true);
  });

  it("flags a policy quote attributed to the wrong document", () => {
    const p = proposal({
      cited_rules: [{ source: "polityka-reklamacji", ruleId: "Z1", quote: policies.zwroty.rules[0]?.text ?? "" }],
    });
    expect(validateProposal(p, returnContext()).some((x) => /verbatim/.test(x))).toBe(true);
  });

  it("requires at least one policy citation", () => {
    const v = validateProposal(proposal({ cited_rules: [] }), returnContext());
    expect(v.some((x) => /policy document/.test(x))).toBe(true);
  });

  it("requires a card citation when the known issue is covered or not covered", () => {
    const p = proposal({
      decision: "accept",
      reason_category: "battery issue",
      cited_rules: [{ source: "polityka-reklamacji", ruleId: "R3", quote: policies.reklamacje.rules[2]?.text ?? "" }],
    });
    for (const status of ["covered", "not_covered"] as const) {
      const v = validateProposal(p, complaintContext({ knownIssueStatus: status }));
      expect(v.some((x) => /product card/.test(x))).toBe(true);
    }
    expect(validateProposal(p, complaintContext({ knownIssueStatus: "no_known_defect" }))).toEqual([]);
  });

  it("accepts a card citation with a verbatim card sentence", () => {
    const p = proposal({
      decision: "accept",
      reason_category: "battery issue",
      cited_rules: [
        { source: "polityka-reklamacji", ruleId: "R3", quote: policies.reklamacje.rules[2]?.text ?? "" },
        { source: "karta-produktu", ruleId: null, quote: "przyspieszona degradacja ogniwa baterii" },
      ],
    });
    expect(validateProposal(p, complaintContext())).toEqual([]);
  });

  it("flags a reason category from the other case type", () => {
    const v = validateProposal(proposal({ reason_category: "battery issue" }), returnContext());
    expect(v.some((x) => /reason_category/.test(x))).toBe(true);
    const c = validateProposal(
      proposal({ decision: "accept", reason_category: "changed mind" }),
      complaintContext({ knownIssueStatus: "no_known_defect" }),
    );
    expect(c.some((x) => /reason_category/.test(x))).toBe(true);
  });
});

describe("buildFallbackProposal", () => {
  it("uses the fixed decision and lists the rule labels", () => {
    const ctx = returnContext();
    const f = buildFallbackProposal(ctx);
    expect(f.decision).toBe("reject");
    expect(f.cited_rules).toEqual([]);
    expect(f.justification_md).toContain("Dni od zakupu: 15");
    expect(validateProposal(f, ctx).every((v) => !/reason_category|not allowed/.test(v))).toBe(true);
  });

  it("defaults to reject for complaints and accept for returns, within the allowed decisions", () => {
    expect(buildFallbackProposal(complaintContext()).decision).toBe("reject");
    expect(
      buildFallbackProposal(
        returnContext({ constraints: { fixedDecision: null, allowedDecisions: ["accept", "reject"], forcedHumanReasons: [] } }),
      ).decision,
    ).toBe("accept");
    expect(
      buildFallbackProposal(
        complaintContext({ constraints: { fixedDecision: null, allowedDecisions: ["accept"], forcedHumanReasons: [] } }),
      ).decision,
    ).toBe("accept");
  });
});

describe("verifyCitations", () => {
  it("accepts quotes regardless of diacritics, case, markdown and whitespace", () => {
    const r = verifyCitations(
      [
        { source: "polityka-reklamacji", ruleId: "R1", quote: "konsumentowi przysluguje 24-miesieczna\n  gwarancja" },
        { source: "polityka-zwrotow", ruleId: "Z1", quote: "„Konsument może zwrócić towar w ciągu 14 dni”" },
        { source: "karta-produktu", ruleId: null, quote: "Przyspieszona   degradacja ogniwa baterii" },
      ],
      sources,
    );
    expect(r).toEqual({ ok: true, invalid: [] });
  });

  it("rejects fabricated quotes and a card citation without a card", () => {
    const fake = { source: "polityka-zwrotow" as const, ruleId: null, quote: "Zwrot w ciagu 30 dni" };
    const noCard = { source: "karta-produktu" as const, ruleId: null, quote: "degradacja ogniwa baterii" };
    const r = verifyCitations([fake, noCard], { ...sources, card: null });
    expect(r.ok).toBe(false);
    expect(r.invalid).toEqual([fake, noCard]);
  });

  it("is ok for an empty list", () => {
    expect(verifyCitations([], sources).ok).toBe(true);
  });
});

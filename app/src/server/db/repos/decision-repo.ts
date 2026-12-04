import "server-only";
import type { DatabaseSync } from "node:sqlite";
import type { FinalDecision } from "@/domain/types";
import { fromStoredDecision, toStoredDecision, type Decision } from "@/domain/vocabulary";

// Confirm / override (ADR-003 §3.4, §5; PRD AC-45…AC-47). One final decision per case, enforced
// by the primary key; a double click becomes ALREADY_DECIDED.

export type DecisionErrorCode = "ALREADY_DECIDED" | "NOT_PROPOSED" | "NOT_FOUND" | "VALIDATION";

export class DecisionError extends Error {
  constructor(readonly code: DecisionErrorCode, message: string) {
    super(message);
    this.name = "DecisionError";
  }
}

export type DecisionAction =
  | { action: "confirm" }
  | { action: "override"; decision: Decision; justification: string };

export class DecisionRepo {
  constructor(private readonly db: DatabaseSync) {}

  decide(caseId: string, input: DecisionAction): FinalDecision {
    const decidedAt = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const c = this.db.prepare("SELECT status FROM cases WHERE id = ?").get(caseId) as { status: string } | undefined;
      if (!c) throw new DecisionError("NOT_FOUND", "case not found");
      const existing = this.db.prepare("SELECT 1 FROM final_decisions WHERE case_id = ?").get(caseId);
      if (existing || c.status === "decided") throw new DecisionError("ALREADY_DECIDED", "already decided");
      if (c.status !== "proposed") throw new DecisionError("NOT_PROPOSED", "case has no proposal");
      const p = this.db.prepare("SELECT decision FROM proposals WHERE case_id = ?").get(caseId) as
        | { decision: string }
        | undefined;
      if (!p) throw new DecisionError("NOT_PROPOSED", "case has no proposal");

      let result: FinalDecision;
      if (input.action === "confirm") {
        result = { decision: fromStoredDecision(p.decision), source: "ai", justification: null, decidedAt };
      } else {
        const justification = input.justification.trim();
        if (justification.length < 10) throw new DecisionError("VALIDATION", "justification shorter than 10 characters");
        result = { decision: input.decision, source: "human", justification, decidedAt };
      }
      this.db
        .prepare(
          "INSERT INTO final_decisions (case_id, decision, decision_source, override_justification, decided_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(caseId, toStoredDecision(result.decision), result.source, result.justification, decidedAt);
      this.db.prepare("UPDATE cases SET status = 'decided', updated_at = ? WHERE id = ?").run(decidedAt, caseId);
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      if (e instanceof Error && /UNIQUE|PRIMARY KEY/i.test(e.message)) {
        throw new DecisionError("ALREADY_DECIDED", "already decided");
      }
      throw e;
    }
  }
}

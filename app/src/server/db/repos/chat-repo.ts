import "server-only";
import type { DatabaseSync } from "node:sqlite";

// Stored AI SDK UIMessages (ADR-002 §3.3, AI-04). Order is kept by `seq`.

export interface StoredUIMessage {
  id: string;
  role: "user" | "assistant" | "system";
  parts: unknown[];
  metadata?: unknown;
}

export class ChatRepo {
  constructor(private readonly db: DatabaseSync) {}

  list(caseId: string): StoredUIMessage[] {
    const rows = this.db
      .prepare("SELECT message_json FROM chat_messages WHERE case_id = ? ORDER BY seq, created_at")
      .all(caseId) as { message_json: string }[];
    return rows.map((r) => JSON.parse(r.message_json) as StoredUIMessage);
  }

  count(caseId: string): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE case_id = ?").get(caseId) as { n: number }).n);
  }

  /** Appends messages in one transaction (TAC-002-03: one user + one assistant per completed turn). */
  append(caseId: string, messages: StoredUIMessage[]): void {
    const t = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const { next } = this.db
        .prepare("SELECT COALESCE(MAX(seq), -1) + 1 AS next FROM chat_messages WHERE case_id = ?")
        .get(caseId) as { next: number };
      const ins = this.db.prepare(
        "INSERT INTO chat_messages (id, case_id, role, message_json, created_at, seq) VALUES (?, ?, ?, ?, ?, ?)",
      );
      messages.forEach((m, i) => ins.run(m.id, caseId, m.role, JSON.stringify(m), t, Number(next) + i));
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}

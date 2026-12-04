import "server-only";
import type { DatabaseSync } from "node:sqlite";
import type { AuditEntry } from "@/domain/types";

// sql_audit_log + analytics_sessions (ADR-003 §3.4, ADR-004 §3.3). Written on appWrite.

export interface AuditInput {
  sessionId: string;
  question: string | null;
  sqlText: string | null;
  attempt: number;
  outcome: AuditEntry["outcome"];
  rowCount: number | null;
  durationMs: number | null;
  errorText: string | null;
}

interface AuditRow {
  id: number;
  session_id: string;
  question: string | null;
  sql_text: string | null;
  attempt: number;
  outcome: AuditEntry["outcome"];
  row_count: number | null;
  duration_ms: number | null;
  error_text: string | null;
  created_at: string;
}

export class AuditRepo {
  constructor(private readonly db: DatabaseSync) {}

  ensureSession(sessionId: string): void {
    this.db
      .prepare("INSERT OR IGNORE INTO analytics_sessions (id, created_at) VALUES (?, ?)")
      .run(sessionId, new Date().toISOString());
  }

  record(e: AuditInput): number {
    const r = this.db
      .prepare(
        `INSERT INTO sql_audit_log (session_id, question, sql_text, attempt, outcome, row_count, duration_ms, error_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(e.sessionId, e.question, e.sqlText, e.attempt, e.outcome, e.rowCount, e.durationMs, e.errorText, new Date().toISOString());
    return Number(r.lastInsertRowid);
  }

  list(sessionId: string): AuditEntry[] {
    const rows = this.db
      .prepare("SELECT * FROM sql_audit_log WHERE session_id = ? ORDER BY id")
      .all(sessionId) as unknown as AuditRow[];
    return rows.map((r) => ({
      id: Number(r.id),
      sessionId: r.session_id,
      question: r.question,
      sqlText: r.sql_text,
      attempt: Number(r.attempt),
      outcome: r.outcome,
      rowCount: r.row_count === null ? null : Number(r.row_count),
      durationMs: r.duration_ms === null ? null : Number(r.duration_ms),
      errorText: r.error_text,
      createdAt: r.created_at,
    }));
  }

  /** SQL texts of successful (or truncated) queries created at/after `sinceIso`, in order. */
  successfulSqlSince(sessionId: string, sinceIso: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT sql_text FROM sql_audit_log
         WHERE session_id = ? AND outcome IN ('success', 'truncated') AND created_at >= ? AND sql_text IS NOT NULL
         ORDER BY id`,
      )
      .all(sessionId, sinceIso) as { sql_text: string }[];
    return rows.map((r) => r.sql_text);
  }

  count(sessionId: string): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM sql_audit_log WHERE session_id = ?").get(sessionId) as { n: number }).n);
  }
}

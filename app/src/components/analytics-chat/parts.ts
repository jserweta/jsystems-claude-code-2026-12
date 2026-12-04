import { pl } from "@/lib/i18n/pl";
import type { RunSqlOutput } from "@/server/analytics/agent";

/** Table cell text: null becomes a dash (ADR-005 §3.3 ResultTable). */
export function formatCell(v: string | number | null): string {
  return v === null ? "—" : String(v);
}

/** One-line note for a failed runSql output, or null when a table should render. */
export function runSqlNote(output: RunSqlOutput): string | null {
  if (output.ok) return null;
  switch (output.outcome) {
    case "rejected":
      return pl.analytics.rejected;
    case "timeout":
      return output.error;
    case "retry_limit":
      return pl.analytics.retryLimit;
    default:
      return pl.analytics.sqlError;
  }
}

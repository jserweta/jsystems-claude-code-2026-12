import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pl } from "@/lib/i18n/pl";
import type { RunSqlOutput } from "@/server/analytics/agent";
import { formatCell } from "./parts";

type Success = Extract<RunSqlOutput, { ok: true }>;

/** Result of a runSql call as a horizontally scrollable table (ADR-005 §3.3). */
export function ResultTable({ output }: { output: Success }) {
  if (output.rows.length === 0) {
    return <p className="text-sm text-text-muted">{pl.analytics.emptyResult}</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              {output.columns.map((c, i) => (
                <TableHead key={i}>{c}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {output.rows.map((row, r) => (
              <TableRow key={r}>
                {row.map((v, i) => (
                  <TableCell key={i} className={typeof v === "number" ? "text-right tabular-nums" : undefined}>
                    {formatCell(v)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-text-muted">{pl.analytics.rowsCount(output.rowCount)}</p>
      {output.notice && <p className="text-xs text-text-muted">{output.notice}</p>}
    </div>
  );
}

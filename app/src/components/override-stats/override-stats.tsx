import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pl } from "@/lib/i18n/pl";
import type { OverrideRow, OverrideStats as Stats } from "@/server/analytics/overrides";

function categoryLabel(raw: string): string {
  return (pl.reasonCategory as Record<string, string>)[raw] ?? raw;
}

function StatsTable({ label, firstColumn, rows }: { label: string; firstColumn: string; rows: { key: string; name: string; row: OverrideRow }[] }) {
  const c = pl.analytics.columns;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-text-primary">{label}</h3>
      <div className="overflow-x-auto">
        <Table aria-label={label} className="text-xs">
          <TableHeader>
            <TableRow>
              <TableHead className="whitespace-normal align-bottom">{firstColumn}</TableHead>
              <TableHead className="whitespace-normal align-bottom text-right">{c.total}</TableHead>
              <TableHead className="whitespace-normal align-bottom text-right">{c.human}</TableHead>
              <TableHead className="whitespace-normal align-bottom text-right">{c.rate}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ key, name, row }) => (
              <TableRow key={key}>
                <TableCell>{name}</TableCell>
                <TableCell className="text-right tabular-nums">{row.total}</TableCell>
                <TableCell className="text-right tabular-nums">{row.human}</TableCell>
                <TableCell className="text-right tabular-nums">{pl.analytics.pct(row.ratePct)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Override statistics (AC-62): how often managers changed the AI decision. Server component. */
export function OverrideStats({ stats }: { stats: Stats }) {
  const empty = stats.byCategory.length === 0 && stats.byProduct.length === 0;
  return (
    <section aria-labelledby="override-stats-title" className="flex flex-col gap-4">
      <h2 id="override-stats-title" className="text-lg font-semibold text-text-primary">
        {pl.analytics.overridesTitle}
      </h2>
      {empty ? (
        <p className="text-sm text-text-muted">{pl.analytics.overridesEmpty}</p>
      ) : (
        <>
          <StatsTable
            label={pl.analytics.overridesByCategory}
            firstColumn={pl.analytics.columns.category}
            rows={stats.byCategory.map((r) => ({ key: r.reasonCategory, name: categoryLabel(r.reasonCategory), row: r }))}
          />
          <StatsTable
            label={pl.analytics.overridesByProduct}
            firstColumn={pl.analytics.columns.product}
            rows={stats.byProduct.map((r) => ({ key: `${r.productId ?? "none"}-${r.productName}`, name: r.productName, row: r }))}
          />
        </>
      )}
    </section>
  );
}

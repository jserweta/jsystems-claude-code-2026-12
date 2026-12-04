import "server-only";
import type { DatabaseSync } from "node:sqlite";

// Override statistics (ADR-004 §3.5, PRD AC-62): fixed parameterized queries, no model involved.

export interface OverrideRow {
  total: number;
  human: number;
  ratePct: number;
}
export interface OverrideStats {
  byCategory: (OverrideRow & { reasonCategory: string })[];
  byProduct: (OverrideRow & { productId: number | null; productName: string })[];
}

const rate = (human: number, total: number) => (total === 0 ? 0 : Math.round((human / total) * 1000) / 10);
const order = <T extends OverrideRow>(rows: T[]) => rows.sort((a, b) => b.ratePct - a.ratePct || b.total - a.total);

export function overrideStats(appRead: DatabaseSync, labRead: DatabaseSync, noOrderLabel: string, unknownCategoryLabel: string): OverrideStats {
  const byCategory = (
    appRead
      .prepare(
        `SELECT COALESCE(c.reason_category, '') AS reasonCategory, COUNT(*) AS total,
                SUM(CASE WHEN f.decision_source = 'human' THEN 1 ELSE 0 END) AS human
           FROM final_decisions f JOIN cases c ON c.id = f.case_id
          GROUP BY COALESCE(c.reason_category, '')`,
      )
      .all() as { reasonCategory: string; total: number; human: number }[]
  ).map((r) => ({
    reasonCategory: r.reasonCategory || unknownCategoryLabel,
    total: Number(r.total),
    human: Number(r.human),
    ratePct: rate(Number(r.human), Number(r.total)),
  }));

  const productRows = appRead
    .prepare(
      `SELECT c.product_id AS productId, c.order_id AS orderId, COUNT(*) AS total,
              SUM(CASE WHEN f.decision_source = 'human' THEN 1 ELSE 0 END) AS human
         FROM final_decisions f JOIN cases c ON c.id = f.case_id
        GROUP BY CASE WHEN c.order_id IS NULL THEN NULL ELSE c.product_id END`,
    )
    .all() as { productId: number | null; orderId: number | null; total: number; human: number }[];
  const nameStmt = labRead.prepare("SELECT name FROM products WHERE id = ?");
  const byProduct = productRows.map((r) => {
    const withoutOrder = r.orderId === null || r.productId === null;
    const name = withoutOrder ? null : ((nameStmt.get(Number(r.productId)) as { name: string } | undefined)?.name ?? null);
    return {
      productId: withoutOrder ? null : Number(r.productId),
      // Without an order → the "no order" group; a product id with no name row → show the id.
      productName: withoutOrder ? noOrderLabel : (name ?? `#${r.productId}`),
      total: Number(r.total),
      human: Number(r.human),
      ratePct: rate(Number(r.human), Number(r.total)),
    };
  });
  return { byCategory: order(byCategory), byProduct: order(byProduct) };
}

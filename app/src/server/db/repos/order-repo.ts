import "server-only";
import type { DatabaseSync } from "node:sqlite";
import { addCalendarMonths } from "@/domain/dates";
import type { HistoryLine, OrderItem } from "@/domain/types";
import type { OrderStatus } from "@/domain/vocabulary";

// Parameterized reads on lab.db (read-only) and app.db (ADR-003 §3.7). No string-built SQL.

export interface OrderLookup {
  order: { id: number; date: string; status: OrderStatus; customerId: number };
  items: OrderItem[];
  customerId: number;
  customerCases12m: number;
}

export interface ProductRow {
  id: number;
  name: string;
  category: string;
  supplier: string;
}

export class OrderRepo {
  constructor(
    private readonly lab: DatabaseSync,
    private readonly app: DatabaseSync | null = null,
  ) {}

  getOrder(orderId: number, businessDate: string, excludeCaseId?: string): OrderLookup | null {
    const o = this.lab
      .prepare("SELECT id, customer_id, order_date, status FROM orders WHERE id = ?")
      .get(orderId) as { id: number; customer_id: number; order_date: string; status: OrderStatus } | undefined;
    if (!o) return null;
    const items = this.getItems(orderId);
    return {
      order: { id: o.id, date: o.order_date, status: o.status, customerId: o.customer_id },
      items,
      customerId: o.customer_id,
      customerCases12m: new HistoryRepo(this.lab, this.app).count12m(o.customer_id, businessDate, excludeCaseId),
    };
  }

  getItems(orderId: number, limit = 20): OrderItem[] {
    return (
      this.lab
        .prepare(
          `SELECT oi.id AS itemId, oi.product_id AS productId, p.name AS name, p.category AS category,
                  oi.quantity AS quantity, oi.unit_price AS unitPrice
             FROM order_items oi JOIN products p ON p.id = oi.product_id
            WHERE oi.order_id = ? ORDER BY oi.id LIMIT ?`,
        )
        .all(orderId, limit) as unknown as OrderItem[]
    ).map((r) => ({ ...r, unitPrice: Number(r.unitPrice), quantity: Number(r.quantity) }));
  }

  getProduct(productId: number): ProductRow | null {
    return (
      (this.lab.prepare("SELECT id, name, category, supplier FROM products WHERE id = ?").get(productId) as
        | ProductRow
        | undefined) ?? null
    );
  }

  /** Distinct product categories for the form select (ADR-003 §3.7). */
  categories(): string[] {
    return (this.lab.prepare("SELECT DISTINCT category FROM products ORDER BY category").all() as { category: string }[]).map(
      (r) => r.category,
    );
  }
}

export class HistoryRepo {
  constructor(
    private readonly lab: DatabaseSync,
    private readonly app: DatabaseSync | null = null,
  ) {}

  /** Window [businessDate − 12 months, businessDate) (ADR-003 §3.7). */
  static window(businessDate: string): { from: string; to: string } {
    return { from: addCalendarMonths(businessDate, -12), to: businessDate };
  }

  /** Sample complaints/returns in the window + the customer's app cases that are proposed or decided. */
  count12m(customerId: number, businessDate: string, excludeCaseId?: string): number {
    const { from, to } = HistoryRepo.window(businessDate);
    const sample = this.lab
      .prepare(
        `SELECT COUNT(*) AS n FROM complaints c JOIN orders o ON o.id = c.order_id
          WHERE o.customer_id = ? AND c.created_at >= ? AND c.created_at < ?`,
      )
      .get(customerId, from, to) as { n: number };
    let app = 0;
    if (this.app) {
      const r = this.app
        .prepare(
          `SELECT COUNT(*) AS n FROM cases WHERE customer_id = ? AND status IN ('proposed','decided')
             AND id <> ? AND business_date >= ? AND business_date <= ?`,
        )
        .get(customerId, excludeCaseId ?? "", from, to) as { n: number };
      app = Number(r.n);
    }
    return Number(sample.n) + app;
  }

  /** Newest first, at most `limit` lines inside the window (Jev state and agent context). */
  recent(customerId: number, businessDate: string, limit = 5, excludeCaseId?: string): HistoryLine[] {
    const { from, to } = HistoryRepo.window(businessDate);
    const sample = this.lab
      .prepare(
        `SELECT c.type AS type, c.reason_category AS reasonCategory, c.created_at AS createdAt,
                p.name AS productName, c.decision AS decision, c.decision_source AS decisionSource
           FROM complaints c JOIN orders o ON o.id = c.order_id JOIN products p ON p.id = c.product_id
          WHERE o.customer_id = ? AND c.created_at >= ? AND c.created_at < ?
          ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
      )
      .all(customerId, from, to, limit) as Omit<HistoryLine, "source">[];
    const lines: HistoryLine[] = sample.map((r) => ({ ...r, source: "sample" as const }));
    if (this.app) {
      const appRows = this.app
        .prepare(
          `SELECT c.case_type AS type, c.reason_category AS reasonCategory, c.business_date AS createdAt,
                  c.model_text AS productName, f.decision AS decision, f.decision_source AS decisionSource
             FROM cases c LEFT JOIN final_decisions f ON f.case_id = c.id
            WHERE c.customer_id = ? AND c.status IN ('proposed','decided') AND c.id <> ?
              AND c.business_date >= ? AND c.business_date <= ?
            ORDER BY c.created_at DESC LIMIT ?`,
        )
        .all(customerId, excludeCaseId ?? "", from, to, limit) as Omit<HistoryLine, "source">[];
      lines.push(...appRows.map((r) => ({ ...r, source: "app" as const })));
    }
    return lines.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  /** Full history for the chat tool: at most 20 rows, newest first (ADR-002 §3.4). */
  all(customerId: number, limit = 20): HistoryLine[] {
    const rows = this.lab
      .prepare(
        `SELECT c.type AS type, c.reason_category AS reasonCategory, c.created_at AS createdAt,
                p.name AS productName, c.decision AS decision, c.decision_source AS decisionSource
           FROM complaints c JOIN orders o ON o.id = c.order_id JOIN products p ON p.id = c.product_id
          WHERE o.customer_id = ? ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
      )
      .all(customerId, limit) as Omit<HistoryLine, "source">[];
    return rows.map((r) => ({ ...r, source: "sample" as const }));
  }
}

import "server-only";
import type { DatabaseSync } from "node:sqlite";
import { addCalendarMonths, addDays } from "@/domain/dates";
import { REASON_CATEGORIES } from "@/domain/vocabulary";

// Schema description and period definitions for the analytics model (ADR-004 §3.4).

export const LAB_TABLES = ["products", "customers", "orders", "order_items", "complaints"] as const;
export const APP_TABLES = ["cases", "proposals", "final_decisions", "rule_results", "jev_judgments"] as const;

function ddl(db: DatabaseSync, tables: readonly string[]): string[] {
  const stmt = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?");
  return tables.map((t) => String((stmt.get(t) as { sql: string } | undefined)?.sql ?? `-- ${t}: missing`));
}

export function schemaDescription(labRead: DatabaseSync, appRead: DatabaseSync): string {
  return [
    "Database: SQLite. Main schema `main` = sample store data (read-only). Attached schema `app` = cases recorded by this app.",
    "Always qualify app tables as app.<table> (for example app.cases). Main tables may be used unqualified.",
    "",
    "-- main schema",
    ...ddl(labRead, LAB_TABLES),
    "",
    "-- app schema (prefix with app.)",
    ...ddl(appRead, APP_TABLES),
    "",
    "Notes:",
    "- All dates are ISO text (YYYY-MM-DD, timestamps ISO-8601). Compare dates as text; use date() / strftime() only for grouping.",
    "- complaints.type is 'complaint' or 'return'. complaints.decision and app.proposals.decision / app.final_decisions.decision are 'accepted', 'rejected' or 'partial refund'. decision_source is 'ai' or 'human'.",
    `- reason_category values: ${REASON_CATEGORIES.map((c) => `'${c}'`).join(", ")}.`,
    "- orders.status is 'completed', 'cancelled' or 'pending'. products.category: laptop, smartphone, tablet, monitor, headphones, smartwatch, router.",
    "- The sample data spans 2024-07-01 … 2026-06-30. Past complaints decisions are inconsistent: report them as data, never as the correct outcome.",
    "- app.cases.case_type is 'complaint' or 'return'; app.cases.product_id refers to main.products.id; app.cases.status is processing|failed|proposed|decided.",
  ].join("\n");
}

function quarterStart(date: string): string {
  const [y, m] = date.split("-").map(Number) as [number, number];
  const qm = Math.floor((m - 1) / 3) * 3 + 1;
  return `${y}-${String(qm).padStart(2, "0")}-01`;
}

/** Literal date ranges so the model never does date arithmetic (ADR-004 §3.4). */
export function periodDefinitions(businessDate: string) {
  const thisQuarter = quarterStart(businessDate);
  const lastQuarterStart = addCalendarMonths(thisQuarter, -3);
  const thisMonth = `${businessDate.slice(0, 7)}-01`;
  const lastMonthStart = addCalendarMonths(thisMonth, -1);
  return {
    lastQuarter: { from: lastQuarterStart, to: addDays(thisQuarter, -1) },
    lastMonth: { from: lastMonthStart, to: addDays(thisMonth, -1) },
    thisYear: { from: `${businessDate.slice(0, 4)}-01-01`, to: businessDate },
  };
}

export function periodText(businessDate: string): string {
  const p = periodDefinitions(businessDate);
  return [
    `Business date (today): ${businessDate}.`,
    `"ostatni kwartał" = ${p.lastQuarter.from} … ${p.lastQuarter.to} (last full calendar quarter).`,
    `"ostatni miesiąc" = ${p.lastMonth.from} … ${p.lastMonth.to} (last full calendar month).`,
    `"w tym roku" = ${p.thisYear.from} … ${p.thisYear.to}.`,
    "Use these literal dates in SQL (inclusive ranges: created_at >= 'from' AND created_at <= 'to').",
  ].join("\n");
}

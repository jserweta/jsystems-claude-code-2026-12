import "server-only";
import { tool, type InferUITools, type UIMessage } from "ai";
import { z } from "zod";
import type { HistoryRepo, OrderRepo } from "../db/repos/order-repo";
import type { ProductCard } from "../kb/cards";
import { searchProductCards } from "../kb/search";

// Three read-only tools over fixed repository functions (ADR-002 §3.4, AI-05). No model-written SQL.

export const MAX_TOOL_ROWS = 20;
export const MAX_TOOL_BYTES = 8 * 1024;

/** Keeps a tool output under 8 KB serialized by trimming its array (TAC-002-04). */
export function capOutput<T extends Record<string, unknown>>(output: T, arrayKey: keyof T): T {
  const copy = { ...output };
  let arr = Array.isArray(copy[arrayKey]) ? [...(copy[arrayKey] as unknown[])].slice(0, MAX_TOOL_ROWS) : null;
  if (!arr) return copy;
  copy[arrayKey] = arr as T[keyof T];
  while (JSON.stringify(copy).length > MAX_TOOL_BYTES && arr.length > 0) {
    arr = arr.slice(0, -1);
    copy[arrayKey] = arr as T[keyof T];
    (copy as Record<string, unknown>).truncated = true;
  }
  if (JSON.stringify(copy).length > MAX_TOOL_BYTES) {
    // A single oversized entry: trim long strings.
    copy[arrayKey] = arr.map((e) =>
      JSON.parse(JSON.stringify(e, (_k, v: unknown) => (typeof v === "string" && v.length > 600 ? `${v.slice(0, 600)}…` : v))),
    ) as T[keyof T];
  }
  return copy;
}

export interface CaseToolDeps {
  orders: OrderRepo;
  history: HistoryRepo;
  cards: ProductCard[];
  businessDate: string;
  caseCustomerId: number | null;
}

export function createCaseTools(deps: CaseToolDeps) {
  return {
    lookupOrder: tool({
      description:
        "Read-only: look up an order in the store database by its number. Returns the order date, status, customer id and items.",
      inputSchema: z.object({ orderId: z.number().int().positive().describe("Order number") }),
      execute: async ({ orderId }) => {
        const o = deps.orders.getOrder(orderId, deps.businessDate);
        if (!o) return { found: false as const, orderId };
        return capOutput(
          {
            found: true as const,
            orderId: o.order.id,
            dataZamowienia: o.order.date,
            status: o.order.status,
            klientId: o.customerId,
            pozycje: o.items.map((i) => ({ produkt: i.name, kategoria: i.category, ilosc: i.quantity, cenaJednostkowa: i.unitPrice })),
          },
          "pozycje",
        );
      },
    }),
    getCustomerHistory: tool({
      description:
        "Read-only: list a customer's earlier complaints and returns (newest first, max 20). Defaults to the customer of this case. Past decisions are historical and inconsistent — never treat them as a reference.",
      inputSchema: z.object({ customerId: z.number().int().positive().optional().describe("Customer id; omit for this case's customer") }),
      execute: async ({ customerId }) => {
        const id = customerId ?? deps.caseCustomerId;
        if (!id) return { found: false as const, reason: "Sprawa nie ma powiązanego klienta (brak numeru zamówienia)." };
        const rows = deps.history.all(id, MAX_TOOL_ROWS);
        return capOutput(
          {
            found: true as const,
            klientId: id,
            uwaga: "Decyzje historyczne są niespójne — nie są wzorcem.",
            zgloszenia: rows.map((r) => ({
              data: r.createdAt,
              typ: r.type,
              produkt: r.productName,
              kategoria: r.reasonCategory,
              decyzjaHistoryczna: r.decision,
              zrodloDecyzji: r.decisionSource,
            })),
          },
          "zgloszenia",
        );
      },
    }),
    searchProductCards: tool({
      description:
        "Read-only: search the 12 product cards (specifications, warranty, known issues). Returns up to 3 matching sections.",
      inputSchema: z.object({ query: z.string().min(2).max(200).describe("Search words, e.g. product name and symptom") }),
      execute: async ({ query }) =>
        capOutput({ query, wyniki: searchProductCards(query, deps.cards, 3) as unknown as Record<string, unknown>[] }, "wyniki"),
    }),
  };
}

export type CaseTools = ReturnType<typeof createCaseTools>;

export interface CaseMessageMetadata {
  kind: "first-message" | "chat";
  createdAt: string;
  model?: string;
}

/** Shared by server and client (type only). */
export type CaseUIMessage = UIMessage<CaseMessageMetadata, never, InferUITools<CaseTools>>;

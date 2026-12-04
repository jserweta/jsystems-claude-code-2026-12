// Pure form-vs-order comparison for the MismatchHint under each field (PRD AC-07, ADR-005 §3.3).
export interface OrderItemInfo {
  itemId: number;
  productId: number;
  name: string;
  category: string;
  quantity: number;
}

export interface LoadedOrder {
  order: { id: number; date: string; status: string };
  items: OrderItemInfo[];
  customerId: number;
  customerCases12m: number;
  warnings: { code: string; status: string; message: string }[];
}

export interface MismatchInput {
  category: string;
  model: string;
  purchaseDate: string;
  orderItemId: number | null;
}

export type MismatchField = "category" | "model" | "purchaseDate";
export type Mismatches = Partial<Record<MismatchField, { form: string; order: string }>>;

/** The order item the form is compared with: the only item, or the chosen one; none until chosen (AC-04). */
export function resolveOrderItem(order: LoadedOrder | null, orderItemId: number | null): OrderItemInfo | null {
  if (!order) return null;
  if (order.items.length === 1) return order.items[0] ?? null;
  return order.items.find((i) => i.itemId === orderItemId) ?? null;
}

export function computeMismatches(form: MismatchInput, order: LoadedOrder | null): Mismatches {
  const item = resolveOrderItem(order, form.orderItemId);
  if (!order || !item) return {};
  const result: Mismatches = {};
  if (form.category !== "" && form.category !== item.category) {
    result.category = { form: form.category, order: item.category };
  }
  const model = form.model.trim();
  if (model !== "" && model.toLowerCase() !== item.name.trim().toLowerCase()) {
    result.model = { form: model, order: item.name };
  }
  if (form.purchaseDate !== "" && form.purchaseDate !== order.order.date) {
    result.purchaseDate = { form: form.purchaseDate, order: order.order.date };
  }
  return result;
}

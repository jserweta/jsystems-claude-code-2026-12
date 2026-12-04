import { pl } from "@/lib/i18n/pl";
import { getRepos } from "@/server/db/repos";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/orders/{orderId} (ADR-003 §5, PRD AC-03…AC-06).
export async function GET(_req: Request, ctx: RouteContext<"/api/orders/[orderId]">) {
  const { orderId } = await ctx.params;
  if (!/^\d{1,12}$/.test(orderId) || Number(orderId) <= 0) {
    return jsonError(400, "INVALID_ORDER_ID", pl.errors.invalidOrderId);
  }
  const { orders, config } = getRepos();
  const found = orders.getOrder(Number(orderId), config.BUSINESS_DATE);
  if (!found) return jsonError(404, "ORDER_NOT_FOUND", pl.form.orderNotFound);
  const warnings =
    found.order.status === "completed"
      ? []
      : [
          {
            code: "ORDER_NOT_COMPLETED",
            status: found.order.status,
            message: pl.form.orderStatusWarning(pl.rules.values.orderStatus[found.order.status]),
          },
        ];
  return Response.json(
    {
      order: { id: found.order.id, date: found.order.date, status: found.order.status },
      items: found.items.map(({ itemId, productId, name, category, quantity }) => ({
        itemId,
        productId,
        name,
        category,
        quantity,
      })),
      customerId: found.customerId,
      customerCases12m: found.customerCases12m,
      warnings,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

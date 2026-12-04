import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/orders/[orderId]/route";
import { closeAllConnections } from "@/server/db/connections";
import { useAppDataDir } from "../../support/app-env";

beforeAll(() => {
  useAppDataDir("orders-route-");
});
afterAll(() => closeAllConnections());

async function call(orderId: string) {
  const res = await GET(new Request(`http://test/api/orders/${orderId}`), {
    params: Promise.resolve({ orderId }),
  } as RouteContext<"/api/orders/[orderId]">);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("GET /api/orders/{id} (AC-03…AC-06)", () => {
  it("returns a one-item order with prefill data", async () => {
    const { status, body } = await call("4903");
    expect(status).toBe(200);
    expect(body.order).toEqual({ id: 4903, date: "2026-06-17", status: "completed" });
    expect(body.items).toEqual([{ itemId: 6687, productId: 1, name: "Nexon X15", category: "laptop", quantity: 1 }]);
    expect(body.warnings).toEqual([]);
    expect(typeof body.customerCases12m).toBe("number");
  });

  it("returns 3 items for order 27", async () => {
    const { body } = await call("27");
    expect((body.items as unknown[]).length).toBe(3);
  });

  it("warns about cancelled order 15", async () => {
    const { body } = await call("15");
    expect(body.warnings).toEqual([expect.objectContaining({ code: "ORDER_NOT_COMPLETED", status: "cancelled" })]);
  });

  it("404 with the PRD message for an unknown order", async () => {
    const { status, body } = await call("999999");
    expect(status).toBe(404);
    expect(body.error).toEqual({ code: "ORDER_NOT_FOUND", message: "Nie znaleziono zamówienia o tym numerze" });
  });

  it("400 for a non-numeric id", async () => {
    expect((await call("abc")).status).toBe(400);
    expect((await call("0")).status).toBe(400);
  });
});

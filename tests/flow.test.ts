import { beforeAll, describe, expect, it } from "vitest";
import { desc, eq } from "drizzle-orm";

// Full order lifecycle against an in-memory database, with mock payment and rider.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.PAYMONGO_SECRET_KEY;
delete process.env.LALAMOVE_API_KEY;

const { getDb, schema } = await import("@/db");
const { processInbound } = await import("@/lib/conversation");
const orders = await import("@/lib/orders");

async function lastOrder() {
  const db = await getDb();
  const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
  return o;
}
async function outbox(customerExt: string) {
  const db = await getDb();
  const [c] = await db.select().from(schema.customers).where(eq(schema.customers.externalId, customerExt));
  const msgs = await db.select().from(schema.messages).where(eq(schema.messages.customerId, c.id)).orderBy(schema.messages.id);
  return msgs.filter((m) => m.direction === "out").map((m) => m.text);
}

describe("order lifecycle", () => {
  beforeAll(async () => {
    await getDb(); // migrate + seed
  });

  it("chat → order → pay → shops → rider → delivered", async () => {
    const who = { channel: "web" as const, externalId: "test-customer-1" };
    await processInbound({ ...who, text: "hi! 2 adobo, isang kilo bigas at 1 dozen eggs" });
    await processInbound({ ...who, text: "checkout" });
    let replies = await processInbound({ ...who, text: "Blk 5 Lot 2, Purok 3, Ususan" });
    expect(replies.join()).toContain("Total:");
    replies = await processInbound({ ...who, text: "oo" });
    expect(replies.join()).toMatch(/Order PB-[A-Z0-9]{6} is placed/);

    let order = await lastOrder();
    expect(order.status).toBe("awaiting_payment");
    expect(order.paymentUrl).toContain(`/pay/${order.code}?ref=mock_`);

    await orders.markPaid({ orderId: order.id });
    await orders.markPaid({ orderId: order.id }); // webhook retry: no double message
    order = await lastOrder();
    expect(order.status).toBe("paid");
    expect((await outbox(who.externalId)).filter((t) => t.startsWith("Payment received")).length).toBe(1);

    const stops = await orders.stopsWithMerchants(order.id);
    expect(stops).toHaveLength(2);
    // Wrong shop can't touch another shop's stop
    expect((await orders.updateStop(stops[1].merchantId, stops[0].id, "accept")).ok).toBe(false);

    await orders.updateStop(stops[0].merchantId, stops[0].id, "accept");
    expect((await lastOrder()).status).toBe("preparing");
    await orders.updateStop(stops[0].merchantId, stops[0].id, "ready");
    expect((await lastOrder()).status).toBe("preparing"); // still waiting for the 2nd shop
    await orders.updateStop(stops[1].merchantId, stops[1].id, "ready");
    order = await lastOrder();
    expect(order.status).toBe("rider_booked");
    expect(order.deliveryRef).toMatch(/^mock_dlv_/);

    expect(await orders.updateDelivery({ orderId: order.id }, "picked_up")).toBe(true);
    expect(await orders.updateDelivery({ orderId: order.id }, "delivered")).toBe(true);
    expect(await orders.updateDelivery({ orderId: order.id }, "delivered")).toBe(false);
    expect((await lastOrder()).status).toBe("delivered");

    const texts = await outbox(who.externalId);
    expect(texts.some((t) => t.includes("rider is on the way"))).toBe(true);
    expect(texts.at(-1)).toContain("has been delivered");

    replies = await processInbound({ ...who, text: "status" });
    expect(replies.join()).toContain("delivered");
  });

  it("a shop that can't fulfil triggers a partial refund", async () => {
    const who = { channel: "web" as const, externalId: "test-customer-2" };
    await processInbound({ ...who, text: "address: 12 Sampaguita St, Wawa" });
    await processInbound({ ...who, text: "1 kare kare and 1 extension cord" });
    await processInbound({ ...who, text: "checkout" });
    await processInbound({ ...who, text: "oo" });
    let order = await lastOrder();
    await orders.markPaid({ orderId: order.id });
    const stops = await orders.stopsWithMerchants(order.id);
    const hardware = stops.find((s) => s.merchant.slug === "tibay-hardware")!;
    const food = stops.find((s) => s.merchant.slug === "aling-nena")!;
    await orders.updateStop(hardware.merchantId, hardware.id, "reject");
    order = await lastOrder();
    expect(order.refundCentavos).toBe(28000);
    expect(order.status).toBe("paid");
    await orders.updateStop(food.merchantId, food.id, "ready");
    expect((await lastOrder()).status).toBe("rider_booked");
  });

  it("cancel removes an unpaid order", async () => {
    const who = { channel: "web" as const, externalId: "test-customer-3" };
    await processInbound({ ...who, text: "address: Unit 5, BGC" });
    await processInbound({ ...who, text: "2 iced coffee and 1 ensaymada" });
    await processInbound({ ...who, text: "checkout" });
    await processInbound({ ...who, text: "yes" });
    const replies = await processInbound({ ...who, text: "cancel" });
    expect(replies.join()).toContain("is cancelled");
    expect((await lastOrder()).status).toBe("cancelled");
  });
});

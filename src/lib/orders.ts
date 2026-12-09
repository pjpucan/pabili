import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { Quote } from "@/agent/types";
import { getDb, schema } from "@/db";
import type { OrderStatus, StopStatus } from "@/db/schema";
import { bookDelivery } from "@/lib/delivery";
import { formatPeso } from "@/lib/money";
import { sendToCustomer } from "@/lib/notify";
import { createPaymentLink } from "@/lib/payments";

// Order lifecycle:
// awaiting_payment → paid → preparing → rider_booked → picked_up → delivered
// (or cancelled). Each shop's part of the order is a stop: pending → accepted → ready
// (or rejected). The rider is booked once every remaining stop is ready.

export const PAYMENT_WINDOW_MIN = 30;

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode(): string {
  let s = "PB-";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}

export type OrderRow = typeof schema.orders.$inferSelect;

export async function placeOrder(
  customerId: number,
  where: { address: string; area: string; lat: number; lng: number },
  quote: Quote,
): Promise<OrderRow> {
  const db = await getDb();
  const code = newCode();
  const link = await createPaymentLink({
    orderCode: code,
    totalCentavos: quote.totalCentavos,
    description: quote.stops.map((s) => `${s.merchantName}: ${s.lines.map((l) => `${l.qty}x ${l.name}`).join(", ")}`).join(" | "),
  });

  const [order] = await db
    .insert(schema.orders)
    .values({
      code,
      customerId,
      status: "awaiting_payment",
      subtotalCentavos: quote.subtotalCentavos,
      serviceFeeCentavos: quote.serviceFeeCentavos,
      deliveryFeeCentavos: quote.deliveryFeeCentavos,
      totalCentavos: quote.totalCentavos,
      address: where.address,
      area: where.area,
      lat: where.lat,
      lng: where.lng,
      distanceKm: quote.distanceKm,
      paymentProvider: link.provider,
      paymentRef: link.ref,
      paymentUrl: link.url,
    })
    .returning();

  for (const stop of quote.stops) {
    const [s] = await db
      .insert(schema.orderStops)
      .values({ orderId: order.id, merchantId: stop.merchantId, subtotalCentavos: stop.subtotalCentavos })
      .returning();
    await db.insert(schema.orderLines).values(
      stop.lines.map((l) => ({
        orderId: order.id,
        stopId: s.id,
        itemId: l.itemId,
        name: l.name,
        unit: l.unit,
        qty: l.qty,
        unitPriceCentavos: l.unitPriceCentavos,
        lineTotalCentavos: l.lineTotalCentavos,
      })),
    );
  }
  return order;
}

async function setStatus(orderId: number, status: OrderStatus, extra: Partial<OrderRow> = {}) {
  const db = await getDb();
  await db.update(schema.orders).set({ ...extra, status }).where(eq(schema.orders.id, orderId));
}

/** Cancels orders that were never paid within the payment window. */
export async function expireUnpaidOrders(): Promise<void> {
  const db = await getDb();
  const cutoff = new Date(Date.now() - PAYMENT_WINDOW_MIN * 60 * 1000);
  const stale = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.status, "awaiting_payment"), lt(schema.orders.createdAt, cutoff)));
  for (const o of stale) {
    await setStatus(o.id, "cancelled");
    await sendToCustomer(o.customerId, `Order ${o.code} was cancelled because it wasn't paid within ${PAYMENT_WINDOW_MIN} minutes. Just message me to order again.`);
  }
}

export async function getOrderByCode(code: string) {
  const db = await getDb();
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.code, code.toUpperCase()));
  return order ?? null;
}

/** Marks an order paid. Safe to call more than once (webhooks retry). */
export async function markPaid(where: { orderId?: number; paymentRef?: string }): Promise<OrderRow | null> {
  const db = await getDb();
  const cond = where.orderId ? eq(schema.orders.id, where.orderId) : eq(schema.orders.paymentRef, where.paymentRef ?? "");
  const [order] = await db.select().from(schema.orders).where(cond);
  if (!order) return null;
  if (order.status !== "awaiting_payment") return order;
  const [updated] = await db
    .update(schema.orders)
    .set({ status: "paid", paidAt: new Date() })
    .where(and(eq(schema.orders.id, order.id), eq(schema.orders.status, "awaiting_payment")))
    .returning();
  if (!updated) return order; // another request got there first
  const stops = await stopsWithMerchants(order.id);
  await sendToCustomer(
    order.customerId,
    `Payment received, salamat! Order ${order.code} (${formatPeso(order.totalCentavos)}) has been sent to ${stops.map((s) => s.merchant.name).join(" and ")}. I'll message you when a rider is on the way.`,
  );
  return updated;
}

export async function cancelLatestUnpaid(customerId: number): Promise<string> {
  const db = await getDb();
  const [order] = await db
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.customerId, customerId), eq(schema.orders.status, "awaiting_payment")))
    .orderBy(desc(schema.orders.id))
    .limit(1);
  if (!order) {
    const [paid] = await db
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.customerId, customerId), inArray(schema.orders.status, ["paid", "preparing", "rider_booked", "picked_up"])))
      .orderBy(desc(schema.orders.id))
      .limit(1);
    return paid
      ? `Order ${paid.code} is already paid and being prepared, so I can't cancel it here. Please call us if there's a problem.`
      : "There's nothing to cancel. Your cart is empty.";
  }
  await setStatus(order.id, "cancelled");
  return `Order ${order.code} is cancelled. You weren't charged.`;
}

const STATUS_TEXT: Record<OrderStatus, string> = {
  awaiting_payment: "waiting for payment",
  paid: "paid, waiting for the shops to accept",
  preparing: "being prepared by the shops",
  rider_booked: "ready, and a rider is on the way to pick it up",
  picked_up: "picked up, and the rider is on the way to you",
  delivered: "delivered",
  cancelled: "cancelled",
};

export async function statusText(customerId: number): Promise<string> {
  await expireUnpaidOrders();
  const db = await getDb();
  const recent = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.customerId, customerId))
    .orderBy(desc(schema.orders.id))
    .limit(3);
  const active = recent.filter((o) => o.status !== "delivered" && o.status !== "cancelled");
  const list = active.length ? active : recent.slice(0, 1);
  if (!list.length) return "You don't have any orders yet. Tell me what you'd like to order!";
  return list
    .map((o) => {
      let line = `Order ${o.code} (${formatPeso(o.totalCentavos - o.refundCentavos)}): ${STATUS_TEXT[o.status]}.`;
      if (o.status === "awaiting_payment" && o.paymentUrl) line += `\nPay here: ${o.paymentUrl}`;
      if ((o.status === "rider_booked" || o.status === "picked_up") && o.deliveryTrackingUrl) line += `\nTrack: ${o.deliveryTrackingUrl}`;
      return line;
    })
    .join("\n\n");
}

export async function stopsWithMerchants(orderId: number) {
  const db = await getDb();
  const rows = await db
    .select({ stop: schema.orderStops, merchant: schema.merchants })
    .from(schema.orderStops)
    .innerJoin(schema.merchants, eq(schema.orderStops.merchantId, schema.merchants.id))
    .where(eq(schema.orderStops.orderId, orderId))
    .orderBy(schema.orderStops.id);
  return rows.map((r) => ({ ...r.stop, merchant: r.merchant }));
}

export async function orderLines(orderId: number) {
  const db = await getDb();
  return db.select().from(schema.orderLines).where(eq(schema.orderLines.orderId, orderId)).orderBy(schema.orderLines.id);
}

export type StopAction = "accept" | "ready" | "reject";

/** A shop accepts, finishes or can't fulfil its part of an order. */
export async function updateStop(merchantId: number, stopId: number, action: StopAction): Promise<{ ok: boolean; message: string }> {
  const db = await getDb();
  const [row] = await db
    .select({ stop: schema.orderStops, order: schema.orders, merchant: schema.merchants })
    .from(schema.orderStops)
    .innerJoin(schema.orders, eq(schema.orderStops.orderId, schema.orders.id))
    .innerJoin(schema.merchants, eq(schema.orderStops.merchantId, schema.merchants.id))
    .where(and(eq(schema.orderStops.id, stopId), eq(schema.orderStops.merchantId, merchantId)));
  if (!row) return { ok: false, message: "Order not found." };
  const { stop, order, merchant } = row;
  if (order.status !== "paid" && order.status !== "preparing") {
    return { ok: false, message: `This order is ${STATUS_TEXT[order.status]}; it can't be changed.` };
  }

  const allowed: Record<StopAction, StopStatus[]> = {
    accept: ["pending"],
    ready: ["pending", "accepted"],
    reject: ["pending", "accepted"],
  };
  if (!allowed[action].includes(stop.status)) return { ok: false, message: `Already ${stop.status}.` };

  const next: StopStatus = action === "accept" ? "accepted" : action === "ready" ? "ready" : "rejected";
  const [changed] = await db
    .update(schema.orderStops)
    .set({ status: next, updatedAt: new Date() })
    .where(and(eq(schema.orderStops.id, stop.id), eq(schema.orderStops.status, stop.status)))
    .returning();
  if (!changed) return { ok: false, message: "Someone else just updated this order. Refresh and try again." };

  if (action === "accept" && order.status === "paid") {
    await setStatus(order.id, "preparing");
    await sendToCustomer(order.customerId, `${merchant.name} is now preparing your items for order ${order.code}.`);
  }

  if (action === "reject") {
    const lines = await db.select().from(schema.orderLines).where(eq(schema.orderLines.stopId, stop.id));
    const stops = await stopsWithMerchants(order.id);
    const remaining = stops.filter((s) => s.status !== "rejected");
    if (remaining.length === 0) {
      await setStatus(order.id, "cancelled", { refundCentavos: order.totalCentavos });
      await sendToCustomer(
        order.customerId,
        `Sorry, ${merchant.name} can't fulfil order ${order.code}, so it's cancelled. Your full payment of ${formatPeso(order.totalCentavos)} will be refunded.`,
      );
    } else {
      await setStatus(order.id, order.status === "paid" ? "paid" : "preparing", {
        refundCentavos: order.refundCentavos + stop.subtotalCentavos,
      });
      await sendToCustomer(
        order.customerId,
        `Sorry, ${merchant.name} can't fulfil these items in order ${order.code}: ${lines.map((l) => `${l.qty} × ${l.name}`).join(", ")}. ` +
          `${formatPeso(stop.subtotalCentavos)} will be refunded. The rest of your order continues.`,
      );
    }
  }

  if (action === "ready" || action === "reject") await maybeBookRider(order.id);
  return { ok: true, message: "Updated." };
}

/** Books the rider once every shop still in the order has marked its part ready. */
export async function maybeBookRider(orderId: number): Promise<{ booked: boolean; error?: string }> {
  const db = await getDb();
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!order || (order.status !== "paid" && order.status !== "preparing") || order.deliveryRef) return { booked: false };
  const stops = (await stopsWithMerchants(orderId)).filter((s) => s.status !== "rejected");
  if (!stops.length || stops.some((s) => s.status !== "ready")) return { booked: false };

  const [customer] = await db.select().from(schema.customers).where(eq(schema.customers.id, order.customerId));
  try {
    const booking = await bookDelivery({
      orderCode: order.code,
      pickups: stops.map((s) => ({ name: s.merchant.name, phone: s.merchant.phone, address: s.merchant.address, lat: s.merchant.lat, lng: s.merchant.lng })),
      dropoff: { name: customer?.name || "Customer", phone: customer?.phone || "", address: order.address, lat: order.lat, lng: order.lng },
      note: `Deliver to ${order.address}`,
    });
    const [updated] = await db
      .update(schema.orders)
      .set({ status: "rider_booked", deliveryProvider: booking.provider, deliveryRef: booking.ref, deliveryTrackingUrl: booking.trackingUrl })
      .where(and(eq(schema.orders.id, orderId), inArray(schema.orders.status, ["paid", "preparing"])))
      .returning();
    if (!updated) return { booked: false };
    await sendToCustomer(
      order.customerId,
      `Your order ${order.code} is ready and a rider is on the way to pick it up` +
        (stops.length > 1 ? ` from ${stops.length} shops` : "") +
        `.\nTrack it here: ${booking.trackingUrl}`,
    );
    return { booked: true };
  } catch (err) {
    console.error("[orders] rider booking failed", err);
    return { booked: false, error: (err as Error).message };
  }
}

/** Delivery progress from the courier webhook or the admin page. */
export async function updateDelivery(
  where: { orderId?: number; deliveryRef?: string },
  status: "picked_up" | "delivered",
): Promise<boolean> {
  const db = await getDb();
  const cond = where.orderId ? eq(schema.orders.id, where.orderId) : eq(schema.orders.deliveryRef, where.deliveryRef ?? "");
  const [order] = await db.select().from(schema.orders).where(cond);
  if (!order) return false;
  const from: OrderStatus[] = status === "picked_up" ? ["rider_booked"] : ["rider_booked", "picked_up"];
  const [updated] = await db
    .update(schema.orders)
    .set({ status, ...(status === "delivered" ? { deliveredAt: new Date() } : {}) })
    .where(and(eq(schema.orders.id, order.id), inArray(schema.orders.status, from)))
    .returning();
  if (!updated) return false;
  await sendToCustomer(
    order.customerId,
    status === "picked_up"
      ? `The rider has picked up order ${order.code} and is heading to you.`
      : `Order ${order.code} has been delivered. Enjoy, and salamat! Message me anytime to order again.`,
  );
  return true;
}

"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db";
import { isAdmin, merchantFor } from "@/lib/auth";
import { maybeBookRider, markPaid, updateDelivery, updateStop, type StopAction } from "@/lib/orders";
import { safeEqual } from "@/lib/payments";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Demo payment page: only for orders created with the mock provider. */
export async function payMock(form: FormData) {
  const code = s(form, "code").toUpperCase();
  const ref = s(form, "ref");
  const db = await getDb();
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.code, code));
  if (!order || order.paymentProvider !== "mock" || !order.paymentRef || !safeEqual(ref, order.paymentRef)) {
    redirect(`/track/${code}`);
  }
  if (order.status === "awaiting_payment") await markPaid({ orderId: order.id });
  redirect(`/track/${code}?paid=1`);
}

export async function shopStopAction(form: FormData) {
  const slug = s(form, "slug");
  const m = await merchantFor(slug, s(form, "key"));
  if (!m) throw new Error("Not allowed");
  const action = s(form, "action") as StopAction;
  if (!["accept", "ready", "reject"].includes(action)) throw new Error("Bad action");
  await updateStop(m.id, Number(s(form, "stopId")), action);
  revalidatePath(`/shop/${slug}`);
}

export async function shopToggleItem(form: FormData) {
  const slug = s(form, "slug");
  const m = await merchantFor(slug, s(form, "key"));
  if (!m) throw new Error("Not allowed");
  const db = await getDb();
  const id = Number(s(form, "itemId"));
  const [item] = await db.select().from(schema.items).where(and(eq(schema.items.id, id), eq(schema.items.merchantId, m.id)));
  if (item) await db.update(schema.items).set({ inStock: !item.inStock }).where(eq(schema.items.id, id));
  revalidatePath(`/shop/${slug}`);
}

export async function shopToggleOpen(form: FormData) {
  const slug = s(form, "slug");
  const m = await merchantFor(slug, s(form, "key"));
  if (!m) throw new Error("Not allowed");
  const db = await getDb();
  await db.update(schema.merchants).set({ isOpen: !m.isOpen }).where(eq(schema.merchants.id, m.id));
  revalidatePath(`/shop/${slug}`);
}

export async function adminDelivery(form: FormData) {
  if (!isAdmin(s(form, "key"))) throw new Error("Not allowed");
  const orderId = Number(s(form, "orderId"));
  const action = s(form, "action");
  if (action === "picked_up" || action === "delivered") await updateDelivery({ orderId }, action);
  if (action === "book") await maybeBookRider(orderId);
  revalidatePath("/admin");
}

import "server-only";
import { and, eq } from "drizzle-orm";
import { getParser, handleMessage } from "@/agent";
import type { AgentState } from "@/agent/types";
import { getDb, schema } from "@/db";
import { loadCatalog } from "@/lib/catalog";
import { formatPeso } from "@/lib/money";
import { sendToCustomer } from "@/lib/notify";
import { PAYMENT_WINDOW_MIN, cancelLatestUnpaid, placeOrder, statusText } from "@/lib/orders";

type Channel = "web" | "messenger";

export async function getOrCreateCustomer(channel: Channel, externalId: string, name?: string) {
  const db = await getDb();
  const [existing] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.channel, channel), eq(schema.customers.externalId, externalId)));
  if (existing) return existing;
  const [created] = await db
    .insert(schema.customers)
    .values({ channel, externalId, name: name ?? "" })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [again] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.channel, channel), eq(schema.customers.externalId, externalId)));
  return again;
}

// One message at a time per customer, so two quick messages can't both edit
// the cart from the same starting state. (Single server process. With several
// instances, lock the customer row in the database instead.)
const queues = new Map<number, Promise<unknown>>();
function serial<T>(key: number, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  queues.set(key, next);
  void next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  });
  return next;
}

/** Handles one incoming customer message end to end and sends the replies. */
export async function processInbound(input: { channel: Channel; externalId: string; text: string; name?: string }): Promise<string[]> {
  const text = input.text.slice(0, 2000);
  const first = await getOrCreateCustomer(input.channel, input.externalId, input.name);

  return serial(first.id, async () => {
    const db = await getDb();
    const now = new Date();
    await db
      .update(schema.customers)
      .set({ lastInboundAt: now, ...(input.name && !first.name ? { name: input.name } : {}) })
      .where(eq(schema.customers.id, first.id));
    const [customer] = await db.select().from(schema.customers).where(eq(schema.customers.id, first.id));
    await db.insert(schema.messages).values({ customerId: customer.id, direction: "in", text });

    const catalog = await loadCatalog();
    const previous = customer.state as AgentState;
    const result = await handleMessage({
      text,
      state: previous,
      customer: { name: customer.name, address: customer.address, area: customer.area, lat: customer.lat, lng: customer.lng },
      catalog,
      parser: getParser(),
    });

    let state = result.state;
    const replies = [...result.replies];
    let where = { address: customer.address, area: customer.area, lat: customer.lat, lng: customer.lng };

    for (const action of result.actions) {
      switch (action.type) {
        case "save_address":
          where = { address: action.address, area: action.area, lat: action.lat, lng: action.lng };
          await db.update(schema.customers).set(where).where(eq(schema.customers.id, customer.id));
          break;
        case "place_order": {
          try {
            const order = await placeOrder(
              customer.id,
              { address: where.address, area: where.area, lat: where.lat!, lng: where.lng! },
              action.quote,
            );
            replies.push(
              `Order ${order.code} is placed. Total: ${formatPeso(order.totalCentavos)}.\n\n` +
                `Pay with GCash, Maya or card here:\n${order.paymentUrl}\n\n` +
                `The shops start once it's paid. The link is good for ${PAYMENT_WINDOW_MIN} minutes.`,
            );
          } catch (err) {
            console.error("[conversation] placing order failed", err);
            state = { ...(previous as AgentState), stage: "confirming" };
            replies.push("Sorry, I couldn't create the payment link just now. Please reply *OO* again in a minute.");
          }
          break;
        }
        case "cancel_unpaid_order":
          replies.push(await cancelLatestUnpaid(customer.id));
          break;
        case "status":
          replies.push(await statusText(customer.id));
          break;
      }
    }

    await db.update(schema.customers).set({ state }).where(eq(schema.customers.id, customer.id));
    for (const r of replies) await sendToCustomer(customer.id, r);
    return replies;
  });
}

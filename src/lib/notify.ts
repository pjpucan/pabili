import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { sendMessengerText } from "@/lib/messenger";

/** Saves an outgoing message and delivers it on the customer's channel. */
export async function sendToCustomer(customerId: number, text: string): Promise<void> {
  const db = await getDb();
  const [customer] = await db.select().from(schema.customers).where(eq(schema.customers.id, customerId));
  if (!customer) return;
  await db.insert(schema.messages).values({ customerId, direction: "out", text });
  if (customer.channel === "messenger") {
    await sendMessengerText(customer.externalId, text, customer.lastInboundAt).catch((err) =>
      console.error("[notify] messenger send failed", err),
    );
  }
  // Web chat customers see it on their next poll of /api/chat.
}

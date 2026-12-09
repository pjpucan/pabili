import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { config } from "@/lib/config";
import { markPaid } from "@/lib/orders";
import { verifyPaymongoSignature } from "@/lib/payments";

// PayMongo webhook. Register <APP_URL>/api/webhooks/paymongo for the
// "checkout_session.payment.paid" event and put its secret in PAYMONGO_WEBHOOK_SECRET.

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyPaymongoSignature(raw, req.headers.get("paymongo-signature"), config.paymongo.webhookSecret)) {
    return new Response("Bad signature", { status: 401 });
  }
  const event = JSON.parse(raw) as {
    data?: { id?: string; attributes?: { type?: string; data?: { id?: string } } };
  };
  const type = event.data?.attributes?.type;
  const sessionId = event.data?.attributes?.data?.id;
  if (type === "checkout_session.payment.paid" && sessionId) {
    const db = await getDb();
    const fresh = await db
      .insert(schema.processedEvents)
      .values({ id: `paymongo:${event.data?.id ?? sessionId}`, source: "paymongo" })
      .onConflictDoNothing()
      .returning();
    if (fresh.length) await markPaid({ paymentRef: sessionId });
  }
  return NextResponse.json({ ok: true });
}

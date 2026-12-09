import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { config } from "@/lib/config";
import { processInbound } from "@/lib/conversation";
import { extractMessengerEvents, verifyMessengerSignature } from "@/lib/messenger";

// Facebook Messenger webhook. Set the callback URL to <APP_URL>/api/messenger/webhook
// and subscribe the Page to "messages" and "messaging_postbacks".

export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = config.messenger.verifyToken;
  if (token && url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === token) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyMessengerSignature(raw, req.headers.get("x-hub-signature-256"), config.messenger.appSecret)) {
    return new Response("Bad signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const db = await getDb();
  for (const ev of extractMessengerEvents(payload)) {
    // Messenger can deliver the same message twice; handle each mid once.
    const fresh = await db
      .insert(schema.processedEvents)
      .values({ id: `messenger:${ev.mid}`, source: "messenger" })
      .onConflictDoNothing()
      .returning();
    if (!fresh.length) continue;
    try {
      await processInbound({ channel: "messenger", externalId: ev.psid, text: ev.text });
    } catch (err) {
      console.error("[messenger] failed to handle message", err);
    }
  }
  return NextResponse.json({ ok: true });
}

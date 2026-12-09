import { createHmac } from "node:crypto";
import { config } from "@/lib/config";
import { safeEqual } from "@/lib/payments";

// Facebook Messenger channel (Messenger Platform Send API + webhooks).

/** Checks X-Hub-Signature-256: "sha256=" + HMAC-SHA256(app secret, raw body). */
export function verifyMessengerSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  return safeEqual(header.slice(7), expected);
}

/** Splits long replies into Messenger-sized chunks (max 2000 characters), on line breaks when possible. */
export function chunkText(text: string, max = 2000): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest) out.push(rest);
  return out;
}

export interface MessengerEvent {
  psid: string;
  text: string;
  mid: string;
}

/** Pulls plain text messages out of a webhook payload; ignores echoes, reads and reactions. */
export function extractMessengerEvents(payload: unknown): MessengerEvent[] {
  const events: MessengerEvent[] = [];
  const body = payload as { object?: string; entry?: { messaging?: Record<string, any>[] }[] };
  if (body?.object !== "page" || !Array.isArray(body.entry)) return events;
  for (const entry of body.entry) {
    for (const m of entry.messaging ?? []) {
      const psid = m?.sender?.id;
      if (!psid || m?.message?.is_echo) continue;
      const text: string | undefined =
        m?.message?.quick_reply?.payload ?? m?.message?.text ?? m?.postback?.payload ?? m?.postback?.title;
      const mid: string = m?.message?.mid ?? `${psid}:${m?.timestamp ?? Date.now()}`;
      if (typeof text === "string" && text.trim()) events.push({ psid: String(psid), text: text.trim(), mid });
    }
  }
  return events;
}

/**
 * Sends a text to a Messenger user. Messenger only allows normal messages
 * within 24 hours of the user's last message; outside that window this logs
 * and skips (see README for message tags / one-time notifications).
 */
export async function sendMessengerText(psid: string, text: string, lastInboundAt: Date | null): Promise<boolean> {
  const token = config.messenger.pageToken;
  if (!token) {
    console.warn("[messenger] MESSENGER_PAGE_TOKEN not set; reply not sent:", text.slice(0, 80));
    return false;
  }
  if (!lastInboundAt || Date.now() - lastInboundAt.getTime() > 24 * 3600 * 1000) {
    console.warn(`[messenger] outside the 24-hour window for ${psid}; update not sent`);
    return false;
  }
  for (const chunk of chunkText(text)) {
    const res = await fetch(
      `https://graph.facebook.com/${config.messenger.graphVersion}/me/messages?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: { id: psid }, messaging_type: "RESPONSE", message: { text: chunk } }),
      },
    );
    if (!res.ok) {
      console.error("[messenger] send failed", res.status, await res.text().catch(() => ""));
      return false;
    }
  }
  return true;
}

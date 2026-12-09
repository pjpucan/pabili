import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";

// Payment links. "mock" works offline: the link opens a demo page with a Pay
// button. "paymongo" creates a real PayMongo Checkout Session (GCash, Maya,
// QR Ph, cards); PayMongo then calls /api/webhooks/paymongo when it's paid.

export interface PaymentLinkInput {
  orderCode: string;
  totalCentavos: number;
  description: string;
}

export interface PaymentLink {
  provider: "mock" | "paymongo";
  ref: string;
  url: string;
}

export async function createPaymentLink(input: PaymentLinkInput): Promise<PaymentLink> {
  if (config.paymentProvider === "paymongo") return createPaymongoCheckout(input);
  const ref = `mock_${randomBytes(8).toString("hex")}`;
  return { provider: "mock", ref, url: `${config.appUrl}/pay/${input.orderCode}?ref=${ref}` };
}

async function createPaymongoCheckout(input: PaymentLinkInput): Promise<PaymentLink> {
  const auth = Buffer.from(`${config.paymongo.secretKey}:`).toString("base64");
  const res = await fetch("https://api.paymongo.com/v1/checkout_sessions", {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      data: {
        attributes: {
          line_items: [{ name: `Order ${input.orderCode}`, amount: input.totalCentavos, currency: "PHP", quantity: 1 }],
          payment_method_types: ["gcash", "paymaya", "qrph", "card"],
          description: input.description.slice(0, 255),
          reference_number: input.orderCode,
          send_email_receipt: false,
          show_description: true,
          show_line_items: true,
          success_url: `${config.appUrl}/track/${input.orderCode}?paid=1`,
          cancel_url: `${config.appUrl}/track/${input.orderCode}`,
        },
      },
    }),
  });
  const body = (await res.json().catch(() => null)) as {
    data?: { id: string; attributes: { checkout_url: string } };
    errors?: { detail: string }[];
  } | null;
  if (!res.ok || !body?.data) {
    throw new Error(`PayMongo error ${res.status}: ${body?.errors?.map((e) => e.detail).join("; ") ?? "no details"}`);
  }
  return { provider: "paymongo", ref: body.data.id, url: body.data.attributes.checkout_url };
}

/**
 * Checks the Paymongo-Signature header: "t=<timestamp>,te=<test sig>,li=<live sig>".
 * The signature is HMAC-SHA256 of "<timestamp>.<raw body>" with the webhook secret.
 */
export function verifyPaymongoSignature(rawBody: string, header: string | null, secret: string, nowSec = Date.now() / 1000): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > 600) return false; // reject replays older than 10 min
  const expected = createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
  return [parts.te, parts.li].some((sig) => !!sig && safeEqual(sig, expected));
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

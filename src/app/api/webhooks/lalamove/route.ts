import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { safeEqual } from "@/lib/payments";
import { updateDelivery } from "@/lib/orders";

// Lalamove webhook. Register <APP_URL>/api/webhooks/lalamove?token=<LALAMOVE_WEBHOOK_TOKEN>
// in the Lalamove partner portal. The token in the URL is the check here; add
// Lalamove's own signature check from their docs before going live.

export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const expected = config.lalamove.webhookToken;
  if (!expected || !safeEqual(token, expected)) return new Response("Forbidden", { status: 403 });

  const body = (await req.json().catch(() => null)) as {
    eventType?: string;
    data?: { order?: { orderId?: string; status?: string } };
  } | null;
  const orderId = body?.data?.order?.orderId;
  const status = body?.data?.order?.status;
  if (body?.eventType === "ORDER_STATUS_CHANGED" && orderId) {
    if (status === "PICKED_UP") await updateDelivery({ deliveryRef: orderId }, "picked_up");
    if (status === "COMPLETED") await updateDelivery({ deliveryRef: orderId }, "delivered");
  }
  // Always 200 so Lalamove doesn't keep retrying events we don't use.
  return NextResponse.json({ ok: true });
}

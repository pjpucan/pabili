import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { config } from "@/lib/config";

// Rider booking. "mock" pretends a rider was booked; the admin page moves the
// order to picked up / delivered. "lalamove" books a real motorcycle rider
// through the Lalamove v3 API (sandbox by default) with every shop as a pickup
// stop and the customer as the last stop.

export interface DeliveryStop {
  name: string;
  phone: string;
  address: string;
  lat: number;
  lng: number;
}

export interface DeliveryBooking {
  provider: "mock" | "lalamove";
  ref: string;
  trackingUrl: string;
  /** What the courier charges us, when known. */
  costCentavos: number | null;
}

export async function bookDelivery(input: {
  orderCode: string;
  pickups: DeliveryStop[];
  dropoff: DeliveryStop;
  note: string;
}): Promise<DeliveryBooking> {
  if (config.deliveryProvider === "lalamove") return bookLalamove(input);
  return {
    provider: "mock",
    ref: `mock_dlv_${randomBytes(6).toString("hex")}`,
    trackingUrl: `${config.appUrl}/track/${input.orderCode}`,
    costCentavos: null,
  };
}

/** Lalamove v3 request signature: HMAC-SHA256 of "time\r\nMETHOD\r\npath\r\n\r\nbody". */
export function lalamoveSignature(secret: string, time: string, method: string, path: string, body: string): string {
  return createHmac("sha256", secret).update(`${time}\r\n${method}\r\n${path}\r\n\r\n${body}`).digest("hex");
}

async function lalamove<T>(method: "POST" | "GET", path: string, data?: unknown): Promise<T> {
  const body = data ? JSON.stringify({ data }) : "";
  const time = String(Date.now());
  const sig = lalamoveSignature(config.lalamove.apiSecret, time, method, path, body);
  const res = await fetch(`${config.lalamove.baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `hmac ${config.lalamove.apiKey}:${time}:${sig}`,
      Market: "PH",
      "Request-ID": randomUUID(),
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body || undefined,
  });
  const json = (await res.json().catch(() => null)) as { data?: T; errors?: { message?: string; id?: string }[] } | null;
  if (!res.ok || !json?.data) {
    throw new Error(`Lalamove ${path} ${res.status}: ${json?.errors?.map((e) => e.message ?? e.id).join("; ") ?? "no details"}`);
  }
  return json.data;
}

/** Lalamove wants E.164 numbers: 09171234567 → +639171234567. */
export function toE164(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.startsWith("63")) return `+${digits}`;
  if (digits.startsWith("0")) return `+63${digits.slice(1)}`;
  return `+63${digits}`;
}

async function bookLalamove(input: {
  orderCode: string;
  pickups: DeliveryStop[];
  dropoff: DeliveryStop;
  note: string;
}): Promise<DeliveryBooking> {
  const stops = [...input.pickups, input.dropoff];
  const quote = await lalamove<{
    quotationId: string;
    stops: { stopId: string }[];
    priceBreakdown?: { total?: string };
  }>("POST", "/v3/quotations", {
    serviceType: "MOTORCYCLE",
    language: "en_PH",
    stops: stops.map((s) => ({ coordinates: { lat: String(s.lat), lng: String(s.lng) }, address: s.address })),
    item: { quantity: "1", weight: "LESS_THAN_3_KG", categories: ["FOOD_DELIVERY"], handlingInstructions: ["KEEP_UPRIGHT"] },
    isRouteOptimized: false,
  });

  const [first, ...rest] = quote.stops;
  const order = await lalamove<{ orderId: string; shareLink?: string }>("POST", "/v3/orders", {
    quotationId: quote.quotationId,
    sender: { stopId: first.stopId, name: input.pickups[0].name, phone: toE164(input.pickups[0].phone || config.lalamove.senderPhone) },
    recipients: rest.map((s, i) => {
      const stop = stops[i + 1];
      return {
        stopId: s.stopId,
        name: stop.name,
        phone: toE164(stop.phone || config.lalamove.senderPhone),
        remarks: i + 1 === stops.length - 1 ? `${input.orderCode}. ${input.note}`.slice(0, 1000) : `Pickup for ${input.orderCode}`,
      };
    }),
    isPODEnabled: false,
    metadata: { orderCode: input.orderCode },
  });

  const total = Number(quote.priceBreakdown?.total);
  return {
    provider: "lalamove",
    ref: order.orderId,
    trackingUrl: order.shareLink || `${config.appUrl}/track/${input.orderCode}`,
    costCentavos: Number.isFinite(total) ? Math.round(total * 100) : null,
  };
}

import { distanceKm } from "./areas";
import type { CartLine, Catalog, Quote, QuoteStop } from "./types";

// All prices come from the catalog and these rules, never from the AI model.

export const PRICING = {
  /** Service fee: 5% of the food/goods subtotal, at least ₱15, at most ₱60. */
  serviceFeeRate: 0.05,
  serviceFeeMin: 1500,
  serviceFeeMax: 6000,
  /** Delivery: ₱49 covers the first 3 km of the route. */
  deliveryBase: 4900,
  deliveryBaseKm: 3,
  /** ₱8 for each km after that. */
  deliveryPerKm: 800,
  /** ₱25 for each extra shop the rider has to stop at. */
  extraStopFee: 2500,
  /** Straight-line distance × this ≈ road distance. */
  roadFactor: 1.3,
  /** Orders whose route is longer than this are refused. */
  maxRouteKm: 10,
  /** Smallest order accepted. */
  minSubtotal: 10000,
  maxQtyPerLine: 50,
};

export interface QuoteError {
  error: "empty" | "too_far" | "below_minimum" | "unavailable";
  message: string;
}

/**
 * Builds the price for a cart delivered to (lat, lng).
 * Route: rider starts at the shop farthest from the customer, visits the
 * others in order of decreasing distance, then drops off.
 */
export function quoteCart(cart: CartLine[], catalog: Catalog, lat: number, lng: number): Quote | QuoteError {
  if (cart.length === 0) return { error: "empty", message: "Your cart is empty." };

  const stopsByMerchant = new Map<number, QuoteStop>();
  for (const line of cart) {
    const item = catalog.items.find((i) => i.id === line.itemId);
    const merchant = item && catalog.merchants.find((m) => m.id === item.merchantId);
    if (!item || !merchant) continue;
    if (!item.inStock || !merchant.isOpen) {
      return {
        error: "unavailable",
        message: !merchant.isOpen
          ? `${merchant.name} just closed, so ${item.name} can't be ordered right now.`
          : `${item.name} from ${merchant.name} just ran out.`,
      };
    }
    let stop = stopsByMerchant.get(merchant.id);
    if (!stop) {
      stop = { merchantId: merchant.id, merchantName: merchant.name, lines: [], subtotalCentavos: 0 };
      stopsByMerchant.set(merchant.id, stop);
    }
    const lineTotal = item.priceCentavos * line.qty;
    stop.lines.push({
      itemId: item.id,
      name: item.name,
      unit: item.unit,
      qty: line.qty,
      unitPriceCentavos: item.priceCentavos,
      lineTotalCentavos: lineTotal,
    });
    stop.subtotalCentavos += lineTotal;
  }
  const stops = [...stopsByMerchant.values()];
  if (stops.length === 0) return { error: "empty", message: "Your cart is empty." };

  const subtotal = stops.reduce((s, x) => s + x.subtotalCentavos, 0);
  if (subtotal < PRICING.minSubtotal) {
    return { error: "below_minimum", message: `The minimum order is ₱${PRICING.minSubtotal / 100}.` };
  }

  const routeKm = routeDistanceKm(
    stops.map((s) => catalog.merchants.find((m) => m.id === s.merchantId)!),
    lat,
    lng,
  );
  if (routeKm > PRICING.maxRouteKm) {
    return { error: "too_far", message: "Sorry, that address is outside our delivery area for these shops." };
  }

  const serviceFee = Math.min(
    PRICING.serviceFeeMax,
    Math.max(PRICING.serviceFeeMin, Math.round((subtotal * PRICING.serviceFeeRate) / 100) * 100),
  );
  const extraKm = Math.max(0, Math.ceil(routeKm - PRICING.deliveryBaseKm));
  const deliveryFee = PRICING.deliveryBase + extraKm * PRICING.deliveryPerKm + (stops.length - 1) * PRICING.extraStopFee;

  return {
    stops,
    subtotalCentavos: subtotal,
    serviceFeeCentavos: serviceFee,
    deliveryFeeCentavos: deliveryFee,
    totalCentavos: subtotal + serviceFee + deliveryFee,
    distanceKm: Math.round(routeKm * 10) / 10,
  };
}

export function routeDistanceKm(points: { lat: number; lng: number }[], lat: number, lng: number): number {
  const ordered = [...points].sort((a, b) => distanceKm(b.lat, b.lng, lat, lng) - distanceKm(a.lat, a.lng, lat, lng));
  let km = 0;
  for (let i = 1; i < ordered.length; i++) {
    km += distanceKm(ordered[i - 1].lat, ordered[i - 1].lng, ordered[i].lat, ordered[i].lng);
  }
  const last = ordered[ordered.length - 1];
  km += distanceKm(last.lat, last.lng, lat, lng);
  return km * PRICING.roadFactor;
}

export function isQuoteError(q: Quote | QuoteError): q is QuoteError {
  return "error" in q;
}

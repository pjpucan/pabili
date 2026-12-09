// Core types for the ordering agent. Everything in src/agent is pure logic:
// no database or network, so it can be unit-tested and reused by any channel
// (web chat, Messenger, Viber, SMS).

export type MerchantKind = "restaurant" | "grocery" | "retail";

export interface CatalogMerchant {
  id: number;
  slug: string;
  name: string;
  kind: MerchantKind;
  aliases: string[];
  address: string;
  lat: number;
  lng: number;
  isOpen: boolean;
}

export interface CatalogItem {
  id: number;
  merchantId: number;
  name: string;
  aliases: string[];
  unit: string;
  priceCentavos: number;
  inStock: boolean;
}

export interface Catalog {
  merchants: CatalogMerchant[];
  items: CatalogItem[];
}

export interface CartLine {
  itemId: number;
  qty: number;
}

/** A pending "which one did you mean?" question. */
export interface PendingChoice {
  qty: number;
  query: string;
  itemIds: number[];
}

export type Stage =
  | "shopping" // building the cart
  | "need_address" // checkout asked, waiting for an address
  | "confirming"; // quote shown, waiting for yes/no

export interface AgentState {
  stage: Stage;
  cart: CartLine[];
  pending?: PendingChoice | null;
}

export interface CustomerInfo {
  name: string;
  address: string;
  area: string;
  lat: number | null;
  lng: number | null;
}

/** What the customer wants, as read by the rules parser or the AI model. */
export type Intent =
  | { type: "order"; lines: RequestedLine[] }
  | { type: "remove"; query: string; itemId?: number }
  | { type: "checkout" }
  | { type: "yes" }
  | { type: "no" }
  | { type: "cancel" }
  | { type: "status" }
  | { type: "menu"; shop?: string }
  | { type: "address"; text: string }
  | { type: "change_address" }
  | { type: "choice"; index: number }
  | { type: "cart" }
  | { type: "greeting" }
  | { type: "help" }
  | { type: "unknown" };

export interface RequestedLine {
  /** What the customer typed for this item, e.g. "chickenjoy" or "kilo ng bigas". */
  query: string;
  qty: number;
  /** Shop the customer named for this item, if any. */
  shop?: string;
  /** Set by the AI parser when it already matched the catalog. Always re-checked. */
  itemId?: number;
}

export interface ParseContext {
  stage: Stage;
  catalog: Catalog;
  hasPendingChoice: boolean;
}

export interface OrderParser {
  name: string;
  parse(text: string, ctx: ParseContext): Promise<Intent>;
}

export interface QuoteLine {
  itemId: number;
  name: string;
  unit: string;
  qty: number;
  unitPriceCentavos: number;
  lineTotalCentavos: number;
}

export interface QuoteStop {
  merchantId: number;
  merchantName: string;
  lines: QuoteLine[];
  subtotalCentavos: number;
}

export interface Quote {
  stops: QuoteStop[];
  subtotalCentavos: number;
  serviceFeeCentavos: number;
  deliveryFeeCentavos: number;
  totalCentavos: number;
  distanceKm: number;
}

/** Side effects the agent asks the app to carry out. */
export type AgentAction =
  | { type: "save_address"; address: string; area: string; lat: number; lng: number }
  | { type: "place_order"; quote: Quote }
  | { type: "cancel_unpaid_order" }
  | { type: "status" };

export interface AgentResult {
  state: AgentState;
  replies: string[];
  actions: AgentAction[];
}

import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

// Money is stored in centavos (integers) everywhere.

export const merchants = pgTable("merchants", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").$type<"restaurant" | "grocery" | "retail">().notNull(),
  /** Extra words customers use for this shop ("aling nena", "carinderia"). */
  aliases: text("aliases").notNull().default(""),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  phone: text("phone").notNull().default(""),
  /** Secret for the shop's dashboard link (prototype auth). */
  dashboardKey: text("dashboard_key").notNull(),
  isOpen: boolean("is_open").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const items = pgTable(
  "items",
  {
    id: serial("id").primaryKey(),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Comma-separated other names: "chickenjoy, manok, fried chicken". */
    aliases: text("aliases").notNull().default(""),
    unit: text("unit").notNull().default("pc"),
    priceCentavos: integer("price_centavos").notNull(),
    inStock: boolean("in_stock").notNull().default(true),
  },
  (t) => [index("items_merchant_idx").on(t.merchantId)],
);

export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    channel: text("channel").$type<"web" | "messenger">().notNull(),
    /** Web: random id in a cookie. Messenger: the page-scoped user id (PSID). */
    externalId: text("external_id").notNull(),
    name: text("name").notNull().default(""),
    phone: text("phone").notNull().default(""),
    address: text("address").notNull().default(""),
    area: text("area").notNull().default(""),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    /** Conversation state for the agent (stage + cart). */
    state: jsonb("state").notNull().default({}),
    lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("customers_channel_ext_idx").on(t.channel, t.externalId)],
);

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    direction: text("direction").$type<"in" | "out">().notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_customer_idx").on(t.customerId, t.id)],
);

export type OrderStatus =
  | "awaiting_payment"
  | "paid"
  | "preparing"
  | "rider_booked"
  | "picked_up"
  | "delivered"
  | "cancelled";

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    status: text("status").$type<OrderStatus>().notNull(),
    subtotalCentavos: integer("subtotal_centavos").notNull(),
    serviceFeeCentavos: integer("service_fee_centavos").notNull(),
    deliveryFeeCentavos: integer("delivery_fee_centavos").notNull(),
    refundCentavos: integer("refund_centavos").notNull().default(0),
    totalCentavos: integer("total_centavos").notNull(),
    address: text("address").notNull(),
    area: text("area").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    distanceKm: doublePrecision("distance_km").notNull(),
    paymentProvider: text("payment_provider").notNull(),
    paymentRef: text("payment_ref"),
    paymentUrl: text("payment_url"),
    deliveryProvider: text("delivery_provider"),
    deliveryRef: text("delivery_ref"),
    deliveryTrackingUrl: text("delivery_tracking_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (t) => [index("orders_customer_idx").on(t.customerId), index("orders_payment_ref_idx").on(t.paymentRef)],
);

export type StopStatus = "pending" | "accepted" | "ready" | "rejected";

/** One order can include several shops; each shop's part is a stop. */
export const orderStops = pgTable(
  "order_stops",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    merchantId: integer("merchant_id")
      .notNull()
      .references(() => merchants.id),
    status: text("status").$type<StopStatus>().notNull().default("pending"),
    subtotalCentavos: integer("subtotal_centavos").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_stops_order_idx").on(t.orderId), index("order_stops_merchant_idx").on(t.merchantId)],
);

export const orderLines = pgTable(
  "order_lines",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    stopId: integer("stop_id")
      .notNull()
      .references(() => orderStops.id, { onDelete: "cascade" }),
    itemId: integer("item_id").references(() => items.id),
    name: text("name").notNull(),
    unit: text("unit").notNull(),
    qty: integer("qty").notNull(),
    unitPriceCentavos: integer("unit_price_centavos").notNull(),
    lineTotalCentavos: integer("line_total_centavos").notNull(),
  },
  (t) => [index("order_lines_order_idx").on(t.orderId)],
);

/** Webhook/event log so repeated deliveries of the same event are ignored. */
export const processedEvents = pgTable("processed_events", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

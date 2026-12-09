import { formatPeso } from "@/lib/money";
import { AREAS, findArea } from "./areas";
import { matchItem, resolveMerchant, scoreItem, suggestions } from "./match";
import { PRICING, isQuoteError, quoteCart } from "./pricing";
import { rulesParser } from "./rules-parser";
import type {
  AgentAction,
  AgentResult,
  AgentState,
  CartLine,
  Catalog,
  CatalogItem,
  CustomerInfo,
  Intent,
  OrderParser,
  Quote,
  RequestedLine,
} from "./types";

// The conversation brain. Takes one customer message plus the saved state and
// returns the replies to send, the new state and any actions (save address,
// place order...). The AI only reads the message; prices, totals and the order
// itself always come from the catalog and this code.

export const EMPTY_STATE: AgentState = { stage: "shopping", cart: [], pending: null };

export interface AgentInput {
  text: string;
  state: AgentState | null | undefined;
  customer: CustomerInfo;
  catalog: Catalog;
  parser?: OrderParser;
}

export async function handleMessage(input: AgentInput): Promise<AgentResult> {
  const state: AgentState = normalizeState(input.state);
  const { catalog, customer } = input;
  const parser = input.parser ?? rulesParser;

  let intent: Intent;
  try {
    intent = await parser.parse(input.text, {
      stage: state.stage,
      catalog,
      hasPendingChoice: !!state.pending,
    });
  } catch {
    intent = await rulesParser.parse(input.text, { stage: state.stage, catalog, hasPendingChoice: !!state.pending });
  }

  const ctx = new Ctx(state, customer, catalog);
  switch (intent.type) {
    case "greeting":
      ctx.reply(
        state.cart.length
          ? `Hi${customer.name ? " " + firstName(customer.name) : ""}! Here's your cart so far:\n${cartText(state.cart, catalog)}\n\nAdd more, or reply *checkout*.`
          : welcomeText(customer.name),
      );
      break;
    case "help":
      ctx.reply(helpText());
      break;
    case "menu":
      ctx.reply(intent.shop ? shopMenuText(intent.shop, catalog) : shopsText(catalog));
      break;
    case "order":
      addLines(ctx, intent.lines);
      break;
    case "choice":
      pickChoice(ctx, intent.index);
      break;
    case "remove":
      removeLine(ctx, intent.query, intent.itemId);
      break;
    case "cart":
      ctx.reply(
        ctx.state.cart.length
          ? `Your cart:\n${cartText(ctx.state.cart, catalog)}\n\nReply *checkout* when you're done.`
          : "Your cart is empty. Tell me what you'd like, e.g. \"2 adobo and 1 kilo rice\".",
      );
      break;
    case "cancel":
      if (ctx.state.cart.length || ctx.state.stage !== "shopping" || ctx.state.pending) {
        ctx.state = { ...EMPTY_STATE };
        ctx.reply("Okay, I cleared your cart. Message me anytime you want to order.");
      } else {
        ctx.act({ type: "cancel_unpaid_order" });
      }
      break;
    case "status":
      ctx.act({ type: "status" });
      break;
    case "checkout":
      checkout(ctx);
      break;
    case "change_address":
      ctx.state.stage = "need_address";
      ctx.reply(askAddressText());
      break;
    case "address":
      saveAddress(ctx, intent.text);
      break;
    case "yes":
      if (ctx.state.stage === "confirming") confirm(ctx);
      else if (ctx.state.cart.length) checkout(ctx);
      else ctx.reply(unknownText());
      break;
    case "no":
      if (ctx.state.stage === "confirming") {
        ctx.state.stage = "shopping";
        ctx.reply("No problem. You can add items, or say \"remove\" and the item. Reply *checkout* when ready.");
      } else ctx.reply(unknownText());
      break;
    default:
      ctx.reply(unknownText());
  }
  return { state: ctx.state, replies: ctx.replies, actions: ctx.actions };
}

class Ctx {
  replies: string[] = [];
  actions: AgentAction[] = [];
  constructor(
    public state: AgentState,
    public customer: CustomerInfo,
    public catalog: Catalog,
  ) {}
  reply(text: string) {
    this.replies.push(text);
  }
  act(action: AgentAction) {
    this.actions.push(action);
  }
}

function normalizeState(s: AgentState | null | undefined): AgentState {
  if (!s || !Array.isArray(s.cart) || !["shopping", "need_address", "confirming"].includes(s.stage)) {
    return { ...EMPTY_STATE, cart: [] };
  }
  return { stage: s.stage, cart: s.cart.map((l) => ({ ...l })), pending: s.pending ?? null };
}

// ---------- cart changes ----------

function addToCart(cart: CartLine[], itemId: number, qty: number) {
  const existing = cart.find((l) => l.itemId === itemId);
  if (existing) existing.qty = Math.min(PRICING.maxQtyPerLine, existing.qty + qty);
  else cart.push({ itemId, qty: Math.min(PRICING.maxQtyPerLine, qty) });
}

function addLines(ctx: Ctx, lines: RequestedLine[]) {
  const { catalog } = ctx;
  const added: { item: CatalogItem; qty: number }[] = [];
  const problems: string[] = [];
  let pendingSet = false;

  for (const line of lines) {
    const shop = resolveMerchant(line.shop, catalog);
    const qty = Math.max(1, Math.min(PRICING.maxQtyPerLine, Math.round(line.qty) || 1));

    // Item picked by the AI: accept it only if it exists, is in the named shop,
    // and the words actually resemble it.
    const aiItem = line.itemId ? catalog.items.find((i) => i.id === line.itemId) : undefined;
    const aiOk = aiItem && (!shop || aiItem.merchantId === shop.id) && scoreItem(line.query, aiItem) >= 0.3;
    const result = aiOk && aiItem ? availability(aiItem, catalog) : matchItem(line.query, catalog, shop);

    switch (result.status) {
      case "found":
        addToCart(ctx.state.cart, result.item.id, qty);
        added.push({ item: result.item, qty });
        break;
      case "ambiguous":
        if (!pendingSet && !ctx.state.pending) {
          ctx.state.pending = { qty, query: line.query, itemIds: result.items.map((i) => i.id) };
          pendingSet = true;
        } else {
          problems.push(`"${line.query}" matches a few items. Send it again after you answer the question below.`);
        }
        break;
      case "unavailable": {
        const m = merchantOf(result.item, catalog);
        problems.push(
          result.reason === "closed"
            ? `${m.name} is closed right now, so I can't add ${result.item.name}.`
            : `${result.item.name} (${m.name}) is out of stock right now.`,
        );
        break;
      }
      case "not_found": {
        const sug = suggestions(line.query, catalog);
        problems.push(
          `I couldn't find "${line.query}"${shop ? ` at ${shop.name}` : ""}.` +
            (sug.length ? ` Did you mean: ${sug.map((s) => s.name).join(", ")}?` : " Type *menu* to see what's available."),
        );
      }
    }
  }

  if (added.length && ctx.state.stage !== "shopping") ctx.state.stage = "shopping";

  const parts: string[] = [];
  if (added.length) {
    parts.push(
      "Added:\n" +
        added.map((a) => `• ${a.qty} × ${a.item.name} (${merchantOf(a.item, catalog).name}) – ${formatPeso(a.item.priceCentavos * a.qty)}`).join("\n"),
    );
  }
  if (problems.length) parts.push(problems.join("\n"));
  if (ctx.state.pending && pendingSet) parts.push(choiceText(ctx.state.pending, catalog));
  if (added.length && !ctx.state.pending) {
    parts.push(`Cart so far: ${formatPeso(cartSubtotal(ctx.state.cart, catalog))} (before fees). Anything else? Reply *checkout* when you're done.`);
  }
  ctx.reply(parts.join("\n\n") || unknownText());
}

function availability(item: CatalogItem, catalog: Catalog) {
  const m = merchantOf(item, catalog);
  if (!m.isOpen) return { status: "unavailable" as const, item, reason: "closed" as const };
  if (!item.inStock) return { status: "unavailable" as const, item, reason: "out_of_stock" as const };
  return { status: "found" as const, item };
}

function pickChoice(ctx: Ctx, index: number) {
  const pending = ctx.state.pending;
  if (!pending) {
    ctx.reply(unknownText());
    return;
  }
  const itemId = pending.itemIds[index - 1];
  const item = itemId ? ctx.catalog.items.find((i) => i.id === itemId) : undefined;
  if (!item) {
    ctx.reply(`Please reply with a number from 1 to ${pending.itemIds.length}.`);
    return;
  }
  ctx.state.pending = null;
  const result = availability(item, ctx.catalog);
  if (result.status !== "found") {
    ctx.reply(`Sorry, ${item.name} just became unavailable.`);
    return;
  }
  addToCart(ctx.state.cart, item.id, pending.qty);
  ctx.state.stage = "shopping";
  ctx.reply(
    `Added ${pending.qty} × ${item.name} (${merchantOf(item, ctx.catalog).name}) – ${formatPeso(item.priceCentavos * pending.qty)}.\n\n` +
      `Cart so far: ${formatPeso(cartSubtotal(ctx.state.cart, ctx.catalog))}. Anything else? Reply *checkout* when you're done.`,
  );
}

function removeLine(ctx: Ctx, query: string, itemId?: number) {
  const { cart } = ctx.state;
  if (!cart.length) {
    ctx.reply("Your cart is already empty.");
    return;
  }
  let best: { line: CartLine; score: number } | null = null;
  for (const line of cart) {
    const item = ctx.catalog.items.find((i) => i.id === line.itemId);
    if (!item) continue;
    const score = itemId === item.id ? 2 : scoreItem(query, item);
    if (!best || score > best.score) best = { line, score };
  }
  if (!best || best.score < 0.5) {
    ctx.reply(`I couldn't find "${query}" in your cart.\n\nYour cart:\n${cartText(cart, ctx.catalog)}`);
    return;
  }
  const item = ctx.catalog.items.find((i) => i.id === best!.line.itemId)!;
  ctx.state.cart = cart.filter((l) => l !== best!.line);
  if (ctx.state.stage === "confirming") ctx.state.stage = "shopping";
  ctx.reply(
    `Removed ${item.name}.` +
      (ctx.state.cart.length ? `\n\nYour cart:\n${cartText(ctx.state.cart, ctx.catalog)}` : " Your cart is now empty."),
  );
}

// ---------- checkout ----------

function checkout(ctx: Ctx) {
  if (ctx.state.pending) {
    ctx.reply("First, " + choiceText(ctx.state.pending, ctx.catalog).replace(/^W/, "w"));
    return;
  }
  if (!ctx.state.cart.length) {
    ctx.reply("Your cart is empty. Tell me what you'd like, e.g. \"2 adobo and 1 kilo rice\".");
    return;
  }
  if (!ctx.customer.address || ctx.customer.lat == null || ctx.customer.lng == null) {
    ctx.state.stage = "need_address";
    ctx.reply(askAddressText());
    return;
  }
  showQuote(ctx);
}

function showQuote(ctx: Ctx) {
  const q = quoteCart(ctx.state.cart, ctx.catalog, ctx.customer.lat!, ctx.customer.lng!);
  if (isQuoteError(q)) {
    ctx.state.stage = "shopping";
    ctx.reply(q.message);
    return;
  }
  ctx.state.stage = "confirming";
  ctx.reply(
    `${quoteText(q)}\n\nDeliver to: ${ctx.customer.address}\n\n` +
      `Reply *OO* to confirm and get the payment link, or *change address*, or keep editing.`,
  );
}

function saveAddress(ctx: Ctx, text: string) {
  const address = text.trim().slice(0, 300);
  const area = findArea(address);
  if (!area) {
    ctx.state.stage = "need_address";
    ctx.reply(
      "I couldn't find the barangay in that address. Please send it again with the barangay, e.g. \"Blk 5 Lot 2, Purok 3, Ususan\".\n\n" +
        `We deliver in Taguig: ${AREAS.slice(0, 8).map((a) => a.name).join(", ")} and more.`,
    );
    return;
  }
  ctx.customer = { ...ctx.customer, address, area: area.name, lat: area.lat, lng: area.lng };
  ctx.act({ type: "save_address", address, area: area.name, lat: area.lat, lng: area.lng });
  if (ctx.state.cart.length) {
    showQuote(ctx);
  } else {
    ctx.state.stage = "shopping";
    ctx.reply(`Got it. I'll deliver to ${address} (${area.name}). What would you like to order?`);
  }
}

function confirm(ctx: Ctx) {
  if (!ctx.customer.address || ctx.customer.lat == null || ctx.customer.lng == null) {
    ctx.state.stage = "need_address";
    ctx.reply(askAddressText());
    return;
  }
  // Price again: stock or opening hours may have changed since the quote.
  const q = quoteCart(ctx.state.cart, ctx.catalog, ctx.customer.lat, ctx.customer.lng);
  if (isQuoteError(q)) {
    ctx.state.stage = "shopping";
    ctx.reply(q.message + " Please update your cart.");
    return;
  }
  ctx.act({ type: "place_order", quote: q });
  ctx.state = { ...EMPTY_STATE, cart: [] };
}

// ---------- text ----------

function merchantOf(item: CatalogItem, catalog: Catalog) {
  return catalog.merchants.find((m) => m.id === item.merchantId)!;
}

export function cartSubtotal(cart: CartLine[], catalog: Catalog): number {
  return cart.reduce((sum, l) => {
    const item = catalog.items.find((i) => i.id === l.itemId);
    return sum + (item ? item.priceCentavos * l.qty : 0);
  }, 0);
}

export function cartText(cart: CartLine[], catalog: Catalog): string {
  const byShop = new Map<number, string[]>();
  for (const l of cart) {
    const item = catalog.items.find((i) => i.id === l.itemId);
    if (!item) continue;
    const list = byShop.get(item.merchantId) ?? [];
    list.push(`  • ${l.qty} × ${item.name} – ${formatPeso(item.priceCentavos * l.qty)}`);
    byShop.set(item.merchantId, list);
  }
  const blocks = [...byShop.entries()].map(([mid, lines]) => {
    const m = catalog.merchants.find((x) => x.id === mid)!;
    return `${m.name}\n${lines.join("\n")}`;
  });
  return `${blocks.join("\n")}\nSubtotal: ${formatPeso(cartSubtotal(cart, catalog))}`;
}

export function quoteText(q: Quote): string {
  const blocks = q.stops.map(
    (s) => `${s.merchantName}\n${s.lines.map((l) => `  • ${l.qty} × ${l.name} – ${formatPeso(l.lineTotalCentavos)}`).join("\n")}`,
  );
  return (
    `Order summary\n${blocks.join("\n")}\n\n` +
    `Items: ${formatPeso(q.subtotalCentavos)}\n` +
    `Delivery (${q.distanceKm} km${q.stops.length > 1 ? `, ${q.stops.length} shops` : ""}): ${formatPeso(q.deliveryFeeCentavos)}\n` +
    `Service fee: ${formatPeso(q.serviceFeeCentavos)}\n` +
    `Total: ${formatPeso(q.totalCentavos)}`
  );
}

function choiceText(p: { query: string; itemIds: number[] }, catalog: Catalog): string {
  const opts = p.itemIds
    .map((id, i) => {
      const item = catalog.items.find((x) => x.id === id);
      return item ? `${i + 1}. ${item.name} – ${formatPeso(item.priceCentavos)} (${merchantOf(item, catalog).name})` : null;
    })
    .filter(Boolean);
  return `Which "${p.query}" do you mean?\n${opts.join("\n")}\nReply with the number.`;
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0];
}

function welcomeText(name: string): string {
  return (
    `Hi${name ? " " + firstName(name) : ""}! I can order for you from nearby restaurants, grocery stores and shops in Taguig, and have it delivered.\n\n` +
    `Just text what you need, like:\n"2 chicken adobo, 1 kilo rice and a dozen eggs"\n\n` +
    `Type *menu* to see the shops.`
  );
}

function helpText(): string {
  return (
    "How it works:\n" +
    "1. Text what you want, from one shop or several: \"2 lechon manok half and 1 coke 1.5L\"\n" +
    "2. Reply *checkout* when done and send your address\n" +
    "3. Confirm, then pay by GCash, Maya or card using the link\n" +
    "4. The shops prepare your order and a rider delivers it\n\n" +
    "Other things you can say: *menu*, *cart*, *remove coke*, *status*, *cancel*, *change address*."
  );
}

function askAddressText(): string {
  return "Where should we deliver? Send your full address with the barangay, e.g. \"Blk 5 Lot 2, Purok 3, Ususan, Taguig\".";
}

function unknownText(): string {
  return "Sorry, I didn't get that. You can say what you want to order (e.g. \"2 adobo and 1 kilo rice\"), or type *menu*, *cart*, *checkout* or *help*.";
}

const KIND_LABEL = { restaurant: "Food", grocery: "Grocery", retail: "Shops" } as const;

export function shopsText(catalog: Catalog): string {
  const groups = (["restaurant", "grocery", "retail"] as const)
    .map((kind) => {
      const ms = catalog.merchants.filter((m) => m.kind === kind);
      if (!ms.length) return null;
      return `${KIND_LABEL[kind]}\n${ms.map((m) => `  • ${m.name}${m.isOpen ? "" : " (closed)"}`).join("\n")}`;
    })
    .filter(Boolean);
  return `Shops you can order from:\n${groups.join("\n")}\n\nType "menu" and the shop name to see its items, e.g. "menu Aling Nena".`;
}

export function shopMenuText(slug: string, catalog: Catalog): string {
  const m = resolveMerchant(slug, catalog);
  if (!m) return shopsText(catalog);
  const items = catalog.items.filter((i) => i.merchantId === m.id);
  return (
    `${m.name}${m.isOpen ? "" : " (closed now)"}\n` +
    items.map((i) => `  • ${i.name} – ${formatPeso(i.priceCentavos)}${i.inStock ? "" : " (sold out)"}`).join("\n")
  );
}

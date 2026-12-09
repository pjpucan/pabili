import { describe, expect, it } from "vitest";
import { handleMessage, EMPTY_STATE } from "@/agent/agent";
import { findArea } from "@/agent/areas";
import { matchItem } from "@/agent/match";
import { PRICING, isQuoteError, quoteCart } from "@/agent/pricing";
import { parseOrderLines, rulesParser } from "@/agent/rules-parser";
import { normalize, takeQuantity } from "@/agent/text";
import type { AgentState, CustomerInfo } from "@/agent/types";
import { seedCatalog } from "@/db/seed-data";

const catalog = seedCatalog();
const byName = (name: string) => catalog.items.find((i) => i.name === name)!;
const noAddress: CustomerInfo = { name: "Peej", address: "", area: "", lat: null, lng: null };
const ususan: CustomerInfo = { name: "Peej", address: "Blk 5 Lot 2, Ususan", area: "Ususan", lat: 14.536, lng: 121.069 };

async function say(text: string, state: AgentState | null = null, customer = noAddress) {
  return handleMessage({ text, state, customer, catalog });
}

describe("text helpers", () => {
  it("reads numbers in English and Filipino", () => {
    expect(takeQuantity("2 adobo")).toEqual({ qty: 2, rest: "adobo" });
    expect(takeQuantity("dalawang adobo")).toEqual({ qty: 2, rest: "adobo" });
    expect(takeQuantity("tatlong coke")).toEqual({ qty: 3, rest: "coke" });
    expect(takeQuantity("coke x3")).toEqual({ qty: 3, rest: "coke" });
    expect(takeQuantity("isang kilo bigas")).toEqual({ qty: 1, rest: "kilo bigas" });
    expect(takeQuantity("dozen eggs")).toEqual({ qty: 1, rest: "dozen eggs" });
    expect(takeQuantity("a coke")).toEqual({ qty: 1, rest: "coke" });
  });
  it("normalizes accents and punctuation but keeps decimals", () => {
    expect(normalize("Piña, Coke 1.5L!")).toBe("pina coke 1.5l");
  });
});

describe("matching", () => {
  it("finds items by alias and with typos", () => {
    expect(matchItem("bigas", catalog)).toMatchObject({ status: "found", item: { name: "Rice (1 kg)" } });
    expect(matchItem("sinigng", catalog)).toMatchObject({ status: "found", item: { name: "Pork Sinigang with rice" } });
    expect(matchItem("itlog", catalog)).toMatchObject({ status: "found", item: { name: "Eggs (1 dozen)" } });
    expect(matchItem("tray ng itlog", catalog)).toMatchObject({ status: "found", item: { name: "Eggs (tray of 30)" } });
    expect(matchItem("coke 1.5", catalog)).toMatchObject({ status: "found", item: { name: "Coke 1.5L" } });
  });
  it("asks when a word fits several items", () => {
    const r = matchItem("lechon manok", catalog);
    expect(r.status).toBe("ambiguous");
  });
  it("reports out-of-stock and closed shops", () => {
    const c = seedCatalog();
    c.items.find((i) => i.name === "Leche Flan")!.inStock = false;
    expect(matchItem("leche flan", c)).toMatchObject({ status: "unavailable", reason: "out_of_stock" });
    c.merchants.find((m) => m.slug === "tibay-hardware")!.isOpen = false;
    expect(matchItem("extension cord", c)).toMatchObject({ status: "unavailable", reason: "closed" });
  });
  it("returns not_found for unknown things", () => {
    expect(matchItem("iphone 17", catalog).status).toBe("not_found");
  });
});

describe("rules parser", () => {
  it("splits a Taglish order into lines", () => {
    const lines = parseOrderLines("pabili po ng 2 adobo, isang kilo bigas at dalawang coke", { catalog });
    expect(lines).toEqual([
      { query: "adobo", qty: 2, shop: undefined },
      { query: "kilo bigas", qty: 1, shop: undefined },
      { query: "coke", qty: 2, shop: undefined },
    ]);
  });
  it("splits items written without commas", () => {
    expect(parseOrderLines("3 sinigang 2 adobo", { catalog }).map((l) => [l.qty, l.query])).toEqual([
      [3, "sinigang"],
      [2, "adobo"],
    ]);
    expect(parseOrderLines("dalawang adobo isang leche flan", { catalog }).map((l) => [l.qty, l.query])).toEqual([
      [2, "adobo"],
      [1, "leche flan"],
    ]);
    expect(parseOrderLines("2 rice 5 kg", { catalog }).map((l) => l.query)).toEqual(["rice 5 kg"]);
  });
  it("keeps a named shop for the lines after it", () => {
    const lines = parseOrderLines("from Aling Nena: 2 adobo, 1 pancit\n1 liempo from mang jun", { catalog });
    expect(lines.map((l) => [l.query, l.shop])).toEqual([
      ["adobo", "aling-nena"],
      ["pancit", "aling-nena"],
      ["liempo", "mang-jun"],
    ]);
  });
  it("recognises commands", async () => {
    const ctx = { stage: "shopping" as const, catalog, hasPendingChoice: false };
    expect((await rulesParser.parse("checkout", ctx)).type).toBe("checkout");
    expect((await rulesParser.parse("yan lang po", ctx)).type).toBe("checkout");
    expect((await rulesParser.parse("menu", ctx)).type).toBe("menu");
    expect(await rulesParser.parse("menu aling rosa", ctx)).toEqual({ type: "menu", shop: "aling-rosa" });
    expect(await rulesParser.parse("tanggalin yung coke", ctx)).toEqual({ type: "remove", query: "coke" });
    expect((await rulesParser.parse("nasaan na order ko", ctx)).type).toBe("status");
    expect((await rulesParser.parse("oo", { ...ctx, stage: "confirming" })).type).toBe("yes");
    expect(await rulesParser.parse("2", { ...ctx, hasPendingChoice: true })).toEqual({ type: "choice", index: 2 });
    expect(await rulesParser.parse("Blk 3 Ususan", { ...ctx, stage: "need_address" })).toEqual({ type: "address", text: "Blk 3 Ususan" });
  });
});

describe("areas", () => {
  it("finds the barangay, preferring the more specific name", () => {
    expect(findArea("Blk 5 Lot 2, Purok 3, Ususan, Taguig")?.name).toBe("Ususan");
    expect(findArea("123 Main St, North Signal Village")?.name).toBe("North Signal Village");
    expect(findArea("Unit 12B, 5th Ave, BGC")?.name).toBe("Fort Bonifacio (BGC)");
    expect(findArea("Makati somewhere")).toBeNull();
  });
});

describe("pricing", () => {
  it("adds service fee, distance delivery fee and extra-stop fee", () => {
    const adobo = byName("Chicken Adobo with rice");
    const rice = byName("Rice (1 kg)");
    const q = quoteCart([{ itemId: adobo.id, qty: 2 }, { itemId: rice.id, qty: 1 }], catalog, 14.536, 121.069);
    if (isQuoteError(q)) throw new Error(q.message);
    expect(q.stops).toHaveLength(2);
    expect(q.subtotalCentavos).toBe(24000 + 5200);
    expect(q.serviceFeeCentavos).toBe(1500); // 5% of ₱292 is under the ₱15 minimum
    expect(q.deliveryFeeCentavos).toBeGreaterThanOrEqual(PRICING.deliveryBase + PRICING.extraStopFee);
    expect(q.totalCentavos).toBe(q.subtotalCentavos + q.serviceFeeCentavos + q.deliveryFeeCentavos);
  });
  it("refuses small orders and far addresses", () => {
    const ice = byName("Ice (1 bag)");
    expect(quoteCart([{ itemId: ice.id, qty: 1 }], catalog, 14.536, 121.069)).toMatchObject({ error: "below_minimum" });
    const kare = byName("Beef Kare-Kare with rice");
    expect(quoteCart([{ itemId: kare.id, qty: 1 }], catalog, 14.65, 121.1)).toMatchObject({ error: "too_far" });
  });
});

describe("conversation", () => {
  it("takes an order across shops, asks for an address, quotes and places it", async () => {
    let r = await say("Hi! pabili po 2 adobo, isang kilo bigas at dozen eggs");
    expect(r.replies[0]).toContain("Added:");
    expect(r.state.cart).toHaveLength(3);

    r = await say("checkout", r.state);
    expect(r.state.stage).toBe("need_address");

    r = await say("Blk 5 Lot 2, Purok 3, Ususan", r.state);
    expect(r.actions[0]).toMatchObject({ type: "save_address", area: "Ususan" });
    expect(r.state.stage).toBe("confirming");
    expect(r.replies[0]).toContain("Total:");

    // the app saves the address, so the next message has it
    r = await say("oo", r.state, ususan);
    expect(r.actions[0].type).toBe("place_order");
    expect(r.state).toEqual({ ...EMPTY_STATE, cart: [] });
  });

  it("asks which one when the order is ambiguous, then accepts a number", async () => {
    let r = await say("1 lechon manok");
    expect(r.state.pending?.itemIds.length).toBeGreaterThan(1);
    expect(r.replies[0]).toContain("Reply with the number");
    r = await say("2", r.state);
    expect(r.state.pending).toBeNull();
    expect(r.state.cart).toHaveLength(1);
  });

  it("merges repeated items and removes on request", async () => {
    let r = await say("2 coke");
    r = await say("1 coke and 3 sardinas", r.state);
    const coke = byName("Coke 1.5L");
    expect(r.state.cart.find((l) => l.itemId === coke.id)?.qty).toBe(3);
    r = await say("remove coke", r.state);
    expect(r.state.cart.map((l) => l.itemId)).not.toContain(coke.id);
  });

  it("explains unknown items and suggests alternatives", async () => {
    const r = await say("2 sinigang na isda");
    // "sinigang" alone matches the pork sinigang well enough to add it
    expect(r.state.cart).toHaveLength(1);
    const r2 = await say("1 cellphone charger");
    expect(r2.state.cart).toHaveLength(0);
    expect(r2.replies[0]).toContain("couldn't find");
  });

  it("goes straight to the quote when the address is already known", async () => {
    let r = await say("1 kare kare and 2 extra rice", null, ususan);
    r = await say("checkout", r.state, ususan);
    expect(r.state.stage).toBe("confirming");
    expect(r.replies[0]).toContain("Deliver to: Blk 5 Lot 2, Ususan");
  });

  it("asks again when the address has no known barangay", async () => {
    let r = await say("1 kare kare", null);
    r = await say("checkout", r.state);
    r = await say("somewhere in Makati", r.state);
    expect(r.state.stage).toBe("need_address");
    expect(r.actions).toHaveLength(0);
  });

  it("re-checks stock when confirming", async () => {
    let r = await say("1 kare kare and 1 leche flan", null, ususan);
    r = await say("checkout", r.state, ususan);
    const c = seedCatalog();
    c.items.find((i) => i.name === "Leche Flan")!.inStock = false;
    r = await handleMessage({ text: "oo", state: r.state, customer: ususan, catalog: c });
    expect(r.actions).toHaveLength(0);
    expect(r.replies[0]).toContain("ran out");
  });

  it("cancel clears the cart, or asks the app to cancel an unpaid order", async () => {
    let r = await say("2 adobo");
    r = await say("cancel", r.state);
    expect(r.state.cart).toHaveLength(0);
    r = await say("cancel", r.state);
    expect(r.actions[0]).toEqual({ type: "cancel_unpaid_order" });
  });

  it("ignores AI item ids that don't fit the words", async () => {
    const fakeParser = {
      name: "fake",
      parse: async () => ({ type: "order" as const, lines: [{ query: "adobo", qty: 1, itemId: byName("Extension Cord (3 m)").id }] }),
    };
    const r = await handleMessage({ text: "adobo", state: null, customer: noAddress, catalog, parser: fakeParser });
    expect(r.state.cart[0].itemId).toBe(byName("Chicken Adobo with rice").id);
  });

  it("falls back to the rules parser when the AI fails", async () => {
    const broken = { name: "broken", parse: async () => { throw new Error("timeout"); } };
    const r = await handleMessage({ text: "2 adobo", state: null, customer: noAddress, catalog, parser: broken });
    expect(r.state.cart[0]).toEqual({ itemId: byName("Chicken Adobo with rice").id, qty: 2 });
  });
});

describe("AI output", () => {
  it("turns the model's tool input into an intent and drops bad fields", async () => {
    const { toIntent } = await import("@/agent/claude-parser");
    expect(toIntent({ intent: "order", lines: [{ query: "adobo", qty: 2, item_id: 1 }, { qty: 1 }] })).toEqual({
      type: "order",
      lines: [{ query: "adobo", qty: 2, itemId: 1, shop: undefined }],
    });
    expect(toIntent({ intent: "order", lines: [{ query: "coke", qty: 999 }] })).toMatchObject({ lines: [{ qty: 50 }] });
    expect(toIntent({ intent: "address" })).toEqual({ type: "unknown" });
    expect(toIntent({ intent: "delete_database" })).toEqual({ type: "unknown" });
    expect(toIntent({ intent: "yes" })).toEqual({ type: "yes" });
  });
});

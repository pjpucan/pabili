import { findMerchantMention, matchItem } from "./match";
import { normalize, takeQuantity, tokens } from "./text";
import type { Intent, OrderParser, ParseContext, RequestedLine } from "./types";

// Offline parser: reads common English/Taglish order messages with patterns.
// Used when no AI key is set, and as the fallback when the AI call fails.

const YES = /^(oo|opo|oho|yes|yep|yup|yeah|sige|sige po|go|go na|confirm|confirmed|ok|okay|okey|k|g|game|tara|tuloy|proceed|sure)( na| po| na po| please)?$/;
const NO = /^(no|nope|hindi|hindi po|ayaw|ayoko|wag|huwag|not yet|mamaya|wait|teka|sandali|edit|change|baguhin)( muna| po| na)?$/;
const CANCEL = /^(cancel|cancel (order|na|lahat|all)|clear|clear cart|wag na lahat|huwag na lahat|ulitin|start over|reset|wag na|huwag na)$/;
const STATUS = /\b(status|nasaan|asan na|nasan na|where is my order|wheres my order|track|tracking|kailan darating|eta)\b/;
const MENU = /^(menu|show menu|ano (ang )?meron|anong meron|ano ang pwede|what do you (have|sell)|what can i order|shops|stores|tindahan|list)\b/;
const HELP = /^(help|tulong|paano|how does this work|how to order|\?)$/;
const GREETING = /^(hi|hello|hey|helo|yo|good (morning|afternoon|evening|day)|magandang (umaga|hapon|gabi)|kumusta|musta|hello po|hi po)\b/;
const CART = /^(cart|my cart|view cart|ano na order ko|laman|show cart|order ko|summary|magkano na)$/;
const CHANGE_ADDRESS = /\b(change|palit|ibang|new|bagong|update)( ng)? address\b|\baddress (change|palit)\b/;
const CHECKOUT = /^(checkout|check out|yan lang|yun lang|iyan lang|iyon lang|ok na yan|ok na|okay na|order na|that'?s all|thats it|that is all|done|tapos na|bayaran|pay|pay now|magkano lahat|total|place order|send order|isend na)( po| na| na po)?$/;
const REMOVE = /^(remove|tanggalin|tanggal|alisin|alis|wag na ang|wag na yung|wag na|huwag na yung|huwag na|bawas|bawasan|delete|cancel)\s+(?:ang |yung |the )?(.+)$/;
const ADDRESS_PREFIX = /^(address|my address is|address ko|deliver to|ihatid sa|dalhin sa|padala sa|dito sa)\s*:?\s+(.+)$/;
const POLITE = /^(pa ?order|paorder|order|pabili|pa bili|pakibili|bili|i want|i would like|id like|can i get|can i have|gusto ko|gusto ko ng|pa deliver|padeliver|add|dagdag|pakidagdag|patake out|i need)\b(\s+(po|ng|ang|nga|sana|of))*/;

// "3 sinigang 2 adobo" → ["3 sinigang", "2 adobo"]: a new number starts a new item,
// unless it is part of a size ("rice 5 kg", "coke 1.5 l").
const NEW_ITEM_AT_NUMBER =
  /\s(?=(?:\d{1,3}|isang|dalawang|tatlong|apat na|limang|anim na|pitong|walong|siyam na|sampung)\s+(?!kg\b|kgs\b|kilos?\b|l\b|liters?\b|litro\b|ml\b|g\b|grams?\b|pcs\b|pieces\b|piraso\b|x\b)[a-z])/i;

function splitLines(text: string): string[] {
  return text
    .split(/\n|,|;|\s+\+\s+|\s+&\s+|\s(?:at|and|tsaka|saka|pati|plus|also|then)\s/i)
    .flatMap((s) => s.split(new RegExp(NEW_ITEM_AT_NUMBER.source, "gi")))
    .map((s) => s.trim())
    .filter(Boolean);
}

function stripGreeting(raw: string): string {
  return raw.replace(
    /^\s*(hi|hello|hey|helo|yo|good (morning|afternoon|evening|day)|magandang (umaga|hapon|gabi)|kumusta|musta)\b[\s,!.]*(po\b)?[\s,!.]*/i,
    "",
  );
}

export function parseOrderLines(text: string, ctx: Pick<ParseContext, "catalog">): RequestedLine[] {
  const lines: RequestedLine[] = [];
  // A shop named once ("from Aling Nena: 2 adobo, 1 sinigang") applies to the following lines.
  let carryShop: string | undefined;
  for (const raw of splitLines(text)) {
    let s = normalize(raw).replace(POLITE, "").trim();
    s = s.replace(/^(po|ng|ang|yung)\s+/, "").replace(/\s+(po|please|pls|salamat)$/, "");
    let shop: string | undefined;
    const mention = findMerchantMention(s, ctx.catalog);
    if (mention) {
      shop = mention.merchant.slug;
      carryShop = shop;
      if (tokens(mention.rest).length > 0) {
        s = mention.rest;
      } else {
        // Only the shop's name is left. It may be the item too ("1 lechon manok").
        const { rest } = takeQuantity(s);
        if (matchItem(rest, ctx.catalog, mention.merchant).status === "not_found") continue; // "from Aling Nena:"
      }
    }
    const { qty, rest } = takeQuantity(s);
    const query = rest.replace(/^(na|ng)\s+/, "").trim();
    if (!query || tokens(query).length === 0) continue;
    lines.push({ query, qty: Math.max(1, qty), shop: shop ?? carryShop });
  }
  return lines;
}

export const rulesParser: OrderParser = {
  name: "rules",
  async parse(text: string, ctx: ParseContext): Promise<Intent> {
    const n = normalize(text);
    if (!n) return { type: "unknown" };

    if (ctx.hasPendingChoice) {
      const m = n.match(/^(?:number |no |#)?(\d)$/);
      if (m) return { type: "choice", index: Number(m[1]) };
    }
    if (ctx.stage === "confirming") {
      if (YES.test(n)) return { type: "yes" };
      if (NO.test(n)) return { type: "no" };
    }
    if (CANCEL.test(n)) return { type: "cancel" };
    if (CHANGE_ADDRESS.test(n)) return { type: "change_address" };
    const addr = text.trim().match(new RegExp(ADDRESS_PREFIX.source, "i"));
    if (addr) return { type: "address", text: addr[2].trim() };
    if (STATUS.test(n)) return { type: "status" };
    if (CART.test(n)) return { type: "cart" };
    if (HELP.test(n)) return { type: "help" };
    const menu = n.match(MENU);
    if (menu) {
      const shop = findMerchantMention(n, ctx.catalog)?.merchant.slug;
      return { type: "menu", shop };
    }
    if (/^menu (ng |ni |of |sa )?/.test(n)) {
      const shop = findMerchantMention(n, ctx.catalog)?.merchant.slug;
      if (shop) return { type: "menu", shop };
    }
    if (CHECKOUT.test(n)) return { type: "checkout" };
    if (ctx.stage === "shopping" && YES.test(n)) return { type: "checkout" };
    const rem = n.match(REMOVE);
    if (rem && rem[2] && !/^(order|na|lahat)$/.test(rem[2])) return { type: "remove", query: rem[2] };

    if (ctx.stage === "need_address") return { type: "address", text: text.trim() };

    const greeting = GREETING.test(n);
    const lines = parseOrderLines(greeting ? stripGreeting(text) : text, ctx);
    if (lines.length > 0) return { type: "order", lines };
    if (greeting) return { type: "greeting" };
    return { type: "unknown" };
  },
};

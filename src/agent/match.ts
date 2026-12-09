import { normalize, tokenMatches, tokens } from "./text";
import type { Catalog, CatalogItem, CatalogMerchant } from "./types";

// Matches what the customer typed ("2 chikenjoy", "kilo ng bigas") to items in
// the catalog. Used for both parsers: the AI's item ids are re-checked here too.

export type MatchResult =
  | { status: "found"; item: CatalogItem }
  | { status: "ambiguous"; items: CatalogItem[] }
  | { status: "unavailable"; item: CatalogItem; reason: "out_of_stock" | "closed" }
  | { status: "not_found" };

const MIN_SCORE = 0.6;
const TIE_MARGIN = 0.08;

/** Finds a shop named in free text. Returns the shop and the text without its name. */
export function findMerchantMention(
  text: string,
  catalog: Catalog,
): { merchant: CatalogMerchant; rest: string } | null {
  const n = ` ${normalize(text)} `;
  let best: { merchant: CatalogMerchant; phrase: string } | null = null;
  for (const m of catalog.merchants) {
    for (const p of [m.name, m.slug.replace(/-/g, " "), ...m.aliases]) {
      const phrase = normalize(p);
      if (phrase.length >= 3 && n.includes(` ${phrase} `) && (!best || phrase.length > best.phrase.length)) {
        best = { merchant: m, phrase };
      }
    }
  }
  if (!best) return null;
  const rest = n
    .replace(new RegExp(`(\\s(from|sa|galing|kay|ni|at|in))?\\s${best.phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s`), " ")
    .replace(/\s(from|sa|galing|kay|ni|at|in)\s*$/, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { merchant: best.merchant, rest };
}

export function resolveMerchant(name: string | undefined, catalog: Catalog): CatalogMerchant | null {
  if (!name) return null;
  const bySlug = catalog.merchants.find((m) => m.slug === name);
  if (bySlug) return bySlug;
  return findMerchantMention(name, catalog)?.merchant ?? null;
}

function scoreNames(queryTokens: string[], queryNorm: string, names: string[]): number {
  let best = 0;
  for (const name of names) {
    const nameNorm = normalize(name);
    if (!nameNorm) continue;
    if (nameNorm === queryNorm) return 1.05;
    const nt = tokens(name);
    if (nt.length === 0) continue;
    const matchedQ = queryTokens.filter((q) => nt.some((t) => tokenMatches(q, t))).length;
    const matchedN = nt.filter((t) => queryTokens.some((q) => tokenMatches(q, t))).length;
    const score = (matchedQ / queryTokens.length) * 0.75 + (matchedN / nt.length) * 0.25;
    if (score > best) best = score;
  }
  return best;
}

export function scoreItem(query: string, item: CatalogItem): number {
  const qt = tokens(query);
  if (qt.length === 0) return 0;
  return scoreNames(qt, qt.join(" "), [item.name, ...item.aliases]);
}

export function matchItem(query: string, catalog: Catalog, merchant?: CatalogMerchant | null): MatchResult {
  const pool = merchant ? catalog.items.filter((i) => i.merchantId === merchant.id) : catalog.items;
  const scored = pool
    .map((item) => ({ item, score: scoreItem(query, item) }))
    .filter((x) => x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return { status: "not_found" };

  const isOpen = (i: CatalogItem) => catalog.merchants.find((m) => m.id === i.merchantId)?.isOpen ?? false;
  const available = scored.filter((x) => x.item.inStock && isOpen(x.item));

  if (available.length === 0) {
    const item = scored[0].item;
    return { status: "unavailable", item, reason: isOpen(item) ? "out_of_stock" : "closed" };
  }

  // An unavailable item that clearly beats every available one is what they meant.
  if (scored[0].score - available[0].score > TIE_MARGIN && scored[0].score >= 1) {
    const item = scored[0].item;
    return { status: "unavailable", item, reason: isOpen(item) ? "out_of_stock" : "closed" };
  }

  const top = available[0].score;
  const close = available.filter((x) => top - x.score <= TIE_MARGIN);
  if (close.length > 1 && top < 1.05) return { status: "ambiguous", items: close.slice(0, 4).map((x) => x.item) };
  return { status: "found", item: available[0].item };
}

/** A few in-stock items whose words overlap the query, for "did you mean" replies. */
export function suggestions(query: string, catalog: Catalog, limit = 3): CatalogItem[] {
  const qt = tokens(query);
  if (qt.length === 0) return [];
  return catalog.items
    .filter((i) => i.inStock)
    .map((item) => ({ item, score: scoreNames(qt, qt.join(" "), [item.name, ...item.aliases]) }))
    .filter((x) => x.score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
}

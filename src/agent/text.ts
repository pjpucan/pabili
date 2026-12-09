// Text helpers for Taglish order messages.

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // ñ → n, é → e
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9.\s-]/g, " ")
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ") // keep decimal points only
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Filler words that carry no item meaning. */
export const STOPWORDS = new Set([
  "ng", "na", "nang", "sa", "ang", "yung", "iyong", "ung", "mga", "po", "pls", "please", "pakibili",
  "pabili", "bili", "order", "paorder", "pa", "gusto", "ko", "ako", "akong", "i", "want", "would",
  "like", "id", "can", "get", "me", "a", "an", "the", "of", "for", "from", "galing", "at", "and", "also",
  "din", "rin", "lang", "naman", "ba", "kay", "ni", "nina", "si", "may", "meron", "isa", "with",
  "x", "pcs", "pc", "piraso", "orders", "pieces", "piece", "some", "to", "go", "dagdag", "add", "pakidagdag",
]);

const WORD_NUMBERS: Record<string, number> = {
  isa: 1, isang: 1, one: 1, a: 1, an: 1,
  dalawa: 2, dalawang: 2, two: 2, dos: 2,
  tatlo: 3, tatlong: 3, three: 3, tres: 3,
  apat: 4, four: 4, kwatro: 4, kuwatro: 4,
  lima: 5, limang: 5, five: 5, singko: 5,
  anim: 6, six: 6, sais: 6,
  pito: 7, pitong: 7, seven: 7, siyete: 7,
  walo: 8, walong: 8, eight: 8, otso: 8,
  siyam: 9, nine: 9, nuwebe: 9,
  sampu: 10, sampung: 10, ten: 10, diyes: 10,
  dosena: 12, dozen: 12,
};

/**
 * Pulls a leading or trailing quantity off a phrase:
 * "2 chickenjoy" → 2, "dalawang adobo" → 2, "coke x3" → 3, "isang kilo bigas" → 1.
 * "dozen" is kept in the query (it is usually part of the product: "eggs dozen").
 */
export function takeQuantity(phrase: string): { qty: number; rest: string } {
  let s = phrase.trim();
  let qty: number | null = null;

  let m = s.match(/^(\d{1,3})\s*(?:x|pcs?|piraso|orders?|pieces?)?\s+(.*)$/);
  if (m) {
    qty = Number(m[1]);
    s = m[2];
  } else {
    m = s.match(/^([a-z]+)\s+(.*)$/);
    const word = m?.[1];
    if (m && word && word in WORD_NUMBERS && word !== "dozen" && word !== "dosena" && word !== "a" && word !== "an") {
      qty = WORD_NUMBERS[word];
      s = m[2].replace(/^na\s+/, "");
    } else if (m && (word === "a" || word === "an")) {
      qty = 1;
      s = m[2];
    }
  }
  if (qty === null) {
    m = s.match(/^(.*?)\s*(?:x\s*(\d{1,3})|(\d{1,3})\s*(?:x|pcs?|piraso|orders?))$/);
    if (m && m[1]) {
      qty = Number(m[2] ?? m[3]);
      s = m[1];
    }
  }
  return { qty: qty ?? 1, rest: s.trim() };
}

export function tokens(s: string): string[] {
  return normalize(s)
    .split(" ")
    .filter((t) => t && !STOPWORDS.has(t));
}

/** Small edit distance, for typos like "chikenjoy" or "bigass". */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    let rowMin = prev[0];
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
      rowMin = Math.min(rowMin, prev[j]);
    }
    if (rowMin > max) return max + 1;
  }
  return prev[b.length];
}

/** True when two tokens are the same word allowing plurals and small typos. */
export function tokenMatches(a: string, b: string): boolean {
  if (a === b) return true;
  const sa = a.replace(/(es|s)$/, "");
  const sb = b.replace(/(es|s)$/, "");
  if (sa.length >= 3 && sa === sb) return true;
  if (a.length >= 4 && b.length >= 4) {
    if (a.startsWith(b) || b.startsWith(a)) return Math.min(a.length, b.length) >= 4;
    return editDistance(a, b, 1) <= 1 || (Math.min(a.length, b.length) >= 7 && editDistance(a, b, 2) <= 2);
  }
  return false;
}

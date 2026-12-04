import "server-only";
import type { ProductCard } from "./cards";

export interface CardSearchHit {
  file: string;
  product: string;
  heading: string;
  text: string;
}

/** Lowercase, strip diacritics (incl. ł), punctuation to spaces. */
export function foldText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ");
}

/** Light stemming for Polish inflection: tokens longer than 5 chars are cut to 5 ("bateria" and "baterii" meet). */
function stem(t: string): string {
  return t.length > 5 ? t.slice(0, 5) : t;
}

function tokens(s: string): string[] {
  return foldText(s)
    .split(/\s+/)
    .filter((t) => t.length >= 3)
    .map(stem);
}

export function searchProductCards(query: string, cards: ProductCard[], limit = 3): CardSearchHit[] {
  const qTokens = [...new Set(tokens(query))];
  if (qTokens.length === 0) return [];
  const scored: { hit: CardSearchHit; score: number; order: number }[] = [];
  let order = 0;
  for (const card of cards) {
    const nameTokens = new Set(tokens(card.productName));
    for (const section of card.sections) {
      const counts = new Map<string, number>();
      for (const t of tokens(`${section.heading} ${section.text}`)) counts.set(t, (counts.get(t) ?? 0) + 1);
      let score = 0;
      for (const t of qTokens) {
        score += Math.min(counts.get(t) ?? 0, 3);
        if (nameTokens.has(t)) score += 2;
      }
      if (score > 0) {
        scored.push({
          hit: { file: card.file, product: card.productName, heading: section.heading, text: section.text },
          score,
          order: order++,
        });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.hit);
}

function normalizeForQuote(s: string): string {
  return foldText(s.replace(/\*\*/g, " ").replace(/^\s*>+/gm, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** Citation check (ADR-001 section 3.8): is the quote a substring of the source after folding. */
export function verifyQuote(quote: string, sourceText: string): boolean {
  const stripped = quote
    .trim()
    .replace(/^[\s"'„”“«»]+|[\s"'„”“«»]+$/g, "")
    .replace(/^(\.{3}|…)+|(\.{3}|…)+$/g, "");
  const q = normalizeForQuote(stripped);
  if (q.length === 0) return false;
  return normalizeForQuote(sourceText).includes(q);
}

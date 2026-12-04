import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { KnownIssueEntrySchema, type KnownIssueEntry } from "@/domain/types";

export interface CardSection {
  heading: string;
  text: string;
}

export interface ProductCard {
  file: string;
  productId: number;
  productName: string;
  text: string;
  sections: CardSection[];
}

const KNOWN_ISSUES_HEADING = "Znane problemy";

function splitSections(text: string): CardSection[] {
  const sections: CardSection[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      if (current) sections.push({ heading: current.heading, text: current.lines.join("\n").trim() });
      current = { heading: line.slice(3).trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push({ heading: current.heading, text: current.lines.join("\n").trim() });
  return sections;
}

export function loadCards(kbDir: string): ProductCard[] {
  const files = readdirSync(kbDir)
    .filter((f) => f.endsWith(".md"))
    .sort();
  return files.map((file) => {
    const text = readFileSync(path.join(kbDir, file), "utf8");
    const title = /^#\s+(.+?)\s*(?:-\s*karta produktu)?\s*$/m.exec(text);
    const id = /\*\*ID w bazie:\*\*\s*(\d+)/.exec(text);
    if (!title || !id) throw new Error(`Invalid product card: ${file}`);
    return { file, productId: Number(id[1] ?? ""), productName: (title[1] ?? "").trim(), text, sections: splitSections(text) };
  });
}

export function loadKnownIssues(contentDir: string = path.join(process.cwd(), "content")): KnownIssueEntry[] {
  const raw = readFileSync(path.join(contentDir, "known-issues.json"), "utf8");
  return z.array(KnownIssueEntrySchema).parse(JSON.parse(raw));
}

export function findKnownIssue(productId: number, entries: KnownIssueEntry[]): KnownIssueEntry | undefined {
  return entries.find((e) => e.productId === productId);
}

export function findCard(productId: number, cards: ProductCard[]): ProductCard | undefined {
  return cards.find((c) => c.productId === productId);
}

export function knownIssueSectionText(card: ProductCard): string {
  return card.sections.find((s) => s.heading.startsWith(KNOWN_ISSUES_HEADING))?.text ?? "";
}

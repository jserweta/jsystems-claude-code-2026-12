import "server-only";
import path from "node:path";
import type { KnownIssueEntry } from "@/domain/types";
import { loadCards, loadKnownIssues, type ProductCard } from "./cards";
import { loadPolicies, type Policies } from "./policies";

export interface Kb {
  cards: ProductCard[];
  knownIssues: KnownIssueEntry[];
  policies: Policies;
}

let cache: { key: string; kb: Kb } | null = null;

/** Cards from `kbDir` (resolved from KB_DIR by the caller via resolvePaths) plus app content. */
export function getKb(opts: { kbDir: string; contentDir?: string }): Kb {
  const contentDir = opts.contentDir ?? path.join(process.cwd(), "content");
  const key = `${opts.kbDir}|${contentDir}`;
  if (cache?.key === key) return cache.kb;
  const kb: Kb = { cards: loadCards(opts.kbDir), knownIssues: loadKnownIssues(contentDir), policies: loadPolicies(contentDir) };
  cache = { key, kb };
  return kb;
}

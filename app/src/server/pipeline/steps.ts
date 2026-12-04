import "server-only";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { buildConstraints, finalizeProposal } from "@/domain/constraints";
import { renderFirstMessage } from "@/domain/first-message";
import { evaluateRules, purchaseDateUsed } from "@/domain/rules";
import { applyThresholds } from "@/domain/thresholds";
import type {
  CaseRecord,
  FormMismatch,
  KnownIssueEntry,
  OrderSnapshot,
  Proposal,
  ThresholdsConfig,
} from "@/domain/types";
import type { PipelineStep } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { runDecisionAgent } from "../ai/decision-agent";
import type { Models } from "../ai/models";
import { analyzeImage } from "../ai/vision";
import type { CaseRepo } from "../db/repos/case-repo";
import type { HistoryRepo, OrderRepo } from "../db/repos/order-repo";
import type { JevClient } from "../jev/client";
import { questionsToAsk } from "../jev/questions";
import { buildJevState } from "../jev/state";
import { findCard, findKnownIssue, type ProductCard } from "../kb/cards";
import type { Kb } from "../kb";
import { foldText } from "../kb/search";

// Pipeline steps (ADR-001 §3.1). Each step reads its inputs from the stored case, writes its
// output, and is idempotent (re-running replaces the step's stored output).

export interface PipelineDeps {
  cases: CaseRepo;
  orders: OrderRepo;
  history: HistoryRepo;
  models: Models;
  jev: JevClient;
  kb: Kb;
  thresholds: ThresholdsConfig;
  /** Optional per-run vision cache (evaluation only, ADR-006 §3.4). */
  visionCache?: VisionCache;
}

export interface VisionCache {
  get(key: string): { assessment: unknown; latencyMs: number } | undefined;
  set(key: string, value: { assessment: unknown; latencyMs: number }): void;
}

export interface StepResult {
  summary?: string;
}

function requireCase(deps: PipelineDeps, caseId: string): CaseRecord {
  const c = deps.cases.get(caseId);
  if (!c) throw new Error(`case ${caseId} not found`);
  return c;
}

// --- image -------------------------------------------------------------------------------

export async function imageStep(deps: PipelineDeps, caseId: string): Promise<StepResult> {
  const c = requireCase(deps, caseId);
  if (!c.imagePath) throw new Error("case has no stored image");
  const jpeg = await readFile(c.imagePath);
  const cacheKey = deps.visionCache ? `${c.caseType}|${deps.models.ids.vision}|${hashBuffer(jpeg)}` : null;
  const cached = cacheKey ? deps.visionCache?.get(cacheKey) : undefined;
  if (cached) {
    deps.cases.saveImageAssessment(caseId, cached.assessment as Parameters<CaseRepo["saveImageAssessment"]>[1]);
    return {};
  }
  const t0 = Date.now();
  const r = await analyzeImage({ caseType: c.caseType, jpeg, models: deps.models });
  deps.cases.saveImageAssessment(caseId, r.assessment);
  deps.cases.addCost(caseId, r.costUsd);
  if (cacheKey) deps.visionCache?.set(cacheKey, { assessment: r.assessment, latencyMs: Date.now() - t0 });
  return {};
}

function hashBuffer(b: Buffer): string {
  // FNV-1a over the bytes: enough to key a per-run cache.
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) {
    h ^= b[i] ?? 0;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + `-${b.length}`;
}

// --- rules -------------------------------------------------------------------------------

export function findCardByModelText(modelText: string, cards: ProductCard[]): ProductCard | undefined {
  const m = foldText(modelText).trim();
  return cards.find((card) => foldText(card.productName).trim() === m);
}

export function computeServerMismatches(c: CaseRecord, snapshot: OrderSnapshot | null): FormMismatch[] {
  if (!snapshot?.item) return [];
  const out: FormMismatch[] = [];
  if (c.category !== snapshot.item.category) {
    out.push({ field: "category", formValue: c.category, orderValue: snapshot.item.category });
  }
  if (c.modelText.trim().toLowerCase() !== snapshot.item.name.trim().toLowerCase()) {
    out.push({ field: "model", formValue: c.modelText, orderValue: snapshot.item.name });
  }
  if (c.purchaseDateForm !== snapshot.order.date) {
    out.push({ field: "purchaseDate", formValue: c.purchaseDateForm, orderValue: snapshot.order.date });
  }
  return out;
}

export interface CaseKnowledge {
  knownIssue: KnownIssueEntry | null;
  card: ProductCard | null;
  productName: string;
}

export function caseKnowledge(deps: Pick<PipelineDeps, "kb">, c: CaseRecord): CaseKnowledge {
  const snapshotProduct = c.orderSnapshot?.product ?? null;
  if (snapshotProduct) {
    return {
      knownIssue: findKnownIssue(snapshotProduct.id, deps.kb.knownIssues) ?? null,
      card: findCard(snapshotProduct.id, deps.kb.cards) ?? null,
      productName: snapshotProduct.name,
    };
  }
  // No order: match the typed model against the card product names (unverified).
  const card = findCardByModelText(c.modelText, deps.kb.cards) ?? null;
  return {
    knownIssue: card ? (findKnownIssue(card.productId, deps.kb.knownIssues) ?? null) : null,
    card,
    productName: card?.productName ?? c.modelText,
  };
}

export function rulesStep(deps: PipelineDeps, caseId: string): StepResult {
  const c = requireCase(deps, caseId);
  let snapshot: OrderSnapshot | null = null;
  if (c.orderId !== null) {
    const o = deps.orders.getOrder(c.orderId, c.businessDate, caseId);
    if (o) {
      const item =
        (c.orderItemId !== null ? o.items.find((i) => i.itemId === c.orderItemId) : undefined) ??
        (o.items.length === 1 ? o.items[0] : undefined) ??
        null;
      const product = item ? deps.orders.getProduct(item.productId) : null;
      snapshot = {
        order: o.order,
        items: o.items,
        item,
        product,
        history: {
          casesLast12Months: o.customerCases12m,
          recent: deps.history.recent(o.customerId, c.businessDate, 5, caseId),
        },
      };
    }
  }
  const mismatches = computeServerMismatches(c, snapshot);
  const withSnapshot: CaseRecord = { ...c, orderSnapshot: snapshot };
  const knowledge = caseKnowledge(deps, withSnapshot);
  const rulesInput = {
    caseType: c.caseType,
    businessDate: c.businessDate,
    formPurchaseDate: c.purchaseDateForm,
    order: snapshot,
    knownIssue: knowledge.card ? knowledge.knownIssue : null,
    customerCases12m: snapshot?.history.casesLast12Months ?? 0,
    formMismatches: mismatches,
  };
  const rules = evaluateRules(rulesInput);
  const used = purchaseDateUsed(rulesInput);
  deps.cases.saveRules(caseId, {
    snapshot,
    productId: snapshot?.product?.id ?? knowledge.card?.productId ?? null,
    customerId: snapshot?.order.customerId ?? null,
    purchaseDateUsed: used.date,
    purchaseDateSource: used.source,
    mismatches,
    rules,
  });
  return {};
}

// --- jev ---------------------------------------------------------------------------------

export async function jevStep(deps: PipelineDeps, caseId: string): Promise<StepResult> {
  const c = requireCase(deps, caseId);
  const knowledge = caseKnowledge(deps, c);
  const asked = questionsToAsk(knowledge.knownIssue?.status ?? null);
  const state = buildJevState({
    caseType: c.caseType,
    productName: knowledge.productName,
    category: c.orderSnapshot?.product?.category ?? c.category,
    reason: c.reasonText,
    imageAssessment: c.imageAssessment,
    knownIssue: knowledge.knownIssue,
    casesLast12Months: c.orderSnapshot?.history.casesLast12Months ?? 0,
    recentHistory: c.orderSnapshot?.history.recent ?? [],
  });
  const r = await deps.jev.decide(state, asked);
  const judgments = r.ok
    ? applyThresholds(r.answers, asked, deps.thresholds, {
        caseType: c.caseType,
        meta: { modelSnapshot: r.envelope.model, requestId: r.envelope.id, costUsd: r.envelope.costUsd },
      })
    : applyThresholds(null, asked, deps.thresholds, { caseType: c.caseType });
  deps.cases.saveJudgments(caseId, judgments);
  if (r.ok) deps.cases.addCost(caseId, r.envelope.costUsd ?? 0);
  return r.ok ? {} : { summary: pl.progress.jevUnavailable };
}

// --- agent -------------------------------------------------------------------------------

export async function agentStep(deps: PipelineDeps, caseId: string): Promise<StepResult> {
  const c = requireCase(deps, caseId);
  const rules = deps.cases.getRules(caseId);
  const judgments = deps.cases.getJudgments(caseId);
  const knowledge = caseKnowledge(deps, c);
  const constraints = buildConstraints(rules, judgments, c.caseType, c.imageAssessment);
  const knownIssueRule = rules.find((r) => r.key === "known_issue");
  const knownIssueStatus = (knownIssueRule?.value ?? "no_card") as "covered" | "not_covered" | "no_known_defect" | "no_card";

  const agent = await runDecisionAgent(
    {
      caseType: c.caseType,
      constraints,
      rules,
      judgments,
      imageAssessment: c.imageAssessment,
      form: { category: c.category, model: c.modelText, purchaseDate: c.purchaseDateForm, reason: c.reasonText },
      orderFound: c.orderSnapshot !== null,
      customerHistory: {
        count: c.orderSnapshot?.history.casesLast12Months ?? 0,
        recent: c.orderSnapshot?.history.recent ?? [],
      },
      knownIssueStatus,
      productName: knowledge.productName,
      card: knowledge.card ? { file: knowledge.card.file, text: knowledge.card.text } : null,
      policies: deps.kb.policies,
    },
    { models: deps.models },
  );
  deps.cases.addCost(caseId, agent.costUsd);

  const final = finalizeProposal(constraints, agent.proposal, judgments, { fallbackUsed: agent.fallbackUsed, rules });
  const base: Omit<Proposal, "firstMessageMd"> = {
    ...agent.proposal,
    decision: final.decision,
    nextStep: final.nextStep,
    humanReviewReasons: final.humanReviewReasons,
    hardRuleConflict: final.hardRuleConflict,
    fallbackUsed: agent.fallbackUsed,
    model: agent.model,
  };
  const firstMessageMd = renderFirstMessage({
    proposal: base,
    caseType: c.caseType,
    productName: knowledge.productName,
    orderId: c.orderSnapshot ? c.orderSnapshot.order.id : null,
    unverified: c.orderSnapshot === null,
  });
  const messageId = `msg-first-${randomUUID()}`;
  deps.cases.saveProposal(
    caseId,
    { ...base, firstMessageMd },
    {
      id: messageId,
      message: {
        id: messageId,
        role: "assistant",
        parts: [{ type: "text", text: firstMessageMd }],
        metadata: { kind: "first-message", createdAt: new Date().toISOString(), model: agent.model },
      },
    },
  );
  return {};
}

export const STEP_RUNNERS: Record<PipelineStep, (deps: PipelineDeps, caseId: string) => Promise<StepResult> | StepResult> = {
  image: imageStep,
  rules: rulesStep,
  jev: jevStep,
  agent: agentStep,
};

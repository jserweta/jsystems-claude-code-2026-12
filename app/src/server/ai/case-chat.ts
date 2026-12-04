import "server-only";
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai";
import { z } from "zod";
import { pl } from "@/lib/i18n/pl";
import type { CaseRepo } from "../db/repos/case-repo";
import type { ChatRepo, StoredUIMessage } from "../db/repos/chat-repo";
import type { HistoryRepo, OrderRepo } from "../db/repos/order-repo";
import { jsonError } from "../http";
import type { Kb } from "../kb";
import { caseKnowledge } from "../pipeline/steps";
import { buildCaseChatSystemPrompt } from "./case-context";
import { costOfSteps, type Models } from "./models";
import { createCaseTools, type CaseUIMessage } from "./tools";

// POST /api/cases/{id}/chat logic (ADR-002 §3.3). Kept out of the route file so tests can inject deps.

export const ChatRequestSchema = z.object({
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.literal("user"),
    parts: z
      .array(z.object({ type: z.literal("text"), text: z.string().min(1).max(4000) }).loose())
      .min(1)
      .max(5),
    metadata: z.unknown().optional(),
  }),
});

export interface ChatDeps {
  cases: CaseRepo;
  chat: ChatRepo;
  orders: OrderRepo;
  history: HistoryRepo;
  kb: Kb;
  models: Models;
  timeoutMs?: number;
}

// caseId → token of the turn holding the lock; release only by the same turn.
const busy = new Map<string, symbol>();
const release = (caseId: string, token: symbol) => {
  if (busy.get(caseId) === token) busy.delete(caseId);
};

export async function handleCaseChat(deps: ChatDeps, caseId: string, body: unknown): Promise<Response> {
  const c = deps.cases.get(caseId);
  if (!c) return jsonError(404, "NOT_FOUND", pl.errors.caseNotFound);
  if (c.status !== "proposed" && c.status !== "decided") return jsonError(409, "CASE_NOT_READY", pl.errors.caseNotReady);
  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "VALIDATION", pl.errors.validation);
  const total = parsed.data.message.parts.reduce((s, p) => s + p.text.length, 0);
  if (total > 4000) return jsonError(400, "VALIDATION", pl.errors.validation);
  if (busy.has(caseId)) return jsonError(409, "CHAT_BUSY", pl.errors.chatBusy);
  const token = Symbol(caseId);
  busy.set(caseId, token);

  try {
    const knowledge = caseKnowledge(deps, c);
    const tools = createCaseTools({
      orders: deps.orders,
      history: deps.history,
      cards: deps.kb.cards,
      businessDate: c.businessDate,
      caseCustomerId: c.customerId,
    });
    const userMessage: CaseUIMessage = {
      id: parsed.data.message.id,
      role: "user",
      parts: parsed.data.message.parts.map((p) => ({ type: "text" as const, text: p.text })),
      metadata: { kind: "chat", createdAt: new Date().toISOString() },
    };
    const stored = deps.chat.list(caseId) as unknown as CaseUIMessage[];
    const allMessages = await validateUIMessages<CaseUIMessage>({ messages: [...stored, userMessage], tools });
    const system = buildCaseChatSystemPrompt({
      caseRecord: c,
      rules: deps.cases.getRules(caseId),
      judgments: deps.cases.getJudgments(caseId),
      proposal: deps.cases.getProposal(caseId),
      finalDecision: deps.cases.getFinalDecision(caseId),
      card: knowledge.card,
      policies: deps.kb.policies,
    });

    const result = streamText({
      model: deps.models.chat,
      system,
      messages: await convertToModelMessages(allMessages, { tools }),
      tools,
      stopWhen: isStepCount(5),
      abortSignal: AbortSignal.timeout(deps.timeoutMs ?? 60_000),
    });

    const stream = toUIMessageStream<typeof tools, CaseUIMessage>({
      stream: result.stream,
      tools,
      originalMessages: allMessages,
      generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
      messageMetadata: ({ part }) =>
        part.type === "start" ? { kind: "chat", createdAt: new Date().toISOString(), model: deps.models.ids.chat } : undefined,
      onError: () => pl.chat.streamError,
      onEnd: async ({ messages, outcome, isAborted }) => {
        try {
          if (outcome.status !== "completed" || isAborted) return; // nothing saved: the user can regenerate
          const last = messages.at(-1);
          if (!last || last.role !== "assistant") return;
          deps.chat.append(caseId, [userMessage as unknown as StoredUIMessage, last as unknown as StoredUIMessage]);
          deps.cases.addCost(caseId, costOfSteps(await result.steps));
        } catch (err) {
          console.error("[chat] persisting the turn failed", err);
        } finally {
          release(caseId, token);
        }
      },
    });
    // Release the lock even if onEnd never runs (client disconnect before the stream starts).
    setTimeout(() => release(caseId, token), (deps.timeoutMs ?? 60_000) + 5_000).unref?.();
    return createUIMessageStreamResponse({ stream });
  } catch (err) {
    release(caseId, token);
    console.error("[chat] failed before streaming", err);
    return jsonError(503, "LLM_UNAVAILABLE", pl.errors.serviceUnavailable);
  }
}

"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { DecisionBar } from "@/components/decision-bar/decision-bar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { FinalDecision } from "@/domain/types";
import { pl } from "@/lib/i18n/pl";
import { plUi } from "@/lib/i18n/pl-ui";
import type { CaseUIMessage } from "@/server/ai/tools";
import { ToolNote } from "./tool-note-line";

interface CaseChatProps {
  caseId: string;
  storedMessages: CaseUIMessage[];
  finalDecision: Pick<FinalDecision, "decision" | "source"> | null;
}

/** Case chat (ADR-002 §3.5): last-message transport, input locked while a reply streams, no resume. */
export function CaseChat({ caseId, storedMessages, finalDecision }: CaseChatProps) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport<CaseUIMessage>({
        api: `/api/cases/${caseId}/chat`,
        prepareSendMessagesRequest: ({ messages }) => ({ body: { message: messages.at(-1) } }),
      }),
    [caseId],
  );
  const { messages, sendMessage, regenerate, status } = useChat<CaseUIMessage>({
    id: caseId,
    messages: storedMessages,
    transport,
  });
  const [text, setText] = useState("");
  const busy = status === "submitted" || status === "streaming";

  function submit() {
    const value = text.trim();
    if (value === "" || busy) return;
    setText("");
    void sendMessage({ text: value });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[30rem] flex-col rounded-lg border border-border bg-card">
      <Conversation aria-label={pl.chat.conversationLabel} aria-live="polite" aria-busy={busy}>
        <ConversationContent>
          {messages.map((message, index) => {
            const isFirst = message.metadata?.kind === "first-message" || index === 0;
            return (
              <div key={message.id} className="flex flex-col gap-3">
                <Message from={message.role}>
                  <span className="text-xs font-medium text-text-muted">
                    {message.role === "user" ? pl.chat.you : pl.chat.assistant}
                  </span>
                  {message.parts.map((part, i) => {
                    if (part.type === "text") {
                      return (
                        <MessageContent key={i}>
                          <MessageResponse>{part.text}</MessageResponse>
                        </MessageContent>
                      );
                    }
                    if (part.type.startsWith("tool-")) {
                      return (
                        <ToolNote key={i} part={part as { type: string; state: string; input?: unknown }} />
                      );
                    }
                    return null;
                  })}
                </Message>
                {isFirst && <DecisionBar caseId={caseId} initialFinal={finalDecision} />}
              </div>
            );
          })}
          {status === "submitted" && (
            <p className="text-sm text-text-muted">
              <Shimmer as="span">{pl.chat.thinking}</Shimmer>
            </p>
          )}
          {status === "error" && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-error/40 bg-error-bg px-3 py-2">
              <span className="text-sm text-error">{pl.chat.streamError}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void regenerate()}>
                {pl.chat.retry}
              </Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton aria-label={plUi.chat.scrollToBottom} />
      </Conversation>
      <form onSubmit={onSubmit} className="flex items-end gap-2 border-t border-border p-3">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={pl.chat.placeholder}
          aria-label={pl.chat.placeholder}
          disabled={busy}
          rows={2}
          className="max-h-40 min-h-12 flex-1 resize-none"
        />
        <Button type="submit" disabled={busy || text.trim() === ""}>
          {pl.chat.send}
        </Button>
      </form>
    </div>
  );
}

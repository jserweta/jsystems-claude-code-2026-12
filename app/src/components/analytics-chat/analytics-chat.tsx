"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { pl } from "@/lib/i18n/pl";
import { plUi } from "@/lib/i18n/pl-ui";
import type { AnalyticsUIMessage } from "@/server/analytics/agent";
import { runSqlNote } from "./parts";
import { ResultTable } from "./result-table";
import { SqlBlock } from "./sql-block";

interface AnalyticsChatProps {
  sessionId: string;
  storedMessages: AnalyticsUIMessage[];
}

type Part = AnalyticsUIMessage["parts"][number];

function PartView({ part }: { part: Part }) {
  if (part.type === "text") {
    return (
      <MessageContent>
        <MessageResponse>{part.text}</MessageResponse>
      </MessageContent>
    );
  }
  if (part.type === "tool-runSql") {
    if (part.state === "output-available") {
      const note = runSqlNote(part.output);
      if (note !== null) return <p className="text-sm text-text-muted">{note}</p>;
      if (part.output.ok) return <ResultTable output={part.output} />;
      return null;
    }
    if (part.state === "output-error") return <p className="text-sm text-text-muted">{pl.analytics.sqlError}</p>;
    return <p className="text-sm text-text-muted">{pl.analytics.runningSql}</p>;
  }
  if (part.type === "tool-showExecutedSql" && part.state === "output-available") {
    return <SqlBlock sql={part.output.sql} />;
  }
  return null;
}

/** Analytics chat (ADR-004 §3.1, ADR-005 §3.3): last-message transport keyed by session id. */
export function AnalyticsChat({ sessionId, storedMessages }: AnalyticsChatProps) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport<AnalyticsUIMessage>({
        api: "/api/analytics/chat",
        prepareSendMessagesRequest: ({ messages }) => ({ body: { sessionId, message: messages.at(-1) } }),
      }),
    [sessionId],
  );
  const { messages, sendMessage, regenerate, status } = useChat<AnalyticsUIMessage>({
    id: sessionId,
    messages: storedMessages,
    transport,
  });
  const [text, setText] = useState("");
  const busy = status === "submitted" || status === "streaming";

  function ask(value: string) {
    const v = value.trim();
    if (v === "" || busy) return;
    setText("");
    void sendMessage({ text: v });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    ask(text);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      ask(text);
    }
  }

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[30rem] flex-col rounded-lg border border-border bg-card">
      <Conversation aria-label={pl.analytics.conversationLabel} aria-live="polite" aria-busy={busy}>
        <ConversationContent>
          {messages.length === 0 && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-text-muted">{pl.analytics.intro}</p>
              <p className="text-xs font-medium text-text-muted">{pl.analytics.suggestionsLabel}</p>
              <div className="flex flex-wrap gap-2">
                {pl.analytics.suggestions.map((s) => (
                  <Button key={s} type="button" variant="outline" size="sm" disabled={busy} onClick={() => ask(s)}>
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message) => (
            <Message key={message.id} from={message.role}>
              <span className="text-xs font-medium text-text-muted">
                {message.role === "user" ? pl.chat.you : pl.chat.assistant}
              </span>
              {message.parts.map((part, i) => (
                <PartView key={i} part={part} />
              ))}
            </Message>
          ))}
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
          placeholder={pl.analytics.placeholder}
          aria-label={pl.analytics.placeholder}
          disabled={busy}
          rows={2}
          className="max-h-40 min-h-12 flex-1 resize-none"
        />
        <Button type="submit" disabled={busy || text.trim() === ""}>
          {pl.analytics.send}
        </Button>
      </form>
    </div>
  );
}

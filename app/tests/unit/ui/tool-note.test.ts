import { describe, expect, it } from "vitest";
import { toolNoteText } from "@/components/case-chat/tool-note";
import { pl } from "@/lib/i18n/pl";

describe("toolNoteText", () => {
  it("shows a running note while the input is streaming or available", () => {
    expect(toolNoteText({ type: "tool-lookupOrder", state: "input-streaming", input: undefined })).toBe(
      pl.chat.tool.lookupOrder.running(),
    );
    expect(toolNoteText({ type: "tool-lookupOrder", state: "input-available", input: { orderId: 1234 } })).toBe(
      pl.chat.tool.lookupOrder.running(1234),
    );
    expect(toolNoteText({ type: "tool-getCustomerHistory", state: "input-available", input: {} })).toBe(
      pl.chat.tool.getCustomerHistory.running,
    );
    expect(toolNoteText({ type: "tool-searchProductCards", state: "input-available", input: { query: "x" } })).toBe(
      pl.chat.tool.searchProductCards.running,
    );
  });

  it("shows the done note with id or query from the input", () => {
    expect(toolNoteText({ type: "tool-lookupOrder", state: "output-available", input: { orderId: 1234 } })).toBe(
      "Sprawdzono zamówienie 1234",
    );
    expect(toolNoteText({ type: "tool-getCustomerHistory", state: "output-available", input: { customerId: 7 } })).toBe(
      pl.chat.tool.getCustomerHistory.done(7),
    );
    expect(toolNoteText({ type: "tool-getCustomerHistory", state: "output-available", input: {} })).toBe(
      pl.chat.tool.getCustomerHistory.done(),
    );
    expect(
      toolNoteText({ type: "tool-searchProductCards", state: "output-available", input: { query: "laptop bateria" } }),
    ).toBe(pl.chat.tool.searchProductCards.done("laptop bateria"));
  });

  it("ignores inputs of the wrong shape", () => {
    expect(toolNoteText({ type: "tool-lookupOrder", state: "output-available", input: { orderId: "abc" } })).toBe(
      pl.chat.tool.lookupOrder.done(),
    );
    expect(toolNoteText({ type: "tool-lookupOrder", state: "output-available", input: null })).toBe(
      pl.chat.tool.lookupOrder.done(),
    );
  });

  it("shows the error note", () => {
    expect(toolNoteText({ type: "tool-lookupOrder", state: "output-error", input: { orderId: 1 } })).toBe(
      pl.chat.tool.lookupOrder.error,
    );
  });

  it("falls back to the generic notes for unknown tools", () => {
    expect(toolNoteText({ type: "tool-somethingNew", state: "input-available", input: {} })).toBe(
      pl.chat.tool.generic.running,
    );
    expect(toolNoteText({ type: "tool-somethingNew", state: "output-available", input: {} })).toBe(
      pl.chat.tool.generic.done,
    );
    expect(toolNoteText({ type: "tool-somethingNew", state: "output-error", input: {} })).toBe(
      pl.chat.tool.generic.error,
    );
  });
});

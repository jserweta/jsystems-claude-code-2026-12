import { pl } from "@/lib/i18n/pl";

export interface ToolPartLike {
  type: string;
  state: string;
  input?: unknown;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const num = (input: unknown, key: string): number | undefined => {
  const v = isRecord(input) ? input[key] : undefined;
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};
const str = (input: unknown, key: string): string | undefined => {
  const v = isRecord(input) ? input[key] : undefined;
  return typeof v === "string" && v !== "" ? v : undefined;
};

/** One-line Polish note for a tool part (AC-43). Pure: maps tool type x state to pl.chat.tool.*. */
export function toolNoteText(part: ToolPartLike): string {
  const t = pl.chat.tool;
  const running = part.state === "input-streaming" || part.state === "input-available";
  const failed = part.state === "output-error";
  switch (part.type) {
    case "tool-lookupOrder":
      return running
        ? t.lookupOrder.running(num(part.input, "orderId"))
        : failed
          ? t.lookupOrder.error
          : t.lookupOrder.done(num(part.input, "orderId"));
    case "tool-getCustomerHistory":
      return running
        ? t.getCustomerHistory.running
        : failed
          ? t.getCustomerHistory.error
          : t.getCustomerHistory.done(num(part.input, "customerId"));
    case "tool-searchProductCards":
      return running
        ? t.searchProductCards.running
        : failed
          ? t.searchProductCards.error
          : t.searchProductCards.done(str(part.input, "query"));
    default:
      return running ? t.generic.running : failed ? t.generic.error : t.generic.done;
  }
}

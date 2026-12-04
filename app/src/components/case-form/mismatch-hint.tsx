import { TriangleAlert } from "lucide-react";
import { pl } from "@/lib/i18n/pl";
import type { MismatchField, Mismatches } from "./mismatch";

function display(field: MismatchField, value: string): string {
  if (field === "category") return (pl.category as Record<string, string>)[value] ?? value;
  return value;
}

/** Warning under a field whose value differs from the loaded order item (AC-07). Never blocks submission. */
export function MismatchHint({ field, mismatches }: { field: MismatchField; mismatches: Mismatches }) {
  const m = mismatches[field];
  if (!m) return null;
  return (
    <p className="flex items-start gap-1.5 rounded-md bg-warning-bg px-2 py-1.5 text-xs text-warning-foreground">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{pl.form.mismatch[field](display(field, m.form), display(field, m.order))}</span>
    </p>
  );
}

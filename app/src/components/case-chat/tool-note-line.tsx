import { SearchIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { toolNoteText, type ToolPartLike } from "./tool-note";

/** Small muted one-liner with an icon for a tool use (AC-43). */
export function ToolNote({ part }: { part: ToolPartLike }) {
  const failed = part.state === "output-error";
  const Icon = failed ? TriangleAlertIcon : SearchIcon;
  return (
    <p className={cn("flex items-center gap-1.5 text-xs", failed ? "text-error" : "text-text-muted")}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{toolNoteText(part)}</span>
    </p>
  );
}

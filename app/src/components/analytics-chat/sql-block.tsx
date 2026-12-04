"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { pl } from "@/lib/i18n/pl";

/** Executed SQL shown only after the manager asked for it (AC-61). Open by default. */
export function SqlBlock({ sql }: { sql: string[] }) {
  const [open, setOpen] = useState(true);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="self-start">
          {open ? pl.analytics.hideSql : pl.analytics.showSql}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2" aria-label={pl.analytics.executedSql}>
        {sql.map((s, i) => (
          <pre key={i} className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted p-3 text-xs">
            <code>{s}</code>
          </pre>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

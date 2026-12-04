import Link from "next/link";
import { ToneBadge, decisionTone, type Tone } from "@/components/case-panel/case-panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { caseTypeLabel, decisionLabel } from "@/domain/labels";
import { pl } from "@/lib/i18n/pl";
import type { CaseListRow } from "@/server/db/repos/case-repo";

const dateFmt = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Warsaw" });

const STATUS_TONE: Record<CaseListRow["status"], Tone> = {
  processing: "info",
  failed: "error",
  proposed: "neutral",
  decided: "success",
};

function DecisionCell({ d }: { d: CaseListRow["proposalDecision"] }) {
  return d ? <ToneBadge tone={decisionTone(d)}>{decisionLabel(d)}</ToneBadge> : <span className="text-text-muted">{pl.caseList.none}</span>;
}

export function CaseTable({ rows }: { rows: CaseListRow[] }) {
  const c = pl.caseList.columns;
  return (
    <Table aria-label={pl.caseList.title}>
      <TableHeader>
        <TableRow>
          <TableHead>{c.date}</TableHead>
          <TableHead>{c.type}</TableHead>
          <TableHead>{c.model}</TableHead>
          <TableHead>{c.status}</TableHead>
          <TableHead>{c.proposal}</TableHead>
          <TableHead>{c.final}</TableHead>
          <TableHead>{c.source}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className="relative cursor-pointer has-[a:focus-visible]:bg-muted">
            <TableCell>
              <Link
                href={`/sprawy/${r.id}`}
                className="font-medium text-link underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 after:absolute after:inset-0 after:content-['']"
              >
                {dateFmt.format(new Date(r.createdAt))}
              </Link>
            </TableCell>
            <TableCell>{caseTypeLabel(r.caseType)}</TableCell>
            <TableCell>{r.modelText}</TableCell>
            <TableCell>
              <ToneBadge tone={STATUS_TONE[r.status]}>{pl.caseList.status[r.status]}</ToneBadge>
            </TableCell>
            <TableCell>
              <DecisionCell d={r.proposalDecision} />
            </TableCell>
            <TableCell>
              <DecisionCell d={r.finalDecision} />
            </TableCell>
            <TableCell>
              {r.decisionSource ? pl.decisionBar.source[r.decisionSource] : <span className="text-text-muted">{pl.caseList.none}</span>}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

import Link from "next/link";
import { connection } from "next/server";
import { CaseTable } from "@/components/case-table/case-table";
import { Button } from "@/components/ui/button";
import { pl } from "@/lib/i18n/pl";
import { getRepos } from "@/server/db/repos";

export default async function CasesPage() {
  await connection();
  const rows = getRepos().casesRead.list({ limit: 100 });
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
      <h1 className="mb-4 text-xl font-semibold text-text-primary">{pl.caseList.title}</h1>
      {rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-card p-6">
          <p className="text-sm text-text-muted">{pl.caseList.empty}</p>
          <Button asChild>
            <Link href="/">{pl.caseList.newCase}</Link>
          </Button>
        </div>
      ) : (
        <CaseTable rows={rows} />
      )}
    </main>
  );
}

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CaseChat } from "@/components/case-chat/case-chat";
import { CaseFailed } from "@/components/case-failed/case-failed";
import { CaseProcessing } from "@/components/case-failed/case-processing";
import { CasePanel } from "@/components/case-panel/case-panel";
import { pl } from "@/lib/i18n/pl";
import type { CaseUIMessage } from "@/server/ai/tools";
import { getRepos } from "@/server/db/repos";
import { isUuid } from "@/server/images/compress";

export default async function CasePage(props: PageProps<"/sprawy/[caseId]">) {
  await connection();
  const { caseId } = await props.params;
  if (!isUuid(caseId)) notFound();
  const { casesRead, chat } = getRepos();
  const record = casesRead.get(caseId);
  if (!record) notFound();

  const header = (
    <h1 className="mb-4 text-xl font-semibold text-text-primary">
      {pl.caseType[record.caseType]}: {record.modelText}
    </h1>
  );

  if (record.status === "processing") {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        {header}
        <CaseProcessing />
      </main>
    );
  }
  if (record.status === "failed") {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        {header}
        <CaseFailed caseId={caseId} failedStep={record.failedStep} />
      </main>
    );
  }

  const messages = chat.list(caseId) as unknown as CaseUIMessage[];
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
      {header}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <CaseChat caseId={caseId} storedMessages={messages} finalDecision={casesRead.getFinalDecision(caseId)} />
        </div>
        <div className="min-w-0">
          <CasePanel
            record={record}
            rules={casesRead.getRules(caseId)}
            judgments={casesRead.getJudgments(caseId)}
            proposal={casesRead.getProposal(caseId)}
          />
        </div>
      </div>
    </main>
  );
}

import { connection } from "next/server";
import { CaseForm } from "@/components/case-form/case-form";
import { CATEGORIES } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { getConfig } from "@/server/config";

export default async function NewCasePage() {
  await connection();
  const { BUSINESS_DATE } = getConfig();
  return (
    <main className="mx-auto w-full max-w-[640px] flex-1 px-4 py-8">
      <h1 className="text-xl font-semibold text-text-primary">{pl.form.title}</h1>
      <p className="mt-1 text-sm text-text-muted">{pl.form.intro}</p>
      <CaseForm businessDate={BUSINESS_DATE} categories={CATEGORIES} />
    </main>
  );
}

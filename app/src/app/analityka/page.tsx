import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { AnalyticsChat } from "@/components/analytics-chat/analytics-chat";
import { OverrideStats } from "@/components/override-stats/override-stats";
import { pl } from "@/lib/i18n/pl";
import { loadAnalyticsMessages } from "@/server/analytics/agent";
import { overrideStats } from "@/server/analytics/overrides";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ s?: string | string[] }> }) {
  if (!getConfig().ENABLE_ANALYTICS) notFound();
  await connection();
  const { s } = await searchParams;
  if (typeof s !== "string" || !UUID.test(s)) redirect(`/analityka?s=${crypto.randomUUID()}`);
  const { appRead, labRead } = getDb();
  const messages = loadAnalyticsMessages(appRead, s);
  const stats = overrideStats(appRead, labRead, pl.analytics.noOrder, pl.analytics.unknownCategory);
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
      <h1 className="mb-4 text-xl font-semibold text-text-primary">{pl.analytics.title}</h1>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <AnalyticsChat sessionId={s} storedMessages={messages} />
        </div>
        <div className="lg:col-span-1">
          <OverrideStats stats={stats} />
        </div>
      </div>
    </main>
  );
}

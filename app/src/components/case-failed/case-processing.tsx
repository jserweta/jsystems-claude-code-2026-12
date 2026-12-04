"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Spinner } from "@/components/ui/spinner";
import { pl } from "@/lib/i18n/pl";

/** Case still being processed (AC-12): refresh the server page every 3 s until it leaves "processing". */
export function CaseProcessing() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [router]);
  return (
    <p role="status" className="flex items-center gap-2 rounded-lg border border-info/40 bg-info-bg px-4 py-3 text-sm text-info-foreground">
      <Spinner className="size-4" aria-hidden="true" />
      {pl.casePage.processing}
    </p>
  );
}

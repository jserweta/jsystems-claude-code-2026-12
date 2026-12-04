"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PipelineProgress, initialStepStates, type StepStates } from "@/components/case-form/pipeline-progress";
import { ServiceErrorBanner } from "@/components/case-form/service-error-banner";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PIPELINE_STEPS, type PipelineStep } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { readNdjson } from "@/lib/ndjson";

const isStep = (s: unknown): s is PipelineStep => (PIPELINE_STEPS as readonly unknown[]).includes(s);

/** Failed case (AC-64): shows the failed step and resumes the pipeline through the retry endpoint. */
export function CaseFailed({ caseId, failedStep }: { caseId: string; failedStep: PipelineStep | null }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<StepStates>(initialStepStates);
  const [errorCode, setErrorCode] = useState<string | undefined | null>(null);

  async function retry() {
    setRunning(true);
    setErrorCode(null);
    setSteps(initialStepStates());
    const result: { outcome: "done" | "error" | null } = { outcome: null };
    const onEvent = (raw: unknown) => {
      const event = raw as { type?: string; step?: unknown; code?: unknown };
      if (event.type === "step-started" && isStep(event.step)) {
        const step = event.step;
        setSteps((s) => ({ ...s, [step]: "active" }));
      } else if (event.type === "step-finished" && isStep(event.step)) {
        const step = event.step;
        setSteps((s) => ({ ...s, [step]: "done" }));
      } else if (event.type === "error") {
        result.outcome = "error";
        if (isStep(event.step)) {
          const step = event.step;
          setSteps((s) => ({ ...s, [step]: "error" }));
        }
        setErrorCode(typeof event.code === "string" ? event.code : undefined);
      } else if (event.type === "done") {
        result.outcome = "done";
      }
    };
    try {
      const res = await fetch(`/api/cases/${caseId}/retry`, { method: "POST" });
      if (!res.ok || !res.body) throw new Error("retry failed");
      await readNdjson(res.body, onEvent);
      if (result.outcome === null) throw new Error("stream ended early");
    } catch {
      if (result.outcome !== "done") {
        result.outcome = "error";
        setErrorCode((c) => (c === null ? undefined : c));
      }
    }
    setRunning(false);
    if (result.outcome === "done") router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert variant="destructive" className="border-destructive/40 bg-error-bg">
        <AlertDescription className="flex flex-col gap-1 text-destructive">
          <span className="font-medium">{pl.casePage.failed}</span>
          {failedStep && <span>{pl.casePage.failedStep(pl.progress.steps[failedStep])}</span>}
        </AlertDescription>
      </Alert>
      {running && <PipelineProgress states={steps} />}
      {!running && errorCode !== null && <ServiceErrorBanner code={errorCode} onRetry={() => void retry()} />}
      {!running && errorCode === null && (
        <div>
          <Button type="button" onClick={() => void retry()}>
            {pl.errors.retry}
          </Button>
        </div>
      )}
    </div>
  );
}

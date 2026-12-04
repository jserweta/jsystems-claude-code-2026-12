import { Check, Circle, X } from "lucide-react";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Spinner } from "@/components/ui/spinner";
import { PIPELINE_STEPS, type PipelineStep } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { cn } from "@/lib/utils";

export type StepState = "pending" | "active" | "done" | "error";
export type StepStates = Record<PipelineStep, StepState>;

export const initialStepStates = (): StepStates => ({
  image: "pending",
  rules: "pending",
  jev: "pending",
  agent: "pending",
});

function StepIcon({ state }: { state: StepState }) {
  if (state === "active") return <Spinner className="size-4" aria-hidden="true" />;
  if (state === "done") return <Check className="size-4 text-success" aria-hidden="true" />;
  if (state === "error") return <X className="size-4 text-error" aria-hidden="true" />;
  return <Circle className="size-4 text-text-disabled" aria-hidden="true" />;
}

/** Four-step pipeline progress (AC-12): image, rules, jev, agent. */
export function PipelineProgress({ states }: { states: StepStates }) {
  return (
    <section aria-live="polite" aria-label={pl.progress.title} className="rounded-lg border border-border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold text-text-primary">{pl.progress.title}</h2>
      <ol className="flex flex-col gap-2">
        {PIPELINE_STEPS.map((step) => {
          const state = states[step];
          const label = pl.progress.steps[step];
          return (
            <li key={step} data-state={state} className="flex items-center gap-2 text-sm">
              <StepIcon state={state} />
              {state === "active" ? (
                <Shimmer as="span">{label}</Shimmer>
              ) : (
                <span className={cn(state === "pending" && "text-text-muted", state === "error" && "text-error")}>
                  {label}
                </span>
              )}
              <span className="ml-auto text-xs text-text-muted">{pl.progress.state[state]}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

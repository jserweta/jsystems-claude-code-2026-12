"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { decisionLabel } from "@/domain/labels";
import { DECISIONS } from "@/domain/vocabulary";
import type { FinalDecision } from "@/domain/types";
import { pl } from "@/lib/i18n/pl";
import { validateOverride } from "./validate";

type Final = Pick<FinalDecision, "decision" | "source">;

function FinalLine({ final }: { final: Final }) {
  return (
    <p className="rounded-lg border border-border bg-muted px-3 py-2 text-sm font-medium text-text-primary">
      {pl.decisionBar.final(decisionLabel(final.decision), pl.decisionBar.source[final.source])}
    </p>
  );
}

interface DecisionBarProps {
  caseId: string;
  initialFinal: Final | null;
}

/** Confirm / override controls under the first message (AC-45..47). */
export function DecisionBar({ caseId, initialFinal }: DecisionBarProps) {
  const router = useRouter();
  const uid = useId();
  const [final, setFinal] = useState<Final | null>(initialFinal);
  const [overriding, setOverriding] = useState(false);
  const [choice, setChoice] = useState<string>("");
  const [justification, setJustification] = useState("");
  const [validation, setValidation] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (final) return <FinalLine final={final} />;

  async function post(body: unknown) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/cases/${caseId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = (await res.json()) as { finalDecision: Final };
        setFinal({ decision: data.finalDecision.decision, source: data.finalDecision.source });
        router.refresh();
        return;
      }
      if (res.status === 409) {
        router.refresh();
        setError(pl.errors.alreadyDecided);
        return;
      }
      setError(pl.decisionBar.saveFailed);
    } catch {
      setError(pl.decisionBar.saveFailed);
    } finally {
      setSaving(false);
    }
  }

  function onSave(e: FormEvent) {
    e.preventDefault();
    const problem = validateOverride(choice, justification);
    setValidation(problem);
    if (problem) return;
    void post({ action: "override", decision: choice, justification: justification.trim() });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={saving} onClick={() => void post({ action: "confirm" })}>
          {pl.decisionBar.confirm}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          aria-expanded={overriding}
          aria-controls={`${uid}-override`}
          onClick={() => setOverriding((o) => !o)}
        >
          {pl.decisionBar.override}
        </Button>
      </div>
      {overriding && (
        <form
          id={`${uid}-override`}
          onSubmit={onSave}
          noValidate
          className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-text-primary">{pl.decisionBar.choose}</legend>
            <RadioGroup value={choice} onValueChange={setChoice} aria-label={pl.decisionBar.choose}>
              {DECISIONS.map((d) => (
                <div key={d} className="flex items-center gap-2">
                  <RadioGroupItem value={d} id={`${uid}-${d}`} disabled={saving} />
                  <Label htmlFor={`${uid}-${d}`}>{pl.decisionChoice[d]}</Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${uid}-just`}>{pl.decisionBar.justification}</Label>
            <Textarea
              id={`${uid}-just`}
              value={justification}
              disabled={saving}
              onChange={(e) => setJustification(e.target.value)}
              aria-invalid={validation === pl.decisionBar.justificationTooShort}
              aria-describedby={`${uid}-hint`}
            />
            <p id={`${uid}-hint`} className="text-xs text-text-muted">
              {pl.decisionBar.justificationHint}
            </p>
          </div>
          {validation && (
            <p role="alert" className="text-sm text-error">
              {validation}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {pl.decisionBar.save}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                setOverriding(false);
                setValidation(null);
              }}
            >
              {pl.decisionBar.cancel}
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}

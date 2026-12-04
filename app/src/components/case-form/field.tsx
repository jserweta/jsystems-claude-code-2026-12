import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";

/** DOM id of the focusable control for a form field (used for label, aria and focus-on-error). */
export const fieldId = (name: string) => `field-${name}`;

/** aria-describedby value for a control, from the helper elements that are actually rendered. */
export function describedBy(
  name: string,
  parts: { hint?: boolean; error?: boolean; extra?: boolean },
): string | undefined {
  const ids = [
    parts.hint ? `${name}-hint` : null,
    parts.extra ? `${name}-extra` : null,
    parts.error ? `${name}-error` : null,
  ].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

interface FieldProps {
  name: string;
  label: ReactNode;
  /** Use when the control is not a single labelable element (toggle group, radio group). */
  labelId?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  /** Extra content under the control, e.g. mismatch hints or order summary (described by `${name}-extra`). */
  extra?: ReactNode;
}

export function Field({ name, label, labelId, hint, error, extra, children }: FieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {labelId ? (
        <span id={labelId} className="text-sm font-medium text-text-primary">
          {label}
        </span>
      ) : (
        <Label htmlFor={fieldId(name)} className="text-sm font-medium text-text-primary">
          {label}
        </Label>
      )}
      {children}
      {hint ? (
        <p id={`${name}-hint`} className="text-xs text-text-muted">
          {hint}
        </p>
      ) : null}
      {extra ? <div id={`${name}-extra`}>{extra}</div> : null}
      {error ? (
        <p id={`${name}-error`} className="text-sm text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

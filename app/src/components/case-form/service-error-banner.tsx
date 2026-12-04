import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { pl } from "@/lib/i18n/pl";

export function serviceErrorMessage(code: string | undefined): string {
  if (code === "LLM_UNAVAILABLE") return pl.errors.serviceUnavailable;
  if (code === "LLM_INVALID_OUTPUT") return pl.errors.invalidOutput;
  return pl.errors.internal;
}

interface ServiceErrorBannerProps {
  code: string | undefined;
  onRetry: () => void;
}

/** Error banner after a failed pipeline step; all form inputs stay in state (AC-64). */
export function ServiceErrorBanner({ code, onRetry }: ServiceErrorBannerProps) {
  return (
    <Alert variant="destructive" className="border-destructive/40 bg-error-bg">
      <TriangleAlert aria-hidden="true" />
      <AlertDescription className="text-destructive">{serviceErrorMessage(code)}</AlertDescription>
      <div className="mt-2">
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {pl.errors.retry}
        </Button>
      </div>
    </Alert>
  );
}

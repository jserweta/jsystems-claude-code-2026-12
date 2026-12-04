import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import {
  categoryLabel,
  caseTypeLabel,
  decisionLabel,
  humanReasonLabel,
  nextStepLabel,
  reasonCategoryLabel,
} from "@/domain/labels";
import type { CaseRecord, ImageAssessment, Judgment, Proposal, RuleResult } from "@/domain/types";
import {
  DECISIONS,
  NEXT_STEPS,
  REASON_CATEGORIES,
  type Decision,
  type NextStep,
  type ReasonCategory,
} from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { cn } from "@/lib/utils";

export type Tone = "success" | "error" | "warning" | "info" | "neutral";

const TONE_CLASS: Record<Tone, string> = {
  success: "bg-success-bg text-success",
  error: "bg-error-bg text-error",
  warning: "bg-warning-bg text-warning-foreground",
  info: "bg-info-bg text-info-foreground",
  neutral: "bg-muted text-text-muted",
};

export const decisionTone = (d: Decision): Tone =>
  d === "accept" ? "success" : d === "reject" ? "error" : "warning";

export function ToneBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <Badge variant="secondary" className={cn("border-transparent", TONE_CLASS[tone])}>
      {children}
    </Badge>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-b border-border py-4 last:border-b-0">
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 text-sm">
      <dt className="text-text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-text-primary">{children}</dd>
    </div>
  );
}

const dateFmt = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });

// --- Image assessment -----------------------------------------------------------------------

const A = pl.panel.assessment;
const ASSESSMENT_VALUES = A.values as Record<string, string>;

function assessmentValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return pl.caseList.none;
  if (key === "damage_type") return (A.damageType as Record<string, string>)[String(value)] ?? String(value);
  if (key === "likely_cause") return (A.cause as Record<string, string>)[String(value)] ?? String(value);
  return ASSESSMENT_VALUES[String(value)] ?? String(value);
}

const ASSESSMENT_FIELDS: Record<ImageAssessment["kind"], [keyof typeof A | "summary_pl", string][]> = {
  return: [
    ["device_visible", A.device_visible],
    ["image_quality", A.image_quality],
    ["signs_of_use", A.signs_of_use],
    ["signs_of_use_details", A.signs_of_use_details],
    ["complete_set", A.complete_set],
    ["original_box_visible", A.original_box_visible],
    ["resellable_as_new", A.resellable_as_new],
    ["text_in_image", A.text_in_image],
    ["summary_pl", A.summary],
  ],
  complaint: [
    ["device_visible", A.device_visible],
    ["image_quality", A.image_quality],
    ["damage_visible", A.damage_visible],
    ["damage_type", A.damage_type],
    ["damage_location", A.damage_location],
    ["likely_cause", A.likely_cause],
    ["cause_reasoning", A.cause_reasoning],
    ["text_in_image", A.text_in_image],
    ["summary_pl", A.summary],
  ],
};

function ImageSection({ c }: { c: CaseRecord }) {
  const a = c.imageAssessment;
  const fields = a ? ASSESSMENT_FIELDS[a.kind] : [];
  const record = (a ?? {}) as Record<string, unknown>;
  return (
    <Section title={pl.panel.image}>
      {c.imagePath && (
        // eslint-disable-next-line @next/next/no-img-element -- served by an API route, already compressed
        <img
          src={`/api/cases/${c.id}/image`}
          alt={pl.panel.imageAlt}
          className="max-h-48 w-full rounded-md border border-border bg-muted object-contain"
        />
      )}
      {a ? (
        <dl className="flex flex-col gap-1.5">
          {fields.map(([key, label]) => (
            <Row key={key} label={label}>
              {assessmentValue(key, record[key])}
            </Row>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-text-muted">{pl.panel.noAssessment}</p>
      )}
    </Section>
  );
}

// --- Rules ----------------------------------------------------------------------------------

function RulesSection({ rules }: { rules: RuleResult[] }) {
  return (
    <Section title={pl.panel.rules}>
      <ul className="flex flex-col gap-1.5">
        {rules.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span
              className={cn(
                r.passed === false && "font-medium text-error",
                r.passed === true && "text-success",
                r.passed === null && "text-text-primary",
              )}
            >
              {r.labelPl}
            </span>
            {r.hard && <ToneBadge tone="neutral">{pl.panel.hard}</ToneBadge>}
            {r.approximation && <ToneBadge tone="warning">{pl.panel.approximation}</ToneBadge>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

// --- Jev ------------------------------------------------------------------------------------

function jevAnswerLabel(j: Judgment): string {
  if (j.status === "unavailable") return pl.jevAnswer.unavailable;
  if (j.status === "not_asked" || j.answer === null) return pl.jevAnswer.not_asked;
  const answers = pl.jevAnswer as Record<string, string>;
  if (j.questionKey === "recommended_decision" && (DECISIONS as readonly string[]).includes(j.answer)) {
    return decisionLabel(j.answer as Decision);
  }
  if (j.questionKey === "next_step" && (NEXT_STEPS as readonly string[]).includes(j.answer)) {
    return nextStepLabel(j.answer as NextStep);
  }
  return answers[j.answer] ?? j.answer;
}

function JevSection({ judgments }: { judgments: Judgment[] }) {
  return (
    <Section title={pl.panel.jev}>
      <ul className="flex flex-col gap-3">
        {judgments.map((j) => {
          const ok = j.status === "ok";
          return (
            <li key={j.questionKey} className="flex flex-col gap-0.5 text-sm">
              <span className="font-medium text-text-primary">{pl.jevQuestion[j.questionKey]}</span>
              <span className="text-text-primary">{jevAnswerLabel(j)}</span>
              {ok && (
                <span className="flex flex-wrap items-center gap-2 text-text-muted">
                  <span>{j.probability === null ? pl.caseList.none : `${(j.probability * 100).toFixed(1)}%`}</span>
                  <span className={j.met ? "text-success" : "text-error"}>
                    {j.met ? `✓ ${pl.panel.thresholdMet}` : `✗ ${pl.panel.thresholdNotMet}`}
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// --- Panel ----------------------------------------------------------------------------------

interface CasePanelProps {
  record: CaseRecord;
  rules: RuleResult[];
  judgments: Judgment[];
  proposal: Proposal | null;
}

const isReasonCategory = (v: string | null): v is ReasonCategory =>
  v !== null && (REASON_CATEGORIES as readonly string[]).includes(v);

/** Right-hand case panel (PRD §9.3): all stored inputs and results of the pipeline. */
export function CasePanel({ record: c, rules, judgments, proposal }: CasePanelProps) {
  const F = pl.panel.fields;
  const item = c.orderSnapshot?.item?.name ?? c.orderSnapshot?.product?.name ?? null;
  const reasons = proposal?.humanReviewReasons ?? [];
  return (
    <aside aria-label={pl.panel.title} className="rounded-lg border border-border bg-card px-4">
      <h2 className="sr-only">{pl.panel.title}</h2>
      <Section title={pl.panel.caseData}>
        <dl className="flex flex-col gap-1.5">
          <Row label={F.caseType}>{caseTypeLabel(c.caseType)}</Row>
          <Row label={F.order}>
            {c.orderId !== null ? (
              c.orderId
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                {F.noOrder}
                <ToneBadge tone="warning">{pl.panel.unverified}</ToneBadge>
              </span>
            )}
          </Row>
          {item && <Row label={F.item}>{item}</Row>}
          <Row label={F.category}>{categoryLabel(c.category)}</Row>
          <Row label={F.model}>{c.modelText}</Row>
          <Row label={F.purchaseDate}>
            {c.purchaseDateUsed ?? c.purchaseDateForm}
            {c.purchaseDateSource ? ` (${F.purchaseDateSource[c.purchaseDateSource]})` : ""}
          </Row>
          {c.reasonText && <Row label={F.reason}>{c.reasonText}</Row>}
          {isReasonCategory(c.reasonCategory) && (
            <Row label={F.reasonCategory}>{reasonCategoryLabel(c.reasonCategory)}</Row>
          )}
          <Row label={F.created}>{dateFmt.format(new Date(c.createdAt))}</Row>
          <Row label={F.businessDate}>{c.businessDate}</Row>
          <Row label={F.cost}>{`$${c.llmCostUsd.toFixed(4)}`}</Row>
        </dl>
      </Section>
      <ImageSection c={c} />
      <RulesSection rules={rules} />
      <JevSection judgments={judgments} />
      <Section title={pl.panel.nextStep}>
        {proposal ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <ToneBadge tone={decisionTone(proposal.decision)}>{decisionLabel(proposal.decision)}</ToneBadge>
              <ToneBadge tone={proposal.nextStep === "send_to_human" ? "info" : "neutral"}>
                {nextStepLabel(proposal.nextStep)}
              </ToneBadge>
            </div>
            {reasons.length > 0 ? (
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium text-text-primary">{pl.panel.reasonsTitle}</p>
                <ul className="list-disc pl-5 text-sm text-text-primary">
                  {reasons.map((r) => (
                    <li key={r}>{humanReasonLabel(r)}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-text-muted">{pl.panel.noReasons}</p>
            )}
          </>
        ) : (
          <p className="text-sm text-text-muted">{pl.caseList.none}</p>
        )}
      </Section>
    </aside>
  );
}

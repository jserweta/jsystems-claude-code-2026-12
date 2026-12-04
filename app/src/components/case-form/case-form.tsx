"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { firstInvalidField, validateCaseForm, validateImageFile, type FieldErrors } from "@/domain/case-form";
import { CASE_TYPES, PIPELINE_STEPS, type CaseType, type Category, type PipelineStep } from "@/domain/vocabulary";
import { pl } from "@/lib/i18n/pl";
import { readNdjson } from "@/lib/ndjson";
import { Field, describedBy, fieldId } from "./field";
import { ImageDrop } from "./image-drop";
import { ItemPicker } from "./item-picker";
import { MismatchHint } from "./mismatch-hint";
import { computeMismatches, type LoadedOrder } from "./mismatch";
import { PipelineProgress, initialStepStates, type StepStates } from "./pipeline-progress";
import { ServiceErrorBanner } from "./service-error-banner";

interface FormValues {
  caseType: CaseType | "";
  orderId: string;
  orderItemId: number | null;
  category: string;
  model: string;
  purchaseDate: string;
  reason: string;
}

const EMPTY_VALUES: FormValues = {
  caseType: "",
  orderId: "",
  orderItemId: null,
  category: "",
  model: "",
  purchaseDate: "",
  reason: "",
};

type LookupState = "idle" | "loading" | "notFound" | "invalid" | "failed";
type Phase = "idle" | "running" | "error";

const FIELD_KEYS = new Set<string>([
  "caseType",
  "orderId",
  "orderItemId",
  "category",
  "model",
  "purchaseDate",
  "reason",
  "image",
]);

const isPipelineStep = (v: unknown): v is PipelineStep => (PIPELINE_STEPS as readonly unknown[]).includes(v);

function focusField(name: string) {
  requestAnimationFrame(() => document.getElementById(fieldId(name))?.focus());
}

interface CaseFormProps {
  businessDate: string;
  categories: readonly Category[];
}

export function CaseForm({ businessDate, categories }: CaseFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>(EMPTY_VALUES);
  const valuesRef = useRef<FormValues>(EMPTY_VALUES);
  const [order, setOrderState] = useState<LoadedOrder | null>(null);
  const orderRef = useRef<LoadedOrder | null>(null);
  const [lookup, setLookup] = useState<LookupState>("idle");
  const lookupSeq = useRef(0);
  const lookupPromise = useRef<Promise<void> | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [steps, setSteps] = useState<StepStates>(initialStepStates);
  const [banner, setBanner] = useState<{ code: string | undefined } | null>(null);
  const caseIdRef = useRef<number | string | null>(null);

  const processing = phase === "running";
  const multiItem = (order?.items.length ?? 0) > 1;
  const mismatches = computeMismatches(values, order);

  function update(patch: Partial<FormValues>) {
    valuesRef.current = { ...valuesRef.current, ...patch };
    setValues(valuesRef.current);
    const cleared = Object.keys(patch).filter((k) => k in errors);
    if (cleared.length > 0) {
      setErrors((prev) => {
        const next = { ...prev };
        for (const k of cleared) delete next[k as keyof FieldErrors];
        return next;
      });
    }
  }

  function setOrder(next: LoadedOrder | null) {
    orderRef.current = next;
    setOrderState(next);
  }

  // ---- order lookup (on blur) ----
  async function doLookup(raw: string) {
    const seq = ++lookupSeq.current;
    setLookup("loading");
    try {
      const res = await fetch(`/api/orders/${raw}`);
      if (seq !== lookupSeq.current) return;
      if (res.status === 404) {
        setOrder(null);
        setLookup("notFound");
        return;
      }
      if (res.status === 400) {
        setOrder(null);
        setLookup("invalid");
        return;
      }
      if (!res.ok) throw new Error(`lookup ${res.status}`);
      const data = (await res.json()) as LoadedOrder;
      if (seq !== lookupSeq.current) return;
      setOrder(data);
      setLookup("idle");
      const only = data.items.length === 1 ? data.items[0] : undefined;
      if (only) {
        const item = only;
        update({
          orderItemId: item.itemId,
          category: item.category,
          model: item.name,
          purchaseDate: data.order.date,
        });
      } else {
        // AC-04: stay empty until an item is chosen
        update({ orderItemId: null, category: "", model: "", purchaseDate: "" });
      }
    } catch {
      if (seq !== lookupSeq.current) return;
      setOrder(null);
      setLookup("failed");
    }
  }

  function onOrderBlur() {
    const raw = valuesRef.current.orderId.trim();
    if (raw === "") {
      lookupSeq.current++;
      setOrder(null);
      setLookup("idle");
      return;
    }
    if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
      lookupSeq.current++;
      setOrder(null);
      setLookup("invalid");
      return;
    }
    if (orderRef.current && String(orderRef.current.order.id) === raw) return;
    const p = doLookup(raw).finally(() => {
      if (lookupPromise.current === p) lookupPromise.current = null;
    });
    lookupPromise.current = p;
  }

  function onPickItem(itemId: number) {
    const item = orderRef.current?.items.find((i) => i.itemId === itemId);
    if (!item || !orderRef.current) return;
    update({
      orderItemId: item.itemId,
      category: item.category,
      model: item.name,
      purchaseDate: orderRef.current.order.date,
    });
  }

  // ---- submit / pipeline ----
  function showFieldErrors(next: FieldErrors) {
    setErrors(next);
    const first = firstInvalidField(next);
    if (first) focusField(first);
  }

  async function runPipeline(start: () => Promise<Response>) {
    setPhase("running");
    setBanner(null);
    setErrors({});
    setSteps(initialStepStates());
    let outcome: "done" | "error" | null = null;

    const onEvent = (raw: unknown) => {
      if (typeof raw !== "object" || raw === null) return;
      const event = raw as Record<string, unknown>;
      switch (event.type) {
        case "case-created":
          caseIdRef.current = event.caseId as number | string;
          break;
        case "step-started":
          if (isPipelineStep(event.step)) setSteps((s) => ({ ...s, [event.step as PipelineStep]: "active" }));
          break;
        case "step-finished":
          if (isPipelineStep(event.step)) setSteps((s) => ({ ...s, [event.step as PipelineStep]: "done" }));
          break;
        case "error":
          outcome = "error";
          if (event.caseId !== undefined && event.caseId !== null) caseIdRef.current = event.caseId as number | string;
          if (isPipelineStep(event.step)) setSteps((s) => ({ ...s, [event.step as PipelineStep]: "error" }));
          setBanner({ code: typeof event.code === "string" ? event.code : undefined });
          setPhase("error");
          break;
        case "done":
          outcome = "done";
          router.push(`/sprawy/${String(event.caseId ?? caseIdRef.current)}`);
          break;
      }
    };

    try {
      const res = await start();
      if (!res.ok) {
        await handleHttpError(res);
        return;
      }
      if (!res.body) throw new Error("empty body");
      await readNdjson(res.body, onEvent);
      if (outcome === null) throw new Error("stream ended early");
    } catch {
      if (outcome !== "done") {
        setBanner({ code: undefined });
        setPhase("error");
      }
    }
  }

  async function handleHttpError(res: Response) {
    if (res.status === 400) {
      const body = (await res.json().catch(() => null)) as { error?: { fieldErrors?: Record<string, string> } } | null;
      const fieldErrors: FieldErrors = {};
      for (const [k, v] of Object.entries(body?.error?.fieldErrors ?? {})) {
        if (FIELD_KEYS.has(k) && typeof v === "string") fieldErrors[k as keyof FieldErrors] = v;
      }
      if (Object.keys(fieldErrors).length > 0) {
        setPhase("idle");
        showFieldErrors(fieldErrors);
        return;
      }
    } else if (res.status === 413 || res.status === 415) {
      setPhase("idle");
      showFieldErrors({ image: res.status === 413 ? pl.errors.imageTooLarge : pl.errors.unsupportedFormat });
      return;
    }
    setBanner({ code: undefined });
    setPhase("error");
  }

  async function submit() {
    if (lookupPromise.current) await lookupPromise.current;
    const v = valuesRef.current;
    const loaded = orderRef.current;
    const result = validateCaseForm(
      {
        caseType: v.caseType === "" ? undefined : v.caseType,
        orderId: loaded ? String(loaded.order.id) : "",
        orderItemId: v.orderItemId,
        category: v.category === "" ? undefined : v.category,
        model: v.model,
        purchaseDate: v.purchaseDate,
        reason: v.reason,
      },
      image,
      businessDate,
      { requireOrderItem: (loaded?.items.length ?? 0) > 1 },
    );
    if (!result.ok) {
      showFieldErrors(result.fieldErrors);
      return;
    }
    const data = result.values;
    const body = new FormData();
    body.set("caseType", data.caseType);
    if (data.orderId !== null) body.set("orderId", String(data.orderId));
    if (data.orderItemId !== null) body.set("orderItemId", String(data.orderItemId));
    body.set("category", data.category);
    body.set("model", data.model);
    body.set("purchaseDate", data.purchaseDate);
    if (data.reason !== "") body.set("reason", data.reason);
    body.set("image", image as File);
    caseIdRef.current = null;
    await runPipeline(() => fetch("/api/cases", { method: "POST", body }));
  }

  function retry() {
    const id = caseIdRef.current;
    if (id === null) {
      void submit();
      return;
    }
    void runPipeline(() => fetch(`/api/cases/${id}/retry`, { method: "POST" }));
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (processing) return;
    void submit();
  }

  function onImageChange(file: File | null) {
    setImage(file);
    if (file === null) {
      setErrors((prev) => ({ ...prev, image: undefined }));
      return;
    }
    const error = validateImageFile(file);
    setErrors((prev) => ({ ...prev, image: error ?? undefined }));
  }

  const lookupMessage =
    lookup === "notFound"
      ? pl.form.orderNotFound
      : lookup === "invalid"
        ? pl.form.orderInvalid
        : lookup === "failed"
          ? pl.form.orderLookupFailed
          : null;
  const orderStatus = order?.order.status;
  const statusLabel = orderStatus
    ? ((pl.rules.values.orderStatus as Record<string, string>)[orderStatus] ?? orderStatus)
    : "";
  const statusWarning = orderStatus === "cancelled" || orderStatus === "pending";

  const orderExtra =
    lookup === "loading" ? (
      <p role="status" className="flex items-center gap-2 text-xs text-text-muted">
        <Spinner className="size-3.5" aria-hidden="true" />
        {pl.form.orderLookup}
      </p>
    ) : lookupMessage ? (
      <p role="status" className="text-sm text-warning-foreground">
        {lookupMessage}
      </p>
    ) : order ? (
      <div className="flex flex-col gap-1.5">
        <p className="text-sm text-text-secondary">
          {pl.form.orderSummary(order.order.date, statusLabel, order.customerCases12m)}
        </p>
        {statusWarning ? (
          <p className="rounded-md bg-warning-bg px-2 py-1.5 text-xs text-warning-foreground">
            {pl.form.orderStatusWarning(statusLabel)}
          </p>
        ) : null}
      </div>
    ) : null;

  const reasonSuffix =
    values.caseType === "complaint"
      ? ` (${pl.form.reasonRequired})`
      : values.caseType === "return"
        ? ` (${pl.form.reasonOptional})`
        : "";

  return (
    <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-5">
      <fieldset disabled={processing} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
        <Field name="caseType" labelId="caseType-label" label={pl.form.caseType} error={errors.caseType}>
          <ToggleGroup
            type="single"
            variant="outline"
            value={values.caseType}
            onValueChange={(v) => {
              if (v) update({ caseType: v as CaseType });
            }}
            aria-labelledby="caseType-label"
            aria-invalid={Boolean(errors.caseType)}
            aria-describedby={describedBy("caseType", { error: Boolean(errors.caseType) })}
          >
            {CASE_TYPES.map((t, i) => (
              <ToggleGroupItem
                key={t}
                value={t}
                id={i === 0 ? fieldId("caseType") : undefined}
                className="px-4 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                {pl.caseType[t]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>

        <Field
          name="orderId"
          label={pl.form.orderId}
          hint={pl.form.orderIdHint}
          error={errors.orderId}
          extra={orderExtra}
        >
          <Input
            id={fieldId("orderId")}
            inputMode="numeric"
            autoComplete="off"
            value={values.orderId}
            onChange={(e) => update({ orderId: e.target.value })}
            onBlur={onOrderBlur}
            aria-invalid={Boolean(errors.orderId)}
            aria-describedby={describedBy("orderId", {
              hint: true,
              extra: orderExtra !== null,
              error: Boolean(errors.orderId),
            })}
          />
        </Field>

        {multiItem && order ? (
          <Field
            name="orderItemId"
            labelId="orderItemId-label"
            label={pl.form.itemPicker}
            hint={pl.form.itemPickerHint}
            error={errors.orderItemId}
          >
            <ItemPicker
              items={order.items}
              value={values.orderItemId}
              onChange={onPickItem}
              hasError={Boolean(errors.orderItemId)}
            />
          </Field>
        ) : null}

        <Field
          name="category"
          label={pl.form.category}
          error={errors.category}
          extra={mismatches.category ? <MismatchHint field="category" mismatches={mismatches} /> : null}
        >
          <Select value={values.category} onValueChange={(v) => update({ category: v })}>
            <SelectTrigger
              id={fieldId("category")}
              className="w-full"
              aria-invalid={Boolean(errors.category)}
              aria-describedby={describedBy("category", {
                extra: Boolean(mismatches.category),
                error: Boolean(errors.category),
              })}
            >
              <SelectValue placeholder={pl.form.categoryPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>
                  {pl.category[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field
          name="model"
          label={pl.form.model}
          error={errors.model}
          extra={mismatches.model ? <MismatchHint field="model" mismatches={mismatches} /> : null}
        >
          <Input
            id={fieldId("model")}
            autoComplete="off"
            value={values.model}
            onChange={(e) => update({ model: e.target.value })}
            aria-invalid={Boolean(errors.model)}
            aria-describedby={describedBy("model", { extra: Boolean(mismatches.model), error: Boolean(errors.model) })}
          />
        </Field>

        <Field
          name="purchaseDate"
          label={pl.form.purchaseDate}
          error={errors.purchaseDate}
          extra={mismatches.purchaseDate ? <MismatchHint field="purchaseDate" mismatches={mismatches} /> : null}
        >
          <Input
            id={fieldId("purchaseDate")}
            type="date"
            max={businessDate}
            value={values.purchaseDate}
            onChange={(e) => update({ purchaseDate: e.target.value })}
            aria-invalid={Boolean(errors.purchaseDate)}
            aria-describedby={describedBy("purchaseDate", {
              extra: Boolean(mismatches.purchaseDate),
              error: Boolean(errors.purchaseDate),
            })}
          />
        </Field>

        <Field name="reason" label={`${pl.form.reason}${reasonSuffix}`} error={errors.reason}>
          <Textarea
            id={fieldId("reason")}
            rows={4}
            value={values.reason}
            onChange={(e) => update({ reason: e.target.value })}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={describedBy("reason", { error: Boolean(errors.reason) })}
          />
        </Field>

        <Field name="image" labelId="image-label" label={pl.form.image} hint={pl.form.imageHint} error={errors.image}>
          <ImageDrop file={image} onChange={onImageChange} hasError={Boolean(errors.image)} />
        </Field>
      </fieldset>

      {phase !== "idle" ? <PipelineProgress states={steps} /> : null}
      {phase === "error" && banner ? <ServiceErrorBanner code={banner.code} onRetry={retry} /> : null}

      <div>
        <Button type="submit" size="lg" className="h-10 px-6 text-sm" disabled={processing}>
          {processing ? (
            <>
              <Spinner aria-hidden="true" />
              {pl.form.submitting}
            </>
          ) : (
            pl.form.submit
          )}
        </Button>
      </div>
    </form>
  );
}

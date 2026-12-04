// Shared case form schema for client and server (ADR-005 §4, FE-03; PRD AC-01, AC-08–AC-11).
import { z } from "zod";
import { pl } from "@/lib/i18n/pl";
import { compareDates, isIsoDate } from "./dates";
import { CASE_TYPES, CATEGORIES } from "./vocabulary";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const ACCEPTED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"] as const;

const e = pl.form.errors;

const optionalPositiveInt = (message: string) =>
  z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined) return null;
      const s = String(v).trim();
      if (s === "") return null;
      if (!/^\d+$/.test(s) || Number(s) <= 0 || !Number.isSafeInteger(Number(s))) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return Number(s);
    });

/** Field keys used for inline errors and focus order (PRD §9.2 field order). */
export const CASE_FORM_FIELDS = [
  "caseType",
  "orderId",
  "orderItemId",
  "category",
  "model",
  "purchaseDate",
  "reason",
  "image",
] as const;
export type CaseFormField = (typeof CASE_FORM_FIELDS)[number];

export function makeCaseFormSchema(businessDate: string) {
  return z
    .object({
      caseType: z.enum(CASE_TYPES, { error: e.caseTypeRequired }),
      orderId: optionalPositiveInt(pl.form.orderInvalid),
      orderItemId: optionalPositiveInt(e.orderItemRequired),
      category: z.enum(CATEGORIES, { error: e.categoryRequired }),
      model: z
        .string({ error: e.modelRequired })
        .trim()
        .min(1, { error: e.modelRequired })
        .max(120, { error: e.modelTooLong }),
      purchaseDate: z
        .string({ error: e.purchaseDateRequired })
        .trim()
        .min(1, { error: e.purchaseDateRequired })
        .refine(isIsoDate, { error: e.purchaseDateInvalid })
        .refine((d) => !isIsoDate(d) || compareDates(d, businessDate) <= 0, {
          error: e.purchaseDateFuture(businessDate),
        }),
      reason: z
        .string()
        .optional()
        .nullable()
        .transform((v) => (v ?? "").trim())
        .pipe(z.string().max(4000, { error: e.reasonTooLong })),
    })
    .superRefine((v, ctx) => {
      if (v.caseType === "complaint" && v.reason.length === 0) {
        ctx.addIssue({ code: "custom", path: ["reason"], message: e.reasonRequired });
      }
    });
}

export type CaseFormInput = z.input<ReturnType<typeof makeCaseFormSchema>>;
export type CaseFormValues = z.output<ReturnType<typeof makeCaseFormSchema>>;

export interface ImageFileLike {
  name: string;
  size: number;
  type: string;
}

/** Client-side fast feedback for the image (AC-10, AC-11). The server sniffs the bytes and is authoritative. */
export function validateImageFile(file: ImageFileLike | null | undefined, maxBytes = MAX_UPLOAD_BYTES): string | null {
  if (!file) return e.imageRequired;
  const lower = file.name.toLowerCase();
  const extOk = ACCEPTED_IMAGE_EXTENSIONS.some((x) => lower.endsWith(x));
  const typeOk = file.type === "" || (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type);
  if (!extOk || !typeOk || file.size > maxBytes || file.size === 0) return e.imageInvalid;
  return null;
}

export type FieldErrors = Partial<Record<CaseFormField, string>>;

/** Validates all fields and returns the first error per field, keyed like the server's fieldErrors. */
export function validateCaseForm(
  /** Raw values from the browser form or multipart body; validated here. */
  input: Record<string, unknown>,
  image: ImageFileLike | null | undefined,
  businessDate: string,
  opts: { requireOrderItem?: boolean; maxBytes?: number } = {},
): { ok: true; values: CaseFormValues } | { ok: false; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {};
  const parsed = makeCaseFormSchema(businessDate).safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as CaseFormField | undefined;
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
  }
  if (opts.requireOrderItem && parsed.success && parsed.data.orderItemId === null) {
    fieldErrors.orderItemId = e.orderItemRequired;
  }
  const imageError = validateImageFile(image, opts.maxBytes);
  if (imageError) fieldErrors.image = imageError;
  if (parsed.success && Object.keys(fieldErrors).length === 0) return { ok: true, values: parsed.data };
  return { ok: false, fieldErrors };
}

/** The first invalid field in PRD form order, to receive focus. */
export function firstInvalidField(errors: FieldErrors): CaseFormField | null {
  return CASE_FORM_FIELDS.find((f) => errors[f]) ?? null;
}

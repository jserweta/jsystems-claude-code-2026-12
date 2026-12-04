import { validateCaseForm } from "@/domain/case-form";
import { pl } from "@/lib/i18n/pl";
import { getConfig } from "@/server/config";
import { ImageError } from "@/server/images/compress";
import { jsonError } from "@/server/http";
import { getPipelineDeps } from "@/server/pipeline/deps";
import { intakeCase } from "@/server/pipeline/intake";
import { runCase } from "@/server/pipeline/run";
import { ndjsonResponse } from "@/server/pipeline/stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// POST /api/cases (ADR-002 §3.2, §5): validate before the stream, store the case, stream NDJSON.
export async function POST(req: Request) {
  const config = getConfig();
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > config.UPLOAD_MAX_BYTES + 64 * 1024) {
    return jsonError(413, "IMAGE_TOO_LARGE", pl.errors.imageTooLarge);
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, "VALIDATION", pl.errors.validation);
  }
  const imageEntry = form.get("image");
  const image = imageEntry instanceof File ? imageEntry : null;
  const raw = Object.fromEntries(
    ["caseType", "orderId", "orderItemId", "category", "model", "purchaseDate", "reason"].map((k) => {
      const v = form.get(k);
      return [k, typeof v === "string" ? v : undefined];
    }),
  );

  const deps = getPipelineDeps();
  // Order checks: unknown order → field error; multi-item order requires a chosen item (AC-04, AC-05).
  let requireOrderItem = false;
  const orderIdRaw = (raw.orderId ?? "").trim();
  const fieldErrors: Record<string, string> = {};
  if (/^\d+$/.test(orderIdRaw) && Number(orderIdRaw) > 0) {
    const order = deps.orders.getOrder(Number(orderIdRaw), config.BUSINESS_DATE);
    if (!order) fieldErrors.orderId = pl.form.orderNotFound;
    else {
      requireOrderItem = order.items.length > 1;
      const itemId = Number(raw.orderItemId ?? 0);
      if (itemId && !order.items.some((i) => i.itemId === itemId)) fieldErrors.orderItemId = pl.form.errors.orderItemRequired;
    }
  }
  if (image && image.size > config.UPLOAD_MAX_BYTES) return jsonError(413, "IMAGE_TOO_LARGE", pl.errors.imageTooLarge);
  const v = validateCaseForm(
    raw,
    image ? { name: image.name, size: image.size, type: image.type || "" } : null,
    config.BUSINESS_DATE,
    { requireOrderItem, maxBytes: config.UPLOAD_MAX_BYTES },
  );
  if (!v.ok || Object.keys(fieldErrors).length > 0 || !image) {
    return jsonError(400, "VALIDATION", pl.form.errors.generic, { fieldErrors: { ...(v.ok ? {} : v.fieldErrors), ...fieldErrors } });
  }

  let caseId: string;
  try {
    caseId = await intakeCase({
      cases: deps.cases,
      uploadsDir: deps.uploadsDir,
      businessDate: config.BUSINESS_DATE,
      values: v.values,
      imageBytes: Buffer.from(await image.arrayBuffer()),
      maxBytes: config.UPLOAD_MAX_BYTES,
    });
  } catch (err) {
    if (err instanceof ImageError) {
      if (err.code === "IMAGE_TOO_LARGE" || err.code === "IMAGE_TOO_LARGE_PIXELS") {
        return jsonError(413, "IMAGE_TOO_LARGE", pl.errors.imageTooLarge);
      }
      return jsonError(415, "UNSUPPORTED_FORMAT", pl.errors.unsupportedFormat);
    }
    throw err;
  }
  return ndjsonResponse((emit) => runCase(deps, caseId, emit), { type: "case-created", caseId });
}

// GET /api/cases (ADR-003 §5, Phase 2): case list rows, newest first.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
    return jsonError(400, "VALIDATION", pl.errors.validation);
  }
  const { getRepos } = await import("@/server/db/repos");
  return Response.json({ cases: getRepos().casesRead.list({ limit, offset }) }, { headers: { "Cache-Control": "no-store" } });
}

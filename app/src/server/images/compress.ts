import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

// ADR-001 §3.2 / §5 / P-01: server-side image intake, normalized to JPEG <= 1600 px.

export type ImageErrorCode =
  | "IMAGE_TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "IMAGE_TOO_LARGE_PIXELS"
  | "CORRUPT_IMAGE";

export class ImageError extends Error {
  readonly code: ImageErrorCode;
  constructor(code: ImageErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ImageError";
    this.code = code;
  }
}

export interface CompressOptions {
  maxBytes?: number;
  maxPixels?: number;
  maxEdge?: number;
  quality?: number;
}

export interface CompressedImage {
  jpeg: Buffer;
  originalFormat: "jpeg" | "png" | "webp";
  width: number;
  height: number;
  bytesIn: number;
  bytesOut: number;
}

const ACCEPTED = new Set(["jpeg", "png", "webp"]);

function mapSharpError(e: unknown): ImageError {
  const msg = e instanceof Error ? e.message : String(e);
  if (/pixel limit/i.test(msg)) return new ImageError("IMAGE_TOO_LARGE_PIXELS", msg);
  if (/unsupported image format/i.test(msg)) return new ImageError("UNSUPPORTED_FORMAT", msg);
  return new ImageError("CORRUPT_IMAGE", msg);
}

export async function compressImage(
  bytes: Buffer | Uint8Array,
  opts: CompressOptions = {},
): Promise<CompressedImage> {
  const { maxBytes = 10 * 1024 * 1024, maxPixels = 50_000_000, maxEdge = 1600, quality = 80 } = opts;
  if (bytes.length > maxBytes) throw new ImageError("IMAGE_TOO_LARGE");
  if (bytes.length === 0) throw new ImageError("CORRUPT_IMAGE", "empty input");
  const input = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const sharpOpts = { limitInputPixels: maxPixels, failOn: "error" } as const;

  try {
    const meta = await sharp(input, sharpOpts).metadata();
    if (!meta.format || !ACCEPTED.has(meta.format)) throw new ImageError("UNSUPPORTED_FORMAT", meta.format);
    const { data, info } = await sharp(input, sharpOpts)
      .rotate()
      .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: false })
      .toBuffer({ resolveWithObject: true });
    return {
      jpeg: data,
      originalFormat: meta.format as CompressedImage["originalFormat"],
      width: info.width,
      height: info.height,
      bytesIn: input.length,
      bytesOut: data.length,
    };
  } catch (e) {
    throw e instanceof ImageError ? e : mapSharpError(e);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(s: string): boolean {
  return UUID_RE.test(s);
}

export function caseImagePath(uploadsDir: string, caseId: string): string | null {
  if (!isUuid(caseId)) return null;
  return path.join(path.resolve(uploadsDir), `${caseId}.jpg`);
}

export async function saveCaseImage(uploadsDir: string, caseId: string, jpeg: Buffer): Promise<string> {
  const target = caseImagePath(uploadsDir, caseId);
  if (!target) throw new Error("Invalid caseId: expected a UUID");
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, jpeg);
  return target;
}

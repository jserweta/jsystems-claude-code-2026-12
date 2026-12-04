import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import {
  caseImagePath,
  compressImage,
  ImageError,
  isUuid,
  saveCaseImage,
} from "@/server/images/compress";

// Real example images, read-only (assets/example-images/README.md).
const IMAGES = path.resolve(__dirname, "../../../../assets/example-images");

const examples = [
  { file: "laptop-1.png", format: "jpeg" },
  { file: "laptop-2.webp", format: "webp" },
  { file: "phone-1.jpg", format: "jpeg" },
  { file: "phone-2.jpeg", format: "jpeg" },
  { file: "phone-3.jpeg", format: "jpeg" },
] as const;

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ImageError);
    return (e as ImageError).code;
  }
  throw new Error("expected ImageError, promise resolved");
}

describe("compressImage with the example images", () => {
  for (const ex of examples) {
    it(`${ex.file}: sniffed as ${ex.format}, output is JPEG <= 1600 px without EXIF`, async () => {
      const input = await readFile(path.join(IMAGES, ex.file));
      const inMeta = await sharp(input).metadata();
      const out = await compressImage(input);
      console.log(`${ex.file}: ${inMeta.width}x${inMeta.height} -> ${out.width}x${out.height}`);

      expect(out.originalFormat).toBe(ex.format);
      expect(out.bytesIn).toBe(input.length);
      expect(out.bytesOut).toBe(out.jpeg.length);
      expect([...out.jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);

      const meta = await sharp(out.jpeg).metadata();
      expect(meta.format).toBe("jpeg");
      expect(meta.exif).toBeUndefined();
      expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(1600);
      expect(out.width).toBe(meta.width);
      expect(out.height).toBe(meta.height);
    });
  }

  it("laptop-1.png is accepted as JPEG despite the .png extension", async () => {
    const input = await readFile(path.join(IMAGES, "laptop-1.png"));
    const out = await compressImage(input);
    expect(out.originalFormat).toBe("jpeg");
    expect(Math.max(out.width, out.height)).toBe(1600);
  });

  it("phone-2.jpeg is not enlarged", async () => {
    const input = await readFile(path.join(IMAGES, "phone-2.jpeg"));
    const inMeta = await sharp(input).metadata();
    const out = await compressImage(input);
    expect(out.width).toBe(inMeta.width);
    expect(out.height).toBe(inMeta.height);
  });
});

describe("compressImage errors", () => {
  it("rejects > maxBytes with IMAGE_TOO_LARGE", async () => {
    expect(await codeOf(compressImage(Buffer.alloc(10 * 1024 * 1024 + 1)))).toBe("IMAGE_TOO_LARGE");
  });

  it("rejects empty input with CORRUPT_IMAGE", async () => {
    expect(await codeOf(compressImage(Buffer.alloc(0)))).toBe("CORRUPT_IMAGE");
  });

  it("rejects text renamed .jpg with UNSUPPORTED_FORMAT", async () => {
    expect(await codeOf(compressImage(Buffer.from("hello")))).toBe("UNSUPPORTED_FORMAT");
  });

  it("rejects a GIF with UNSUPPORTED_FORMAT", async () => {
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#0f0" } })
      .gif()
      .toBuffer();
    expect(await codeOf(compressImage(gif))).toBe("UNSUPPORTED_FORMAT");
  });

  it("rejects an image over maxPixels with IMAGE_TOO_LARGE_PIXELS", async () => {
    const png = await sharp({ create: { width: 8000, height: 8000, channels: 3, background: "#fff" } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(await codeOf(compressImage(png, { maxPixels: 1_000_000 }))).toBe("IMAGE_TOO_LARGE_PIXELS");
  });

  it("rejects a truncated image with CORRUPT_IMAGE", async () => {
    const png = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#00f" } })
      .png()
      .toBuffer();
    expect(await codeOf(compressImage(png.subarray(0, 40)))).toBe("CORRUPT_IMAGE");
  });
});

describe("case image storage", () => {
  const dirs: string[] = [];
  afterAll(async () => {
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
  });

  it("isUuid and caseImagePath validate the id", () => {
    const id = randomUUID();
    expect(isUuid(id)).toBe(true);
    expect(isUuid("../../x")).toBe(false);
    expect(caseImagePath("/u", "../../x")).toBeNull();
    expect(caseImagePath(path.resolve("/u"), id)).toBe(path.join(path.resolve("/u"), `${id}.jpg`));
  });

  it("saveCaseImage rejects a traversal id", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hsdc-img-"));
    dirs.push(dir);
    await expect(saveCaseImage(dir, "../../x", Buffer.from([1]))).rejects.toThrow();
  });

  it("saveCaseImage writes {uuid}.jpg and returns the absolute path", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hsdc-img-"));
    dirs.push(dir);
    const id = randomUUID();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const p = await saveCaseImage(path.join(dir, "uploads"), id, jpeg);
    expect(path.isAbsolute(p)).toBe(true);
    expect(path.basename(p)).toBe(`${id}.jpg`);
    expect(await readFile(p)).toEqual(jpeg);
  });
});

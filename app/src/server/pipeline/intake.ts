import "server-only";
import { randomUUID } from "node:crypto";
import type { CaseFormValues } from "@/domain/case-form";
import { compressImage, saveCaseImage } from "../images/compress";
import type { CaseRepo } from "../db/repos/case-repo";

/**
 * Compresses the image, then stores the case row and the image before any model call
 * (D-06, AC-48). Throws ImageError for oversized / unsupported images (no case row created).
 */
export async function intakeCase(args: {
  cases: CaseRepo;
  uploadsDir: string;
  businessDate: string;
  values: CaseFormValues;
  imageBytes: Buffer;
  maxBytes: number;
}): Promise<string> {
  const img = await compressImage(args.imageBytes, { maxBytes: args.maxBytes });
  const caseId = randomUUID();
  const imagePath = await saveCaseImage(args.uploadsDir, caseId, img.jpeg);
  args.cases.create(
    {
      businessDate: args.businessDate,
      caseType: args.values.caseType,
      orderId: args.values.orderId,
      orderItemId: args.values.orderItemId,
      category: args.values.category,
      modelText: args.values.model,
      purchaseDateForm: args.values.purchaseDate,
      reasonText: args.values.reason.length > 0 ? args.values.reason : null,
    },
    caseId,
  );
  args.cases.saveImage(caseId, {
    path: imagePath,
    originalFormat: img.originalFormat,
    bytesIn: img.bytesIn,
    bytesOut: img.bytesOut,
  });
  return caseId;
}

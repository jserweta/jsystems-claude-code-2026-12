import "server-only";
import { readFileSync } from "node:fs";
import { ThresholdsConfigSchema, type ThresholdsConfig } from "@/domain/types";
// Static import: bundled with the server build (no dynamic filesystem access at runtime).
import thresholdsFile from "../../config/decision-thresholds.json";
import type { AppConfig } from "./config-schema";

export class ThresholdsMismatchError extends Error {
  constructor(fileModel: string, envModel: string) {
    super(
      `config/decision-thresholds.json is tuned for ${fileModel}, but JEV_MODEL is ${envModel}. ` +
        "Thresholds are tuned per Jev version (ADR-001 §4.4): re-run the evaluation before switching.",
    );
    this.name = "ThresholdsMismatchError";
  }
}

/**
 * Validates the versioned thresholds and refuses a file pinned to another Jev model.
 * `file` lets the evaluation replay candidate files; the app uses the bundled config.
 */
export function loadThresholds(config: Pick<AppConfig, "JEV_MODEL">, file?: string): ThresholdsConfig {
  const raw: unknown = file ? JSON.parse(readFileSync(file, "utf8")) : thresholdsFile;
  const parsed = ThresholdsConfigSchema.parse(raw);
  if (parsed.jevModel !== config.JEV_MODEL) throw new ThresholdsMismatchError(parsed.jevModel, config.JEV_MODEL);
  return parsed;
}

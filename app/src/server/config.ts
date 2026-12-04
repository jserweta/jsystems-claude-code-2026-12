import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { parseConfig, type AppConfig } from "./config-schema";

export { ConfigError, isPinnedJevModel, parseConfig, resolveModelIds } from "./config-schema";
export type { AppConfig } from "./config-schema";

/**
 * Environment = optional app/.env.local, overridden by real process variables (ADR-007 A-05).
 * The file is parsed, never printed.
 */
export function loadEnvironment(appRoot = process.cwd()): Record<string, string | undefined> {
  const file = path.join(appRoot, ".env.local");
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  return { ...fromFile, ...process.env };
}

let cached: AppConfig | undefined;

/** Parsed once per process; throws ConfigError naming the variable when invalid. */
export function getConfig(): AppConfig {
  cached ??= parseConfig(loadEnvironment());
  return cached;
}

/** For tests that change process.env between cases. */
export function resetConfigCache(): void {
  cached = undefined;
}

/** Absolute paths resolved against the app root. */
export function resolvePaths(config: AppConfig, appRoot = process.cwd()) {
  const dataDir = path.resolve(appRoot, config.DATA_DIR);
  return {
    dataDir,
    labDb: path.join(dataDir, "lab.db"),
    appDb: path.join(dataDir, "app.db"),
    uploadsDir: path.join(dataDir, "uploads"),
    kbDir: path.resolve(appRoot, config.KB_DIR),
    exerciseDataDir: path.resolve(appRoot, config.EXERCISE_DATA_DIR),
  };
}

// Live configuration for integration tests (D-07): the real key and models, never fakes.
// A missing variable fails the test with the ConfigError naming it (never a skip).
import { loadEnvironment, parseConfig, type AppConfig } from "@/server/config";
import { APP_ROOT } from "./db";

export function liveConfig(overrides: Record<string, string> = {}): AppConfig {
  return parseConfig({ ...loadEnvironment(APP_ROOT), ...overrides });
}

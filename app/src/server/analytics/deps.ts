import "server-only";
import path from "node:path";
import { getModels } from "../ai/models";
import { getConfig, resolvePaths } from "../config";
import { getDb } from "../db";
import type { AnalyticsDeps } from "./agent";

/** Production wiring for the analytics routes (Phase 3, behind ENABLE_ANALYTICS). */
export function getAnalyticsDeps(): AnalyticsDeps {
  const config = getConfig();
  const paths = resolvePaths(config);
  const { labRead, appRead, appWrite } = getDb();
  return {
    labRead,
    appRead,
    appWrite,
    labDb: paths.labDb,
    appDb: paths.appDb,
    models: getModels(),
    businessDate: config.BUSINESS_DATE,
    rowLimit: config.ANALYTICS_ROW_LIMIT,
    timeoutMs: config.ANALYTICS_TIMEOUT_MS,
    workerFile: path.join(process.cwd(), "scripts", "sql-worker.mjs"),
  };
}

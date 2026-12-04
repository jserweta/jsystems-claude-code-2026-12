import "server-only";
import { getModels } from "../ai/models";
import { getConfig, resolvePaths } from "../config";
import { getRepos } from "../db/repos";
import { createJevClient } from "../jev/client";
import { getKb } from "../kb";
import { loadThresholds } from "../thresholds";
import type { PipelineDeps } from "./steps";

/** Production wiring for the routes. Tests and the evaluation build their own deps. */
export function getPipelineDeps(): PipelineDeps & { uploadsDir: string } {
  const config = getConfig();
  const repos = getRepos();
  return {
    cases: repos.cases,
    orders: repos.orders,
    history: repos.history,
    models: getModels(),
    jev: createJevClient(config),
    kb: getKb({ kbDir: resolvePaths(config).kbDir }),
    thresholds: loadThresholds(config),
    uploadsDir: resolvePaths(config).uploadsDir,
  };
}

import "server-only";
import { getConfig, resolvePaths } from "../config";
import { getConnections, type Connections } from "./connections";

/** App-wide connections for the configured DATA_DIR. */
export function getDb(): Connections {
  return getConnections(resolvePaths(getConfig()));
}

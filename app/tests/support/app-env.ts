// Points the app's own config (getConfig/getDb) at a test data dir for route-handler tests.
import { mkdtempSync, copyFileSync } from "node:fs";
import path from "node:path";
import { closeAllConnections } from "@/server/db/connections";
import { resetConfigCache } from "@/server/config";
import { testDataDir } from "./db";

/** A data dir with its own app.db and a copy of the shared seeded lab.db. */
export function useAppDataDir(prefix = "route-"): string {
  const dir = mkdtempSync(path.join(testDataDir(), prefix));
  copyFileSync(path.join(testDataDir(), "lab.db"), path.join(dir, "lab.db"));
  process.env.DATA_DIR = dir;
  resetConfigCache();
  closeAllConnections();
  return dir;
}

// Vitest global setup (ADR-006 §3.3): a seeded lab.db shared read-only by every test file.
// scripts/test-all.mjs seeds DATA_DIR in stage 1 and passes it in; a direct `npx vitest run <file>`
// (TDD debugging only) seeds a local test dir once.
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export default async function setup() {
  const appRoot = path.resolve(__dirname, "..", "..");
  const dataDir = process.env.TEST_DATA_DIR
    ? path.resolve(appRoot, process.env.TEST_DATA_DIR)
    : path.join(appRoot, ".test-data", "vitest-local");
  process.env.TEST_DATA_DIR = dataDir;
  if (!existsSync(path.join(dataDir, "lab.db"))) {
    const seedModule = (await import(pathToFileURL(path.join(appRoot, "scripts", "db-seed.mjs")).href)) as {
      seed: (o: { dataDir: string; exerciseDataDir: string; quiet: boolean }) => unknown;
    };
    seedModule.seed({
      dataDir,
      exerciseDataDir: path.resolve(appRoot, "..", "course-materials", "exercise-data"),
      quiet: true,
    });
  }
}

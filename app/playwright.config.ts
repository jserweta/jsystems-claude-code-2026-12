import { defineConfig, devices } from "@playwright/test";

// Stage 5 (ADR-006 §3.5): real browser, real `next start` on port 3100, real OpenRouter + Jev.
// scripts/test-all.mjs builds the app and passes DATA_DIR / E2E_DATA_DIR; no retries, no mocks.
const dataDir = process.env.E2E_DATA_DIR ?? process.env.DATA_DIR ?? "./.test-data/e2e-local";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 240_000,
  expect: { timeout: 120_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [["list"], ["json", { outputFile: process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ?? "test-results/playwright.json" }]],
  outputDir: "test-results/e2e-artifacts",
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "pl-PL",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } } }],
  webServer: {
    command: "npx next start -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    timeout: 120_000,
    env: { ...(process.env as Record<string, string>), DATA_DIR: dataDir },
    stdout: "pipe",
    stderr: "pipe",
  },
});

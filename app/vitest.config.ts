import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// ADR-006 §3.1: one `vitest run` for unit (pure) and integration (real SQLite + real LLM/Jev) tests.
// No skip/todo/only: allowOnly is false here, ESLint bans skip/todo, and test-all.mjs fails on
// any skipped or todo count in the JSON report (TAC-006-05).
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws outside the react-server condition; tests run server code directly.
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    allowOnly: false,
    passWithNoTests: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
    maxConcurrency: 4,
    retry: 0,
    globalSetup: ["tests/support/global-setup.ts"],
  },
});

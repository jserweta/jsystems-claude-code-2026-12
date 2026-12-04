import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// ADR-006 §3.1: skipped, todo and focused tests are banned so `npm test` cannot pass by omission.
const bannedTestModifiers = ["it", "test", "describe", "suite"].flatMap((fn) =>
  ["skip", "skipIf", "todo", "only", "runIf", "fails"].map((mod) => ({
    selector: `MemberExpression[object.name='${fn}'][property.name='${mod}']`,
    message: `${fn}.${mod} is banned: every test must run against the real stack (ADR-006 §3.1, D-07).`,
  })),
);

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["tests/**/*.ts", "tests/**/*.tsx"],
    rules: {
      "no-restricted-syntax": ["error", ...bannedTestModifiers],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "ai/test", message: "Model mocks are banned (D-07)." },
            { name: "msw", message: "HTTP mocks are banned (D-07)." },
            { name: "nock", message: "HTTP mocks are banned (D-07)." },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "data/**",
    ".test-data/**",
    "test-results/**",
    "playwright-report/**",
    "coverage/**",
  ]),
]);

export default eslintConfig;

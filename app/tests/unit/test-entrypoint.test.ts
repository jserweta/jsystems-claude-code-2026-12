import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import { APP_ROOT } from "../support/db";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".next", "data", ".test-data", "test-results", "playwright-report"].includes(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js|json)$/.test(name)) out.push(p);
  }
  return out;
}

describe("single test entry point (ADR-006 TAC-006-01, ADR-000 TAC-07)", () => {
  it("package.json has exactly one test script and it runs test-all.mjs", () => {
    const pkg = JSON.parse(readFileSync(path.join(APP_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    const testScripts = Object.entries(pkg.scripts).filter(
      ([name, cmd]) => /test|eval/i.test(name) || /vitest|playwright test|eval\.mjs/i.test(cmd),
    );
    expect(testScripts).toEqual([["test", "node scripts/test-all.mjs"]]);
  });

  it("no mocking library is installed or imported (TAC-006-02)", () => {
    const pkg = readFileSync(path.join(APP_ROOT, "package.json"), "utf8");
    for (const lib of ['"msw"', '"nock"']) expect(pkg).not.toContain(lib);
    const banned = [/MockLanguageModel/, /simulateReadableStream/, /from ["']ai\/test["']/, /from ["']msw["']/, /from ["']nock["']/];
    const offenders = walk(path.join(APP_ROOT, "src"))
      .concat(walk(path.join(APP_ROOT, "tests")), walk(path.join(APP_ROOT, "scripts")))
      .filter((f) => !f.endsWith("test-entrypoint.test.ts"))
      .filter((f) => banned.some((re) => re.test(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("ESLint rejects skipped, todo and focused tests", async () => {
    const eslint = new ESLint({ cwd: APP_ROOT });
    const samples = [
      'import { it } from "vitest"; it.skip("x", () => {});',
      'import { describe } from "vitest"; describe.skipIf(true)("x", () => {});',
      'import { test } from "vitest"; test.todo("x");',
      'import { it } from "vitest"; it.only("x", () => {});',
    ];
    for (const code of samples) {
      const [result] = await eslint.lintText(code, { filePath: path.join(APP_ROOT, "tests", "unit", "sample.test.ts") });
      expect(result?.messages.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);
    }
  });
});

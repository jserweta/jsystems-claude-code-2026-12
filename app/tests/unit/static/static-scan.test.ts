// Repository scans that replace "grep in CI" (plan C-9): TAC-02, TAC-003-01, TAC-002-01, TAC-002-05, TAC-005-03.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APP_ROOT } from "../../support/db";

function files(dir: string, re = /\.(ts|tsx|mjs)$/): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (re.test(name)) out.push(p);
    }
  };
  walk(dir);
  return out;
}
const rel = (p: string) => path.relative(APP_ROOT, p).replaceAll("\\", "/");
const src = (sub: string) => files(path.join(APP_ROOT, "src", sub));

describe("static scans", () => {
  it("every src/server module imports server-only (TAC-02)", () => {
    const missing = src("server").filter((f) => !/^import "server-only";/m.test(readFileSync(f, "utf8")));
    expect(missing.map(rel)).toEqual([]);
  });

  it("no client component imports server code (TAC-005-02)", () => {
    const offenders = files(path.join(APP_ROOT, "src")).filter((f) => {
      const t = readFileSync(f, "utf8");
      return /^["']use client["']/m.test(t) && /^import (?!type)[^;]*from ["']@\/server\//m.test(t);
    });
    expect(offenders.map(rel)).toEqual([]);
  });

  it("`new DatabaseSync(` appears only in connections.ts, scripts and tests (TAC-003-01)", () => {
    const offenders = files(path.join(APP_ROOT, "src")).filter(
      (f) => readFileSync(f, "utf8").includes("new DatabaseSync(") && !rel(f).endsWith("src/server/db/connections.ts"),
    );
    expect(offenders.map(rel)).toEqual([]);
  });

  it("no deprecated AI SDK v6 names (TAC-002-01)", () => {
    const banned = /\b(stepCountIs|toUIMessageStreamResponse|generateObject|streamObject|initialMessages)\b|type:\s*["']image["']/;
    const offenders = files(path.join(APP_ROOT, "src")).filter((f) => banned.test(readFileSync(f, "utf8")));
    expect(offenders.map(rel)).toEqual([]);
  });

  it("every model call in src/server/ai and scripts passes an abortSignal (TAC-002-05)", () => {
    const callers = [...src("server/ai"), ...files(path.join(APP_ROOT, "scripts"))].filter((f) =>
      /\b(generateText|streamText)\(/.test(readFileSync(f, "utf8")),
    );
    expect(callers.length).toBeGreaterThan(0);
    for (const f of callers) {
      const t = readFileSync(f, "utf8");
      const calls = t.match(/\b(generateText|streamText)\(/g)?.length ?? 0;
      const signals = t.match(/abortSignal/g)?.length ?? 0;
      expect(signals, rel(f)).toBeGreaterThanOrEqual(calls);
    }
  });

  it("feature components contain no hard-coded Polish text (TAC-005-03)", () => {
    const polish = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
    const offenders = files(path.join(APP_ROOT, "src", "components"), /\.tsx?$/)
      .concat(files(path.join(APP_ROOT, "src", "app"), /\.tsx$/))
      .filter((f) => !rel(f).includes("/ui/") && !rel(f).includes("/ai-elements/"))
      .filter((f) =>
        readFileSync(f, "utf8")
          .split("\n")
          .some((line) => polish.test(line) && !line.trim().startsWith("//") && !line.trim().startsWith("*")),
      );
    expect(offenders.map(rel)).toEqual([]);
  });

  it("the API key is never read in client code (TAC-04, AC-66)", () => {
    const offenders = files(path.join(APP_ROOT, "src")).filter((f) => {
      const t = readFileSync(f, "utf8");
      return /OPENROUTER_API_KEY/.test(t) && !rel(f).startsWith("src/server/");
    });
    expect(offenders.map(rel)).toEqual([]);
    expect(readFileSync(path.join(APP_ROOT, "next.config.ts"), "utf8")).not.toMatch(/env\s*:/);
  });
});

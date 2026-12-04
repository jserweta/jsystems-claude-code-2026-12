import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

export interface PolicyRule {
  id: string;
  text: string;
}

export interface Policy {
  file: string;
  text: string;
  rules: PolicyRule[];
}

export interface Policies {
  zwroty: Policy;
  reklamacje: Policy;
}

function loadPolicy(contentDir: string, file: string): Policy {
  const text = readFileSync(path.join(contentDir, "policies", `${file}.md`), "utf8");
  const rules: PolicyRule[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\*\*([ZR]\d+)\.\*\*\s*(.+)$/.exec(line.trim());
    if (m?.[1] && m[2]) rules.push({ id: m[1], text: m[2].trim() });
  }
  return { file, text, rules };
}

export function loadPolicies(contentDir: string = path.join(process.cwd(), "content")): Policies {
  return {
    zwroty: loadPolicy(contentDir, "polityka-zwrotow"),
    reklamacje: loadPolicy(contentDir, "polityka-reklamacji"),
  };
}

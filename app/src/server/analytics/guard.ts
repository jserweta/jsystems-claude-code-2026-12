import "server-only";

export type GuardCode =
  | "EMPTY"
  | "TOO_LONG"
  | "MULTIPLE_STATEMENTS"
  | "NOT_SELECT"
  | "FORBIDDEN_KEYWORD"
  | "UNTERMINATED";

export type GuardResult =
  | { ok: true; normalized: string }
  | { ok: false; reason: string; code: GuardCode };

export const MAX_SQL_LENGTH = 5000;

export const GUARD_MESSAGES = {
  EMPTY: "Zapytanie jest puste",
  TOO_LONG: "Zapytanie jest za długie (maks. 5000 znaków)",
  MULTIPLE_STATEMENTS: "Dozwolone jest tylko jedno zapytanie SELECT",
  NOT_SELECT: "Dozwolone jest tylko jedno zapytanie SELECT",
  FORBIDDEN_KEYWORD: "Zapytanie zawiera niedozwolone słowo kluczowe",
  UNTERMINATED: "Zapytanie ma niezamknięty tekst lub komentarz",
} as const satisfies Record<GuardCode, string>;

const FORBIDDEN = new Set([
  "INSERT", "UPDATE", "DELETE", "REPLACE", "UPSERT", "DROP", "CREATE", "ALTER",
  "ATTACH", "DETACH", "PRAGMA", "VACUUM", "REINDEX", "ANALYZE", "TRANSACTION",
  "BEGIN", "COMMIT", "ROLLBACK", "SAVEPOINT", "LOAD_EXTENSION",
]);

type Token =
  | { kind: "word"; value: string; depth: number }
  | { kind: "semi"; index: number }
  | { kind: "other" };

const WORD = /[A-Za-z0-9_$]/;

/** Returns the index after the closing delimiter, or -1 when unterminated. */
function skipTo(sql: string, from: number, close: string, doubled: boolean): number {
  let end = sql.indexOf(close, from);
  while (doubled && end !== -1 && sql.charAt(end + 1) === close) {
    end = sql.indexOf(close, end + 2);
  }
  return end === -1 ? -1 : end + close.length;
}

function tokenize(sql: string): Token[] | null {
  const tokens: Token[] = [];
  let depth = 0;
  let i = 0;
  while (i < sql.length) {
    const c = sql.charAt(i);
    let next = i + 1;
    if (c === "'" || c === '"' || c === "`") {
      next = skipTo(sql, i + 1, c, true);
    } else if (c === "[") {
      next = skipTo(sql, i + 1, "]", false);
    } else if (c === "-" && sql.charAt(i + 1) === "-") {
      const nl = sql.indexOf("\n", i);
      next = nl === -1 ? sql.length : nl + 1;
    } else if (c === "/" && sql.charAt(i + 1) === "*") {
      next = skipTo(sql, i + 2, "*/", false);
    } else if (WORD.test(c)) {
      while (next < sql.length && WORD.test(sql.charAt(next))) next++;
      tokens.push({ kind: "word", value: sql.slice(i, next).toUpperCase(), depth });
    } else if (c === ";") {
      tokens.push({ kind: "semi", index: i });
    } else if (!/\s/.test(c)) {
      if (c === "(") depth++;
      else if (c === ")") depth = Math.max(0, depth - 1);
      tokens.push({ kind: "other" });
    }
    if (next === -1) return null;
    i = next;
  }
  return tokens;
}

function reject(code: GuardCode, keyword?: string): GuardResult {
  const base = GUARD_MESSAGES[code];
  return { ok: false, code, reason: keyword ? `${base}: ${keyword}` : base };
}

export function checkSql(sql: string): GuardResult {
  const trimmed = sql.trim();
  if (trimmed.length === 0) return reject("EMPTY");
  if (sql.length > MAX_SQL_LENGTH) return reject("TOO_LONG");

  const tokens = tokenize(trimmed);
  if (tokens === null) return reject("UNTERMINATED");

  const semis = tokens.flatMap((t, idx) => (t.kind === "semi" ? [idx] : []));
  if (semis.length > 1 || (semis.length === 1 && semis[0] !== tokens.length - 1)) {
    return reject("MULTIPLE_STATEMENTS");
  }

  const words = tokens.flatMap((t) => (t.kind === "word" ? [t] : []));
  const first = words[0]?.value;
  if (tokens[0]?.kind !== "word" || (first !== "SELECT" && first !== "WITH")) {
    return reject("NOT_SELECT");
  }

  for (const w of words) {
    if (FORBIDDEN.has(w.value)) return reject("FORBIDDEN_KEYWORD", w.value);
  }

  if (first === "WITH" && !words.some((w) => w.depth === 0 && w.value === "SELECT")) {
    return reject("NOT_SELECT");
  }

  const last = tokens[tokens.length - 1];
  const normalized =
    last?.kind === "semi" ? trimmed.slice(0, last.index).trimEnd() : trimmed;
  return { ok: true, normalized };
}

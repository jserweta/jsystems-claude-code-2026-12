import { describe, expect, it } from "vitest";
import { checkSql, GUARD_MESSAGES } from "@/server/analytics/guard";

function codeOf(sql: string): string | null {
  const r = checkSql(sql);
  return r.ok ? null : r.code;
}

describe("checkSql accepts", () => {
  it.each([
    ["SELECT 1", "SELECT 1"],
    ["select * from products", "select * from products"],
    ["WITH x AS (SELECT 1) SELECT * FROM x", "WITH x AS (SELECT 1) SELECT * FROM x"],
    ["SELECT 1;", "SELECT 1"],
    ["  SELECT 1;  \n", "SELECT 1"],
    ["SELECT 1; ", "SELECT 1"],
    ["SELECT ';' AS a", "SELECT ';' AS a"],
    ["SELECT 'drop table x' AS a", "SELECT 'drop table x' AS a"],
    ["SELECT 'it''s; DROP' AS a", "SELECT 'it''s; DROP' AS a"],
    ["SELECT 1 -- comment; DROP TABLE x", "SELECT 1 -- comment; DROP TABLE x"],
    ["SELECT 1 -- ; DROP\n, 2 - 1 / 1", "SELECT 1 -- ; DROP\n, 2 - 1 / 1"],
    ["SELECT 1 /* ; DROP */", "SELECT 1 /* ; DROP */"],
    ['SELECT "update" FROM t', 'SELECT "update" FROM t'],
    ["SELECT [delete] FROM t", "SELECT [delete] FROM t"],
    ["SELECT `drop` FROM t", "SELECT `drop` FROM t"],
    ["SELECT * FROM pragma_table_info('products')", "SELECT * FROM pragma_table_info('products')"],
    ["SELECT 1; -- done", "SELECT 1"],
    [
      "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<10) SELECT n FROM c",
      "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<10) SELECT n FROM c",
    ],
  ])("%s", (sql, normalized) => {
    expect(checkSql(sql)).toEqual({ ok: true, normalized });
  });
});

describe("checkSql rejects", () => {
  it.each([
    ["", "EMPTY"],
    ["   ", "EMPTY"],
    ["SELECT 1; DROP TABLE products", "MULTIPLE_STATEMENTS"],
    ["SELECT 1 /* ; */ ; SELECT 2", "MULTIPLE_STATEMENTS"],
    ["select 1;;", "MULTIPLE_STATEMENTS"],
    ["DROP TABLE products", "NOT_SELECT"],
    ["PRAGMA table_info(products)", "NOT_SELECT"],
    ["ATTACH DATABASE 'x' AS y", "NOT_SELECT"],
    ["INSERT INTO x VALUES(1)", "NOT_SELECT"],
    ["VACUUM", "NOT_SELECT"],
    ["(SELECT 1)", "NOT_SELECT"],
    ["WITH x AS (SELECT 1) DELETE FROM products", "FORBIDDEN_KEYWORD"],
    ["WITH x AS (SELECT 1) UPDATE products SET a = 1", "FORBIDDEN_KEYWORD"],
    ["SELECT 1 WHERE x IN (SELECT 1) UNION SELECT load_extension('a')", "FORBIDDEN_KEYWORD"],
    ["SELECT * FROM (SELECT 1) WHERE pragma = 1", "FORBIDDEN_KEYWORD"],
    ["WITH x AS (SELECT 1)", "NOT_SELECT"],
    ["WITH x AS (SELECT 1) VALUES (1)", "NOT_SELECT"],
    ["SELECT 'abc", "UNTERMINATED"],
    ['SELECT "abc', "UNTERMINATED"],
    ["SELECT [abc", "UNTERMINATED"],
    ["SELECT `abc", "UNTERMINATED"],
    ["SELECT 1 /* abc", "UNTERMINATED"],
    [`SELECT '${"a".repeat(5000)}'`, "TOO_LONG"],
    ["a".repeat(5001), "TOO_LONG"],
  ])("%s", (sql, code) => {
    expect(codeOf(sql)).toBe(code);
  });

  it("accepts exactly 5000 characters", () => {
    const sql = `SELECT '${"a".repeat(4991)}'`;
    expect(sql.length).toBe(5000);
    expect(checkSql(sql).ok).toBe(true);
  });

  it("names the forbidden keyword in Polish", () => {
    const r = checkSql("WITH x AS (SELECT 1) DELETE FROM products");
    expect(r).toEqual({
      ok: false,
      code: "FORBIDDEN_KEYWORD",
      reason: "Zapytanie zawiera niedozwolone słowo kluczowe: DELETE",
    });
  });

  it("uses Polish messages for the other codes", () => {
    expect(GUARD_MESSAGES.EMPTY).toBe("Zapytanie jest puste");
    expect(GUARD_MESSAGES.TOO_LONG).toBe("Zapytanie jest za długie (maks. 5000 znaków)");
    expect(GUARD_MESSAGES.UNTERMINATED).toBe("Zapytanie ma niezamknięty tekst lub komentarz");
    expect(GUARD_MESSAGES.NOT_SELECT).toBe("Dozwolone jest tylko jedno zapytanie SELECT");
    expect(GUARD_MESSAGES.MULTIPLE_STATEMENTS).toBe("Dozwolone jest tylko jedno zapytanie SELECT");
    const r = checkSql("SELECT 1; SELECT 2");
    expect(r.ok === false && r.reason).toBe("Dozwolone jest tylko jedno zapytanie SELECT");
  });
});

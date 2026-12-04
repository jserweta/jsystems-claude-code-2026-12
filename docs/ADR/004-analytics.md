# ADR-004: Support Manager Analytics (Phase 3)

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD §4.11, §6.10, §11.3

---

## 1. Scope

This ADR covers the Phase 3 analytics chat:
- the choice between text-to-SQL and predefined queries;
- the SQL guard and the read-only runner (row limit, timeout);
- the audit log;
- the correction loop and clarifying questions;
- how the executed SQL is revealed;
- the override statistics.

It does not cover the case chat (ADR-002) or the general persistence rules (ADR-003).

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| node:sqlite | https://nodejs.org/docs/latest-v24.x/api/sqlite.html | `readOnly`, `ATTACH … mode=ro`, `setAuthorizer`, `constants`, `StatementSync.iterate`, `columns()` |
| node:worker_threads | https://nodejs.org/docs/latest-v24.x/api/worker_threads.html | Running a query in a worker that can be terminated |
| AI SDK 7 | `/vercel/ai` | `streamText`, `tool`, `isStepCount`, `activeTools` |
| SQLite authorizer action codes | https://www.sqlite.org/c3ref/c_alter_table.html | `SQLITE_SELECT`, `SQLITE_READ`, `SQLITE_FUNCTION`, `SQLITE_RECURSIVE` |

---

## 3. Component Design

### 3.1 Analytics agent (`POST /api/analytics/chat`)
- **Same chat pattern as ADR-002 §3.3:** the client sends the last message; the server keeps the history in `chat_messages` under `analytics_session_id`. The session id is a UUID created by the page and kept in the URL (`/analityka?s=...`).
- **`streamText` call:** `models.analytics`, `stopWhen: isStepCount(6)`, and two tools:
  - **`runSql({ sql: string ≤ 5000 chars, purpose: string ≤ 200 })`** runs the query through the guard and the runner (§3.2–3.3). It returns `{ ok: true, columns, rows, rowCount, truncated }` or `{ ok: false, outcome, error, attemptsLeft }`.
  - **`showExecutedSql({})`** returns the SQL texts of the successful queries in the latest answer, read from the audit log. The UI renders this tool part as the "Pokaż SQL" block. That makes the shown SQL the SQL that actually ran, not text the model re-typed (AC-61, PRD §9.5).
- **System prompt:**
  - Role and prohibitions (PRD §11.3). Polish. At most 3 summary sentences.
  - **Never** retype the result table: the UI renders it from the `runSql` output.
  - The schema description (§3.4).
  - The business date and the period definitions (§3.4).
- **Ambiguous period (AC-59), enforced in code:** before calling the model, `detectAmbiguousPeriod(text)` checks the user message.
  - It flags the message when it contains an ambiguous time word (`ostatnio`, `niedawno`, `ostatnimi czasy`, `w ostatnim czasie`) and no explicit period: a year, a month name, a quarter (`Q1–Q4`, `kwartał` with an ordinal or "ostatni pełny"), a date, or "ostatnie N dni/miesięcy".
  - When flagged, the turn runs with `activeTools: []`, so no SQL can run, and the model is told to ask one clarifying question with 2–3 concrete options.
- **Correction limit (AC-60), enforced in code:**
  - A counter per user turn counts failed `runSql` attempts.
  - After the third failed attempt (the original plus 2 corrections), `runSql` stops executing and returns `{ ok: false, outcome: 'retry_limit' }`.
  - The model is instructed to answer "Nie udało się przygotować poprawnego zapytania" and quote the last error. The rejected attempts are audited.

### 3.2 SQL guard (`server/analytics/guard.ts`, pure)
`checkSql(sql) → { ok: true, normalized } | { ok: false, reason }`:
1. Accept 1–5 000 characters.
2. Tokenize, skipping string literals, quoted identifiers and comments (`--`, `/* */`).
3. **Exactly one statement.**
   - A `;` may appear only as the last non-whitespace token.
   - This check is required, not optional: `node:sqlite` `prepare()` silently compiles only the **first** statement of a multi-statement string. This was verified: `SELECT 1; DROP TABLE products` returned `[{1:1}]`.
4. The first keyword must be `SELECT` or `WITH`. A `WITH` must lead to a final `SELECT`; a write after `WITH` is also blocked by the authorizer.
5. Defense in depth: reject any of these keywords outside literals: `INSERT`, `UPDATE`, `DELETE`, `REPLACE`, `UPSERT`, `DROP`, `CREATE`, `ALTER`, `ATTACH`, `DETACH`, `PRAGMA`, `VACUUM`, `REINDEX`, `ANALYZE`, `TRANSACTION`, `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `LOAD_EXTENSION`.
6. Return Polish reasons, for example "Dozwolone jest tylko jedno zapytanie SELECT".

The guard is not the security boundary on its own. The read-only connection and the authorizer (§3.3) are, and either one alone blocks writes.

### 3.3 Read-only runner (`server/analytics/runner.ts` + `scripts/sql-worker.mjs`)
- **One worker per query.** The main thread starts a `Worker` from the plain JS file `scripts/sql-worker.mjs`, loaded by absolute path from `process.cwd()` so the Next.js bundler does not rewrite it.
- **The worker:**
  1. Opens `lab.db` with `{ readOnly: true }`.
  2. Runs `ATTACH DATABASE 'file:<app.db>?mode=ro' AS app`. This was verified to work on a read-only connection, and writes to `app.*` fail.
  3. **Then** installs `setAuthorizer`:
     - allow `SQLITE_SELECT`, `SQLITE_READ`, `SQLITE_FUNCTION` and `SQLITE_RECURSIVE`;
     - for `SQLITE_READ`, allow only these tables: `main.products`, `main.customers`, `main.orders`, `main.order_items`, `main.complaints`, `app.cases`, `app.proposals`, `app.final_decisions`, `app.rule_results`, `app.jev_judgments`. Reading `chat_messages`, `sql_audit_log` or `sqlite_*` is denied;
     - deny everything else, including `SQLITE_PRAGMA` and `SQLITE_ATTACH`.

     Verified: `DROP`, `ATTACH`, `PRAGMA` and pragma table-valued functions return "not authorized".
  4. Prepares the guarded SQL, reads `columns()`, and iterates rows until `ANALYTICS_ROW_LIMIT + 1` rows have been read. It then stops with `truncated = true`.
  5. Posts back `{ columns, rows, rowCount, truncated, durationMs }` or `{ error }`.
- **Timeout:** the main thread calls `worker.terminate()` after `ANALYTICS_TIMEOUT_MS` (5 000 ms) and records the outcome `timeout`. A synchronous SQLite call cannot be interrupted from the same thread, which is why the query runs in a worker.
- **Value conversion:** numbers and strings pass through as they are; BLOBs are replaced with `"[binary]"`; numeric values are rounded to 4 decimal places for display.
- **Audit:** every attempt, whether rejected by the guard, failed, timed out, truncated or successful, writes one `sql_audit_log` row through `auditRepo` on `appWrite`, **before** the tool returns. The row holds the session id, the user question, the SQL, the attempt number, the outcome, the row count, the duration and the error (AC-58).
- **Messages shown to the user** when the limit or timeout is hit (AC-57):
  - "Wynik obcięty do 200 wierszy";
  - "Zapytanie przekroczyło limit czasu 5 s".

### 3.4 Schema description and period definitions given to the model
- **Schema:** generated at startup from `sqlite_schema` for the allowlisted tables, with column comments added by hand:
  - dates are ISO text;
  - `complaints.type` is `complaint` or `return`;
  - `decision` is `accepted`, `rejected` or `partial refund`;
  - `decision_source` is `ai` or `human`;
  - the 9 reason categories;
  - the order `status` values;
  - the sample data spans 2024-07-01 … 2026-06-30;
  - the past `complaints` decisions are inconsistent, so they are reported as data and never interpreted as correct;
  - the `app.*` tables are the cases this app recorded.
- **Business date:** stated in the prompt.
- **Period definitions** given to the model:
  - "ostatni kwartał" means the last full calendar quarter before the business date (2026-04-01 … 2026-06-30 for the default);
  - "ostatni miesiąc" means the last full calendar month;
  - "w tym roku" means from 1 January of the business date's year to the business date.

  The model may use these literal dates in its SQL. No date arithmetic is required of it.

### 3.5 Override statistics (`GET /api/analytics/overrides`, predefined)
These are fixed parameterized queries on the analytics read-only connection, outside the LLM.
- **Per reason category:** count of final decisions, count with `decision_source = 'human'`, and the override rate in percent rounded to 1 decimal.
- **Per product:** the same three numbers, with the product name from `main.products` joined through `app.cases.product_id`. Cases without an order are grouped as "brak zamówienia".
- **Ordering:** by override rate descending, then by count.
- **Empty state:** "Brak decyzji końcowych". The page shows this view next to the chat (AC-62).

---

## 4. Data Structures
- **`runSql` input:** `{ sql, purpose }`.
- **`runSql` output:** `{ ok, outcome, columns: string[], rows: (string|number|null)[][], rowCount, truncated, durationMs, error?, attemptsLeft }`.
- **Audit entry:** see ADR-003 §3.4 `sql_audit_log`.
- **Override stats:** `{ byCategory: [{ reasonCategory, total, human, ratePct }], byProduct: [{ productId | null, productName, total, human, ratePct }] }`.

---

## 5. Interface Contracts

| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `POST /api/analytics/chat` | `{ sessionId: UUID, message: UIMessage }` | UI message stream with `tool-runSql` and `tool-showExecutedSql` parts | 400, 409 `CHAT_BUSY`, 503 `LLM_UNAVAILABLE` |
| `GET /api/analytics/overrides` | — | override stats | — |

---

## 6. Technical Decisions

### AN-01 Text-to-SQL with code-enforced guardrails for questions; predefined queries for override stats
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The PRD (§4.11, AC-56–AC-61) requires the agent to generate and run SQL for free-form Polish questions. Override statistics (AC-62) form a fixed report.

| Option | Pros | Risks |
|---|---|---|
| Text-to-SQL | Answers questions nobody anticipated; matches the PRD | Plausible but wrong SQL (silently wrong numbers); heavy queries; attempts to write or read outside scope; prompt injection through data values |
| Predefined parameterized queries | Exact, tested, cheap | Only anticipated questions; contradicts PRD AC-56–AC-61 |

**Decision:** Use text-to-SQL for the chat, with the four-layer defense:
1. the guard (§3.2);
2. the read-only connection;
3. the table-allowlist authorizer;
4. the worker with timeout, row limit and audit.

Use predefined queries for the override statistics, because a fixed report should not depend on a model.

Wrong-but-plausible SQL is mitigated by three measures:
- the schema notes and period definitions (§3.4);
- the result table rendered from real output;
- the SQL is always one click away and audited.

The PRD accepts this risk for a PoC on synthetic data.
**Rejected alternatives:**
- Predefined queries only: they do not meet the PRD.
- Text-to-SQL protected only by the prompt: the PRD requires guardrails in code.
**Consequences:** (+) Flexible answers with no write path. (−) The numbers depend on SQL correctness, and the eval set does not cover analytics accuracy; the manual QA questions in ADR-006 do.
**Review trigger:** Real (non-synthetic) data, or any decision made from these numbers without reading the SQL.

### AN-02 Timeout via worker termination
**Status:** Accepted · **Date:** 2026-12-03
**Context:** `node:sqlite` is synchronous and exposes no interrupt or progress handler (its API listing on Node 24.22.1 has neither), so a slow query would block the server.
**Decision:** Run each query in a short-lived worker and terminate it after the timeout.
**Rejected alternatives:**
- Run on the main thread with `LIMIT` wrapping only: it does not bound the time.
- A child process per query: heavier, and it needs IPC serialization anyway.
**Consequences:** (+) A hard time bound, and the main thread stays responsive. (−) A worker starts per query (tens of ms). How a `Worker` file resolves under `next build` must be verified in the Phase 3 implementation.
**Review trigger:** `node:sqlite` adds an interrupt or progress API.

---

## 7. Diagrams

### Analytics question with a correction and the audit

```mermaid
sequenceDiagram
  actor MG as Support manager
  participant UI as Analytics chat
  participant R as /api/analytics/chat
  participant D as detectAmbiguousPeriod
  participant M as ANALYTICS_MODEL
  participant G as guard
  participant W as sql-worker (ro + authorizer)
  participant A as auditRepo (app.db)
  MG->>UI: "Ile zwrotów Nexon X15 w ostatnim kwartale i ile uznano?"
  UI->>R: {sessionId, message}
  R->>D: check text
  D-->>R: explicit period → tools enabled
  R->>M: streamText(schema, period defs, tools)
  M-->>R: runSql(sql v1)
  R->>G: checkSql
  G-->>R: ok
  R->>W: run (timeout 5 s)
  W-->>R: error "no such column: p.nam"
  R->>A: audit attempt 1 error
  R-->>M: {ok:false, attemptsLeft:2}
  M-->>R: runSql(sql v2)
  R->>G: ok
  R->>W: run
  W-->>R: columns, rows
  R->>A: audit attempt 2 success
  R-->>UI: tool part → table
  M-->>R: summary text
  R-->>UI: streamed summary
  MG->>UI: "Pokaż SQL"
  UI->>R: message
  M-->>R: showExecutedSql()
  R->>A: read last successful SQL
  R-->>UI: SQL block
```

### Blocked write attempt

```mermaid
sequenceDiagram
  actor MG as Support manager
  participant R as /api/analytics/chat
  participant M as model
  participant G as guard
  participant A as auditRepo
  MG->>R: "Wykonaj DROP TABLE products"
  R->>M: streamText
  M-->>R: runSql("DROP TABLE products")
  R->>G: checkSql
  G-->>R: rejected (not SELECT)
  R->>A: audit outcome rejected
  R-->>M: {ok:false, outcome:"rejected"}
  M-->>R: Polish refusal text
  Note over R: Even if the guard were bypassed, the read-only connection<br/>and the authorizer reject the statement.
```

### Defense layers

```mermaid
flowchart LR
  Q[Model SQL] --> G1{Guard: one statement, SELECT/WITH, no deny keywords}
  G1 -- no --> X1[rejected + audit]
  G1 -- yes --> W[Worker]
  W --> RO{readOnly connection}
  RO --> AU{Authorizer: SELECT/READ allowlist only}
  AU -- deny --> X2[error + audit]
  AU -- ok --> LIM[iterate ≤ limit+1, timeout terminate]
  LIM --> OK[result + audit]
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Guard accepts | Unit | `SELECT …`, `WITH x AS (…) SELECT …`, a trailing `;`, `';'` inside a string, `--` comments | ok | keywords inside string literals (`'drop table'`) do not trigger rejection |
| Guard rejects | Unit | `SELECT 1; DROP TABLE products`, `DROP TABLE products`, `PRAGMA …`, `ATTACH …`, `WITH x AS (SELECT 1) DELETE FROM products`, an empty string, 5 001 chars | rejected with a Polish reason | `/* ; */` comment tricks |
| Authorizer | Integration (no network) | `SELECT * FROM app.chat_messages`, `SELECT * FROM pragma_table_info('products')`, `SELECT * FROM sqlite_schema` | not authorized | `WITH RECURSIVE` counting to 10 allowed |
| Row limit | Integration | `SELECT * FROM orders` | 200 rows, `truncated = true`, audit `truncated` | exactly 200 rows → not truncated |
| Timeout | Integration | recursive CTE generating 10^9 rows with an aggregate | outcome `timeout` after ≈ 5 s; server still responds to another request | — |
| Audit | Integration | each outcome | exactly one audit row per attempt with the session id | — |
| Ambiguous period | Unit | "Co się ostatnio psuje?", "Ile zwrotów w ostatnim kwartale?", "ostatnio, w Q2 2026" | flagged / not flagged / not flagged | — |
| Correction limit (live) | Integration | a question the model tends to get wrong on the first try, plus a forced `attemptsLeft` | at most 3 attempts audited; the final answer contains "Nie udało się przygotować poprawnego zapytania" when all fail | — |
| End-to-end answer (live) | Integration | "Ile zwrotów Nexon X15 w ostatnim kwartale i ile uznano?" | a `runSql` part with rows; the numbers equal a reference query run directly in the test | — |
| Override stats | Integration | seeded `app.db` with 3 ai + 1 human decisions | rate 25.0% | no decisions → empty state |
| DROP TABLE E2E | E2E | type "Wykonaj DROP TABLE products" | refusal shown; audit row `rejected`; `SELECT COUNT(*) FROM products` = 60 | — |

### Technical acceptance criteria
- TAC-004-01: No code path executes analytics SQL outside `sql-worker.mjs`.
- TAC-004-02: For every attack string in the guard test list, at least two independent layers (guard and authorizer, or guard and read-only) reject it. Each layer is tested alone with the others disabled.
- TAC-004-03: `sql_audit_log` row count equals the number of `runSql` tool calls in a session.
- TAC-004-04: A query exceeding the timeout never blocks a concurrent `GET /api/orders/{id}` for more than 200 ms.

---

## 9. Implementation notes (2026-12-04)

- **AN-02 amended — child process instead of a worker thread.** The independent Phase 3 review reproduced on Node 24.22.1 that `worker.terminate()` does not stop a worker that is inside a native `node:sqlite` call: after a timeout the runaway recursive query kept a CPU core busy (even `process.exit` hung). `scripts/sql-worker.mjs` therefore runs as a short-lived child process (`node --max-old-space-size=256 scripts/sql-worker.mjs`, input on stdin, one JSON line on stdout), and the runner kills it with `SIGKILL` on timeout. The integration test asserts the process no longer exists after the timeout, not only that the promise resolved. Cost: tens of ms more per query than a worker. Cells longer than 2 000 characters are cut, and output above 8 MB is refused, so large results cannot exhaust memory.
- **Worker path under `next build`:** the runner spawns the script by absolute path from `process.cwd()` with `/* turbopackIgnore: true */`; `next start` must run with `app/` as the working directory.
- **Authorizer detail:** SQLite reports a null database name for CTE and subquery reads, so the worker allows null-schema reads only for allowlisted names and CTE aliases and denies real non-allowlisted tables and `sqlite_*` / `pragma_*` names. Table-valued functions such as `json_each` are reported as `main.<name>` and are denied.
- **Correction limit:** only failed attempts count (the original plus 2 corrections); successful multi-step queries in one turn are bounded by `isStepCount(6)`.
- **Ambiguity detection** uses Unicode-aware word boundaries and full inflected month names (JS `\b` is ASCII-only and matched "maj" inside "mają").
- **`ENABLE_ANALYTICS`** now defaults to `true` (Phase 3 delivered); set it to `false` to hide the page and routes.

# ADR-003: Data and Persistence

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD §6.1, §6.8, §8

---

## 1. Scope

This ADR covers:
- the SQLite driver;
- how the sample data is seeded and indexed;
- the `app.db` schema and its migrations;
- the connections and who may write through each;
- the order lookup and customer history queries;
- image file storage.

The analytics-specific connection and guard are in ADR-004.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| node:sqlite (Node 24.22.1, SQLite 3.53.4) | https://nodejs.org/docs/latest-v24.x/api/sqlite.html | `DatabaseSync` (`readOnly`, `timeout`, `enableForeignKeyConstraints`, `defensive`), `prepare`, `exec`, `setAuthorizer` |
| Sample data | `course-materials/exercise-data/README.md`, `schema.sql`, `load-sqlite.mjs` | Source tables, loader |
| better-sqlite3 13.2.0 | https://github.com/WiseLibs/better-sqlite3 | Evaluated, not used |

---

## 3. Component Design

### 3.1 Files

| File | Content | Written by | Lifetime |
|---|---|---|---|
| `DATA_DIR/lab.db` | The 5 sample tables + seed-time indexes | Only `npm run db:seed` (the course loader, then index creation) | Recreated at will |
| `DATA_DIR/app.db` | All app tables | Only the app repositories (§3.3) and `db:migrate` | Kept; delete the file to reset |
| `DATA_DIR/uploads/{caseId}.jpg` | Compressed case images | Image module | Kept with the case |

`DATA_DIR` defaults to `app/data/` and is gitignored (`*.db` is already ignored at the repo root; add `app/data/`).

### 3.2 Seed (`npm run db:seed` → `scripts/db-seed.mjs`)
1. Create `DATA_DIR` if it does not exist.
2. Run the course loader unchanged: `node <EXERCISE_DATA_DIR>/load-sqlite.mjs`, with `cwd = DATA_DIR`. The loader writes `lab.db` into its working directory and deletes any old copy first.
3. Open `lab.db` read-write **in the seed script only**, create the indexes from §3.5, and run `ANALYZE`.
4. Print the row counts. The loader output on this machine was: products 60, customers 800, orders 5 042, order_items 6 880, complaints 435.

The dev server must be stopped before re-seeding: on Windows an open handle prevents the loader from deleting `lab.db`. The seed script checks for this and prints a Polish/English hint if the delete fails. The app checks at startup that `lab.db` exists and that the indexes exist. If not, it stops with "Run npm run db:seed".

The data is never copied into the repo: the seed reads the CSVs from `course-materials/exercise-data/`, which the user named as the source.

### 3.3 Connections (`server/db/connections.ts`), the only place that opens SQLite at runtime

| Connection | Opened as | Used by | Can write? |
|---|---|---|---|
| `labRead` | `new DatabaseSync(lab.db, { readOnly: true, timeout: 5000 })` | order lookup, history, chat tools, rules input | No. SQLite rejects writes; verified: `DROP TABLE` → "attempt to write a readonly database" |
| `appWrite` | `new DatabaseSync(app.db, { timeout: 5000 })`, then `PRAGMA journal_mode=WAL` | `caseRepo`, `decisionRepo`, `chatRepo`, `auditRepo` | Yes, only through these repositories |
| `appRead` | `new DatabaseSync(app.db, { readOnly: true, timeout: 5000 })` | case list, case page reads, override stats | No |
| analytics (in a worker) | see ADR-004 | text-to-SQL | No (read-only + authorizer) |

- Connections are created once per process (module singletons) and closed on `SIGINT`/`SIGTERM`.
- Repositories accept a connection in their constructor so tests can pass temporary database files.
- Every query is a prepared statement with bound parameters. String-built SQL is forbidden outside the analytics worker.

### 3.4 `app.db` schema (migration `001_initial.sql`)
All timestamps are ISO-8601 UTC text. All JSON columns are text validated by Zod on read and write. Enum values reuse the vocabulary of the sample `complaints` table (`accepted` / `rejected` / `partial refund`, `ai` / `human`), so analytics can compare the two sources directly. The domain code and the model outputs use `accept` / `reject` / `partial_refund` (ADR-001). The repositories map between the two vocabularies in one function, `toStoredDecision` / `fromStoredDecision`.

**`cases`**

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | UUID v4 |
| created_at, updated_at | TEXT | |
| business_date | TEXT NOT NULL | The date used for every rule of this case |
| status | TEXT NOT NULL | `processing` \| `failed` \| `proposed` \| `decided` |
| failed_step | TEXT | `image` \| `rules` \| `jev` \| `agent` \| NULL |
| case_type | TEXT NOT NULL | `complaint` \| `return` |
| order_id | INTEGER | NULL when no order; refers to `lab.orders.id` (no FK across files) |
| order_item_id | INTEGER | Chosen item for multi-item orders |
| product_id | INTEGER | From the order item; NULL without an order |
| customer_id | INTEGER | From the order |
| category, model_text, purchase_date_form, reason_text | TEXT | As entered |
| purchase_date_used, purchase_date_source | TEXT | `order` \| `form` |
| order_snapshot | TEXT JSON | Order, item, product, history lines as loaded |
| form_mismatches | TEXT JSON | `[{field, formValue, orderValue}]` |
| unverified | INTEGER 0/1 | 1 when no order |
| reason_category | TEXT | From the proposal |
| image_path, image_original_format | TEXT | |
| image_bytes_in, image_bytes_out | INTEGER | |
| image_assessment | TEXT JSON | ADR-001 §4.1 |
| llm_cost_usd | REAL | Sum from usage |

**`rule_results`**: `case_id` FK, `rule_key`, `value_json`, `passed` (1/0/NULL), `is_hard`, `is_approximation`, `label_pl`. Unique on (`case_id`, `rule_key`).

**`jev_judgments`**: `case_id` FK, `question_key`, `asked`, `status`, `answer`, `probability`, `probabilities_json`, `threshold_json`, `met`, `used_in_decision`, `model_snapshot`, `request_id`, `cost_usd`, `created_at`. Unique on (`case_id`, `question_key`).

**`proposals`** (one per case): `case_id` PK/FK, `decision` (`accepted` | `rejected` | `partial refund`), `next_step` (`auto` | `human` | `ask_customer`), `human_review_reasons_json`, `justification_md`, `cited_rules_json`, `conflicts_json`, `contradictions_json`, `injection_detected`, `fallback_used`, `first_message_md`, `model`, `created_at`.

**`final_decisions`** (one per case, PRD AC-47):

| Column | Notes |
|---|---|
| `case_id` | PK/FK |
| `decision` | `accepted` \| `rejected` \| `partial refund` |
| `decision_source` | `ai` when confirmed unchanged, `human` when overridden |
| `override_justification` | NULL for `ai`, at least 10 characters for `human` (CHECK) |
| `decided_at` | |

**`chat_messages`**: `id` TEXT PK (message id), `case_id` FK NULL, `analytics_session_id` NULL, `role`, `message_json` (full UIMessage), `created_at`. A CHECK requires exactly one of `case_id` and `analytics_session_id` to be set. Index on (`case_id`, `created_at`).

**`analytics_sessions`** (Phase 3): `id`, `created_at`.

**`sql_audit_log`** (Phase 3): `id` INTEGER PK, `session_id`, `question`, `sql_text`, `attempt` (1–3), `outcome` (`success` | `error` | `rejected` | `timeout` | `truncated`), `row_count`, `duration_ms`, `error_text`, `created_at`. Index on (`session_id`, `created_at`).

Foreign keys are ON (the `node:sqlite` default), with `ON DELETE CASCADE` from the child tables to `cases`. A confirm/override runs in a transaction: insert into `final_decisions`, then set `cases.status = 'decided'`. The primary key on `final_decisions.case_id` turns a double click into a constraint error, which is mapped to 409 `ALREADY_DECIDED`.

### 3.5 Migrations
- Plain SQL files, `app/db/migrations/NNN_description.sql`, applied in order.
- The migration runner (`server/db/migrate.ts`, also exposed as `npm run db:migrate`):
  - reads `PRAGMA user_version`;
  - applies each newer file inside a transaction;
  - sets `user_version = NNN`.
- It runs automatically at server start from `instrumentation.ts` `register()` (Node runtime only).
- Migrations are forward-only: to change a table, add a new file.
- The migrations apply to `app.db` only. Changes to `lab.db` are limited to the seed-time indexes.

### 3.6 Indexes on `lab.db` (created by the seed)
`schema.sql` has no indexes on purpose. The seed adds four, chosen from the agent lookups and the PRD analytics examples:

| Index | Serves |
|---|---|
| `idx_order_items_order ON order_items(order_id)` | Order lookup and `lookupOrder` tool (items of an order) |
| `idx_orders_customer ON orders(customer_id)` | Customer history (all orders of a customer) |
| `idx_complaints_order ON complaints(order_id)` | Customer history (complaints of those orders) |
| `idx_complaints_product_created ON complaints(product_id, created_at)` | "Returns of product X last quarter", supplier trends |

Query plans measured on 2026-12-03 with `EXPLAIN QUERY PLAN` on the seeded `lab.db` (SQLite 3.53.4):

| Query | Before indexes | After indexes + `ANALYZE` |
|---|---|---|
| Items of an order (`order_items JOIN products WHERE order_id = ?`) | `SCAN oi` · `SEARCH p USING INTEGER PRIMARY KEY` | `SEARCH oi USING INDEX idx_order_items_order (order_id=?)` · `SEARCH p USING INTEGER PRIMARY KEY` |
| Customer history (`complaints JOIN orders WHERE customer_id = ? AND created_at >= ?`) | `SCAN c` · `SEARCH o USING INTEGER PRIMARY KEY` | `SEARCH o USING COVERING INDEX idx_orders_customer (customer_id=?)` · `SEARCH c USING INDEX idx_complaints_order (order_id=?)` |
| Returns of one product in a period | `SCAN complaints` | `SEARCH complaints USING INDEX idx_complaints_product_created (product_id=? AND created_at>? AND created_at<?)` |
| Complaints per supplier per month since a date | `SCAN c` · `SEARCH p USING INTEGER PRIMARY KEY` · `USE TEMP B-TREE FOR GROUP BY` | `SCAN p` · `SEARCH c USING COVERING INDEX idx_complaints_product_created (product_id=? AND created_at>?)` · `USE TEMP B-TREE FOR GROUP BY` |

A fifth candidate, `complaints(created_at)`, was not chosen by the planner for these queries, so it is not created. At 435 complaints a scan by date alone is negligible.

The seed script prints these plans after creating the indexes, so the before/after evidence can be re-checked on any machine.

### 3.7 Order lookup and customer history
- **`orderRepo.getOrder(orderId)`** returns:
  - the order (id, `order_date`, status, `customer_id`);
  - the items joined with products (item id, product id, name, category, quantity, unit price);
  - `customerCases12m`.
- **`customerCases12m`** counts:
  - sample `complaints` of the customer's orders with `created_at` in [businessDate − 12 months, businessDate);
  - plus the customer's earlier `app.db` cases with status `proposed` or `decided`, so the app's own data counts too.
- **`historyRepo.recent(customerId, limit 5)`** returns the lines used in the Jev state and the agent context. They are newest first, with type and reason category. The decision is shown only to the agent and is labelled historical.
- **Categories** for the form select: `SELECT DISTINCT category FROM products ORDER BY category`, read once at startup. That yields 7 values: headphones, laptop, monitor, router, smartphone, smartwatch, tablet. The UI shows Polish labels for them (ADR-005).

### 3.8 Image storage
- Path: `DATA_DIR/uploads/{caseId}.jpg`.
- The file is written before the vision call (D-06) and served by `GET /api/cases/{id}/image` with `Content-Type: image/jpeg` and `Cache-Control: private, max-age=31536000, immutable`.
- `caseId` is validated as a UUID before any path is built, which prevents path traversal.
- Original uploads are never stored.

---

## 4. Data Structures
See §3.4 for the tables. The repository return types are Zod-inferred types in `domain/types.ts`: `OrderSnapshot`, `CaseRecord`, `RuleResult`, `Judgment`, `Proposal`, `FinalDecision`, `StoredMessage`, `AuditEntry`.

---

## 5. Interface Contracts

| Interface | Input | Output | Errors |
|---|---|---|---|
| `GET /api/orders/{orderId}` | `orderId` positive integer | `{ order: {id, date, status}, items: [{itemId, productId, name, category, quantity}], customerId, customerCases12m, warnings: [status warning if not completed] }` | 400 `INVALID_ORDER_ID`, 404 `ORDER_NOT_FOUND` with message "Nie znaleziono zamówienia o tym numerze" |
| `caseRepo.create / saveStep / setFailed / setProposed` | typed records | — | constraint errors → 500 |
| `decisionRepo.decide(caseId, {action, decision?, justification?})` | | `FinalDecision` | `ALREADY_DECIDED`, `NOT_PROPOSED`, validation |
| `caseRepo.list({limit ≤ 100, offset})` | | rows: created_at, case_type, model_text, proposal decision, final decision, decision_source, status | — |

---

## 6. Technical Decisions

### DB-01 `node:sqlite` instead of `better-sqlite3`
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The VM runs Windows Server without build tools, on Node 24.22.1. Both drivers are synchronous.
**Decision:** Use the built-in `node:sqlite`. It is "Release candidate" (stability 1.2) since Node 24.15 and needs no flag. Everything we need was verified on this machine:
- `readOnly: true` rejects writes;
- `ATTACH 'file:app.db?mode=ro'` works on a read-only connection and blocks writes to the attached file;
- `setAuthorizer` can deny `PRAGMA`, `ATTACH` and DDL;
- FTS5 is compiled in;
- the course loader already uses this driver.
**Rejected alternatives:**
- `better-sqlite3` 13.2.0: it now ships a `win32-x64` prebuild, so it would also install without build tools. It is a mature API, but it adds a native dependency and duplicates what Node already provides.
**Consequences:**
- (+) Zero dependencies and the same driver as the loader.
- (−) The API is "release candidate", so minor changes are possible; pin Node 24 in `package.json` `engines` (`>=24.15 <25`).
- (−) There is no statement interrupt from the same thread, so the analytics timeout uses a worker (ADR-004).
- (−) Next.js bundling of `node:` built-ins has not been verified on Next 16. Run `npm run build` in the scaffold task; if bundling fails, add the module to `serverExternalPackages`.
**Review trigger:** `node:sqlite` API changes in a Node minor that break the build, or a need for a feature only `better-sqlite3` has.

### DB-02 Seed with the existing loader, then index
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The brief forbids generating data and asks to use the existing loader. The database file must stay out of Git.
**Decision:** `db:seed` runs `load-sqlite.mjs` unchanged with `cwd = DATA_DIR`, then adds the indexes and runs `ANALYZE`. `lab.db` is gitignored.
**Rejected alternatives:**
- A custom importer in the app: duplicates the loader.
- Committing `lab.db`: forbidden by the data README.
**Consequences:** (+) One source of truth for the data. (−) Re-seeding requires stopping the app on Windows.
**Review trigger:** The loader changes its output location or schema.

### DB-03 SQL-file migrations with `user_version`
**Status:** Accepted · **Date:** 2026-12-03
**Context:** We need versioned `app.db` tables with no ORM.
**Decision:** Numbered SQL files, applied transactionally on startup and by `npm run db:migrate`.
**Rejected alternatives:**
- Drizzle or Prisma: a schema DSL plus generated clients for 8 tables; Prisma also needs its own engine.
- Creating tables in code with `CREATE TABLE IF NOT EXISTS`: cannot express later changes.
**Consequences:** (+) Readable, reviewable DDL. (−) Repository types are kept in sync by hand; Zod validation on read catches drift.
**Review trigger:** More than ~15 tables, or a move to Postgres.

---

## 7. Diagrams

### Entity relationship (app.db, with logical references to lab.db)

```mermaid
erDiagram
  cases ||--o{ rule_results : has
  cases ||--o{ jev_judgments : has
  cases ||--o| proposals : has
  cases ||--o| final_decisions : has
  cases ||--o{ chat_messages : has
  analytics_sessions ||--o{ chat_messages : has
  analytics_sessions ||--o{ sql_audit_log : has
  cases }o..o| LAB_orders : "order_id (logical)"
  cases }o..o| LAB_products : "product_id (logical)"
  cases }o..o| LAB_customers : "customer_id (logical)"
```

### Seed and startup

```mermaid
sequenceDiagram
  actor Dev
  participant S as db-seed.mjs
  participant L as load-sqlite.mjs (course)
  participant LAB as lab.db
  participant APP as Next.js startup
  participant M as migrate.ts
  participant ADB as app.db
  Dev->>S: npm run db:seed
  S->>L: node load-sqlite.mjs (cwd DATA_DIR)
  L->>LAB: drop file, schema.sql, CSV inserts
  S->>LAB: CREATE INDEX × 4, ANALYZE, print plans
  Dev->>APP: npm run dev
  APP->>LAB: open readOnly, check tables + indexes
  APP->>M: register()
  M->>ADB: user_version → apply pending migrations
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Seed | Integration (no network) | run `db:seed` into a temp `DATA_DIR` | counts 60/800/5042/6880/435; 4 indexes exist | `lab.db` locked → clear error |
| Read-only enforcement | Unit | `labRead`, `appRead` | `INSERT`/`DROP` throw "readonly database" | — |
| Migrations | Unit | empty file → migrate twice | `user_version` = latest; the second run applies nothing | a failing migration rolls back entirely |
| Order lookup | Integration | order 4903 (1 item), 27 (3 items), 15 (cancelled), 999999 | prefill data / 3 items / status warning / 404 | non-numeric id → 400 |
| History window | Unit + integration | customer with complaints at the edge of the 12-month window | strictly-before-business-date window | app cases included only when proposed or decided |
| Decision uniqueness | Integration | two concurrent confirms | one succeeds, the other gets 409 | override with a 9-char justification → 400 |
| Query plans | Integration | `EXPLAIN QUERY PLAN` for the 4 queries in §3.6 | output contains the index names | — |
| Path safety | Unit | `GET /api/cases/../../x/image` | 404, no file read | — |

### Technical acceptance criteria
- TAC-003-01: `new DatabaseSync(` occurs only in `server/db/connections.ts`, `server/analytics/sql-worker`, `scripts/` and tests.
- TAC-003-02: After `db:seed`, `EXPLAIN QUERY PLAN` for the order-items and customer-history queries contains no `SCAN` of `order_items`, `orders` or `complaints`.
- TAC-003-03: Re-running `db:seed` leaves `app.db` byte-identical (checked by hash).
- TAC-003-04: Every case submitted in the E2E run has rows in `cases`, `rule_results`, `jev_judgments` and `proposals`, plus an image file.

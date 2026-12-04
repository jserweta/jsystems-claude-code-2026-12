# ADR: Hardware Service Decision Copilot — Main Architecture

**Date:** 2026-12-03
**Status:** Accepted
**PRD:** [docs/PRD.md](../PRD.md)

---

## 1. Overview

This ADR set describes how to build the Hardware Service Decision Copilot PoC specified in the PRD:

- A support agent submits a complaint or return case through a form, with one photo.
- The system makes a decision proposal in three layers: deterministic rules in code, then typed judgments from the Jev decision model, then a reasoning LLM agent. The agent writes the justification and continues the conversation in a streamed chat.
- The support manager can query the sample data in Polish (Phase 3).

The PRD defines *what* the system does. These ADRs define *how*: stack, modules, data, contracts, prompts and question sets, guardrails and tests. An implementing agent should need no other source than the PRD, these ADRs and the current library docs referenced below.

| File | Area |
|---|---|
| `000-main-architecture.md` (this file) | Stack, modules, data overview, endpoints, env vars, cross-cutting decisions, main diagrams |
| [`001-decision-pipeline.md`](001-decision-pipeline.md) | Image analysis, rules engine, known issues and knowledge base, Jev, thresholds, decision agent, first message |
| [`002-ai-integration-and-chat.md`](002-ai-integration-and-chat.md) | AI SDK v7 + OpenRouter provider, streaming chat, tools, evaluated alternatives |
| [`003-data-and-persistence.md`](003-data-and-persistence.md) | SQLite driver, seed, `app.db` schema and migrations, connections, indexes, image storage |
| [`004-analytics.md`](004-analytics.md) | Phase 3: text-to-SQL, SQL guard, audit log, override statistics |
| [`005-frontend.md`](005-frontend.md) | Next.js pages, components, chat UI library, design tokens |
| [`006-testing-and-evaluation.md`](006-testing-and-evaluation.md) | Single `npm test` command on real endpoints, test layers, evaluation set, E2E, manual QA |

All facts about libraries were checked on 2026-12-03, either against current documentation (Context7, vendor docs, the npm registry) or by running them on this machine (Node 24.22.1, SQLite 3.53.4). Where a fact is unverified, the ADR says so and names the check the implementing agent must run first.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Vercel AI SDK (`ai` 7.x, `@ai-sdk/react` 4.x) | `/vercel/ai` | `streamText`, `generateText` + `Output.object`, tools, `useChat`, UI message streams, `ai/test` mocks |
| OpenRouter AI SDK provider (`@openrouter/ai-sdk-provider` 3.x) | https://github.com/OpenRouterTeam/ai-sdk-provider (README); https://openrouter.ai/docs/guides/community/vercel-ai-sdk (examples there are pre-v7, see ADR-002) | Model access for vision, decision, chat and analytics |
| OpenRouter docs | https://openrouter.ai/docs, index https://openrouter.ai/docs/_llms/docs.txt | Image inputs, reasoning tokens, Responses API |
| Jev / Decisions API on OpenRouter | https://openrouter.ai/docs/guides/community/jev-tutorial | Endpoint, question types, response shape |
| TypeSafe SDK (`@typesafe-ai/sdk`) | https://openrouter.ai/docs/guides/community/typesafe-sdk, https://docs.typesafe.ai/sdk/javascript.md, index https://docs.typesafe.ai/llms.txt | Typed Jev client with retries and timeout |
| TypeSafe primitives | https://docs.typesafe.ai/primitives/noul.md, `/choice.md`, `/confidence.md`, `/concepts/state.md`, `/models.md`, `/api/errors.md` | Question design, thresholds, limits |
| Next.js 16 | https://nextjs.org/docs (create-next-app: https://nextjs.org/docs/app/api-reference/cli/create-next-app) | App Router, route handlers, scaffold |
| AI Elements (shadcn registry) | https://elements.ai-sdk.dev/docs/setup (moving to https://ui.shadcn.com/docs/ai-elements) | Chat UI components |
| shadcn/ui | https://ui.shadcn.com/docs | Form controls, table, dialog |
| node:sqlite (Node 24) | https://nodejs.org/docs/latest-v24.x/api/sqlite.html | SQLite access, read-only connections, authorizer |
| sharp | https://sharp.pixelplumbing.com/ | Image format sniffing, resize, re-encode |
| Zod 4 | https://zod.dev | Schemas for structured output, tool inputs, request validation |
| Vitest | https://vitest.dev | Unit and integration tests |
| Playwright Test | https://playwright.dev/docs/intro | E2E tests |

Resolve Context7 IDs for Next.js, sharp, Zod, Vitest and Playwright with `resolve-library-id` when needed; only `/vercel/ai` was verified for this ADR.

---

## 3. System Architecture

### Architecture pattern
A single **Next.js App Router monolith**: React UI plus route handlers on the Node.js runtime. It runs locally with `npm run dev` or `npm run build && npm start`. Domain logic (rules, thresholds, SQL guard) is plain TypeScript modules with no framework imports, so unit tests run without Next.js.

### Repository structure

```
app/                          Next.js project root (created by create-next-app, see ADR-005)
  src/app/                    Routes: pages and route handlers (/api/...)
  src/components/             UI: ai-elements/ (generated), ui/ (shadcn), feature components
  src/server/                 Server-only code (imports "server-only")
    ai/                       OpenRouter provider, model registry, prompts, tools
    jev/                      Jev client (TypeSafe SDK adapter), question set, state builder
    pipeline/                 Case pipeline orchestrator (steps, progress events)
    db/                       Connections, migrations runner, repositories
    analytics/                SQL guard, query runner (worker), schema description
    images/                   Validation, sniffing, compression, storage
  src/domain/                 Pure logic: rules, dates, thresholds, next-step resolver, types
  content/                    Runtime content read by the server
    policies/                 polityka-zwrotow.md, polityka-reklamacji.md (Polish, injected into prompts)
    known-issues.json         Curated known-issue table derived from kb cards (ADR-001)
  config/decision-thresholds.json   Jev thresholds (tuned in Phase 2)
  db/migrations/              Numbered SQL migrations for app.db
  scripts/                    db-seed.mjs, db-migrate.mjs, sql-worker.mjs, preflight.mjs, eval.mjs, test-all.mjs
  eval/cases.jsonl            Labelled evaluation set (PRD AC-50)
  tests/                      unit/, integration/ (real endpoints), e2e/ — no model fixtures
  data/                       Gitignored: lab.db, app.db, uploads/
course-materials/exercise-data/   Source data and kb cards (read-only input, not copied)
assets/                       Brand tokens, fonts, logo, example-images (E2E inputs)
docs/                         PRD, ADRs, design guidelines
```

### Technology stack

| Layer | Technology | Reason |
|---|---|---|
| Runtime | Node.js 24.22.1 (installed), npm 11 | Already on the VM; `node:sqlite` is built in (Release candidate since 24.15) |
| Framework | Next.js 16 (App Router), React 19, TypeScript `strict` | Course stack; UI and API in one deployable; strict is the template default |
| AI SDK | `ai` 7.x, `@ai-sdk/react` 4.x | Streaming, tools, structured output and `useChat` from one library |
| LLM access | `@openrouter/ai-sdk-provider` 3.x → OpenRouter Chat Completions | One API key for all models; peer-compatible with `ai@^7` |
| Decision model | Jev `typesafe/jev-1.13` via `@typesafe-ai/sdk` with OpenRouter base URL | Typed questions, built-in retries and timeout, explicit model pin (ADR-001 J-01) |
| Database | SQLite through `node:sqlite`: `lab.db` (sample data, read-only) and `app.db` (cases) | No native build; read-only open, authorizer and FTS5 available (verified) |
| Image processing | sharp 0.35.x | Prebuilt `win32-x64` binaries; reads the real format from bytes |
| Validation | Zod 4 | Required by AI SDK schemas; one schema language for API and LLM output |
| UI | Tailwind CSS 4, shadcn/ui, AI Elements | Streaming chat components that consume `useChat` parts directly |
| Tests | Vitest, Playwright Test, Playwright CLI for manual QA; **one command `npm test`, always against the real OpenRouter LLM and Jev endpoints** | Product-owner decision D-07: model behaviour cannot be faked |

---

## 4. Module Structure & Dependencies

| Module | Responsibility | Depends on | Used by |
|---|---|---|---|
| `domain/` | Business date, date math, rule evaluation, threshold application, next-step resolution, decision constraints, shared types | nothing (pure TS, Zod types) | pipeline, routes, tests |
| `server/db` | Opening `lab.db` read-only and `app.db` read-write, migrations, repositories (`orderRepo`, `customerHistoryRepo`, `caseRepo`, `chatRepo`, `auditRepo`) | `node:sqlite`, `domain` types | pipeline, tools, routes, analytics |
| `server/images` | Size and format checks, sniffing, compression, storing the compressed file | sharp, `server/db` (paths only) | case routes |
| `server/kb` | Loading kb cards, the known-issue table, card search | file system, `domain` | rules (known-issue lookup), chat tools |
| `server/jev` | `JevClient` port, TypeSafe adapter, question set, state builder | `@typesafe-ai/sdk`, `domain` | pipeline |
| `server/ai` | Model registry (role → model id), prompts, vision analysis, decision agent, chat tools | `ai`, OpenRouter provider, `server/kb`, `server/db` | pipeline, chat route, analytics |
| `server/pipeline` | Orchestrates: image → rules → Jev → agent → persist; emits progress events; supports retry from the failed step | all `server/*` above, `domain` | `POST /api/cases`, retry route, eval script |
| `server/analytics` | SQL guard, worker-based runner, schema description, override stats queries | `server/db`, `node:worker_threads` | analytics routes |
| `app/` routes and pages | HTTP contracts, server components that read via repositories | `server/*` | browser |
| `components/` | UI | `@ai-sdk/react`, shadcn, AI Elements | pages |

Dependencies point inward only: `components → app routes → server → domain`. `domain` imports nothing from `server`, and `server` never imports from `app` or `components`. Every file under `server/` imports `server-only`, so it cannot end up in a client bundle.

---

## 5. Data Models

Conceptual summary only; [ADR-003](003-data-and-persistence.md) gives the columns, types and migrations.

**Sample data (`lab.db`, read-only at runtime):** `products`, `customers`, `orders`, `order_items` and `complaints`, as defined in `course-materials/exercise-data/schema.sql`. The seed step adds indexes.

**App data (`app.db`, written only by the case and audit repositories):**

| Entity | Purpose | Key fields | Relationships |
|---|---|---|---|
| Case | One submitted complaint or return | id (UUID), status, case_type, order/product/customer refs, form fields, form mismatches, image path, image description (structured), reason category, business date used, unverified flag | 1:N rule results, 1:N Jev judgments, 1:1 proposal, 0..1 final decision, 1:N chat messages |
| RuleResult | One rule outcome | rule key, value, passed (true/false/null), hard flag, approximation flag, Polish label | belongs to Case |
| JevJudgment | One Jev answer | question key, answer, probability, threshold, met, model snapshot, request id, cost | belongs to Case |
| Proposal | Output of the decision agent after code constraints | decision, next step, human-review reasons, justification, cited rules, first message (Markdown), model id | belongs to Case |
| FinalDecision | The support agent's confirmation or override | final decision, decision_source (`ai`/`human`), override justification, decided_at | belongs to Case |
| ChatMessage | Stored AI SDK `UIMessage` (JSON) | id, role, parts JSON, created_at | belongs to Case or AnalyticsSession |
| SqlAuditEntry | Each analytics query attempt (Phase 3) | session id, question, SQL text, attempt number, outcome, row count, duration, error | belongs to AnalyticsSession |

Retention: cases stay until the user deletes `data/app.db`. `lab.db` can be rebuilt at any time with `npm run db:seed` without touching `app.db`.

---

## 6. API / Interface Contracts

All routes run with `export const runtime = 'nodejs'` and have no authentication (PRD Out of Scope). Request bodies are validated with Zod. Errors are returned as `{ error: { code, message } }`, where `message` is Polish and safe to show. [ADR-001](001-decision-pipeline.md), [ADR-002](002-ai-integration-and-chat.md) and [ADR-004](004-analytics.md) give the full contracts.

| Method & path | Phase | Input | Output | Errors |
|---|---|---|---|---|
| `GET /api/orders/{orderId}` | 1 | path: integer order id | order (id, date, status), items (item id, product id, name, category, quantity), customer id, customer case count in last 12 months | 404 `ORDER_NOT_FOUND`, 400 `INVALID_ORDER_ID` |
| `POST /api/cases` | 1 | `multipart/form-data`: `caseType`, `orderId?`, `orderItemId?`, `category`, `model`, `purchaseDate`, `reason?`, `image` (file) | **NDJSON stream** of progress events, ending with `done {caseId}` or `error {step, code, retryable, caseId?}` | 400 validation (before the stream starts), 413 file too large, 415 unsupported format |
| `POST /api/cases/{caseId}/retry` | 1 | none | Same NDJSON stream, resumed from the failed step | 404, 409 if the case is not in status `failed` |
| `GET /api/cases/{caseId}/image` | 1 | none | The compressed image bytes with the correct `Content-Type` | 404 |
| `POST /api/cases/{caseId}/chat` | 1 | `{ message: UIMessage }` (the last user message only) | AI SDK UI message stream (text, tool parts) | 404, 409 while a case is still processing, 503 `LLM_UNAVAILABLE` |
| `POST /api/cases/{caseId}/decision` | 2 | `{ action: 'confirm' }` or `{ action: 'override', decision, justification (≥10 chars) }` | stored final decision | 409 `ALREADY_DECIDED`, 400 validation |
| `GET /api/cases` | 2 | query `limit≤100`, `offset` | case list rows | — |
| `POST /api/analytics/chat` | 3 | `{ sessionId, message: UIMessage }` | UI message stream with `runSql` tool parts | 503 |
| `GET /api/analytics/overrides` | 3 | none | override stats per reason category and per product | — |

The pages (`/`, `/sprawy`, `/sprawy/[caseId]`, `/analityka`) are server components that read through repositories directly. The browser calls the HTTP API only for mutations, streams and the order lookup.

---

## 7. Environment Variables

Stored in `app/.env.local` (gitignored). `app/.env.example` lists every variable with no secret values. The repo-root `.env.example` already has `OPENROUTER_API_KEY` and `LLM_MODEL`; the app version extends it.

| Variable | Purpose | Required | Example value |
|---|---|---|---|
| `OPENROUTER_API_KEY` | One key for all LLM calls and Jev; server-side only | Yes | `sk-or-...` |
| `LLM_MODEL` | Default model for every LLM role | Yes | `openai/gpt-6-luna` |
| `VISION_MODEL` | Image analysis; must accept image input | No (defaults to `LLM_MODEL`) | `openai/gpt-6-luna` |
| `DECISION_MODEL` | Decision proposal (reasoning) | No (defaults to `LLM_MODEL`) | `openai/gpt-6-luna` |
| `CHAT_MODEL` | Follow-up case chat with tools | No (defaults to `LLM_MODEL`) | `openai/gpt-6-luna` |
| `ANALYTICS_MODEL` | Phase 3 text-to-SQL agent | No (defaults to `LLM_MODEL`) | `openai/gpt-6-luna` |
| `DECISION_REASONING_EFFORT` | OpenRouter `reasoning.effort` for the decision model | No (default `medium`) | `medium` |
| `JEV_MODEL` | Pinned Jev version; the server refuses to start if it is unset or an alias such as `jev-latest` | Yes | `typesafe/jev-1.13` |
| `JEV_BASE_URL` | Base URL for the TypeSafe SDK | No (default `https://openrouter.ai/api`) | `https://openrouter.ai/api` |
| `JEV_TIMEOUT_MS` | Per-attempt Jev timeout | No (default `10000`) | `10000` |
| `BUSINESS_DATE` | Date used for every date calculation (PRD) | No (default `2026-07-01`) | `2026-07-01` |
| `DATA_DIR` | Folder for `lab.db`, `app.db`, `uploads/` | No (default `./data`) | `./data` |
| `KB_DIR` | Folder with product cards | No (default `../course-materials/exercise-data/kb`) | same |
| `EXERCISE_DATA_DIR` | Folder with the loader and CSVs, used by `db:seed` | No (default `../course-materials/exercise-data`) | same |
| `ANALYTICS_ROW_LIMIT` | Maximum rows returned per analytics query | No (default `200`) | `200` |
| `ANALYTICS_TIMEOUT_MS` | Maximum analytics query time | No (default `5000`) | `5000` |
| `UPLOAD_MAX_BYTES` | Upload limit | No (default `10485760`) | `10485760` |
| `ENABLE_ANALYTICS` | Shows the Phase 3 analytics page and enables its routes | No (default `false` until Phase 3) | `true` |

Configuration is parsed once at startup with Zod (`server/config.ts`). An invalid value stops the server with a message that names the variable. The Jev thresholds are **not** environment variables: they live in the versioned file `config/decision-thresholds.json` (ADR-001), so every tuning change is reviewed in Git.

---

## 8. Technical Decisions

### D-01 Next.js App Router monolith on the Node.js runtime
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The course stack is TypeScript, the AI SDK and `useChat`. The PoC is single-user and runs locally on Windows Server.
**Decision:** One Next.js 16 app: route handlers for the API, server components for reads, client components for the form and chat. Every route that touches SQLite, sharp or the LLM declares the `nodejs` runtime.
**Rejected alternatives:**
- Separate Express API + Vite SPA: two processes and CORS, with no benefit for a single-user PoC.
- Java/Spring backend (a course variant): no ADR selects it, and the `useChat` streaming protocol would have to be reimplemented.
**Consequences:** (+) One `npm run dev`; shared Zod types between UI and API. (−) Long-running work (image + Jev + agent, up to ~60 s) runs inside a request; acceptable for local use.
**Review trigger:** Deployment to a serverless host with request time limits, or more than one concurrent user.

### D-02 OpenRouter for every model call, one model variable per role
**Status:** Accepted · **Date:** 2026-12-03
**Context:** `.env.example` provides one OpenRouter key and `LLM_MODEL`. Vision, decision, chat and analytics have different cost and capability needs.
**Decision:** All LLM calls go through `@openrouter/ai-sdk-provider`. The model registry resolves the `VISION_MODEL`, `DECISION_MODEL`, `CHAT_MODEL` and `ANALYTICS_MODEL` variables, each falling back to `LLM_MODEL`. Jev uses the same key through the TypeSafe SDK.
**Rejected alternatives:**
- One fixed model for everything: cannot tune vision or reasoning cost separately.
- Direct provider SDKs (Anthropic, OpenAI): more keys; the PRD names OpenRouter for Jev, and one bill is simpler.
**Consequences:** (+) Model swaps are a config change. (−) The vision model must support image input; the live preflight in `npm test` checks this (ADR-006).
**Review trigger:** OpenRouter outage patterns, or a model needed that OpenRouter does not route.

### D-03 Decision authority is code, not models
**Status:** Accepted · **Date:** 2026-12-03
**Context:** PRD AC-17, AC-23, AC-27, AC-29, AC-33 and AC-34 require deterministic hard rules, thresholds and human-review conditions.
**Decision:** Code computes the rule results, applies the Jev thresholds, fixes the decision when a hard rule applies, limits the allowed decisions (for example, partial refund only for returns), and computes the forced "send to a human" reasons *before* the decision agent runs. The agent receives these as constraints. Its structured output is validated against them, and the first message is assembled from a Polish template by code (ADR-001).
**Rejected alternatives:**
- Let the LLM decide and only check its output afterwards: a violation would need regeneration and could still slip through in free text.
- Jev as the final decider: forbidden by the PRD.
**Consequences:** (+) AC-23, AC-33 and AC-34 hold by construction and are unit-testable. (−) The agent's prose is less free; the template fixes the message order.
**Review trigger:** New policy rules that need judgment rather than computation.

### D-04 Two SQLite files: `lab.db` read-only, `app.db` read-write
**Status:** Accepted (user decision) · **Date:** 2026-12-03
**Context:** The course loader deletes and recreates `lab.db`. The app must never write to the sample data and must keep its own cases.
**Decision:** `lab.db` (sample data + seed-time indexes) is opened at runtime only with `readOnly: true`. `app.db` holds every app table and is written only by the case, chat and audit repositories. Analytics attaches `app.db` read-only to the read-only `lab.db` connection.
**Rejected alternatives:**
- One database file: re-seeding would wipe every case.
**Consequences:** (+) Re-seed is safe; the read-only guarantee is enforced by SQLite itself (verified: writes fail with "attempt to write a readonly database"). (−) Cross-file joins need `ATTACH`.
**Review trigger:** Moving to a server database (Postgres).

### D-05 Pipeline progress over NDJSON, chat over the AI SDK UI message stream
**Status:** Accepted · **Date:** 2026-12-03
**Context:** AC-12 requires a step-by-step progress indicator. The pipeline is not a chat turn; the chat follows it.
**Decision:** `POST /api/cases` returns `application/x-ndjson`: one JSON event per line (`step-started`, `step-finished`, `done`, `error`). The client reads it with `fetch` + `ReadableStream` and navigates to `/sprawy/{caseId}` on `done`. The first chat message is stored by the pipeline as an assistant `UIMessage`. The chat page loads it as the first entry of `useChat({ messages })`.
**Rejected alternatives:**
- Server-Sent Events: GET-only in `EventSource`, which cannot upload a multipart image.
- Polling a status endpoint: needs a job store and more requests.
- Running the pipeline inside the chat stream as data parts: mixes form submission with chat state and makes retry harder.
**Consequences:** (+) Simple, testable stream; the first message survives reloads. (−) The first message is not token-streamed; the progress steps cover the wait (AC-37 allows up to 60 s).
**Review trigger:** User feedback that the wait feels too long, or a move to background jobs.

### D-06 Store the case first, then run the steps (resumable pipeline)
**Status:** Accepted · **Date:** 2026-12-03
**Context:** AC-48 requires storing a case even if a later step fails. AC-64 requires a retry without re-entering data.
**Decision:** The case row and the compressed image are written before the first model call. Each step persists its output. On failure, the case gets status `failed` with `failed_step`, and `POST /api/cases/{id}/retry` resumes from that step.
**Rejected alternatives:**
- Store only at the end: violates AC-48 and loses the image on errors.
**Consequences:** (+) No lost work; retries do not repeat paid calls that succeeded. (−) The case list must show failed cases (status column).
**Review trigger:** None for the PoC.

### D-07 Every test that involves a model uses the real endpoints, run by one command
**Status:** Accepted (product-owner decision, 2026-12-03) · **Date:** 2026-12-03
**Context:** The value of this product is the behaviour of the vision LLM, Jev and the decision agent together with the rules. Mocked or recorded model responses can make tests pass while the real integration is broken: a changed response shape, a different Jev snapshot, a model that ignores the constraints. If a mocked and a real command both exist, the cheaper one tends to get run.
**Decision:**
- No mocked, stubbed or replayed LLM or Jev responses exist in the repository: no `MockLanguageModel*`, no recorded fixtures, no fake `fetch` for Jev.
- Every integration, evaluation and E2E test, and every manual QA session, calls the real OpenRouter LLM endpoints and the real Jev endpoint with the configured models.
- **There is exactly one test command, `npm test`.** It runs, in order and stopping at the first failure:
  1. the live preflight (`scripts/preflight.mjs`), which calls each configured model once and Jev once and asserts that the Jev response `model` starts with the pinned version;
  2. Vitest (pure domain unit tests and real-endpoint integration tests);
  3. the evaluation set against the real pipeline;
  4. Playwright E2E against the running app.
- `package.json` defines no other script that runs tests: no `test:unit` and no `test:fast`.
- A missing `OPENROUTER_API_KEY` or a failed preflight makes `npm test` **fail**, never skip.
- Pure functions that make no network call (date math, rules, thresholds, SQL guard) are still tested directly, because they have no endpoint to fake.
- This decision overrides the "Integration: mocks only the external LLM API" row of the AGENTS.md test table for this project.
**Rejected alternatives:**
- Recorded responses for integration tests plus a separate live suite: rejected by the product owner because the mocked suite would become the one that gets run.
- `MockLanguageModelV4` for chat streaming tests: same reason.
**Consequences:**
- (+) A green test run proves the real integration works with the configured models and the pinned Jev version.
- (−) Every run costs money (the eval alone is ≥ 30 cases × 3 model calls) and takes minutes. Tests cannot run offline.
- (−) Model outputs vary, so assertions check rule-determined outcomes, structure, constraints and thresholds, not exact wording (ADR-006).
**Review trigger:** Test cost or duration becomes a blocker (for example > 15 min or a budget limit), or a CI pipeline without network access is required.

---

## 9. Diagrams

### 9.1 Architecture / Component Diagram

```mermaid
flowchart LR
  subgraph Browser
    F[Case form<br/>CaseForm]
    C[Case chat<br/>useChat + AI Elements]
    P[Case panel]
    L[Case list]
    A[Analytics chat]
  end
  subgraph Next["Next.js app (Node.js runtime)"]
    R1["GET /api/orders/id"]
    R2["POST /api/cases (NDJSON)"]
    R3["POST /api/cases/id/chat (UI stream)"]
    R4["POST /api/cases/id/decision"]
    R5["POST /api/analytics/chat"]
    PL[pipeline]
    D[domain: rules, thresholds, next step]
    IMG[images: sniff, compress]
    KB[kb: cards + known-issues.json]
    JV[jev: JevClient]
    AI[ai: models, prompts, tools]
    G[analytics: SQL guard + worker]
    DB[(db repos)]
  end
  subgraph Files["data/ (gitignored)"]
    LAB[(lab.db read-only)]
    APP[(app.db)]
    UP[uploads/]
  end
  OR[OpenRouter<br/>LLM chat completions]
  JEV[OpenRouter<br/>Jev typesafe/jev-1.13]
  F --> R1 & R2
  C --> R3
  P --> R4
  A --> R5
  R1 --> DB
  R2 --> PL
  PL --> IMG --> UP
  PL --> D
  PL --> KB
  PL --> JV --> JEV
  PL --> AI --> OR
  R3 --> AI
  R5 --> AI
  R5 --> G --> LAB
  DB --> LAB
  DB --> APP
  R4 --> DB
```

### 9.2 Data Flow Diagram

```mermaid
flowchart TD
  FORM[Form fields + image] --> V{Zod + size + sniff}
  V -- invalid --> E1[400/413/415, inline errors]
  V -- ok --> CMP[sharp: rotate, resize ≤1600 px, JPEG q80, strip metadata]
  CMP --> STORE[(app.db case row + uploads/caseId.jpg)]
  ORDER[(lab.db order, items, history)] --> RULES
  STORE --> VIS[Vision LLM, scenario prompt → ImageAssessment JSON]
  VIS --> STORE
  FORM --> RULES[Rules: days, window, warranty, order status, known issue, batch, history, mismatches]
  KI[known-issues.json + card text] --> RULES
  RULES --> STORE
  RULES --> STATE[Compact Jev state]
  VIS --> STATE
  STATE --> JEVQ[Jev: 2 noul + 2 choice]
  JEVQ --> TH[Thresholds from config]
  TH --> CONS[Decision constraints: fixed decision?, allowed decisions, forced human reasons]
  RULES --> CONS
  CONS --> AG[Decision agent → Proposal JSON]
  POL[Policies + card text] --> AG
  VIS --> AG
  AG --> CHK{Validates against constraints?}
  CHK -- no, retry once --> AG
  CHK -- still no --> FB[Fallback: constrained proposal + template text, human review]
  CHK -- yes --> MSG[Template → first message Markdown]
  FB --> MSG
  MSG --> STORE
  STORE --> CHAT[Chat page: first message + panel]
```

### 9.3 Sequence Diagrams

#### Case submission: form → image analysis → rules → Jev → LLM decision → chat (happy path)

```mermaid
sequenceDiagram
  autonumber
  actor SA as Support agent
  participant UI as CaseForm (browser)
  participant API as POST /api/cases
  participant PL as Pipeline
  participant IMG as images (sharp)
  participant DB as app.db / lab.db
  participant VIS as Vision LLM (OpenRouter)
  participant RU as Rules (domain)
  participant J as Jev (OpenRouter)
  participant AG as Decision agent (OpenRouter)
  SA->>UI: enters order number, leaves field
  UI->>API: GET /api/orders/{id}
  API->>DB: order + items + history count (lab.db, read-only)
  DB-->>UI: order data → prefill / pick list
  SA->>UI: fills reason, attaches photo, clicks Wyślij
  UI->>API: multipart form
  API->>API: Zod validation, size ≤ 10 MB
  API->>IMG: sniff real format, compress
  IMG-->>API: JPEG ≤ 1600 px
  API->>DB: insert case (status processing) + save image
  API-->>UI: {step-started: image}
  API->>PL: run(caseId)
  PL->>VIS: generateText(file part + scenario prompt, Output.object)
  VIS-->>PL: ImageAssessment
  PL->>DB: save image description
  PL-->>UI: {step-finished: image}, {step-started: rules}
  PL->>RU: evaluate(form, order, card, history, businessDate)
  RU-->>PL: RuleResult[]
  PL->>DB: save rule results
  PL-->>UI: {step-started: jev}
  PL->>J: decide(model jev-1.13, state, 4 questions)
  J-->>PL: answers + probabilities + model snapshot
  PL->>RU: applyThresholds + buildConstraints
  PL->>DB: save judgments
  PL-->>UI: {step-started: agent}
  PL->>AG: generateText(constraints, rules, judgments, image, policies, card) → Proposal
  AG-->>PL: Proposal JSON
  PL->>PL: validate vs constraints, render first message
  PL->>DB: save proposal + first assistant UIMessage, status proposed
  PL-->>UI: {done: caseId}
  UI->>SA: navigate to /sprawy/{caseId}: first message + panel
```

#### Service failure and retry (AC-64)

```mermaid
sequenceDiagram
  actor SA as Support agent
  participant UI as CaseForm
  participant API as /api/cases
  participant PL as Pipeline
  participant VIS as Vision LLM
  participant DB as app.db
  SA->>UI: Wyślij
  UI->>API: multipart form
  API->>DB: insert case + image
  API->>PL: run
  PL->>VIS: analyse image
  VIS-->>PL: 503 / timeout (after SDK retries)
  PL->>DB: status failed, failed_step image
  PL-->>UI: {error: step image, code LLM_UNAVAILABLE, retryable true, caseId}
  UI->>SA: banner "Usługa analizy jest chwilowo niedostępna — spróbuj ponownie", form kept
  SA->>UI: Spróbuj ponownie
  UI->>API: POST /api/cases/{caseId}/retry
  API->>PL: resume from image step
  PL-->>UI: progress … done
```

#### Jev unavailable (AC-28)

```mermaid
sequenceDiagram
  participant PL as Pipeline
  participant J as JevClient
  participant TH as Thresholds
  PL->>J: decide(state, questions)
  J-->>PL: error (timeout / 4xx / 5xx / schema mismatch)
  PL->>TH: all four judgments = unavailable (probability null, met false)
  TH-->>PL: forced reason "jev_unavailable" → next step human
  PL->>PL: continue to agent (case not lost)
```

#### Follow-up chat with a read-only tool

```mermaid
sequenceDiagram
  actor SA as Support agent
  participant C as useChat (browser)
  participant R as POST /api/cases/id/chat
  participant DB as app.db / lab.db
  participant M as Chat model (OpenRouter)
  SA->>C: "Sprawdź inne reklamacje tego klienta"
  C->>R: {message: last UIMessage}
  R->>DB: load case context + stored messages
  R->>M: streamText(system = case context, messages, tools, stopWhen isStepCount(5))
  M-->>R: tool call getCustomerHistory
  R->>DB: parameterized read (lab.db read-only)
  R-->>C: tool part (input-available → output-available)
  M-->>R: text deltas
  R-->>C: streamed text
  R->>DB: onEnd: save messages
```

#### Confirm / override (Phase 2)

```mermaid
sequenceDiagram
  actor SA as Support agent
  participant UI as DecisionBar
  participant R as POST /api/cases/id/decision
  participant DB as app.db
  SA->>UI: Zmień decyzję → reject + justification
  UI->>R: {action override, decision, justification}
  R->>DB: BEGIN; check no final decision; insert; status decided; COMMIT
  DB-->>R: ok
  R-->>UI: final decision
  UI->>SA: "Decyzja końcowa: Odrzucono (człowiek)"
```

The Phase 3 analytics sequence is in [ADR-004](004-analytics.md).

---

## 10. Testing Strategy

### Philosophy
TDD, as required by AGENTS.md: write a failing test from the PRD acceptance criterion first, then the minimum code. Pure domain logic gets exhaustive unit tests. **Everything that involves a model runs against the real OpenRouter LLM and Jev endpoints, with no mocks or recorded responses (D-07).** `npm test` is the only test command and always includes the live layers. [ADR-006](006-testing-and-evaluation.md) has the full plan.

### Test layers (all run by `npm test`, in this order)

| Layer | Type | Scope | Tools |
|---|---|---|---|
| Preflight | Live smoke | Each configured model answers; vision model accepts an image; Jev answers with the pinned snapshot | `scripts/preflight.mjs` |
| Unit | Pure functions, no network | Dates, rules, thresholds, next-step resolver, constraints, template renderer, SQL guard, image sniffing, config parsing, known-issue table consistency | Vitest |
| Integration | Server modules + real SQLite temp files + **real LLM and Jev** | Pipeline per scenario, route handlers, repositories, chat stream with tools, analytics runner | Vitest (live project, longer timeouts) |
| Evaluation | Real pipeline, labelled set | ≥ 30 cases; accuracy per reason category; threshold check | `scripts/eval.mjs` |
| E2E | Real browser, real stack, real OpenRouter | One complaint, one return, one blocked `DROP TABLE` | Playwright Test |
| Manual QA | Human-like run of the real app | Every touched screen, screenshots vs brand reference | Playwright CLI, always with real endpoints |

### Key test scenarios
- Return day 14 inside / day 15 outside (order 4903 dated 2026-06-17 → 14 days; order 4897 dated 2026-06-16 → 15 days, at business date 2026-07-01).
- Warranty boundary: order 7 dated 2024-07-01 is inside at 2026-07-01 and outside at business date 2026-07-02.
- Covered known issue with batch approximation: Nexon X15, order 3223 (2025-10-18) → accept, human review (approximation).
- Not-covered known issue: Pixelon P9 Pro, order 1612 → reject, paid repair suggested.
- Cancelled order 15 → hard reject.
- Multi-item order 27 → pick list.
- Jev timeout → all judgments unavailable → human.
- Agent output violating a hard rule → one retry → fallback proposal.
- Prompt injection in the reason → decision unchanged.
- Analytics `DROP TABLE products` → rejected, audited, the table still exists.

### Technical acceptance criteria
- TAC-01: `npm run lint`, `npm run typecheck` (`tsc --noEmit`, strict) and `npm test` finish with 0 errors and 0 warnings.
- TAC-02: No file under `src/server/` or `src/domain/` is included in the client bundle (`server-only` import present in every `src/server` module).
- TAC-03: At runtime no code path opens `lab.db` without `readOnly: true` (checked by a unit test on the connection factory and by grep in CI: `new DatabaseSync(` appears only in `server/db/connections.ts` and scripts).
- TAC-04: `OPENROUTER_API_KEY` never appears in any HTTP response body or client bundle (E2E checks response bodies; build output grep).
- TAC-05: The server refuses to start when `JEV_MODEL` is missing or ends with `latest`/`preview`.
- TAC-06: Every PRD AC that is marked Phase 1 has at least one automated test or a manual QA step listed in ADR-006.
- TAC-07: `package.json` has exactly one test entry point, `test`. A repository search for `MockLanguageModel`, `simulateReadableStream`, `msw`, `nock` or recorded model fixtures returns no matches.
- TAC-08: Without `OPENROUTER_API_KEY`, `npm test` exits non-zero at the preflight step with a message naming the variable. No test is reported as skipped.

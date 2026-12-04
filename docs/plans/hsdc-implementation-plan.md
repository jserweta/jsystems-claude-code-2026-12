# Implementation Plan — Hardware Service Decision Copilot (PoC)

> **Status: EXECUTING — approved 2026-12-04 by the owner's instruction to implement the plan in full.** Phases 0–3 are implemented on `feat/ai-chat-implementation`; the owner approved the policy texts, image labels and thresholds on 2026-12-04; everything is in PR https://github.com/jserweta/jsystems-claude-code-2026-12/pull/4; the merge into `main` and enabling Issues stay with the owner.
> Date: 2026-12-03 · Plan name: `hsdc` · Branch at planning time: `feat/ai-chat-implementation`

**Sources (linked, not copied):** [PRD](../PRD.md) · [ADR-000 main](../ADR/000-main-architecture.md) · [ADR-001 pipeline](../ADR/001-decision-pipeline.md) · [ADR-002 AI + chat](../ADR/002-ai-integration-and-chat.md) · [ADR-003 data](../ADR/003-data-and-persistence.md) · [ADR-004 analytics](../ADR/004-analytics.md) · [ADR-005 frontend](../ADR/005-frontend.md) · [ADR-006 testing](../ADR/006-testing-and-evaluation.md) · [ADR-007 amendments (Proposed)](../ADR/007-implementation-amendments.md) · [design guidelines](../design-guidelines.md) · [AGENTS.md](../../AGENTS.md)

---

## 1. Baseline (inspected 2026-12-03)

| Item | Finding |
|---|---|
| Application code | None. `app/` contains only `README.md` (scaffold checklist). No `package.json`, no tests, no entry points. ADR-005 §3.1 scaffolds it. |
| Working tree | `docs/PRD.md` and `docs/ADR/` are **untracked** (never committed). Last commit `1dc2f86` (design system merge). |
| Tests / baseline failures | No test infrastructure exists, so there is no baseline run and no baseline failure. |
| Data | `course-materials/exercise-data/` has `README.md`, `schema.sql`, `load-sqlite.mjs` and 12 `kb/*.md` cards (the PRD §8 data source). No `lab.db` yet. |
| Environment | `OPENROUTER_API_KEY` is set as a Windows **user** env var (presence checked, value not read). `LLM_MODEL`, `JEV_MODEL`, `BUSINESS_DATE` are not set anywhere. No `.env*` file exists. |
| GitHub | Fork `jserweta/jsystems-claude-code-2026-12` (parent `LucasMatuszewski/…`). **Issues are disabled.** Prior work used one PR per topic. |

**Commands verified on this VM**

| Command | Result |
|---|---|
| `node --version` / `npm --version` | v24.22.1 / 11.19.1 (matches ADR-000) |
| `gh --version`, `gh repo view --json …` | 2.103.3; fork, `hasIssuesEnabled: false` |
| `opencode --version`, `opencode run --help`, `opencode models` | v2.2.5; `openrouter/openai/gpt-6-luna` listed; free: `opencode/mimo-v2.6-flash-free`, `opencode/deepseek-v4.1-flash-free` (+7 others) |
| `npx --yes ctx7 --help` | works (`library`, `docs`, `code` commands); not installed globally. Context7 MCP also available. |
| `playwright-cli` (global `@playwright/cli`) | 0.1.25 |
| `npx next@16 --help` | Next 16 CLI has **no `lint` command** → ADR-007 A-04 |

---

## 2. Decisions taken during planning

| # | Decision | Source |
|---|---|---|
| PD-1 | Definition of Done covers **Phase 1 + Phase 2**. Phase 3 (analytics) is fully planned and executed only if time allows (stretch). | User, 2026-12-03 |
| PD-2 | **One PR per phase** to `main`, merged before the next phase starts: PR-0 (foundations), PR-1 (MVP), PR-2 (closure + eval), PR-3 (analytics, stretch). | User |
| PD-3 | After plan approval, the orchestrator enables Issues (`gh repo edit --enable-issues`, asked once before running) and creates one issue per matrix row; the `Issue` id goes into the Task column and the session task list. | User |
| PD-4 | Agent briefs stay **private**: `docs/.agent-briefs/` remains ignored by the root `.gitignore` (`.agent-briefs/`). Only this plan is committed. Worker logs go to `.agent-logs/` (added to `.gitignore` in P0-01). | User |
| PD-5 | Gaps between ADRs are resolved in **proposed ADR-007** (stage-per-phase, eval isolation, AC-37 gate, ESLint, env loading), approved together with this plan. | Orchestrator |
| PD-6 | `package.json`, `package-lock.json`, `.gitignore`, `AGENTS.md` files, `docs/ADR/*`, this plan and `src/lib/i18n/pl.ts` merges are **orchestrator-owned** after P0-03. Workers propose changes to them in their report. | Orchestrator |

---

## 3. Roles, models and how they are run

| Role | Who | Used for |
|---|---|---|
| Orchestrator | **Claude Opus 5.5** (this session) | Architecture calls, contradictions, briefs, worker/model choice, reading diffs, re-running checks, staging, commits, PRs, plan Status |
| Implementer | Claude Code ad hoc subagent, **Sonnet 5.5** (`Agent`, `model: "sonnet"`) | TDD implementation of bounded rows |
| Mechanical worker | Ad hoc subagent, **Haiku 5.5** (`model: "haiku"`) | Small, fully specified edits (token script, label maps, static-scan tests) |
| Researcher | **OpenCode headless, GPT-6 Luna** (`openrouter/openai/gpt-6-luna`), several in parallel | Read-heavy research: docs verification, card reading, `lab.db` read-only queries for eval data. Only conclusions return. |
| Cheap second look | OpenCode free model (check `opencode models` first; today `opencode/mimo-v2.6-flash-free` or `opencode/deepseek-v4.1-flash-free`) | Optional grep-style scans (deprecated v6 names, hard-coded Polish strings). Never acceptance. |
| Independent reviewer | Fresh subagent with **no implementation context**, Opus-class (`model: "opus"`) or `/code-review high` | Per-phase PR review against PRD/ADR |
| Acceptance | **Human** (product owner) | Plan approval, policy texts, eval image labels, threshold choice, PR merge |

**Agent mechanism check:** this harness exposes the `Agent` tool with `model` override (sonnet/haiku/opus) and background runs, so ad hoc subagents work. No custom role files are created (the inert examples under `course-materials/agent-configs/` are not used). If subagents become unavailable, the orchestrator runs the same matrix sequentially, row by row.

**Escalation:** a worker that fails the same acceptance check twice, or reports it cannot resolve a contract, is stopped; the row is re-briefed to the next tier (Haiku → Sonnet → Opus subagent → orchestrator). Escalations are noted in the Status cell.

### 3.1 OpenCode headless — how to run it

```powershell
opencode run --model openrouter/openai/gpt-6-luna --format json --title "hsdc-P0-02a" -f docs/.agent-briefs/hsdc-P0-02a-ai-sdk-v7.md "Execute the attached brief. You are read-only: do not create, edit or delete files. Return only the report section the brief asks for." *> .agent-logs/hsdc-P0-02a.jsonl
```

- **Model flag:** `--model openrouter/openai/gpt-6-luna` (OpenRouter key from the user env var); free: `--model opencode/mimo-v2.6-flash-free`.
- **Brief:** attached with `-f <brief.md>`; the positional message only says "execute the attached brief".
- **Permissions:** research briefs are read-only. Before the first run, P0-02 verifies (OpenCode docs via `ctx7`) the config key that denies edits (expected: `permission.edit = "deny"` in an `opencode.json` placed in a scratch working dir, not in the repo). Only then is `--auto` added, so it auto-approves reads but never edits. Without that verification, run without `--auto` and treat a stalled run as failed.
- **Output/logs:** stdout JSON events → `.agent-logs/<task>.jsonl` (gitignored); OpenCode's own log → `%USERPROFILE%\.local\share\opencode\log\opencode.log`. The orchestrator reads only the final report message.
- **Parallel research:** up to 3 OpenCode runs at once (`Start-Job` per run), each with a disjoint question set.

### 3.2 Rules every worker brief carries
1. Look up library/tool facts in **Context7 first** (`npx ctx7 library <name>` → `npx ctx7 docs <id> "<question>"`, or the MCP) and the tool's own `--help`; web search only as a fallback. Match docs to the version in `app/package-lock.json`.
2. Edit **only** the files listed in the brief's "Editable files". Never stage, commit, switch branches or touch the Git index. Return a diff summary and the commands you ran with their output.
3. TDD: write the failing behavioural test from the cited AC first, run it, show it fails for the right reason, then implement.
4. **No mocks of LLM or Jev** (D-07): no `MockLanguageModel*`, `ai/test`, `msw`, `nock`, recorded fixtures or fake `fetch`. Failure paths use real misconfiguration (invalid model id, 1 ms timeout, `sk-or-invalid`). Pure functions are tested directly.
5. `course-materials/` exception: only `course-materials/exercise-data/{README.md,schema.sql,load-sqlite.mjs,csv/,kb/}` may be read (PRD §8). Nothing else there.
6. Never read or print `.env*` files or secret values.
7. Report contradictions instead of resolving them; you cannot change scope or accept your own work.
8. Concurrent work is named in each brief (which rows run at the same time, which files they own).

---

## 4. Phases

Each phase ends with: full `npm test` green (stages that exist per ADR-007 A-01) → manual QA with Playwright CLI on `npm run dev` with real endpoints and screenshots compared with [`assets/homepage.png`](../../assets/homepage.png) and [design guidelines](../design-guidelines.md) → independent review → PR → human merge.

| Phase | Goal | PRD scope | Gate |
|---|---|---|---|
| **0 Foundations** | Scaffold, Jev spike, config, test harness, DB, layout shell | — (enables all) | `npm run build`, lint, typecheck, `npm test` stages 0–3 green with preflight live; PR-0 |
| **1 MVP** | Form → image → rules → Jev → agent → first message → panel → chat | §4.1–4.9, AC-01…AC-44, AC-48 (storage), AC-63…AC-66 | E2E-1/E2E-2 (pre-decision part), Phase 1 manual QA checklist (ADR-006 §3.6); PR-1 |
| **2 Closure + quality** | Confirm/override, case list, eval set, threshold tuning | §4.10, AC-45…AC-54 | Eval gates (ADR-006 §3.4 + ADR-007 A-03), full E2E-1/E2E-2; PR-2 |
| **3 Analytics (stretch)** | Text-to-SQL chat with guardrails, audit, override stats | §4.11, AC-55…AC-62 | E2E-3, Phase 3 manual QA checklist; PR-3 |

---

## 5. Dependency matrix (authoritative)

Status values: `todo` · `in-progress` · `review` · `done` · `blocked` · `dropped`. Issue ids are filled in after approval (PD-3). Paths are relative to `app/` unless they start with `docs/`, `assets/` or `.`.
"Verify" always includes the orchestrator re-running the listed checks itself before committing; "Commit" is the commit boundary (`Area: summary`, named paths only).

### Phase 0 — Foundations

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model (why) | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **P0-01** Docs baseline | PRD, ADR-000…007 and this plan committed; `.agent-logs/` ignored; Issues enabled and one issue per row created | AGENTS.md Commit Rules; PD-3, PD-4 | Plan + ADR-007 approved by human | Orchestrator (Opus 5.5): Git/GitHub writes are orchestrator-only | `docs/PRD.md`, `docs/ADR/*`, `docs/plans/hsdc-implementation-plan.md`, `.gitignore` | Link/consistency check of docs; `git status` clean except work in progress. Commit `Docs: add PRD, ADRs and implementation plan` | done (docs committed; enabling Issues failed: the fine-grained token lacks Administration permission, so the owner enables Issues) |
| **P0-02** Docs verification research (3 parallel runs) | Written conclusions: (a) AI SDK 7 + `@openrouter/ai-sdk-provider` 3 signatures for every function ADR-002 §2 names, incl. `Output.object`, file parts, `toUIMessageStream`, `onEnd`, `validateUIMessages`; (b) TypeSafe SDK: client options, `noul()`/`choice()` request/response shape, OpenRouter base URL; Decisions API fallback shape; (c) `create-next-app` 16 flags incl. `--no-*` vs `--yes`, AI Elements registry item names, sharp `limitInputPixels`, `node:sqlite` with Next 16 bundling (`serverExternalPackages`), Worker file resolution under `next build`, OpenCode permission config | ADR-000 §2; ADR-001 §2, §3.2 step 3, J-01; ADR-002 §2; ADR-003 DB-01; ADR-004 AN-02; ADR-005 §3.1 | P0-01 (can start right after approval, before the commit) | OpenCode **GPT-6 Luna** ×3 (cheap, read-heavy, parallel; only conclusions return) | none (read-only); reports in `.agent-logs/` | Orchestrator checks each claim has a Context7/docs citation; unclear items become explicit checks in P0-03/P0-04 briefs. No commit | done (verified via Context7 + installed type definitions instead of OpenCode runs) |
| **P0-03** Scaffold | `app/` is a Next 16 project per ADR-005 §3.1 steps 1–11; shadcn + AI Elements installed; deps pinned; `engines.node`; scripts `dev build start lint typecheck db:seed db:migrate test` (test → `node scripts/test-all.mjs`); `app/AGENTS.md` extended; `app/.env.example` with every ADR-000 §7 variable, no secrets; `app/data/`, `app/.test-data/` ignored | ADR-005 §3.1, FE-02; ADR-000 §3, §7; ADR-007 A-04 | P0-02(c) conclusions | Sonnet 5.5 (multi-step CLI work with judgment on flags) | everything generated under `app/` + `app/AGENTS.md`, `app/.env.example`, `app/README.md` (merged into `app/AGENTS.md`) | `npm run build`, `npm run lint`, `npm run typecheck` 0 errors/0 warnings (TAC-005-01); `tsconfig` strict + `noUncheckedIndexedAccess`; `node:sqlite` import builds (DB-01). Commit `Frontend: scaffold Next.js 16 app with shadcn and AI Elements` | done |
| **P0-04** Jev spike (live) | One real Jev call through TypeSafe SDK with `baseURL https://openrouter.ai/api` and pinned `typesafe/jev-1.13` (or the fetch fallback); accepted model id string, route, response fields, snapshot id, cost, latency recorded in ADR-001 §9 | ADR-001 §3.6, J-01, §9 | P0-02(b); human has put `JEV_MODEL` in `app/.env.local` or env | Sonnet 5.5 in a **scratch dir outside the repo** (no lockfile conflict with P0-03, runs in parallel) | scratch dir only; orchestrator edits `docs/ADR/001-decision-pipeline.md` §9 | Orchestrator re-runs the spike script once and compares output. Commit `Docs: record Jev spike result in ADR-001` | done (live, SDK route works) |
| **P0-05** Config + test harness | `src/server/config.ts` (Zod, process env + optional `.env.local`, fails naming the variable; refuses `JEV_MODEL` alias, TAC-05); `vitest.config.ts` (`allowOnly:false`, 0 skipped/todo enforced, 120 s live timeout, `maxConcurrency 4`); ESLint `no-restricted-syntax` banning skip/todo; `scripts/test-all.mjs` stages 0, 1, 2, 3, 5 (Playwright config, port 3100), 6; `scripts/preflight.mjs`; unit tests TAC-006-01, TAC-07, config parsing | ADR-006 §3.1, §3.2, §6 T-01; ADR-000 §7, TAC-05, TAC-07, TAC-08; ADR-007 A-01, A-05 | P0-03, P0-04 | Sonnet 5.5 | `src/server/config.ts`, `vitest.config.ts`, `playwright.config.ts`, `eslint.config.*` (rule only), `scripts/test-all.mjs`, `scripts/preflight.mjs`, `tests/unit/config.test.ts`, `tests/unit/test-entrypoint.test.ts` | Red first: config tests fail. Then: `npm test` without key → exit 1 at stage 0 naming the variable (TAC-08); with key → preflight prints model ids + Jev snapshot. Commit `Backend: add config parsing and single npm test harness` | done |
| **P0-06** Database | `npm run db:seed` runs the course loader into `DATA_DIR`, adds 4 indexes, `ANALYZE`, prints counts 60/800/5042/6880/435 and query plans; `001_initial.sql` with all app tables (incl. Phase 3 tables); migration runner + `instrumentation.ts`; `connections.ts` (labRead ro, appWrite WAL, appRead ro) | ADR-003 §3.1–3.6, DB-01…DB-03; TAC-003-01…03; ADR-000 TAC-03 | P0-03 | Sonnet 5.5 (runs **parallel to P0-05/P0-07**, disjoint files) | `scripts/db-seed.mjs`, `scripts/db-migrate.mjs`, `db/migrations/001_initial.sql`, `src/server/db/connections.ts`, `src/server/db/migrate.ts`, `src/instrumentation.ts`, `tests/unit/db/*.test.ts`, `tests/integration/db/seed.test.ts` | Red first (readonly + migrate-twice tests). `npm run db:seed` counts; `EXPLAIN QUERY PLAN` has no SCAN on the 3 tables; reseed leaves `app.db` hash unchanged; static-scan test for `new DatabaseSync(`. Commit `Backend: add SQLite seed, migrations and connections` | done |
| **P0-07** Brand shell | `tokens.css` generated from `assets/design-tokens.json`; shadcn vars mapped; Instrument Sans via `next/font/local`; root layout header (logo, product name, nav Nowa sprawa / Sprawy / [Analityka behind `ENABLE_ANALYTICS`], "Data biznesowa: …"); `<html lang="pl">`; `pl.ts` skeleton | ADR-005 §3.2, §3.5, §3.6; PRD §9.1, AC-63, AC-65; design guidelines | P0-03; config contract from P0-05 brief (business date getter signature fixed by orchestrator) | Sonnet 5.5 (layout + brand judgment); token script part may go to Haiku 5.5 | `scripts/tokens-to-css.mjs`, `src/app/tokens.css`, `src/app/globals.css`, `src/app/layout.tsx`, `src/components/site-header.tsx`, `src/fonts/*`, `public/logo.svg`, `public/favicon.ico`, `src/lib/i18n/pl.ts` (create) | Build + lint; manual QA screenshot of header vs `homepage.png` (colors `#222` primary, `#f7f7f7` bg, font). Commit `Frontend: add brand tokens, font and layout header` | done |
| **P0-08** Phase 0 gate | Full `npm test` (stages 0–3, 5 with an empty smoke E2E that loads `/` and checks header + business date), review, PR-0 | ADR-006 §3.1; PD-2 | P0-01…P0-07 | Orchestrator + independent reviewer (Opus-class, fresh context) | none (fixes go back to the owning row) | Report stage counts, cost. PR-0 to `main` with review notes; human merges | review (full npm test green; PR #4 open, merge awaits owner) |

### Phase 1 — MVP

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model (why) | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **P1-01** Shared contracts | Zod types for `OrderSnapshot`, `CaseRecord`, `RuleResult`, `Judgment`, `ImageAssessment`, `Proposal`, `FinalDecision`, `StoredMessage`; ISO plain-date helpers (`dayNumber`, `addCalendarMonths` with clamp); `CaseFormSchema` with Polish messages; decision vocabulary mapping | ADR-003 §4; ADR-001 §4.1, §4.5, §3.4; ADR-005 §4; PRD AC-08…AC-11, AC-17 | P0-08 | Sonnet 5.5; **serial** (shared contract hotspot) | `src/domain/types.ts`, `src/domain/dates.ts`, `src/domain/case-form.ts`, `src/domain/vocabulary.ts`, `tests/unit/domain/{dates,case-form,vocabulary}.test.ts` | Unit: 2024-02-29+24 m = 2026-02-28; purchase = business date valid; complaint without reason → "Opis problemu jest wymagany dla reklamacji". After commit `types.ts` changes only via orchestrator. Commit `Backend: add domain contracts and date math` | done |
| **P1-02** Rules engine | `evaluateRules` returns all 9 rule keys with exact boundaries | ADR-001 §3.4; PRD AC-17…AC-24; TAC-001-02 | P1-01 | Sonnet 5.5 (parallel with P1-03, P1-05, P1-06, P1-07) | `src/domain/rules.ts`, `tests/unit/domain/rules.test.ts` | 100% branch coverage; day 14/15, warranty 2024-07-01 at 07-01/07-02, cancelled/pending/no order, batch X15 2025-10-18, ANC 2024-09-10/2024-11-05, X15 Creator. Commit `Backend: add rules engine` | done (100% branches) |
| **P1-03** Thresholds, constraints, next step | `applyThresholds`, `buildConstraints`, `finalizeProposal`; `config/decision-thresholds.json` (initial values, `jevModel` check) | ADR-001 §3.7, §4.4; PRD AC-27, AC-29, AC-33…AC-35; TAC-001-02 | P1-01 | Sonnet 5.5 | `src/domain/thresholds.ts`, `src/domain/constraints.ts`, `config/decision-thresholds.json`, `tests/unit/domain/{thresholds,constraints}.test.ts` | 100% branches; boundaries 0.69/0.70/0.30/0.31, 0.59/0.60, 0.79/0.80, null probability; ask_customer + forced reason → human; several hard rules at once. Commit `Backend: add thresholds and decision constraints` | done (100% branches) |
| **P1-04** First message + labels | `renderFirstMessage` with exact section order, conflict section, "niezweryfikowane", mandatory last line; Polish label maps | ADR-001 §3.9; ADR-005 §3.6; PRD AC-31, AC-33, AC-36, §11.2 | P1-03 | Sonnet 5.5 | `src/domain/first-message.ts`, `src/domain/labels.ts`, `tests/unit/domain/first-message.test.ts`; pl.ts additions proposed in report | All decision × next-step combinations (TAC-001-06). Commit `Backend: add first-message renderer` | done |
| **P1-05** Knowledge base + policies | `content/policies/polityka-{zwrotow,reklamacji}.md` (Z1–Z4, R1–R5); `content/known-issues.json` for 12 cards with real `ID w bazie`; kb loader; `searchProductCards` (diacritic folding) | ADR-001 §3.5, §3.10, K-01; PRD §8 Business, AC-21, AC-22, AC-32 | P1-01 | Sonnet 5.5 (careful reading of 12 short cards; Luna not needed at 9 KB) | `content/policies/*.md`, `content/known-issues.json`, `src/server/kb/*.ts`, `tests/unit/kb/*.test.ts` | Unit: every `cardQuote` is a card substring, ids match; search "bateria" finds Nexon X15. **Human approves the policy texts** (product content). Commit `Backend: add policies, known-issue table and card search` | done (policy texts approved by the owner 2026-12-04) |
| **P1-06** Image intake | `compressImage`: size check before decode, sharp sniff (jpeg/png/webp), pixel limit, rotate, ≤1600 px, JPEG q80, no metadata | ADR-001 §3.2, P-01; PRD AC-10, AC-11, AC-13; TAC-001-01 | P0-08 (+ P0-02(c) sharp fact) | Sonnet 5.5 | `src/server/images/*.ts`, `tests/unit/images/*.test.ts` | 5 example images: `laptop-1.png` sniffed as jpeg; all ≤1600 px; 10.1 MB → too large; `.txt` renamed `.jpg` → unsupported; `phone-2.jpeg` not enlarged. Commit `Backend: add image validation and compression` | done |
| **P1-07** Repositories + order lookup | `orderRepo`, `historyRepo`, `caseRepo`, `chatRepo` (parameterized, connection injected); `GET /api/orders/{id}` | ADR-003 §3.3, §3.7, §5; ADR-000 §6; PRD AC-03…AC-06, AC-24 | P0-06, P1-01 | Sonnet 5.5 | `src/server/db/repos/*.ts`, `src/app/api/orders/[orderId]/route.ts`, `tests/integration/repos/*.test.ts`, `tests/integration/routes/orders.test.ts` | Orders 4903 (1 item), 27 (3 items), 15 (cancelled warning), 999999 (404 Polish message), `abc` (400); history window edge; writes on ro connection throw. Commit `Backend: add repositories and order lookup endpoint` | done |
| **P1-08** Jev client (live) | `JevClient.decide` (only SDK importer), question set, state builder, Zod validation, snapshot check, unavailable mapping | ADR-001 §3.6, §4.2, §4.3, J-01, J-02; PRD AC-25, AC-26, AC-28; TAC-001-04, -05 | P0-04, P1-03 | Sonnet 5.5 (escalate to Opus if the spike chose the fetch fallback) | `src/server/jev/*.ts`, `tests/unit/jev/state.test.ts`, `tests/integration/jev/*.test.ts` | Live: X15 battery + P9 Pro states → 4 valid answers, snapshot starts with pin; invalid model id and 1 ms timeout → all `unavailable` + `jev_unavailable`; state contains no `\d{4}-\d{2}-\d{2}`. Commit `Backend: add Jev client` | done (live) |
| **P1-09** Models, vision, decision agent (live) | Model registry with fallbacks; `analyzeImage` (2 prompts, image only); `runDecisionAgent` with constraint/citation/category validation, one retry, fallback | ADR-002 §3.1, AI-01; ADR-001 §3.3, §3.8, P-02, P-03; PRD AC-14…AC-16, AC-30, AC-32, AC-35, §11.2 | P0-02(a), P1-03, P1-05 | Sonnet 5.5; **escalate to Opus subagent** if validation/fallback misbehaves on live output twice | `src/server/ai/{models,vision,decision-agent,prompts,citations}.ts`, `tests/unit/ai/{models,citations}.test.ts`, `tests/integration/ai/*.test.ts` | Live: each example image × each prompt parses; image bytes to the model ≤1600 px JPEG; agent output for a day-15 return = reject; fabricated quote rejected (unit); `abortSignal` on every call (TAC-002-05); no v6 names (TAC-002-01). Commit `Backend: add vision analysis and decision agent` | done (live) |
| **P1-10** Pipeline + case routes (live) | `runCase`/`resumeCase`; `POST /api/cases` (validation before stream, NDJSON), `POST /api/cases/{id}/retry`, `GET /api/cases/{id}/image`; case stored before first model call; first message stored as UIMessage | ADR-001 §3.1; ADR-002 §3.2, §4.1, §5; ADR-000 D-05, D-06; ADR-003 §3.8; PRD AC-12, AC-28, AC-37, AC-48, AC-64 | P1-02, P1-04, P1-06…P1-09 | Sonnet 5.5 (integration point; orchestrator reviews closely) | `src/server/pipeline/*.ts`, `src/app/api/cases/route.ts`, `src/app/api/cases/[caseId]/{retry,image}/route.ts`, `tests/integration/pipeline/*.test.ts`, `tests/integration/routes/cases.test.ts` | Live: X15 order 3223 → accept + `batch_approximation`; order 4897 return → reject (hard); order 15 → reject + human; injection reason → decision unchanged; NDJSON order image→rules→jev→agent→done; client abort still reaches `proposed`; invalid `VISION_MODEL` → `failed`, retry resumes; path traversal → 404. Commit `Backend: add case pipeline and NDJSON routes` | done (live) |
| **P1-11** Case chat (live) | `POST /api/cases/{id}/chat` with context builder, 3 read-only tools, persistence in `onEnd`, 409 `CHAT_BUSY`/`CASE_NOT_READY` | ADR-002 §3.3, §3.4, AI-04, AI-05; PRD AC-41…AC-44, §11.2 | P1-07, P1-10 | Sonnet 5.5 | `src/server/ai/{tools,case-context}.ts`, `src/app/api/cases/[caseId]/chat/route.ts`, `tests/integration/chat/*.test.ts` | Live: stream has text deltas; +2 stored messages (TAC-002-03); "Sprawdź zamówienie 27" → `tool-lookupOrder` output with 3 items; off-topic + injection → decision unchanged; tool output ≤20 rows/8 KB. Commit `Backend: add case chat with read-only tools` | done (live) |
| **P1-12** Case form UI | `/` with `CaseForm`, `OrderLookup`, `ItemPicker`, `MismatchHint`, `ImageDrop`, `PipelineProgress`, `ServiceErrorBanner`; first invalid field focused; data kept on error | ADR-005 §3.2–3.4, FE-03; PRD §9.2, AC-01…AC-12, AC-64 | P0-07, P1-01; endpoint contracts of P1-07/P1-10 (fixed in ADRs, so it runs **in parallel** with P1-08…P1-10) | Sonnet 5.5 | `src/app/page.tsx`, `src/components/case-form/**`, `tests/unit/ui/mismatch.test.ts`; pl.ts additions proposed | Unit mismatch detection; manual QA on real backend once P1-10 lands: one-item, multi-item, not-found, cancelled, mismatch, invalid file, progress steps, provoked vision error + retry. Commit `Frontend: add case form with order lookup and progress` | done |
| **P1-13** Case page UI | `/sprawy/[caseId]`: `CaseChat` (AI Elements + `useChat`, send-last-message transport, regenerate on error), `ToolNote`, `CasePanel` (all sections, badges), processing and failed states | ADR-005 §3.3, FE-01; ADR-002 §3.5; PRD §9.3, AC-31, AC-36, AC-38…AC-40, AC-42, AC-43 | P0-07, P1-11 (contract), P1-10 (stored case to render) | Sonnet 5.5 (parallel with P1-12, disjoint files) | `src/app/sprawy/[caseId]/page.tsx`, `src/components/case-chat/**`, `src/components/case-panel/**`, `src/components/ai-elements/**` (string props only), `tests/unit/ui/tool-note.test.ts` | Unit ToolNote mapping; manual QA: reload keeps first message; tool note visible; streaming error shows "Odpowiedź przerwana — spróbuj ponownie". Commit `Frontend: add case chat page and case panel` | done |
| **P1-14** E2E Phase 1 | E2E-1 (complaint, order 1612, `phone-1.jpg`, follow-up) and E2E-2 (return, order 4897, `laptop-1.png`) up to the first message, panel and follow-up; static-scan tests TAC-02, TAC-04, TAC-005-03, TAC-002-01 | ADR-006 §3.5; ADR-007 A-01; ADR-000 TAC-02, TAC-04 | P1-12, P1-13 | Sonnet 5.5 (QA role) | `tests/e2e/*.spec.ts`, `tests/unit/static/*.test.ts` | `npm test` stage 5 green; no console errors; key absent from responses and build output. Commit `Tests: add Phase 1 E2E journeys` | done |
| **P1-15** Phase 1 gate | Full `npm test`; manual QA checklist ADR-006 §3.6 (Phase 1) with screenshots under `app/test-results/manual-qa/<date>/`; independent review; PR-1 | AGENTS.md Manual QA, Completion Criteria; ADR-000 TAC-06 | P1-01…P1-14 | Orchestrator + independent reviewer (Opus-class) + human | fixes routed to owning rows | Report: steps, screenshots vs brand reference, stage counts, cost. Human merges PR-1 | review (manual QA done; PR #4 open, merge awaits owner) |

### Phase 2 — Decision closure and quality

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model (why) | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **P2-01** Confirm / override | `POST /api/cases/{id}/decision` + `decisionRepo` (transaction, PK → 409); `DecisionBar` (Zatwierdź, Zmień with 3 options + ≥10-char justification, final line) | ADR-000 §6, D-06 seq.; ADR-003 §3.4, §5; ADR-005 §3.3; PRD §4.10, AC-45…AC-47 | P1-15 merged | Sonnet 5.5 (parallel with P2-02, P2-03, P2-04) | `src/server/db/repos/decision-repo.ts`, `src/app/api/cases/[caseId]/decision/route.ts`, `src/components/decision-bar/**`, `src/app/sprawy/[caseId]/page.tsx` (DecisionBar slot only), tests | Two concurrent confirms → one 409; 9-char justification → 400; reload shows read-only final line. Commit `Backend: add decision confirm and override` | done |
| **P2-02** Case list | `GET /api/cases`, `/sprawy` with `CaseTable` (status column for failed), empty state, row → case page (read-only when decided) | ADR-003 §5; ADR-005 §3.2, §3.3; PRD §9.4, AC-49 | P1-15 merged | Haiku 5.5 → Sonnet if it fails twice (simple read view) | `src/app/sprawy/page.tsx`, `src/app/api/cases/route.ts` (adds the GET handler; the POST handler from P1-10 is untouched and P2-01 does not edit this file), `src/components/case-table/**`, tests | Integration list ordering/limit; manual QA screenshot. Commit `Frontend: add case list` | done |
| **P2-03** Eval image labels (human) | `eval/images.md`: visible condition of the 5 example photos, recorded by a human | ADR-006 §3.4 labelling rules; `assets/example-images/README.md` | P1-15 merged | **Human** (rule: a human labels images); orchestrator prepares the template | `eval/images.md` | Human signs off in the file. Commit `Docs: add human labels for example images` | done (labels drafted by agent, approved by the owner 2026-12-04) |
| **P2-04** Eval data research | List of real order ids for each ADR-006 §3.4 group (pending order, ANC 700 2024-07…10, Velar Watch 2, Aurix 27Q/ProBook, router, product without card, transport-window order, customer with ≥3 sample cases in window) with the SQL used | ADR-006 §3.4 table; ADR-007 A-02 | P0-06 (seeded `lab.db`) | OpenCode **GPT-6 Luna** ×2 parallel (read-only SQL over `lab.db` via `node -e` with `readOnly: true`) | none; report in `.agent-logs/` | Orchestrator re-runs each SQL and spot-checks ids. No commit | done (SQL run directly by orchestrator) |
| **P2-05** Eval set + runner | `eval/cases.jsonl` ≥32 cases labelled from policies/cards (never from `complaints.decision`); `scripts/eval.mjs` (fresh `app.db` per case, vision cache per run, gates, latency p90, threshold grid); stage 4 + TAC-006-04 test added to `test-all.mjs` | ADR-006 §3.4, §4, TAC-006-03/04; ADR-007 A-01…A-03; PRD AC-50…AC-54, AC-37 | P2-03, P2-04, P2-01 (none functionally, but serialize `test-all.mjs`) | Sonnet 5.5 for runner; cases drafted by Sonnet, **labels reviewed by orchestrator and human** | `eval/cases.jsonl`, `scripts/eval.mjs`, `scripts/test-all.mjs` (stage 4 only), `tests/unit/eval/*.test.ts` | Unit: synthetic report with one hard-rule miss fails the gate; coverage of 9 categories + tags. Live run report produced. Commit `Tests: add evaluation set and runner` | done |
| **P2-06** Threshold tuning | Eval run report; human copies chosen values into `config/decision-thresholds.json` with `tunedOn = <runId>`; chosen values + accuracy recorded | ADR-006 §3.4 threshold analysis; ADR-001 §4.4; PRD AC-53 | P2-05 | Orchestrator + **human** decides | `config/decision-thresholds.json`, `docs/ADR/001-decision-pipeline.md` §9 (record values) | Re-run eval with new values: all gates green. Commit `Backend: tune Jev thresholds on eval run <runId>` | done (initial values kept; approved by the owner 2026-12-04) |
| **P2-07** Phase 2 gate | E2E-1/E2E-2 extended with Zatwierdź / Zmień; full `npm test` incl. eval; manual QA; independent review; PR-2 | ADR-006 §3.5; AGENTS.md | P2-01…P2-06 | Sonnet 5.5 (E2E edits) + orchestrator + reviewer + human | `tests/e2e/*.spec.ts` | Report incl. eval table and cost. Human merges PR-2 → **DoD reached** (§8) | review (E2E extended; PR #4 open, merge awaits owner) |

### Phase 3 — Analytics (stretch, PD-1)

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model (why) | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **P3-01** SQL guard | Pure `checkSql` per ADR-004 §3.2 | ADR-004 §3.2; PRD AC-56 | P2-07 merged + human go-ahead for Phase 3 | Sonnet 5.5 (parallel with P3-02, P3-04) | `src/server/analytics/guard.ts`, `tests/unit/analytics/guard.test.ts` | 100% branches; all accept/reject inputs from ADR-004 §8. Commit `Backend: add analytics SQL guard` | done (100% branches) |
| **P3-02** Worker runner + audit | `scripts/sql-worker.mjs` (ro, ATTACH ro, authorizer allowlist, row limit), `runner.ts` (terminate on timeout), `auditRepo`; Worker path verified under `next build` | ADR-004 §3.3, AN-02; ADR-003 `sql_audit_log`; PRD AC-57, AC-58 | P3-01 contract (signature only) | Sonnet 5.5 | `scripts/sql-worker.mjs`, `src/server/analytics/runner.ts`, `src/server/db/repos/audit-repo.ts`, `tests/integration/analytics/runner.test.ts` | Each layer alone blocks attacks (TAC-004-02); 200-row truncation; timeout ≈5 s without blocking `GET /api/orders` >200 ms. Commit `Backend: add read-only SQL worker and audit log` | done (worker → child process after review, ADR-004 §9) |
| **P3-03** Analytics chat (live) | `POST /api/analytics/chat`: schema description, period definitions, `detectAmbiguousPeriod` (activeTools []), retry limit 3, `runSql` + `showExecutedSql` | ADR-004 §3.1, §3.4; PRD AC-59…AC-61, §11.3 | P3-01, P3-02 | Sonnet 5.5 | `src/server/analytics/{agent,schema,ambiguity}.ts`, `src/app/api/analytics/chat/route.ts`, tests | Unit ambiguity cases; live: Nexon X15 last-quarter question equals reference SQL; audit rows = tool calls. Commit `Backend: add analytics chat agent` | done (live) |
| **P3-04** Override stats | `GET /api/analytics/overrides`, `OverrideStats` | ADR-004 §3.5; PRD AC-62 | P3-02 (connection) | Haiku 5.5 (fixed queries, fully specified) | `src/server/analytics/overrides.ts`, `src/app/api/analytics/overrides/route.ts`, `src/components/override-stats/**`, tests | 3 ai + 1 human → 25.0 %; empty state. Commit `Backend: add override statistics` | done |
| **P3-05** Analytics UI + E2E-3 | `/analityka` (AnalyticsChat, ResultTable, SQL block, suggestions), nav visible with `ENABLE_ANALYTICS=true`; E2E-3 | ADR-005 §3.2, §3.3; ADR-006 §3.5 E2E-3; PRD §9.5, AC-55 | P3-03, P3-04 | Sonnet 5.5 | `src/app/analityka/**`, `src/components/analytics-chat/**`, `tests/e2e/analytics.spec.ts`; layout nav change via orchestrator | E2E-3 green; `products` still 60 rows. Commit `Frontend: add analytics page` | done |
| **P3-06** Phase 3 gate | Full `npm test`; Phase 3 manual QA checklist; review; PR-3 | ADR-006 §3.6 | P3-01…P3-05 | Orchestrator + reviewer + human | — | Human merges PR-3 | review (manual QA + independent review done; PR #4 open, merge awaits owner) |

---

## 6. Critical path, parallelism and hotspots

**Critical path:** P0-01 → P0-03 → P0-05 → P0-08 → P1-01 → P1-03 → P1-09 → P1-10 → P1-11 → P1-13 → P1-14 → P1-15 → P2-05 → P2-06 → P2-07.
Off the path: P0-02/P0-04 run while P0-03 runs; P2-03 (human labels) and P2-04 should start the moment PR-1 is merged, because P2-05 waits on them.

**Parallel waves** (max 3 implementers at once, max 2 of them running live tests, to stay under rate limits and review capacity):

| Wave | Rows in parallel | Why safe |
|---|---|---|
| A | P0-02 (×3 Luna) ∥ P0-03 ∥ P0-04 (scratch dir) | Research is read-only; spike is outside the repo |
| B | P0-05 ∥ P0-06 ∥ P0-07 | Disjoint files; `package.json` scripts were fixed in P0-03 |
| C | P1-01 alone | Shared contract |
| D | P1-02 ∥ P1-03 ∥ P1-05, then P1-06 ∥ P1-07 | Disjoint `domain/` and `server/` files |
| E | P1-04 ∥ P1-08 ∥ P1-12, then P1-09 | P1-12 builds against ADR contracts |
| F | P1-10 → P1-11 ∥ P1-13 | Chat route vs page files are disjoint |
| G | P2-01 ∥ P2-02 ∥ P2-04 (+ human P2-03) | Disjoint; see `cases/route.ts` note |
| H | P3-01 ∥ P3-02 ∥ P3-04 | Disjoint |

**Shared-file hotspots (serialized, orchestrator-owned after creation):** `app/package.json` + `package-lock.json` (new deps only via orchestrator between waves) · `src/domain/types.ts` · `src/lib/i18n/pl.ts` (workers propose additions; orchestrator merges) · `db/migrations/` (one file per task; no edits to applied files) · `config/decision-thresholds.json` · `scripts/test-all.mjs` (P0-05, then P2-05 stage 4 only) · `src/app/layout.tsx` · `src/app/sprawy/[caseId]/page.tsx` (P1-13, then P2-01) · `src/app/api/cases/route.ts` (POST in P1-10, GET in P2-02 — never concurrently) · `docs/ADR/*`, `AGENTS.md`, `.gitignore`.

**Checkout policy:** one checkout, disjoint files. No worktree is planned. A worktree is requested only if two rows must edit the same file at the same time (none planned), with approval first, and removed afterwards (`git worktree remove`, `git worktree prune`). Branches: PR-0 from `feat/ai-chat-implementation` (already holds the PRD/ADR work); after each merge the next phase branches from the updated `main` (`feat/hsdc-phase-1`, `feat/hsdc-phase-2`, `feat/hsdc-phase-3`). Only the orchestrator switches branches.

---

## 7. Execution protocol per row

1. **Brief** (just before dispatch): `docs/.agent-briefs/hsdc-<task>-<name>.md` (private, PD-4) with: goal + observable outcome; linked PRD ACs/ADR sections **plus excerpts** of the contracts it needs; predecessor outputs (signatures, file paths, recorded responses); exact editable files; concurrent rows and their files; ordered steps (red test → run → implement → run); test inputs and expected results; commands to run; §3.2 rules; report format (diff summary, commands + output, contradictions, open risks).
2. **Dispatch** the worker named in the matrix; set Status `in-progress`; issue gets a comment.
3. **Accept**: read the diff; re-run the row's checks myself (scoped Vitest files, `npm run lint`, `npm run typecheck`, `npm run build` for runtime rows, manual QA with Playwright CLI for UI/runtime rows); run full `npm test` before the commit (ADR-006 §3.1: a task is done only after a full run). Reject → re-brief with findings, or escalate (§3).
4. **Commit** with named paths only (`git add <paths>`; never `-A`/`.`), message `Area: summary` + co-author trailer; Status `done`; close issue from the commit.
5. **Plan upkeep:** Status column and any recorded decision are committed with the row's commit or in a separate `Docs:` commit.

**Failure and rollback**
- Worker output fails acceptance → no commit; tree restored for that row's files only (`git restore <paths>`), re-brief.
- A committed row breaks a later integration → `git revert <commit>` of that row, reopen it (`blocked` with reason), fix forward in a new commit.
- Live endpoint outage (OpenRouter/Jev 5xx, rate limit) → pause live rows, continue pure-logic rows; never replace live tests with mocks (D-07).
- Jev route fails in P0-04 → fetch fallback to `/api/alpha/decisions` per J-01; if both fail, **stop and ask the product owner** (D-07 makes `npm test` unpassable without Jev).
- Eval gate missed in P2-05/P2-06 → report failing cases; prompt or threshold changes need a new eval run; question-text changes require re-tuning (ADR-001 §4.2).
- Budget: the orchestrator prints the cost from each `npm test` report; if a run exceeds the budget set by the human (unresolved U-1), live rows pause.

**Smaller fallback if time, tools or model access run out**
1. *No subagents / OpenCode:* the orchestrator executes the same matrix sequentially; research via Context7 directly.
2. *Time short in Phase 1:* ship a demo slice: P1-01…P1-10 + P1-12 + a minimal case page (first message + panel, no chat tools) → AC-01…AC-40 demonstrable; chat (P1-11, P1-13 chat part) moves to Phase 2.
3. *Time short in Phase 2:* keep P2-01 (confirm/override) and P2-05 with the minimum 32 cases; tuning (P2-06) keeps initial thresholds, recorded as "initial, not tuned" (AC-53 then open).
4. *Phase 3* is dropped first (stretch by PD-1).

---

## 8. Definition of Done (whole plan)

- Every Phase 1 and Phase 2 PRD AC (AC-01…AC-54, AC-63…AC-66) is covered by an automated test or a listed manual QA step (ADR-000 TAC-06), and all TACs of ADR-000…006 and ADR-007 hold for the delivered phases.
- `npm test` passes end to end on `main` against the real OpenRouter models and pinned Jev (stages 0–6; stage 4 gates met; report with non-zero cost and `jevSnapshot` starting with `JEV_MODEL`); `npm run lint`, `npm run typecheck`, `npm run build` 0 errors/0 warnings.
- Manual QA for Phases 1–2 done with Playwright CLI on the real app, screenshots compared with the brand reference, all UI text Polish, no console errors.
- Thresholds tuned on an eval run and recorded (AC-53); Jev spike recorded in ADR-001 §9; ADR-007 accepted or replaced.
- PR-0, PR-1, PR-2 reviewed by an independent reviewer and merged by the human; issues closed.
- After merge of PR-2 (or PR-3 if the stretch runs): this plan and `docs/.agent-briefs/hsdc-*` are deleted in a `Docs:` commit (Git history keeps the plan).

---

## 9. Contradictions and ambiguities found (plan × PRD × ADRs × AGENTS.md)

| # | Where | Issue | Resolution in this plan |
|---|---|---|---|
| C-1 | PRD §4.1 step 9 vs §4.10, AC-45 | Flow 4.1 (Phase 1) ends with **Zatwierdź**, but confirm is Phase 2 | Phase 1 ends at first message + chat; Zatwierdź in P2-01 |
| C-2 | AGENTS.md test table ("Integration: mocks only external LLM API") and its mock-capture rule vs ADR-000 D-07 | Opposite rules | D-07 explicitly overrides for this project; no mocks anywhere |
| C-3 | ADR-006 §3.1 stage 4 in every run, TAC-006-04 vs eval set being Phase 2 | Phase 0–1 cannot pass | ADR-007 A-01 (stage appears in Phase 2) — **needs approval** |
| C-4 | ADR-003 §3.7 counts `app.db` cases in history vs ADR-006 single `DATA_DIR` for all eval cases | Eval cases contaminate each other's `history_flag` | ADR-007 A-02 (fresh `app.db` per case) — **needs approval** |
| C-5 | PRD AC-37 vs ADR-006 | No stage measures the 60 s / 90 % target | ADR-007 A-03 (p90 gate) — **needs approval** |
| C-6 | ADR-006 stage 2 `next lint` | Not a Next 16 command (verified) | ADR-007 A-04 (`eslint .`) |
| C-7 | ADR-000 §7 / ADR-006 stage 0 (`.env.local`) vs VM state | Key is a user env var; no `.env*`; `JEV_MODEL`/`LLM_MODEL` unset | ADR-007 A-05; **human creates `app/.env.local`** with non-secret vars before P0-04 |
| C-8 | ADR-006 E2E-1/E2E-2 include confirm/override (Phase 2) | Not passable in Phase 1 | Split: P1-14 pre-decision, P2-07 extension (ADR-007 A-01) |
| C-9 | ADR-000 TAC-03, TAC-003-01 "grep in CI" | No CI exists | Static-scan unit tests inside `npm test` (P0-06, P1-14) |
| C-10 | AGENTS.md "do not read `course-materials/`" vs PRD §8 data sources + ADR `KB_DIR`/`EXERCISE_DATA_DIR` defaults | Workers would refuse or browse widely | Brief rule §3.2-5: only `exercise-data/` paths named by PRD |
| C-11 | User request "commit briefs" vs `.gitignore` `.agent-briefs/` | Conflict | Resolved: briefs private (PD-4) |
| C-12 | User request "issue per task" vs Issues disabled | Not possible now | Resolved: enable after approval (PD-3) |
| C-13 | ADR-005 TAC-005-03 (all strings from `pl.ts`) vs generated AI Elements (English aria/placeholder defaults) | Lint/grep would flag generated code | AI Elements are owned code (FE-01): pass Polish strings from `pl.ts` via props or edit the copies in P1-13 |
| C-14 | PRD AC-50 (≥30) vs ADR-006 (≥32) | Different minimums | Use ≥32 (stricter satisfies both) |
| C-15 | ADR-006 §3.1 "task done only after full `npm test`" vs cost | Each Phase 2 commit runs ≥32×3 model calls | Followed as written; cost limit is **unresolved U-1** |
| C-16 | ADR-001 §3.5 | 10 card product ids not filled in | P1-05 fills them; unit test enforces |
| C-17 | ADR-001 J-01 | Jev route/model id unverified | P0-04 spike is mandatory before P1-08 |
| C-18 | ADR-005 §3.5 / design guidelines | Logo is an x-kom trademark | Course use only; flagged in U-3 |
| C-19 | PRD §12 open questions (reason category assigned by system; return window from order date; 10 MB limit) | Product assumptions | Implemented as the ADRs state; not blocking; listed for the product owner |
| C-20 | ADR-003 §3.3 `appRead` ro connection vs SQLite WAL | A read-only connection to a WAL db needs the `-shm`/`-wal` files to exist | P0-06 verifies `appRead` reads after `appWrite` opened WAL; if it fails, use `appWrite` for reads and note it in ADR-003 |

---

## 10. Unresolved decisions (for the human reviewer)

| # | Decision needed | Default if no answer |
|---|---|---|
| U-1 | Cost limit per `npm test` run / for the whole plan (D-07 + ADR-006 T-01 review trigger) | Report cost every run; pause and ask if a single run exceeds USD 5 |
| U-2 | Approve ADR-007 A-01…A-05 | Plan cannot start P0-05 without A-01 and A-05 |
| U-3 | Logo/trademark use (x-kom) beyond the course | Course-internal only |
| U-4 | Who writes/approves the Polish policy texts Z1–Z4, R1–R5 (P1-05) | Sonnet drafts from cards + PRD §8; human approves before commit |
| U-5 | Phase 3 go/no-go after PR-2 (PD-1) | Ask at P2-07 |

---

## 11. First bounded task and review gate

- **Review gate (now):** the human reviews this plan and ADR-007, answers U-1…U-5, and creates `app/.env.local` from the variables in ADR-000 §7 (`LLM_MODEL`, `JEV_MODEL=typesafe/jev-1.13`, `BUSINESS_DATE=2026-07-01`; the key may stay in the user env). Nothing runs before that approval.
- **First bounded task after approval:** **P0-01** — commit PRD, ADRs and this plan (`Docs:` commit, named paths), add `.agent-logs/` to `.gitignore`, enable Issues with your OK and create one issue per row. Then Wave A (P0-02 ∥ P0-03 ∥ P0-04).

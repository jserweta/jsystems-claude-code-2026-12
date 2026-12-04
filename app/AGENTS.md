<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# App guidelines — Hardware Service Decision Copilot

Spec: `../docs/PRD.md`, `../docs/ADR/000…007`. `src/app` = routes (the doubled `app/src/app` path is the create-next-app `--src-dir` layout). Dependencies point inward: `components → app → server → domain`.

## Commands (PowerShell, from `app/`)
- `npm run dev` · `npm run build` · `npm start` · `npm run lint` (`eslint .`, 0 warnings) · `npm run typecheck` (`next typegen && tsc --noEmit`)
- `npm run db:seed` (stop the dev server first: Windows locks `lab.db`) · `npm run db:migrate`
- `npm test` is the **only** test command (`scripts/test-all.mjs`): env → live preflight → lint/types → Vitest → evaluation → E2E → report. During TDD you may run `npx vitest run <file>`; a task is done only after a full `npm test`.
- Required env: `OPENROUTER_API_KEY`, `LLM_MODEL`, `JEV_MODEL` (process env or `.env.local`; see `.env.example`). Never read or print `.env*` files.

## Rules specific to this app
- **No mocks of LLM or Jev (ADR-000 D-07).** No `MockLanguageModel*`, `ai/test`, `msw`, `nock`, recorded fixtures or fake `fetch`. Failure paths use real misconfiguration (invalid model id, 1 ms timeout, `sk-or-invalid`). Assert structure and code-determined outcomes, never model wording.
- **AI SDK v7 names only:** `isStepCount`, `createUIMessageStreamResponse` + `toUIMessageStream`, `generateText` + `Output.object`, file parts `{ type: 'file', mediaType, data }`, `onEnd`, `useChat({ messages })`. Every model call has an `abortSignal`.
- Decision authority is code (`src/domain`): rules, thresholds, constraints and the first-message template. Models never compute dates.
- Every `src/server` file starts with `import "server-only";`. Only `src/server/db/connections.ts` opens SQLite at runtime; `lab.db` is read-only.
- All UI strings live in `src/lib/i18n/pl.ts` (and `pl-ui.ts`); no hard-coded Polish in components.
- Product content: policies in `content/policies/*.md`, known issues in `content/known-issues.json`, Jev thresholds in `config/decision-thresholds.json`. Changing Jev question texts (`src/server/jev/questions.ts`), prompts or thresholds requires a new evaluation run (`eval/cases.jsonl`).
- Example images: `../assets/example-images/` — never rename, crop or generate images; never tell a model what a photo shows. Human labels live in `eval/images.md`.
- Manual QA: `playwright-cli` (global install at `%APPDATA%\npm\playwright-cli.cmd`) on `npm run dev`, screenshots under `test-results/manual-qa/<date>/`.

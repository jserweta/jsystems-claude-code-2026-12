# ADR-005: Frontend, Project Initialization and Chat UI

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD §9, `docs/design-guidelines.md`

---

## 1. Scope

This ADR covers:
- how the empty `app/` folder becomes a Next.js project;
- the UI libraries and the chat components;
- the pages and components;
- how the decision flow maps to components and endpoints;
- form behaviour, styling with the brand tokens, and the Polish UI text.

Server internals are in ADR-001 to ADR-004.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Next.js 16.5 | https://nextjs.org/docs/app/api-reference/cli/create-next-app | Scaffold, App Router, `next/font/local` |
| AI SDK UI (`@ai-sdk/react` 4) | `/vercel/ai` | `useChat`, `DefaultChatTransport`, typed tool parts |
| AI Elements | https://elements.ai-sdk.dev/docs/setup, https://elements.ai-sdk.dev/docs/usage (moving to https://ui.shadcn.com/docs/ai-elements) | `Conversation`, `Message`, `MessageContent`, `MessageResponse`, `PromptInput`, `Tool`, `Shimmer` |
| shadcn/ui | https://ui.shadcn.com/docs | Button, Input, Textarea, Select, Label, ToggleGroup, Card, Table, Badge, Alert |
| assistant-ui | https://www.assistant-ui.com/docs/runtimes/ai-sdk/v7 | Evaluated, not used |
| Tailwind CSS 4 | https://tailwindcss.com/docs | `@theme` tokens |
| Brand reference | `docs/design-guidelines.md`, `assets/design-tokens.json`, `assets/homepage.png`, `assets/fonts/instrument-sans/`, `assets/logo.svg` | Visual design |

---

## 3. Component Design

### 3.1 Project initialization (first implementation task)
The repository has an `app/` folder that contains only `README.md`. The agent creates the project itself:

1. Check the scaffold tool's flags first: `npx create-next-app@latest --help`. The flags below come from the docs page updated 2026-10-29. Whether explicit `--no-*` flags win over `--yes` is unverified.
2. If `app/README.md` makes the target "not empty", move it to the scratchpad and restore it afterwards. Merge its checklist into `app/AGENTS.md`.
3. From the repository root, run:
   `npx create-next-app@latest app --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --turbopack --disable-git --no-agent-feedback --no-cache-components --yes`
   - `--disable-git`: the repository already exists.
   - `--no-cache-components`: every page reads live local SQLite data, so Cache Components would only add Suspense and `connection()` work with no benefit.
   - `--src-dir`: keeps `src/app` (routes) separate from `app/content`, `app/config`, `app/db` and `app/scripts`.
4. Confirm that `tsconfig.json` has `"strict": true` (the template default). Add `"noUncheckedIndexedAccess": true`.
5. `npx shadcn@latest init`. Then add the components: `npx shadcn@latest add button input textarea select label toggle-group card table badge alert separator scroll-area`.
6. AI Elements: `npx shadcn@latest add @ai-elements/conversation @ai-elements/message @ai-elements/prompt-input @ai-elements/tool @ai-elements/shimmer`.
   - Check the registry item names first in the AI Elements docs, or with `npx shadcn@latest view @ai-elements/message`.
   - The components are copied into `src/components/ai-elements/` and are our code from then on.
7. Install the dependencies: `npm install ai@^7 @ai-sdk/react@^4 @openrouter/ai-sdk-provider@^3 zod@^4 sharp @typesafe-ai/sdk server-only`.
8. Install the dev dependencies: `npm install -D vitest @playwright/test`. Then install the browser: `npx playwright install chromium`.
9. Set `package.json` `engines.node` to `>=24.15 <25`. Add the scripts `dev`, `build`, `start`, `lint`, `typecheck`, `db:seed`, `db:migrate` and **only one** test script, `test` (ADR-006).
10. Keep the generated `app/AGENTS.md` and extend it with the app's rules:
    - commands;
    - D-07: real endpoints only;
    - v7 API names;
    - where the policies and thresholds live.

    Keep the root AGENTS.md short.
11. `npm run build` must pass before any feature work. This also verifies DB-01: the `node:sqlite` bundling behaviour.

Do not hand-write any config file that the scaffold or shadcn already generates.

### 3.2 Pages (App Router, `src/app`)

| Route | Kind | Content |
|---|---|---|
| `/` | Server page + client `CaseForm` | New case form ("Nowa sprawa"). The server passes the categories and the business date |
| `/sprawy` | Server page | Case list, newest first (Phase 2) |
| `/sprawy/[caseId]` | Server page + client `CaseChat`, `DecisionBar` | Loads the case, the stored messages, the rules, the judgments and the proposal. While a case is `processing`, it shows the progress view. A `failed` case shows the error and "Spróbuj ponownie" |
| `/analityka` | Server page + client `AnalyticsChat`, server `OverrideStats` | Phase 3; hidden from the navigation until Phase 3 is enabled (flag `ENABLE_ANALYTICS`, default false until Phase 3) |

The root layout holds the header: logo, product name "Hardware Service Decision Copilot", the navigation (`Nowa sprawa`, `Sprawy`, `Analityka`) and "Data biznesowa: 2026-07-01" (AC-65). The page language is `<html lang="pl">`.

### 3.3 Components

| Component | Type | Responsibility |
|---|---|---|
| `CaseForm` | client | Fields in PRD order. Shared Zod schema with the server for inline errors (AC-08–AC-11). Focuses the first invalid field |
| `OrderLookup` | client | On blur, `GET /api/orders/{id}` with a spinner. Fills the fields for one item; shows `ItemPicker` for several items; shows the not-found and status warnings (AC-03–AC-06) |
| `ItemPicker` | client | Radio list: model name and quantity |
| `MismatchHint` | client | Compares the form values with the loaded order and shows both values under each differing field (AC-07) |
| `ImageDrop` | client | File input + drop zone, one file, thumbnail, remove button. Checks extension and size client-side for fast feedback; the server is authoritative |
| `PipelineProgress` | client | Reads the NDJSON stream; 4 steps with pending / active (Shimmer) / done / error states; `aria-live="polite"` (AC-12) |
| `ServiceErrorBanner` | client | Polish error + "Spróbuj ponownie" → retry endpoint; the form values stay in state (AC-64) |
| `CaseChat` | client | `useChat` (ADR-002 §3.5) rendered with AI Elements: `Conversation` › `Message from={role}` › `MessageContent` › `MessageResponse` for Markdown text parts; a `ToolNote` (one line) for each `tool-*` part; `PromptInput` at the bottom, disabled while streaming; error row with `regenerate()` (AC-42) |
| `ToolNote` | client | Maps tool part type and state to a Polish one-liner (AC-43) |
| `CasePanel` | server | Sections: Dane sprawy (with the "niezweryfikowane" badge and the reason category), Zdjęcie (thumbnail + labelled assessment), Reguły (value, "twarda" badge, "przybliżenie" badge), Jev (answer, probability as %, threshold met ✓/✗), Następny krok (+ reasons) (AC-38–AC-40) |
| `DecisionBar` | client | Below the first message: "Zatwierdź decyzję" / "Zmień decyzję" → inline panel (3 options, justification ≥ 10 chars, Zapisz / Anuluj) → then "Decyzja końcowa: … (ai/człowiek)" (AC-45–AC-47) |
| `CaseTable` | server | Columns: date, type, model, status, proposal, final decision, source; empty state "Brak zapisanych spraw" with a link |
| `AnalyticsChat` | client | `useChat` for analytics; renders `tool-runSql` output as a `ResultTable` (horizontal scroll) and `tool-showExecutedSql` as a code block. Example questions in the empty state |
| `OverrideStats` | server | Two tables (per category, per product) |

### 3.4 Decision flow → endpoints → components

| Flow step (PRD) | UI component | Endpoint | Server module |
|---|---|---|---|
| Formularz: order lookup | `OrderLookup`, `ItemPicker`, `MismatchHint` | `GET /api/orders/{id}` | `orderRepo` (lab.db ro) |
| Formularz: submit | `CaseForm` | `POST /api/cases` (multipart → NDJSON) | route validation, `images` |
| Analiza zdjęcia | `PipelineProgress` step 1 | (same stream) | `ai/vision` → OpenRouter `VISION_MODEL` |
| Reguły | step 2 | (same stream) | `domain/rules`, `kb` |
| Jev | step 3 | (same stream) | `jev` → OpenRouter Jev `typesafe/jev-1.13` |
| Decyzja LLM | step 4 | (same stream) | `domain/constraints`, `ai/decision-agent` → `DECISION_MODEL`, `domain/first-message` |
| Czat | `CaseChat` + `CasePanel` | `POST /api/cases/{id}/chat` (UI message stream) | `ai/tools`, `chatRepo` → `CHAT_MODEL` |
| Zatwierdź / Zmień | `DecisionBar` | `POST /api/cases/{id}/decision` | `decisionRepo` |

### 3.5 Styling and brand
- **Tokens:** `assets/design-tokens.json` is the source of truth. `scripts/tokens-to-css.mjs` generates `src/app/tokens.css`, which declares a Tailwind 4 `@theme` block (colors, radii, shadows, font sizes). It is imported in `globals.css`. The shadcn CSS variables (`--primary`, `--background`, …) are mapped to the tokens:
  - primary button `#222222` (`neutral.800`);
  - page background `#f7f7f7`;
  - surfaces white;
  - links `#1c73e7`;
  - error `#b4031c`, warning `#e0a000`, success `#007d00`.
- **Font:** Instrument Sans, copied from `assets/fonts/instrument-sans/` into `src/fonts/` and loaded with `next/font/local`.
- **Logo:** `assets/logo.svg` in the header. The design guidelines flag that it is an x-kom trademark; usage rights are an open question before any use outside the course.
- **Decision badge colors:**
  - accepted → success;
  - rejected → error;
  - partial refund → warning;
  - "Przekaż do pracownika" → info.

  Text labels are always shown with the color, never color alone.
- **Layout:**
  - The case page is a two-column grid from 1024 px (chat 2/3, panel 1/3) and stacks below that.
  - The form is a single column of at most 640 px.
  - Desktop browsers only (PRD), but nothing may scroll horizontally down to 1024 px.

### 3.6 Polish UI text
- All strings live in `src/lib/i18n/pl.ts`, a typed object. This is not an i18n framework; Polish is the only language (AC-63).
- Category labels: laptop → Laptop, smartphone → Smartfon, tablet → Tablet, monitor → Monitor, headphones → Słuchawki, smartwatch → Smartwatch, router → Router.
- Decision labels: Uznano, Odrzucono, Częściowy zwrot środków.
- Next-step labels: Decyzja automatyczna możliwa, Przekaż do pracownika, Poproś klienta o informacje.
- The exact error strings come from the PRD ACs.

---

## 4. Data Structures
- **Form state:** `{ caseType, orderId, orderItemId, category, model, purchaseDate, reason, image: File | null, lookup: OrderLookupResult | null }`.
- **Validation:** the Zod schema `CaseFormSchema` lives in `src/domain/case-form.ts` and is imported by both the client and the server.
- **Chat message type:** `CaseUIMessage`, exported from the server tools module as a type only.

---

## 5. Interface Contracts
The UI uses only the endpoints listed in ADR-000 §6. Server components read through repositories and never call the app's own HTTP API.

---

## 6. Technical Decisions

### FE-01 AI Elements (via the shadcn registry) for the chat UI
**Status:** Accepted · **Date:** 2026-12-03
**Context:** We need streaming chat components that work with `useChat` and render tool parts and Markdown.

| Option | Integration with `useChat` | Notes |
|---|---|---|
| AI Elements | Direct: components take `useChat().messages` and their `parts`; no runtime layer | Copied into our code (shadcn model); requires Tailwind 4 + shadcn. The standalone site says it is being deprecated end of November 2026 and **moving to shadcn/ui**; install through the shadcn registry |
| assistant-ui (`@assistant-ui/react` + `@assistant-ui/ai-sdk` for v7) | Indirect: own runtime (`useChatRuntime` / `useAISDKRuntime`) and `Thread` | Strong full chat UX, but extra state layer; custom body fields need a custom transport; its v7 docs still show `stepCountIs` |
| Hand-written components | Direct | Rebuilding Markdown streaming, auto-scroll and the prompt input |

**Decision:** Use AI Elements components (`Conversation`, `Message`, `MessageResponse`, `PromptInput`, `Tool`, `Shimmer`), installed through the shadcn registry, on top of plain `useChat`.
**Rejected alternatives:** assistant-ui and hand-written components, as described in the table.
**Consequences:** (+) The case id in the transport, the first message seeding and the tool notes stay plain AI SDK code. (+) The components are owned source, so a deprecated package does not break us. (−) We maintain the copied components.
**Review trigger:** shadcn publishes the AI Elements successor under different names, or a needed feature (attachments in chat, branching) is missing.

### FE-02 Scaffold with create-next-app into `app/` with `src/` and no Cache Components
**Status:** Accepted · **Date:** 2026-12-03
**Context:** We start from an empty folder, and the agent scaffolds it. The project root `app/` would otherwise contain the App Router `app/` directory.
**Decision:** Use the command in §3.1, then shadcn init, then AI Elements.
**Rejected alternatives:**
- Starting from the `vercel/chatbot` template: AI-03.
- A manual setup: conflicts with the generated configs (app/README.md note).
**Consequences:** (+) Standard layout, with strict TS and ESLint from the template. (−) The `app/src/app` path looks redundant; document it in `app/AGENTS.md`.
**Review trigger:** Next.js changes the scaffold defaults or flags.

### FE-03 No form library; the shared Zod schema drives validation
**Status:** Accepted · **Date:** 2026-12-03
**Context:** One form with 8 fields, conditional rules (reason required for complaints) and server-side validation.
**Decision:** Controlled React state plus `CaseFormSchema.safeParse`. The server's `fieldErrors` use the same keys.
**Rejected alternatives:**
- react-hook-form: adds a dependency for one form.
**Consequences:** (+) One schema for client and server. (−) Some manual wiring of errors and focus.
**Review trigger:** More than two forms of this size.

---

## 7. Diagrams

### Page and component tree

```mermaid
flowchart TD
  L[RootLayout: header, nav, Data biznesowa] --> P1["/ Nowa sprawa"]
  L --> P2["/sprawy"]
  L --> P3["/sprawy/[caseId]"]
  L --> P4["/analityka (Phase 3)"]
  P1 --> CF[CaseForm]
  CF --> OL[OrderLookup] --> IP[ItemPicker]
  CF --> MH[MismatchHint]
  CF --> ID[ImageDrop]
  CF --> PP[PipelineProgress]
  CF --> EB[ServiceErrorBanner]
  P2 --> CT[CaseTable]
  P3 --> CC[CaseChat: AI Elements + useChat]
  CC --> TN[ToolNote]
  P3 --> CP[CasePanel]
  P3 --> DB[DecisionBar]
  P4 --> AC[AnalyticsChat] --> RT[ResultTable]
  P4 --> OS[OverrideStats]
```

### Form state machine

```mermaid
stateDiagram-v2
  [*] --> Editing
  Editing --> LookingUp: order number blur
  LookingUp --> Editing: found (prefill or pick list) / not found / status warning
  Editing --> Invalid: submit with errors
  Invalid --> Editing: fix fields
  Editing --> Submitting: submit valid
  Submitting --> Streaming: 200 NDJSON
  Submitting --> Invalid: 400/413/415
  Streaming --> Done: done event
  Streaming --> Failed: error event
  Failed --> Streaming: Spróbuj ponownie (retry endpoint)
  Done --> [*]: navigate to /sprawy/caseId
```

---

## 8. Testing Strategy

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Shared schema | Unit | complaint without reason, future purchase date, return without reason | Polish errors from the PRD / ok for a return | the purchase date equal to the business date is valid |
| Mismatch detection | Unit | loaded order vs edited model, category, date | one hint per differing field with both values | case-insensitive model comparison, trimmed |
| Tool note mapping | Unit | each tool type × state | the Polish one-liner | unknown tool type → generic note |
| First-message seeding | Integration (live) | open `/sprawy/{id}` after the pipeline | the first message is the first chat entry; reloading keeps it | — |
| Complaint flow | E2E (live) | ADR-006 E2E-1 | — | — |
| Return flow | E2E (live) | ADR-006 E2E-2 | — | — |
| Brand compliance | Manual QA | screenshots of every page | matches the tokens and `assets/homepage.png` style (dark primary buttons, light-grey background, Instrument Sans) | — |

### Technical acceptance criteria
- TAC-005-01: `npm run build` and `npm run lint` pass with 0 warnings directly after the scaffold and after every feature.
- TAC-005-02: No client component imports from `src/server`. This is enforced by `server-only` (a build error if violated).
- TAC-005-03: Every user-visible string comes from `pl.ts`. A lint rule or grep finds no hard-coded Polish strings in components.
- TAC-005-04: Keyboard-only use completes the whole complaint flow: every control is focusable, and the progress and streamed replies are announced through `aria-live`.

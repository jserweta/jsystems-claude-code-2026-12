# ADR-001: Decision Pipeline (image analysis, rules, Jev, decision agent)

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`, PRD §4.1–4.8, §6.2–6.5, §11

---

## 1. Scope

This ADR covers what happens between a valid form submission and the stored first chat message:

- image validation, compression and the vision analysis;
- the rules engine and the business date;
- the known-issue table and how product cards are used as the knowledge base;
- the Jev call: client, questions, state and thresholds;
- the decision constraints computed in code;
- the decision agent, its structured output and its validation;
- the first-message template and the policy documents.

Out of scope here: the HTTP stream format and the chat (ADR-002), table definitions (ADR-003), the UI (ADR-005) and tests in general (ADR-006).

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| AI SDK 7 | `/vercel/ai` (topics: `generateText` with `Output.object`, file parts, `providerOptions`) | Vision analysis and decision agent |
| OpenRouter provider | https://github.com/OpenRouterTeam/ai-sdk-provider | `createOpenRouter`, `providerOptions.openrouter.reasoning` |
| OpenRouter image inputs | https://openrouter.ai/docs/guides/overview/multimodal/image-understanding.md | Accepted formats (png, jpeg, webp, gif), base64 data, text before images |
| OpenRouter reasoning | https://openrouter.ai/docs/guides/best-practices/reasoning-tokens.md | `reasoning.effort` values |
| Jev tutorial | https://openrouter.ai/docs/guides/community/jev-tutorial | Decisions API, answer shapes, pinning |
| TypeSafe SDK | https://openrouter.ai/docs/guides/community/typesafe-sdk, https://docs.typesafe.ai/sdk/javascript.md | `TypeSafeClient`, `noul()`, `choice()`, retry and timeout options |
| TypeSafe primitives | https://docs.typesafe.ai/primitives/noul.md, https://docs.typesafe.ai/primitives/choice.md, https://docs.typesafe.ai/confidence.md, https://docs.typesafe.ai/concepts/state.md, https://docs.typesafe.ai/models.md, https://docs.typesafe.ai/api/errors.md | Question design, thresholds, limits, errors |
| sharp | https://sharp.pixelplumbing.com/ | `metadata()` format sniffing, `rotate`, `resize`, `jpeg` |

---

## 3. Component Design

### 3.1 Pipeline orchestrator (`server/pipeline`)
- `runCase(caseId, emit)` runs the steps `image → rules → jev → agent`. `emit` sends progress events (ADR-002 §5.1).
- Each step reads its inputs from the case record, writes its output to the case record, and is **idempotent**: re-running a step replaces that step's stored output.
- `resumeCase(caseId, emit)` starts at `failed_step`.
- A step failure sets `status = failed` and `failed_step`, then emits `error`. Jev failures are the exception: they do **not** fail the case (AC-28), see §3.5.
- The order data (order, chosen item, product, customer history) is loaded once at the start of the `rules` step from `lab.db` and stored as an `order_snapshot` JSON on the case. Later steps and the chat use the snapshot, not live queries, so they stay consistent.

### 3.2 Image intake and compression (`server/images`)
1. Reject uploads larger than `UPLOAD_MAX_BYTES` (10 MB) **before** reading the body into sharp (HTTP 413).
2. Sniff the real format with sharp `metadata()`; never trust the file extension or the browser `type`. Accept only `jpeg`, `png` or `webp` (AC-11), otherwise HTTP 415.
   - Example: `assets/example-images/laptop-1.png` is a JPEG and must be accepted as JPEG.
3. Set a pixel limit for decompression bombs. Before relying on it, verify sharp's `limitInputPixels` constructor option in the current docs (not verified in this research); use 50 megapixels.
4. Normalize:
   - apply EXIF orientation (`rotate()` with no arguments);
   - resize to fit within **1600 × 1600 px**, never enlarging;
   - encode as **JPEG quality 80**;
   - write no metadata (sharp drops EXIF by default; keep it that way so customer GPS data is not stored).
5. Store the result as `DATA_DIR/uploads/{caseId}.jpg` and record `image_media_type = image/jpeg`, the original byte size, the original format and the compressed byte size.

The 1600 px / q80 values satisfy PRD AC-13 ("the size defined in the ADR"). A 3024 × 3135 px input such as `laptop-1.png` becomes at most 1600 px on its long edge.

### 3.3 Vision analysis (`server/ai/vision.ts`)
- **Call:** `generateText` with the `VISION_MODEL` and `output: Output.object({ schema })`.
  - The user message contains a text part first and then one `file` part with `mediaType: 'image/jpeg'` and the compressed bytes. This follows the AI SDK v7 file part and the OpenRouter recommendation to put text before images.
  - Timeout: `abortSignal` of 30 s.
  - `maxRetries: 2`, the AI SDK default.
- **Two prompts** (Polish output, English instructions), selected by `caseType`:
  - **Return prompt:** judge whether the device shows signs of use, whether it is complete and in the original box as far as visible, and whether it could be sold again as new.
  - **Complaint prompt:** judge whether damage is visible, its type and location, and the most likely cause.
- **Rules for both prompts:**
  - The model sees **only the image**. It never receives the form description, so the two sources stay independent (`assets/example-images/README.md` rules). Comparing image and description is the decision agent's job.
  - Text visible in the image is reported, never followed (`text_in_image_instructions`).
  - If the photo does not show an electronic device, the model sets `device_visible = false`.
- **Output schemas** are given in §4.1. The stored `image_description` is the validated object. The side panel renders it as Polish labels, and Jev and the agent receive the object unchanged (AC-16).

### 3.4 Rules engine (`domain/rules`)
- **Pure function:** `evaluateRules(input) → RuleResult[]`. Input: the case type, the form fields, the order snapshot (or null), the known-issue entry (or null), the customer history count, and the business date. It does no I/O and no model calls, and all arithmetic happens here (AC-17).
- **Business date:**
  - Read from `BUSINESS_DATE` and stored on the case at creation. A case is always re-evaluated with its own stored business date, never "now".
  - Dates are ISO `YYYY-MM-DD` plain dates; all arithmetic is done on UTC day numbers, never with local time zones.
  - `daysSince = dayNumber(businessDate) − dayNumber(purchaseDate)`.
  - `warrantyEnd = addCalendarMonths(purchaseDate, 24)`. When the day does not exist in the target month, it clamps to the last day of that month (2024-02-29 → 2026-02-28).
- **Purchase date used by the rules:** the order date when an order was loaded (PRD 4.8), otherwise the form date. The source is recorded in `purchase_date_source`.

| Rule key | Value | Hard | Applies to | Outcome when it fails |
|---|---|---|---|---|
| `order_found` | `true` / `false` / `not_verified` (no number given) | no | both | `not_verified` → forced reason `no_order` |
| `order_completed` | `true` / `false` (status) / `not_verified` | **yes** when `false` | both | fixed decision **reject**; forced reason `order_not_completed` |
| `days_since_purchase` | integer | — | both | informational |
| `return_window_14d` | `daysSince ≤ 14` | **yes** | return | fixed decision **reject** |
| `warranty_24m` | `businessDate ≤ warrantyEnd` | **yes** | complaint | fixed decision **reject** |
| `known_issue` | `covered` / `not_covered` / `no_known_defect` / `no_card` | no | complaint (also shown for returns) | drives the matches question and citations |
| `known_issue_batch` | `inside` / `outside` / `not_applicable`; always `approximation: true` when batch-limited | no | complaint with a batch-limited issue | `inside` or `outside` → forced reason `batch_approximation` |
| `customer_history_12m` | count of complaints and returns in the 12 months before the business date | no | both | count ≥ 3 → forced reason `history_flag` |
| `form_mismatch` | list of `{field, formValue, orderValue}` | no | both | non-empty → forced reason `form_mismatch` |

- The boundary values are exact, as the PRD requires: day 14 is inside the return window and day 15 is outside. A complaint at purchase + 24 months is inside the warranty; at purchase + 24 months + 1 day it is outside.
- The rules do not see Jev or LLM output.

### 3.5 Known issues and knowledge base (`server/kb`)
- **Cards:** the 12 files in `KB_DIR` are loaded at startup.
  - Each card is split into sections on `## ` headings.
  - The card header line `**ID w bazie:** N` links the card to `products.id`. A product without a card gets `known_issue = no_card` (48 of 60 products).
- **Known-issue table** (`content/known-issues.json`). This is curated and versioned, derived by hand from each card's "Znane problemy" section. The coverage status must not be parsed from free Polish text at runtime, because the rules layer must be deterministic. Fields per entry:
  - `productId` and `cardFile`;
  - `status`: `covered`, `not_covered` or `no_known_defect`;
  - `batch`: `{from, to}` ISO dates or null;
  - `symptomKeywords`: informational only;
  - `cardQuote`: the exact sentence from the card, used in citations;
  - `remedy` (Polish).
- **Initial content**, to be checked against the cards by a unit test that asserts `cardQuote` is a substring of the card file and that `productId` matches the card's "ID w bazie":

| Product (id) | Status | Batch window used for the approximation | Notes for the agent |
|---|---|---|---|
| Nexon X15 (1) | covered | 2025-10-01 … 2026-12-31 (2025-Q4 and 2026) | Battery: replace battery or device |
| SonicWave ANC 700 (9) | covered | … 2024-10-31 ("do 2024-10") | Right-ear crackle with ANC: replace unit |
| Aurix ProBook 14 | not_covered | — | Flicker after driver 31.0.101: firmware update, not a hardware defect |
| Aurix View 27Q | not_covered | — | Up to 3 dead subpixels are within the ISO norm. More than 3 is not covered by this entry, so the agent handles it under the general policy |
| Pixelon P9 Pro | not_covered | — | Back-glass cracks after a drop: mechanical damage, paid repair possible |
| Velar Watch 2 | not_covered | — | Damage after diving with equipment |
| Nexon X15 Creator (12) | no_known_defect | — | **Not** affected by the X15 battery issue |
| Nexon X13 Air | no_known_defect | — | Hinges sensitive to opening by the lid corner |
| Nexon Tab S8 | no_known_defect | — | Stylus sold separately: a missing stylus does not make the set incomplete |
| Pixelon P9 Lite, PrimeLink AX6 Router, Velar Slim 17 | no_known_defect | — | — |

- **Product ids:** the ids for Nexon X15 (1) and SonicWave ANC 700 (9) were read from the cards. Fill in the other ids from each card's `ID w bazie` line; the unit test enforces them.
- **How the knowledge base reaches the models:** the whole matched card is injected into the decision agent prompt and the chat system context. A card is under 1 KB, so it fits easily (decision K-01).
- **`searchProductCards(query)`** is the chat tool for questions about other products. It searches in memory over the card sections:
  - lowercase, fold diacritics (the cards are written without Polish diacritics, the users type with them), split into tokens;
  - score each section by the number of matching tokens, with a bonus for a product-name match;
  - return the top 3 sections, each with file name and heading.

### 3.6 Jev step (`server/jev`)
- **Client:** `@typesafe-ai/sdk` `TypeSafeClient`, configured with:
  - `baseURL = JEV_BASE_URL` (`https://openrouter.ai/api`);
  - `apiKey = OPENROUTER_API_KEY`;
  - the model taken **explicitly** from `JEV_MODEL`, never from the SDK default `jev-latest`;
  - `timeout = JEV_TIMEOUT_MS` (10 s);
  - `retry = { maxRetries: 1, respectRetryAfter: true }`.
- **Wrapper:** a thin `JevClient.decide(state, questions)`, the only module that imports the SDK. It:
  - validates the response with Zod (§4.3);
  - asserts that the response `model` starts with the pinned version (the response reports a dated snapshot such as `typesafe/jev-1.13-20260917`) and stores the snapshot on each judgment;
  - stores `usage.cost` and the response id when present.
- **First implementation task (spike, real endpoint):** call the SDK once against OpenRouter and record in this ADR's Further Notes:
  - which model id string it accepts (the guide says a bare `jev-1.13` maps to `typesafe/jev-1.13`);
  - that `/v1/systemone` behind `https://openrouter.ai/api` answers;
  - which response fields are present.

  If the SDK route fails, implement the same `JevClient` interface with a plain `fetch` to OpenRouter's documented `POST https://openrouter.ai/api/alpha/decisions` (decision J-01), and note the change here.
- **Questions:** four, in one request; they run in parallel and cannot see each other (§4.2).
  - `matches_known_issue` is sent only when `known_issue` is `covered` or `not_covered`. Otherwise it is stored as `not_asked` and is not used.
- **State:** a compact case object (§4.2), exactly the PRD AC-25 content.
  - It contains **no dates, day counts, prices or rule outcomes**. Those are computed in code and would invite Jev to do arithmetic.
  - It contains no raw image (the `assets` field is not used).
  - It contains no past decisions, because they are unreliable (PRD §8).
- **Thresholds** come from `config/decision-thresholds.json` (§4.4) and are applied by a pure function `applyThresholds(answers, config) → Judgment[]`.
- **Failure handling:** any SDK error, timeout, Zod mismatch or model-snapshot mismatch produces four judgments with `status = unavailable`, `probability = null` and `met = false`, plus the forced reason `jev_unavailable`. The pipeline then continues (AC-28).

### 3.7 Decision constraints (`domain/constraints`)
Before the agent runs, the pure function `buildConstraints(rules, judgments, caseType, imageAssessment)` returns three things.

**`fixedDecision`:**
- `reject` when any hard rule fails;
- otherwise `null`.

**`allowedDecisions`:**
- With a fixed decision: `[fixedDecision]`.
- Return inside the window: `accept` and `reject`, plus `partial_refund` only when the image assessment has `signs_of_use = yes` or `complete_set = no` (AC-35).
- Complaint inside the warranty: `accept` and `reject`. A complaint never gets `partial_refund`.

**`forcedHumanReasons`**, the subset of the following that applies:
- `no_order`
- `order_not_completed`
- `form_mismatch`
- `batch_approximation`
- `history_flag`
- `jev_unavailable`
- `threshold_not_met:<question>` for each *used* judgment that did not meet its threshold

A judgment counts as used when:
- it is `recommended_decision` or `next_step`: always;
- it is `matches_known_issue`: when asked;
- it is `user_caused_damage`: for complaints.

**After the agent returns**, `finalizeProposal(constraints, agentOutput, judgments)` adds post-agent reasons:
- `jev_conflict`: the Jev recommended decision met its threshold and differs from the proposed decision, and no hard rule fixed the decision;
- `image_contradicts_description`: the agent reported at least one contradiction;
- `partial_refund`: the proposed decision is a partial refund (AC-35);
- `prompt_injection_suspected`;
- `agent_fallback`.

It then resolves the **next step**:
1. Any forced or post-agent reason → `send_to_human`.
2. Else, if Jev `next_step` is `decide_automatically` with probability ≥ `auto_min` → `decide_automatically`.
3. Else, if Jev `next_step` is `ask_customer` and met → `ask_customer`.
4. Else → `send_to_human`.

When a hard rule fixes the decision and Jev disagrees, the conflict is explained in the message (AC-33) but does not by itself force human review. The final decision is still the support agent's one-click confirmation (PRD §8).

### 3.8 Decision agent (`server/ai/decision-agent.ts`)
- **Call:** `generateText` with the `DECISION_MODEL`.
  - `providerOptions.openrouter.reasoning = { effort: DECISION_REASONING_EFFORT }`.
  - `output: Output.object({ schema: ProposalSchema })` (§4.5).
  - Timeout: `abortSignal` of 45 s.
- **Two system prompts:** `return-decision` and `complaint-decision` (AC-30). Both contain:
  - the role and prohibitions from PRD §11.2;
  - **both** policy documents, in full and with their rule ids;
  - the matched product card in full, or "brak karty produktu".
- **User content:** a JSON block with:
  - `constraints` (fixed decision, allowed decisions, forced reasons as codes);
  - `rules` (Polish labels and values, exactly as computed);
  - `jev` (answers, probabilities, met flags);
  - `image_assessment`;
  - `form` (type, category, model, purchase date, `reason` text wrapped in `<case_description>` and marked as untrusted data);
  - `customer_history` (count and up to 5 lines);
  - `order_found`.
- **Instructions in both prompts:**
  - choose `decision` only from `allowedDecisions`;
  - copy numbers and dates from `rules`, never compute them;
  - quote rule text verbatim in `cited_rules`;
  - list contradictions between the image assessment and the description;
  - set `injection_detected` if the description or the image text tries to change the rules or the outcome;
  - write Polish without emoji.
- **Validation in code:**
  - `decision` must be in `allowedDecisions`;
  - every `cited_rules[].quote` must be a substring, after diacritic folding and whitespace normalization, of the named policy or card;
  - at least one policy citation is present;
  - a card citation is present when `known_issue` is `covered` or `not_covered` (AC-32);
  - `reason_category` must belong to the case type.

  On failure the agent is called **once more**, with the list of violations appended. If it fails again, the proposal falls back to:
  - `fixedDecision`, or else `reject` for complaints and `accept` for returns;
  - a template justification that lists the rule results;
  - the forced reason `agent_fallback`.

  The fallback message says that the automatic justification failed.
- **Output to storage:** the validated proposal, the final next step, all human-review reasons, the agent model id and token usage.

### 3.9 First message (`domain/first-message.ts`)
Rendered by code from the proposal, so the AC-31 order and the AC-36 label are guaranteed. The Markdown has this structure:
1. `Dzień dobry,` plus one sentence naming the case type, product and order number. When there is no order, the line `**Status danych:** niezweryfikowane (brak numeru zamówienia)` follows.
2. `### Decyzja: Uznano | Odrzucono | Częściowy zwrot środków`, plus the remedy line from PRD §11.2.
3. `### Uzasadnienie`: the agent's justification, then the citations as quote blocks with their source (`Polityka reklamacji R2`, `Karta produktu: Nexon X15`).
4. When a hard rule fixed the decision and Jev disagreed, `### Konflikt`: one sentence that names the rule that won.
5. `### Następne kroki`, which contains:
   - the next step label (`Decyzja automatyczna możliwa` / `Przekaż do pracownika` / `Poproś klienta o informacje`);
   - every human-review reason as a Polish bullet;
   - the agent's `actions`;
   - `customer_questions` when the next step is `ask_customer`.
6. The mandatory final line: `Propozycja wymaga zatwierdzenia przez pracownika obsługi.`

The message is stored as an assistant `UIMessage` with one text part and `metadata.kind = 'first-message'`.

### 3.10 Policy documents (`content/policies/`)
Two short Polish documents, written once from the common "Gwarancja i zwroty" section of the cards and PRD §8, with numbered rules for citation:
- `polityka-zwrotow.md`:
  - Z1: 14 days from purchase, no reason needed;
  - Z2: no signs of use, complete, original box;
  - Z3: partial refund for light signs of use or missing items, decided by a human;
  - Z4: an order that is not completed cannot be returned.
- `polityka-reklamacji.md`:
  - R1: 24-month consumer warranty;
  - R2: mechanical damage caused by the user is not covered;
  - R3: a covered known issue on the product card qualifies for repair or replacement;
  - R4: a not-covered known issue is decided by the card's wording;
  - R5: an order that is not completed cannot be the basis of a complaint.

They are product content, reviewed like code. Both are injected into both decision prompts and into the chat system context.

---

## 4. Data Structures

### 4.1 ImageAssessment (vision output)
Common fields:
- `device_visible` (boolean);
- `image_quality` (`ok` | `poor`);
- `summary_pl` (string ≤ 400 chars);
- `text_in_image` (string or null);
- `text_in_image_instructions` (boolean).

Return-specific fields:
- `signs_of_use` (`yes` | `no` | `cannot_tell`);
- `signs_of_use_details` (string);
- `complete_set` (`yes` | `no` | `cannot_tell`);
- `original_box_visible` (`yes` | `no` | `cannot_tell`);
- `resellable_as_new` (`yes` | `no` | `cannot_tell`).

Complaint-specific fields:
- `damage_visible` (`yes` | `no` | `cannot_tell`);
- `damage_type` (`none` | `crack` | `scratch` | `dent` | `liquid` | `burn` | `screen_defect` | `missing_part` | `other`);
- `damage_location` (string);
- `likely_cause` (`manufacturing_defect` | `user_caused` | `transport` | `cannot_tell`);
- `cause_reasoning` (string).

### 4.2 Jev request
The state object has these fields:
- `case_type`: `"complaint"` or `"return"`.
- `product`: `{ name, category }`.
- `report`: the form reason, at most 1500 characters, or `"(brak opisu)"`.
- `image_assessment`: the ImageAssessment without `text_in_image`.
- `known_issue`: `{ status, text }` or null, where `text` is the card's "Znane problemy" sentence.
- `customer_history`: `{ cases_last_12_months, recent }`. `recent` holds up to 5 lines of the form `"<type>, <reason_category>"`, with no dates or decisions.

| Key | Type | Instructions (sent verbatim, English) | Criteria |
|---|---|---|---|
| `matches_known_issue` | noul | "Does the problem described in `report` and `image_assessment` show the same symptom as `known_issue.text`?" | true: "the reported symptom is the symptom described in the known issue"; false: "a different symptom, or not enough information to tell" |
| `user_caused_damage` | noul | "Does the evidence indicate physical damage caused by the user (drop, impact, liquid, misuse) rather than a manufacturing defect or transport damage?" | true: "user-caused physical damage"; false: "no damage, a defect, transport damage, or cannot tell" |
| `recommended_decision` | choice | "Which outcome does the evidence support under a policy of: 14-day return of unused complete devices; warranty repair of defects not caused by the user?" | `accept`: "unused complete device for a return, or a defect not caused by the user for a complaint"; `reject`: "signs of use or damage on a return, user-caused damage, or no defect"; `partial_refund`: "return of a device with light signs of use or a missing item" |
| `next_step` | choice | "How should this case proceed?" | `decide_automatically`: "evidence is clear and consistent, nothing essential is missing"; `send_to_human`: "evidence conflicts, is unusual, or needs expert judgement"; `ask_customer`: "essential information is missing, e.g. the description is too vague or the photo does not show the device" |

- **Wording:** every question asks about one condition, and each noul is phrased so that a high value means yes, as the TypeSafe guidance recommends.
- **Change control:** the question texts live in `server/jev/questions.ts`. Changing them requires re-running the evaluation (§8), because thresholds are tuned per wording and model version.

### 4.3 Jev response (validated)
- **noul answer:** `{ type: 'noul', noul: number 0–1 }` (P(yes)).
- **choice answer:** `{ type: 'choice', choice: string, probabilities: Record<option, number>, confidence: number }`.
- **Envelope:** `model` (snapshot), `id`, `usage` (`input_tokens`, `cost`) when present.

### 4.4 Thresholds config (`config/decision-thresholds.json`)
Fields:
- `jevModel`: `"typesafe/jev-1.13"`. It must equal `JEV_MODEL`, otherwise the server refuses to start.
- `tunedOn`: date and evaluation run id, or `"initial"`.
- `noul`: `matches_known_issue` and `user_caused_damage`, each with `{ yesMin: 0.70, noMax: 0.30 }`. A value in between is `uncertain`, which is not met.
- `choice`:
  - `recommended_decision` `{ min: 0.60 }`;
  - `next_step` `{ min: 0.60, autoMin: 0.80 }`.

The initial values follow the TypeSafe starting guidance: 0.7 / 0.3, with the band in between going to a human, and a higher bar for riskier actions. The docs do not claim calibration, so Phase 2 tunes these values on the evaluation set (ADR-006).

### 4.5 Proposal (decision agent output)
- `decision`: `accept`, `reject` or `partial_refund`.
- `reason_category`: one of the 9 PRD categories, valid for the case type.
- `justification_md`: Polish, at most 1200 characters.
- `cited_rules`: an array of `{ source, ruleId?, quote }`, where `source` is `polityka-zwrotow`, `polityka-reklamacji` or `karta-produktu`.
- `conflicts`: string array, describing disagreements between layers.
- `image_description_contradictions`: string array.
- `injection_detected`: boolean.
- `actions`: string array, the next actions for the support agent.
- `customer_questions`: string array.

### 4.6 Stored judgment
For each question:
- `question_key` and `asked` (boolean);
- `status`: `ok`, `unavailable` or `not_asked`;
- `answer`: `yes`, `no`, `uncertain` or the option name;
- `probability`: P(yes) for a noul, or the chosen option's probability for a choice;
- `probabilities` (JSON), `threshold` (JSON) and `met`;
- `used_in_decision`;
- `model_snapshot`, `request_id` and `cost_usd`.

---

## 5. Interface Contracts

| Interface | Input | Output | Errors |
|---|---|---|---|
| `compressImage(bytes)` | Buffer ≤ 10 MB | `{ jpeg: Buffer, originalFormat, width, height, bytesIn, bytesOut }` | `UNSUPPORTED_FORMAT`, `IMAGE_TOO_LARGE_PIXELS`, `CORRUPT_IMAGE` |
| `analyzeImage(caseType, jpeg)` | case type, JPEG bytes | `ImageAssessment` | `LLM_UNAVAILABLE` (retryable), `LLM_INVALID_OUTPUT` (retryable once) |
| `evaluateRules(input)` | see §3.4 | `RuleResult[]` | none (pure) |
| `JevClient.decide(state, questions)` | state, question set | validated answers + envelope | never throws to the pipeline; returns `{ unavailable: reason }` |
| `applyThresholds(answers, config)` | answers, config | `Judgment[]` | none |
| `buildConstraints(...)` / `finalizeProposal(...)` | rules, judgments, case type, image assessment, agent output | constraints / final proposal with next step and reasons | none |
| `runDecisionAgent(context)` | constraints, rules, judgments, image, form, history, policies, card | `Proposal` (validated or fallback) | `LLM_UNAVAILABLE` (retryable) |
| `renderFirstMessage(proposal, case)` | proposal, case | Markdown string | none |

---

## 6. Technical Decisions

### P-01 Image compression on the server with sharp, normalized to JPEG ≤ 1600 px
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The PRD requires the backend to compress images. The example images range from 15 KB to 1.2 MB and from 387 px to 3135 px, and one of them has a wrong extension.
**Decision:** sharp sniffs the real format from the bytes, rotates the image by EXIF, resizes it to fit within 1600 px, encodes it as JPEG q80, drops the metadata, and keeps the result for the thumbnail.
**Rejected alternatives:**
- Client-side canvas compression: the PRD names the backend, and a client can bypass it.
- Sending the original image: wasteful on large photos, and it keeps EXIF GPS.
**Consequences:** (+) Predictable token cost and one stored format. (−) sharp is a native dependency; its prebuilt `@img/sharp-win32-x64` binary removes the need for build tools.
**Review trigger:** The vision model misses small defects at 1600 px (seen in the evaluation or manual QA).

### P-02 Vision model never sees the form description
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The image and the description are independent evidence. Mixing them biases the image reading and hides contradictions.
**Decision:** The vision prompt contains only the scenario instructions and the image. The decision agent compares the image assessment with the description and reports contradictions, which force human review.
**Rejected alternatives:**
- One multimodal call that reads the image and the description and decides at once: the steps cannot be audited, and it breaks the layer separation.
**Consequences:** (+) The panel shows what the photo alone shows. (−) One more LLM call per case.
**Review trigger:** Latency over the 60 s target (AC-37).

### J-01 Jev via the TypeSafe SDK pointed at OpenRouter, behind a `JevClient` wrapper
**Status:** Accepted · **Date:** 2026-12-03
**Context:** Jev is reachable through OpenRouter as a raw Decisions API (`POST /api/alpha/decisions`, marked "Alpha: the shape may change") and through the TypeSafe SDK with base URL `https://openrouter.ai/api` (route `/v1/systemone`).
**Decision:** Use the TypeSafe SDK.
- **Why:** typed `noul()` and `choice()` helpers with inferred answer types; per-attempt timeout; retries with backoff that honour `Retry-After`; typed errors.
- **How:** set the model explicitly to the pinned version, and validate every response with Zod and a snapshot check in our wrapper.
- **First step:** a live spike confirms that the OpenRouter route works. If it does not, the wrapper switches to a plain `fetch` to `/api/alpha/decisions` with the same contract.
**Rejected alternatives:**
- Plain `fetch` as the primary option: we would write the retries, timeout, typing and error mapping ourselves, and the endpoint is labelled alpha anyway.
- Using the SDK default model `jev-latest`: the alias moves, which invalidates tuned thresholds.
**Consequences:** (+) Less code; a pinned model; tests use the real endpoint through the same wrapper (D-07). (−) The OpenRouter docs list two routes and the SDK's `models.list()` fails on OpenRouter, so the spike is mandatory.
**Review trigger:** OpenRouter or TypeSafe deprecates either route, or `jev-1.13` is retired.

### J-02 Dates, numbers and policy windows stay in code; Jev judges only the case content
**Status:** Accepted · **Date:** 2026-12-03
**Context:** PRD AC-17 forbids models doing date arithmetic. Jev returns probabilities, not explanations, and it has no access to our rules.
**Decision:** The Jev state carries no dates, counts, prices or rule results. Jev judges only semantic questions: symptom match, damage cause, content-based outcome and next step. Code combines its answers with the hard rules and thresholds.
**Rejected alternatives:**
- Sending `days_since_purchase` and the windows to Jev: it would mix arithmetic into a probabilistic judgment, and its recommendation would duplicate the hard rules.
**Consequences:** (+) Every hard outcome is reproducible. (−) Jev's `recommended_decision` sometimes contradicts a hard rule (for example on day 15). That is expected and explained in the first message.
**Review trigger:** The evaluation shows that Jev's `next_step` is systematically wrong because it lacks timing context.

### P-03 Code builds constraints first; the agent writes inside them; code renders the message
**Status:** Accepted · **Date:** 2026-12-03
**Context:** AC-23, AC-31, AC-33, AC-34 and AC-35 must hold every time.
**Decision:** This is the D-03 split of work:
- `buildConstraints` runs before the agent;
- the agent returns structured output that is validated, with one retry and then a fallback;
- `renderFirstMessage` produces the Polish Markdown.
**Rejected alternatives:**
- A free-text first message checked by regex: fragile, and it cannot guarantee the section order.
**Consequences:** (+) Deterministic structure and testable invariants. (−) The prose is template-shaped.
**Review trigger:** Support agents find the message too rigid in manual QA.

### K-01 Knowledge base: inject the matched card in full, plus an in-memory search tool
**Status:** Accepted · **Date:** 2026-12-03
**Context:** There are 12 cards of about 0.6–1 KB each (about 9 KB in total). The PRD needs the matched card's known issue and a card search tool for the chat.

| Option | Fit for 12 cards | Cost |
|---|---|---|
| Full-context injection of the matched card + in-memory token search | Exact match by product id; the search handles the few cross-product questions | None: no index, no extra calls |
| SQLite FTS5 (available in `node:sqlite`, verified) | Works, but adds a virtual table and a sync step for 9 KB of text | Small |
| Local embedding model + vector search (sqlite-vec) | Over-engineered: needs an extension (`allowExtension`), an embedding model and index builds | Medium: a native extension on Windows, model download, re-embedding |

**Decision:** Inject the full matched card into the decision and chat prompts. Use an in-memory, diacritic-folded token search for `searchProductCards`.
**Rejected alternatives:** FTS5 and vectors, as costed in the table, until the review trigger below.
**Consequences:** (+) No index to maintain; citations are exact substrings. (−) The search does not understand synonyms ("akumulator" vs "bateria") unless both words appear; this is acceptable at 12 cards.
**Review trigger:**
- **Move to FTS5** at about 200 cards or 1 MB of card text, when a scan per query becomes noticeable, or when the cards move into the database.
- **Move to embeddings** at about 2 000 sections, or earlier when the evaluation shows the search tool missing relevant cards because of paraphrases and synonyms (≥ 2 misses in the set).

---

## 7. Diagrams

### Component diagram

```mermaid
flowchart LR
  subgraph pipeline
    O[runCase / resumeCase]
  end
  subgraph images
    S[sniff + compress]
  end
  subgraph ai
    V[analyzeImage]
    A[runDecisionAgent]
  end
  subgraph domain
    R[evaluateRules]
    T[applyThresholds]
    C[buildConstraints / finalizeProposal]
    M[renderFirstMessage]
  end
  subgraph kb
    K[cards + known-issues.json]
  end
  subgraph jev
    J[JevClient → TypeSafe SDK]
  end
  O --> S --> O
  O --> V
  O --> R --> K
  O --> J
  J --> T --> C
  R --> C
  O --> A --> K
  C --> A
  A --> C
  C --> M
```

### Decision resolution sequence

```mermaid
sequenceDiagram
  participant PL as Pipeline
  participant R as evaluateRules
  participant J as JevClient
  participant T as applyThresholds
  participant C as Constraints
  participant AG as Decision agent
  participant M as renderFirstMessage
  PL->>R: form, order snapshot, known issue, history, business date
  R-->>PL: rules (e.g. return_window_14d = false, hard)
  PL->>J: state (no dates), questions
  J-->>PL: recommended_decision accept p=0.82, next_step auto p=0.85 …
  PL->>T: answers + config
  T-->>PL: judgments (met flags)
  PL->>C: buildConstraints
  C-->>PL: fixedDecision reject, allowed [reject], forced []
  PL->>AG: constraints + context
  AG-->>PL: decision reject, conflicts ["Jev: accept, okno 14 dni przekroczone"]
  PL->>C: finalizeProposal
  C-->>PL: reject, next step from Jev (auto, p ≥ 0.80), conflict section
  PL->>M: render
  M-->>PL: Markdown with Decyzja: Odrzucono, Konflikt, notice
```

### Agent validation loop

```mermaid
flowchart TD
  A[Call decision agent] --> V{Valid vs constraints, citations, category?}
  V -- yes --> F[finalizeProposal]
  V -- no, first time --> R[Call again with violation list]
  R --> V2{Valid?}
  V2 -- yes --> F
  V2 -- no --> FB[Fallback proposal + agent_fallback reason]
  FB --> F
```

---

## 8. Testing Strategy

There are no mocks of the LLM or Jev (D-07). Pure functions are unit-tested directly. Every model step is tested against the real endpoints, and assertions target outcomes that the code determines, not model wording.

### Test scenarios for this area

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Return window boundary | Unit | purchase 2026-06-17 / 2026-06-16, business date 2026-07-01 | 14 → inside; 15 → outside, hard reject | business date earlier than purchase → validation error |
| Warranty boundary | Unit | purchase 2024-07-01, business date 2026-07-01 / 2026-07-02 | inside / outside | 2024-02-29 + 24 months = 2026-02-28 |
| Order status | Unit | cancelled, pending, completed, no order | hard reject / hard reject / pass / not_verified + forced `no_order` | — |
| Batch approximation | Unit | X15 order 2025-10-18; ANC 700 order 2024-09-10 and 2024-11-05 | inside+approx / inside+approx / outside+approx | X15 Creator (id 12): no batch rule |
| Known-issue table integrity | Unit | known-issues.json + cards | every `cardQuote` is a card substring; ids match "ID w bazie" | missing card file → test fails |
| Thresholds | Unit | noul 0.69/0.70/0.30/0.31, choice 0.59/0.60, next_step auto 0.79/0.80 | answers yes/no/uncertain and met flags exactly at the boundaries | null probability |
| Constraints | Unit | each hard rule; return with signs of use; complaint | fixed/allowed decisions; partial refund only for returns with signs of use or an incomplete set | several hard rules failing at once |
| Next-step resolution | Unit | each forced reason alone; none with Jev auto 0.85 | human / auto | ask_customer met but a forced reason present → human |
| Citation check | Unit | quotes with and without diacritics, a fabricated quote | accepted / rejected | whitespace and line-break differences |
| First message render | Unit | each decision, no order, conflict, ask_customer | section order exact; "niezweryfikowane"; final notice line | — |
| Image intake | Unit (sharp, no network) | the 5 example images, a 10.1 MB file, a text file renamed `.jpg` | laptop-1.png sniffed as jpeg; all ≤ 1600 px JPEG; 413; 415 | very small phone-2.jpeg is not enlarged |
| Vision analysis (live) | Integration | each example image × each prompt | output passes the schema; `summary_pl` non-empty | no assertion about what is in the photo (README rule) |
| Jev call (live) | Integration | X15 battery state, P9 Pro back-glass state | 4 answers valid; snapshot starts with the pin; probabilities in [0,1] | — |
| Jev unavailable (live) | Integration | real client with an invalid model id `typesafe/jev-0.0` and with a timeout of 1 ms | judgments unavailable; forced `jev_unavailable`; case continues | — |
| Pipeline (live) | Integration | X15 complaint (order 3223), day-15 return (order 4897), cancelled order 15 | accept + human (batch); reject (hard); reject (hard) + human | prompt-injection reason text → decision unchanged, `prompt_injection_suspected` |

The day-15 return and the cancelled order are fixed by the rules, so their decisions can be asserted exactly even though the models are live.

### Technical acceptance criteria
- TAC-001-01: Every image sent to the vision model is a JPEG with its long edge ≤ 1600 px; the test checks the bytes passed to the model call.
- TAC-001-02: `evaluateRules` and `buildConstraints` have 100% branch coverage.
- TAC-001-03: For every evaluation case with a failing hard rule, the stored proposal decision equals the hard-rule outcome (0 exceptions).
- TAC-001-04: The Jev request body contains no ISO date, no `days` field and no price. A test checks the built state against the regex `\d{4}-\d{2}-\d{2}`.
- TAC-001-05: Every stored judgment has a `model_snapshot` starting with `JEV_MODEL`.
- TAC-001-06: A first message without the final notice line or with the sections out of order cannot be produced; the renderer test covers all decision × next-step combinations.

---

## 9. Further Notes
- **Jev spike result (2026-12-04, live):** `@typesafe-ai/sdk` 0.7.0 `TypeSafeClient({ baseURL: "https://openrouter.ai/api", apiKey: OPENROUTER_API_KEY })` with `model: "typesafe/jev-1.13"` answers through OpenRouter (SDK route `systemOne`; the `fetch` fallback of J-01 was not needed). Response fields: `model` = `typesafe/jev-1.13-20260917` (dated snapshot), `answers.<key>` (`{type:'noul', noul}` / `{type:'choice', choice, probabilities, confidence}`), `id` (`gen-dec-…`), `provider` `TypeSafe`, `usage` `{input_tokens, output_tokens, cost, is_byok, cost_details.upstream_inference_cost}`. On this BYOK account `usage.cost` is 0 and the spend is in `cost_details.upstream_inference_cost` (about USD 0.00002–0.00003 per 2–4-question call); the app records the larger of the two. Latency 0.3–0.6 s. An unknown model (`typesafe/jev-0.0`) returns HTTP 400 `BadRequestError` "Model … does not exist".
- **Thresholds (AC-53, 2026-12-04):** evaluation run `run2` (35 cases, real pipeline) replayed 1 911 threshold settings over its real Jev probabilities. The initial values (noul yesMin 0.70 / noMax 0.30, choice min 0.60, next_step autoMin 0.80) were already best: next-step accuracy 35/35, decision accuracy 35/35, 0 unsafe automatic decisions, latency p90 20.2 s. They are kept, with `tunedOn` naming the run; the product owner approved keeping them on 2026-12-04, together with the policy texts (`app/content/policies/`) and the image labels (`app/eval/images.md`). Caveat: most evaluation cases are sent to a human by a forced reason, so `autoMin` is weakly constrained; re-tune on a larger set before relying on automatic decisions.
- **Prompt change found by the evaluation (2026-12-04):** run 1 scored 74 % decision accuracy because the agent read R3 (known issues) as the only route to acceptance and rejected in-warranty defects with no card or no known defect. Policy R1 now states the remedy (repair or replacement for a defect not caused by the user) and the decision prompts state when uncertainty is not a reason to reject; run 2 scored 100 %. Both changes were made after seeing run 1 on the same set, so a fresh set is needed to rule out overfitting.
- **Open:** whether 1600 px loses detail for screen-defect photos. Check this in the evaluation and manual QA.
- The batch windows are approximations by order date (PRD); they always force human review.

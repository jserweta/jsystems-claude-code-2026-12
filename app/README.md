# Hardware Service Decision Copilot (PoC)

Support agents enter a complaint or return with one photo; the app proposes a decision from three layers — deterministic rules on real order data, typed judgments from the Jev decision model and a reasoning LLM agent — and continues the case in a streamed Polish chat. Specification: [`../docs/PRD.md`](../docs/PRD.md) and [`../docs/ADR/`](../docs/ADR/).

## Run it (PowerShell, Node 24)

```powershell
npm install
npm run db:seed
npm run dev
```

Configuration comes from the process environment or `app/.env.local` (see `.env.example`): `OPENROUTER_API_KEY`, `LLM_MODEL`, `JEV_MODEL` are required. Open http://localhost:3000.

## Test it

```powershell
npm test
```

One command, always against the real OpenRouter models and Jev (no mocks, ADR-000 D-07). It costs a few cents per run and prints the cost.

Agent and contributor rules: [`AGENTS.md`](AGENTS.md).

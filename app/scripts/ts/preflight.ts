import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { generateText } from "ai";
import { costOfSteps, createModels } from "@/server/ai/models";
import { loadEnvironment, parseConfig, resolveModelIds } from "@/server/config";
import { compressImage } from "@/server/images/compress";
import { createJevClient } from "@/server/jev/client";
import { questionsToAsk } from "@/server/jev/questions";
import { buildJevState } from "@/server/jev/state";

const appRoot = process.cwd();
const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? process.argv[outArg + 1] : undefined;
const ledger = process.env.COST_LEDGER;

interface Call {
  kind: string;
  model: string;
  ok: boolean;
  latencyMs: number;
  costUsd: number;
  detail?: string;
}

async function main() {
  const config = parseConfig(loadEnvironment(appRoot));
  const ids = resolveModelIds(config);
  const models = createModels(config);
  const calls: Call[] = [];
  const record = (c: Call) => {
    calls.push(c);
    console.log(`${c.ok ? "OK  " : "FAIL"} ${c.kind.padEnd(7)} ${c.model}  ${c.latencyMs} ms  $${c.costUsd.toFixed(6)}${c.detail ? `  ${c.detail}` : ""}`);
    if (ledger && c.costUsd > 0) appendFileSync(ledger, `${JSON.stringify({ stage: "preflight", ...c })}\n`);
  };

  // One text call per distinct model id.
  for (const model of [...new Set(Object.values(ids))]) {
    const t0 = Date.now();
    try {
      const m = createModels(config, { chat: model }).chat;
      const r = await generateText({
        model: m,
        prompt: "Odpowiedz jednym słowem: OK",
        abortSignal: AbortSignal.timeout(30_000),
        maxOutputTokens: 200,
      });
      record({ kind: "text", model, ok: r.text.trim().length > 0, latencyMs: Date.now() - t0, costUsd: costOfSteps(r.steps) });
    } catch (e) {
      record({ kind: "text", model, ok: false, latencyMs: Date.now() - t0, costUsd: 0, detail: String(e).slice(0, 200) });
    }
  }

  // Vision model accepts an image (phone-2.jpeg, compressed like the app does).
  {
    const t0 = Date.now();
    try {
      const img = await compressImage(readFileSync(path.resolve(appRoot, "..", "assets", "example-images", "phone-2.jpeg")));
      const r = await generateText({
        model: models.vision,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Czy na zdjęciu jest urządzenie elektroniczne? Odpowiedz: tak lub nie." },
              { type: "file", mediaType: "image/jpeg", data: img.jpeg },
            ],
          },
        ],
        abortSignal: AbortSignal.timeout(30_000),
        maxOutputTokens: 200,
      });
      record({ kind: "vision", model: ids.vision, ok: r.text.trim().length > 0, latencyMs: Date.now() - t0, costUsd: costOfSteps(r.steps) });
    } catch (e) {
      record({ kind: "vision", model: ids.vision, ok: false, latencyMs: Date.now() - t0, costUsd: 0, detail: String(e).slice(0, 200) });
    }
  }

  // One Jev call; the snapshot must start with the pinned version.
  let jevSnapshot: string | null = null;
  {
    const jev = createJevClient(config);
    const state = buildJevState({
      caseType: "return",
      productName: "Nexon X15",
      category: "laptop",
      reason: "Klient zmienił zdanie, laptop nieużywany, w oryginalnym opakowaniu.",
      imageAssessment: null,
      knownIssue: null,
      casesLast12Months: 0,
      recentHistory: [],
    });
    const r = await jev.decide(state, questionsToAsk(null));
    if (r.ok) {
      jevSnapshot = r.envelope.model;
      record({
        kind: "jev",
        model: config.JEV_MODEL,
        ok: r.envelope.model.startsWith(config.JEV_MODEL),
        latencyMs: r.envelope.latencyMs,
        costUsd: r.envelope.costUsd ?? 0,
        detail: `snapshot ${r.envelope.model}`,
      });
    } else {
      record({ kind: "jev", model: config.JEV_MODEL, ok: false, latencyMs: 0, costUsd: 0, detail: r.unavailable });
    }
  }

  const report = { models: ids, jevModel: config.JEV_MODEL, jevSnapshot, calls };
  if (out) writeFileSync(out, JSON.stringify(report, null, 2));
  if (calls.some((c) => !c.ok)) {
    console.error("Preflight failed: at least one live call failed.");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

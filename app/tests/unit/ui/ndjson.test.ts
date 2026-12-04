import { describe, expect, it } from "vitest";
import { readNdjson } from "@/lib/ndjson";

function streamOf(chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(typeof c === "string" ? enc.encode(c) : c);
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const events: unknown[] = [];
  await readNdjson(stream, (e) => events.push(e));
  return events;
}

describe("readNdjson", () => {
  it("parses one event per line", async () => {
    const events = await collect(streamOf(['{"type":"a"}\n{"type":"b","n":1}\n']));
    expect(events).toEqual([{ type: "a" }, { type: "b", n: 1 }]);
  });

  it("handles lines split across chunks", async () => {
    const events = await collect(streamOf(['{"type":"a","te', 'xt":"x"}\n{"ty', 'pe":"b"}\n']));
    expect(events).toEqual([{ type: "a", text: "x" }, { type: "b" }]);
  });

  it("handles a multi-byte character split across chunks", async () => {
    const bytes = new TextEncoder().encode('{"m":"zażółć"}\n');
    const cut = bytes.indexOf(0xc5) + 1; // split inside a 2-byte sequence
    const events = await collect(streamOf([bytes.slice(0, cut), bytes.slice(cut)]));
    expect(events).toEqual([{ m: "zażółć" }]);
  });

  it("emits a final line without trailing newline", async () => {
    const events = await collect(streamOf(['{"type":"a"}\n{"type":"done"}']));
    expect(events).toEqual([{ type: "a" }, { type: "done" }]);
  });

  it("skips blank lines and CRLF endings", async () => {
    const events = await collect(streamOf(['\n{"type":"a"}\r\n\r\n{"type":"b"}\n']));
    expect(events).toEqual([{ type: "a" }, { type: "b" }]);
  });

  it("rejects on malformed JSON", async () => {
    await expect(collect(streamOf(["{oops}\n"]))).rejects.toThrow();
  });
});

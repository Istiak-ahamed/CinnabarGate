import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";
import { RequestLogger } from "../src/server/logger.js";

const event = (data: object) => `data: ${JSON.stringify(data)}\n\n`;
const openai = [event({ choices: [{ delta: { content: "pong" } }] }), event({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 4 } }), "data: [DONE]\n\n"];
const anthropic = [
  event({ type: "message_start", message: { usage: { input_tokens: 10, cache_read_input_tokens: 500, output_tokens: 1 } } }),
  event({ type: "content_block_delta", delta: { type: "text_delta", text: 'the word "usage" in a reply' } }),
  event({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 42 } }),
];

function setup(parts: string[], options: { failAtEnd?: boolean; neverEnd?: boolean } = {}) {
  const keyManager = new KeyManager({ masterKey: "test" });
  for (const providerId of ["groq", "anthropic"]) {
    keyManager.addProviderKey({ providerId, label: "main", apiKey: "sk-test-1234567890", enabled: true, weight: 1, priority: 1 });
  }
  const logger = new RequestLogger(":memory:");
  const upstreamCanceled = vi.fn();
  const body = () => {
    // 5-byte pieces, so every line and number is cut somewhere.
    const bytes = new TextEncoder().encode(parts.join(""));
    let at = 0;
    return new ReadableStream<Uint8Array>({
      async pull(c) {
        if (at < bytes.length) return c.enqueue(bytes.slice(at, (at += 5)));
        if (options.failAtEnd) return c.error(new Error("connection lost"));
        if (options.neverEnd) return new Promise(() => {});
        c.close();
      },
      cancel: upstreamCanceled,
    });
  };
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => new Response(body(), { headers: { "content-type": "text/event-stream" } }));
  const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", keyManager, logger, fetchImpl });
  const post = (path: string, model: string) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: true, max_tokens: 50, messages: [{ role: "user", content: "hi" }] }),
    });
  return { logger, post, upstreamCanceled };
}

describe("token log for streams", () => {
  it.each([
    ["OpenAI", "/v1/chat/completions", "groq/llama", openai, 12, 4],
    ["Anthropic", "/v1/messages", "anthropic/claude-test", anthropic, 510, 42],
  ])("counts %s usage and returns the stream unchanged", async (_name, path, model, parts, inputTokens, outputTokens) => {
    const t = setup(parts);
    const res = await t.post(path, model);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("x-cinnabar-model")).toBe(model.split("/")[1]);
    expect(t.logger.list()).toHaveLength(0);
    expect(await res.text()).toBe(parts.join(""));
    expect(t.logger.list()).toHaveLength(1);
    expect(t.logger.list()[0]).toMatchObject({ model: model.split("/")[1], inputTokens, outputTokens, canceled: false, statusCode: 200 });
  });

  it("logs 0 tokens, not a guess, when the provider reports no usage", async () => {
    const t = setup([openai[0], openai[2]]);
    await (await t.post("/v1/chat/completions", "groq/llama")).text();
    expect(t.logger.list()[0]).toMatchObject({ inputTokens: 0, outputTokens: 0 });
  });

  it("logs a canceled stream once and stops the upstream", async () => {
    const t = setup(openai, { neverEnd: true });
    const reader = (await t.post("/v1/chat/completions", "groq/llama")).body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(t.upstreamCanceled).toHaveBeenCalledTimes(1);
    expect(t.logger.list()).toHaveLength(1);
    expect(t.logger.list({ filter: "canceled" })).toHaveLength(1);
  });

  it("logs the error when a stream breaks", async () => {
    const t = setup(openai, { failAtEnd: true });
    await expect((await t.post("/v1/chat/completions", "groq/llama")).text()).rejects.toThrow();
    expect(t.logger.list()[0]).toMatchObject({ errorMessage: "connection lost", inputTokens: 12 });
  });
});

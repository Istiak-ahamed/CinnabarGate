import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";
import { RequestLogger } from "../src/server/logger.js";

const chatReply = {
  id: "chatcmpl_1",
  choices: [{ message: { role: "assistant", content: "pong" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
};

function setup(reply: unknown, init: ResponseInit = { status: 200 }) {
  const keyManager = new KeyManager({ masterKey: "test" });
  for (const providerId of ["openai", "groq", "anthropic"]) {
    keyManager.addProviderKey({ providerId, label: "main", apiKey: "sk-test-1234567890", enabled: true, weight: 1, priority: 1 });
  }
  const logger = new RequestLogger(":memory:");
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(typeof reply === "string" ? reply : JSON.stringify(reply), {
        headers: { "content-type": typeof reply === "string" ? "text/event-stream" : "application/json" },
        ...init,
      }),
  );
  const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", keyManager, logger, fetchImpl });
  const post = (path: string, body: unknown) =>
    app.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { logger, post };
}

const messages = [{ role: "user", content: "ping" }];

describe("/v1/* request log", () => {
  it.each([
    ["/v1/chat/completions", { model: "groq/llama-3.3-70b-versatile", messages }],
    ["/v1/responses", { model: "groq/llama-3.3-70b-versatile", input: "ping" }],
    ["/v1/messages", { model: "groq/llama-3.3-70b-versatile", messages }],
  ])("records the real model and token usage for %s", async (path, body) => {
    const { logger, post } = setup(chatReply);
    expect((await post(path, body)).status).toBe(200);
    expect(logger.list()[0]).toMatchObject({
      providerId: "groq",
      model: "llama-3.3-70b-versatile",
      inputTokens: 120,
      outputTokens: 30,
    });
    const metrics = logger.getMetrics();
    expect(metrics.totalInputTokens).toBe(120);
    expect(metrics.totalOutputTokens).toBe(30);
    expect(metrics.estSavingsUsd).toBeGreaterThan(0);
  });

  it("records embeddings usage, which has no completion tokens", async () => {
    const { logger, post } = setup({ object: "list", data: [], usage: { prompt_tokens: 8, total_tokens: 8 } });
    await post("/v1/embeddings", { model: "openai/text-embedding-3-small", input: "hello" });
    expect(logger.list()[0]).toMatchObject({ model: "text-embedding-3-small", inputTokens: 8, outputTokens: 0 });
  });

  it("counts cached prompt tokens from a native Anthropic response and returns the body unchanged", async () => {
    const reply = {
      id: "msg_1",
      type: "message",
      content: [{ type: "text", text: "pong" }],
      usage: { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 3000, output_tokens: 5 },
    };
    const { logger, post } = setup(reply);
    const res = await post("/v1/messages", { model: "anthropic/claude-test", messages, max_tokens: 10 });
    expect(await res.json()).toEqual(reply);
    expect(logger.list()[0]).toMatchObject({ providerId: "anthropic", model: "claude-test", inputTokens: 3210, outputTokens: 5 });
  });

  it("does not count cached tokens twice when prompt_tokens already includes them", async () => {
    const { logger, post } = setup({ ...chatReply, usage: { prompt_tokens: 100, completion_tokens: 5, cache_read_input_tokens: 80 } });
    await post("/v1/chat/completions", { model: "groq/llama-3.3-70b-versatile", messages });
    expect(logger.list()[0].inputTokens).toBe(100);
  });

  it("does not report spend on a paid provider as savings", async () => {
    const { logger, post } = setup({ ...chatReply, usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 } });
    await post("/v1/chat/completions", { model: "openai/gpt-4o-mini", messages });
    const metrics = logger.getMetrics();
    expect(metrics.totalInputTokens).toBe(1_000_000);
    expect(metrics.estSavingsUsd).toBe(0);
  });

  it("names the model on upstream errors", async () => {
    const { logger, post } = setup({ error: { message: "slow down" } }, { status: 429 });
    await post("/v1/chat/completions", { model: "groq/llama-3.3-70b-versatile", messages });
    expect(logger.list()[0]).toMatchObject({ statusCode: 429, model: "llama-3.3-70b-versatile", inputTokens: 0, outputTokens: 0 });
  });

  it("passes streams through untouched and logs the model", async () => {
    const sse = 'data: {"choices":[{"delta":{"content":"pong"}}]}\n\ndata: [DONE]\n\n';
    const { logger, post } = setup(sse);
    const res = await post("/v1/chat/completions", { model: "groq/llama-3.3-70b-versatile", messages, stream: true });
    expect(await res.text()).toBe(sse);
    expect(logger.list()[0]).toMatchObject({ model: "llama-3.3-70b-versatile", inputTokens: 0, outputTokens: 0 });
  });

  it("still serves a model name that is not valid in an HTTP header", async () => {
    const { logger, post } = setup(chatReply);
    const res = await post("/v1/chat/completions", { model: "groq/模型\n1", messages });
    expect(res.status).toBe(200);
    expect(logger.list()[0].model).toBe("???1");
  });
});

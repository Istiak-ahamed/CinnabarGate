import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import type { CreateClientKeyInput } from "../src/core/keys.js";
import { createApp } from "../src/server/app.js";
import { RequestRateLimiter } from "../src/server/clientKeys.js";
import { KeyManager } from "../src/server/keyManager.js";

function setup(limits: Partial<CreateClientKeyInput> = {}) {
  const km = new KeyManager({ masterKey: "test" });
  for (const providerId of ["groq", "openrouter", "tavily", "exa-search"]) {
    km.addProviderKey({ providerId, label: "main", apiKey: `${providerId}-secret-key`, enabled: true, weight: 1, priority: 1 });
  }
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({ choices: [{ message: { content: "pong" }, finish_reason: "stop" }] }),
  );
  const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", keyManager: km, fetchImpl });
  const { key, token } = km.createClientKey({ name: "Agent A", ...limits });
  const call = (path: string, body?: object, headers: Record<string, string> = { Authorization: `Bearer ${token}` }) =>
    app.request(path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...headers },
      body: body && JSON.stringify(body),
    });
  const chat = (model: string, headers?: Record<string, string>) => call("/v1/chat/completions", { model, messages: [{ role: "user", content: "hi" }] }, headers);
  return { app, km, key, token, call, chat, fetchImpl };
}

describe("virtual key limits", () => {
  it("does not restrict a key without limits, or a request without a virtual key", async () => {
    const t = setup();
    expect((await t.chat("groq/llama")).status).toBe(200);
    const limited = setup({ allowedProviders: ["groq"] });
    expect((await limited.chat("openrouter/x", {})).status).toBe(200);
  });

  it("enforces allowedProviders on every model route", async () => {
    const t = setup({ allowedProviders: ["groq"] });
    const messages = [{ role: "user", content: "hi" }];
    for (const [path, body] of [
      ["/v1/chat/completions", { messages }],
      ["/v1/responses", { input: "hi" }],
      ["/v1/embeddings", { input: "hi" }],
      ["/v1/messages", { messages, max_tokens: 5 }],
    ] as const) {
      expect((await t.call(path, { ...body, model: "groq/llama" })).status, path).toBe(200);
      expect((await t.call(path, { ...body, model: "openrouter/llama" })).status, path).toBe(403);
    }
    expect(t.fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("drops disallowed steps from a routing chain", async () => {
    const t = setup({ allowedProviders: ["openrouter"] });
    expect((await t.chat("auto:coding")).headers.get("x-cinnabar-provider")).toBe("openrouter");
    const none = setup({ allowedProviders: ["anthropic"] });
    expect((await none.chat("auto:coding")).status).toBe(403);
  });

  it.each([
    [["llama"], "groq/llama", 200],
    [["groq/llama"], "groq/llama", 200],
    [["groq/llama"], "openrouter/llama", 403],
    [["groq/llama"], "groq/other", 403],
    [["auto:coding"], "auto:coding", 200],
    [["auto:coding"], "groq/llama", 403],
  ])("with allowedModels %j, %s gets %i", async (allowedModels, model, status) => {
    expect((await setup({ allowedModels }).chat(model)).status).toBe(status);
  });

  it("lists only what the key may use", async () => {
    const t = setup({ allowedProviders: ["groq"], allowedModels: ["auto:coding", "llama-3.3-70b-versatile"] });
    const { data } = (await (await t.call("/v1/models")).json()) as { data: Array<{ id: string }> };
    expect(data.map((m) => m.id).sort()).toEqual(["auto:coding", "groq/llama-3.3-70b-versatile"]);
  });

  it("enforces rpmLimit per key with Retry-After, and does not count model listing", async () => {
    const t = setup({ rpmLimit: 2 });
    for (let i = 0; i < 5; i += 1) expect((await t.call("/v1/models")).status).toBe(200);
    expect((await t.chat("groq/llama")).status).toBe(200);
    expect((await t.chat("groq/llama")).status).toBe(200);
    const blocked = await t.chat("groq/llama");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    const other = t.km.createClientKey({ name: "Agent B", rpmLimit: 2 });
    expect((await t.chat("groq/llama", { "x-api-key": other.token })).status).toBe(200);
  });

  it("frees the limit as requests leave the one-minute window", () => {
    let now = 0;
    const limiter = new RequestRateLimiter(() => now);
    expect(limiter.take("k", 2)).toBe(0);
    now = 30_000;
    expect(limiter.take("k", 2)).toBe(0);
    expect(limiter.take("k", 2)).toBe(30);
    now = 60_000;
    expect(limiter.take("k", 2)).toBe(0);
    expect(limiter.take("k", 2)).toBe(30);
  });

  it("checks the virtual key on web search", async () => {
    const t = setup({ allowedProviders: ["exa-search"] });
    expect((await t.call("/v1/search", { query: "x" })).headers.get("x-cinnabar-provider")).toBe("exa-search");
    expect((await t.call("/v1/search", { query: "x", provider: "tavily" })).status).toBe(401);
    expect((await setup({ allowedProviders: ["groq"] }).call("/v1/search", { query: "x" })).status).toBe(403);
    t.km.revokeClientKey(t.key.id);
    expect((await t.call("/v1/search", { query: "x" })).status).toBe(401);
  });
});

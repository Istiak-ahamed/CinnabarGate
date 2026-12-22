import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { parseModelTarget } from "../src/core/protocol.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";
import { ProviderRegistry } from "../src/server/providers.js";

describe("protocol parsing", () => {
  it("parses provider, model, and slug modifier", () => {
    expect(parseModelTarget("groq/llama-3.3-70b:free")).toEqual({
      providerId: "groq",
      model: "llama-3.3-70b",
      modifier: "free",
    });
    expect(parseModelTarget("cinnabar/auto")).toEqual({
      providerId: "cinnabar",
      model: "auto",
      modifier: null,
    });
    expect(parseModelTarget("gpt-4o-mini")).toEqual({
      providerId: null,
      model: "gpt-4o-mini",
      modifier: null,
    });
  });
});

describe("/v1 proxy routes", () => {
  it("lists models via GET /v1/models", async () => {
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });
    const res = await app.request("/v1/models");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { object: string; data: Array<{ id: string }> };
    expect(body.object).toBe("list");
    expect(body.data.some((m) => m.id === "cinnabar/auto")).toBe(true);
  });

  it("rejects revoked cg- virtual keys", async () => {
    const km = new KeyManager({ masterKey: "test" });
    const { key, token } = km.createClientKey({ name: "RevokedClient" });
    km.revokeClientKey(key.id);

    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", keyManager: km });
    const res = await app.request("/v1/models", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(401);
  });

  it("returns 401 when key-required provider has no configured key", async () => {
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });
    const res = await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai/gpt-4o-mini",
        messages: [{ role: "user", content: "hi" }],
      }),
    });
    expect(res.status).toBe(401);
  });

  it("forwards /v1/chat/completions, /v1/responses, /v1/embeddings, and /v1/messages", async () => {
    const km = new KeyManager({ masterKey: "test" });
    km.addProviderKey({
      providerId: "openai",
      label: "main",
      apiKey: "sk-test-1234567890",
      enabled: true,
      weight: 1,
      priority: 1,
    });

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith("/embeddings")) {
        return new Response(JSON.stringify({ object: "list", data: [{ embedding: [0.1, 0.2] }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          id: "chatcmpl_1",
          choices: [{ message: { role: "assistant", content: "pong" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const app = createApp(loadConfig({}), {
      webDistDir: "/nonexistent-dist-web",
      registry: new ProviderRegistry(),
      keyManager: km,
      fetchImpl: mockFetch,
    });

    const chatRes = await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "openai/gpt-4o-mini", messages: [{ role: "user", content: "ping" }] }),
    });
    expect(chatRes.status).toBe(200);
    expect(chatRes.headers.get("x-cinnabar-provider")).toBe("openai");

    const respRes = await app.request("/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "openai/gpt-4o-mini", input: "ping" }),
    });
    expect(respRes.status).toBe(200);
    const respJson = (await respRes.json()) as { object: string; output_text: string };
    expect(respJson.object).toBe("response");
    expect(respJson.output_text).toBe("pong");

    const embRes = await app.request("/v1/embeddings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "openai/text-embedding-3-small", input: "hello" }),
    });
    expect(embRes.status).toBe(200);

    const anthRes = await app.request("/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai/gpt-4o-mini",
        max_tokens: 64,
        messages: [{ role: "user", content: "ping" }],
      }),
    });
    expect(anthRes.status).toBe(200);
    const anthJson = (await anthRes.json()) as { type: string; content: Array<{ text: string }> };
    expect(anthJson.type).toBe("message");
    expect(anthJson.content[0].text).toBe("pong");
  });
});

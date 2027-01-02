import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";

const okReply = () =>
  Response.json({
    id: "chatcmpl_1",
    choices: [{ message: { role: "assistant", content: "pong" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 4, completion_tokens: 2 },
  });

function hangingFetch(signal?: AbortSignal | null): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    const abort = () => reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
  });
}

async function setup(
  fetchImpl: typeof fetch,
  env: NodeJS.ProcessEnv = { UPSTREAM_TIMEOUT_MS: "50" },
) {
  const keyManager = new KeyManager({ masterKey: "test" });
  keyManager.addProviderKey({
    providerId: "groq",
    label: "g1",
    apiKey: "gsk_test_111111",
    enabled: true,
    weight: 1,
    priority: 1,
  });
  keyManager.addProviderKey({
    providerId: "openrouter",
    label: "o1",
    apiKey: "sk-or-test-222222",
    enabled: true,
    weight: 1,
    priority: 1,
  });
  const app = createApp(loadConfig(env), {
    webDistDir: "/nonexistent-dist-web",
    keyManager,
    fetchImpl,
  });
  await app.request("/api/routing", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      strategy: "manual",
      fallbackChain: [
        { providerId: "groq", model: "llama-3.3-70b-versatile", enabled: true },
        { providerId: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free", enabled: true },
      ],
    }),
  });
  return app;
}

describe("upstream request timeout (#27)", () => {
  it("parses UPSTREAM_TIMEOUT_MS and validates bounds", () => {
    expect(loadConfig({}).upstreamTimeoutMs).toBe(30_000);
    expect(loadConfig({ UPSTREAM_TIMEOUT_MS: "1500" }).upstreamTimeoutMs).toBe(1500);
    expect(loadConfig({ UPSTREAM_TIMEOUT_MS: "0" }).upstreamTimeoutMs).toBe(0);
    expect(() => loadConfig({ UPSTREAM_TIMEOUT_MS: "-1" })).toThrow();
  });

  it("fails over to the next provider when the primary hangs past timeout", async () => {
    const hosts: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const host = new URL(String(input)).host;
      hosts.push(host);
      if (host === "api.groq.com") return hangingFetch(init?.signal);
      return Promise.resolve(okReply());
    });
    const app = await setup(fetchImpl, { UPSTREAM_TIMEOUT_MS: "40" });

    const res = await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "cinnabar/auto", messages: [{ role: "user", content: "hi" }] }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("x-cinnabar-provider")).toBe("openrouter");
    expect(res.headers.get("x-cinnabar-attempts")).toBe("2");
    expect(hosts).toEqual(["api.groq.com", "openrouter.ai"]);

    // Primary failure must be recorded on the circuit breaker.
    const circuits = (await (await app.request("/api/resilience")).json()) as {
      circuits: Array<{ id: string; failureCount: number; lastError?: string }>;
    };
    const groq = circuits.circuits.find((c) => c.id === "groq");
    expect(groq?.failureCount).toBe(1);
    expect(groq?.lastError).toContain("timed out");
  });

  it("returns 504 upstream_timeout when every candidate hangs", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_input, init) => hangingFetch(init?.signal));
    const app = await setup(fetchImpl, { UPSTREAM_TIMEOUT_MS: "35" });

    const res = await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "cinnabar/auto", messages: [{ role: "user", content: "hi" }] }),
    });

    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({ error: { type: "upstream_timeout" } });
  });

  it("does not abort an active stream once response headers have arrived", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      const stream = new ReadableStream({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"hel"}}]}\n\n'));
          await new Promise((r) => setTimeout(r, 90));
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });
    const app = await setup(fetchImpl, { UPSTREAM_TIMEOUT_MS: "40" });

    const res = await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "groq/llama-3.3-70b-versatile", messages: [{ role: "user", content: "hi" }], stream: true }),
    });

    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("hel");
    expect(body).toContain("lo");
    expect(body).toContain("[DONE]");
  });

  it("stops on client disconnect without failing over or penalizing the provider", async () => {
    const controller = new AbortController();
    let calls = 0;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation((_input, init) => {
      calls += 1;
      setTimeout(() => controller.abort(new DOMException("Client left", "AbortError")), 15);
      return hangingFetch(init?.signal);
    });
    const app = await setup(fetchImpl, { UPSTREAM_TIMEOUT_MS: "500" });

    await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "cinnabar/auto", messages: [{ role: "user", content: "hi" }] }),
      signal: controller.signal,
    });

    expect(calls).toBe(1);
    const circuits = (await (await app.request("/api/resilience")).json()) as {
      circuits: Array<{ id: string }>;
    };
    expect(circuits.circuits.find((c) => c.id === "groq")).toBeUndefined();
  });

  it("respects routing moreOptions.timeoutSeconds=0 to disable timeout", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 70));
      return okReply();
    });
    const app = await setup(fetchImpl, { UPSTREAM_TIMEOUT_MS: "30" });
    await app.request("/api/routing", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moreOptions: { timeoutSeconds: 0 } }),
    });

    const res = await app.request("/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "groq/llama-3.3-70b-versatile", messages: [{ role: "user", content: "hi" }] }),
    });

    expect(res.status).toBe(200);
  });
});

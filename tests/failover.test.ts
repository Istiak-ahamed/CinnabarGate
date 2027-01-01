import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import type { RoutingConfig } from "../src/core/routing.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";
import { RequestLogger } from "../src/server/logger.js";
import { CircuitBreaker, executeWithFailover, LiveScorer } from "../src/server/resilience.js";

type Call = { host: string; key: string; model: string };
type Reply = (call: Call, signal?: AbortSignal | null) => Response | Promise<Response>;

const HOSTS: Record<string, string> = { groq: "api.groq.com", openrouter: "openrouter.ai", anthropic: "api.anthropic.com" };
const messages = [{ role: "user", content: "ping" }];

const ok = (content = "pong") =>
  Response.json({
    id: "chatcmpl_1",
    choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 3, completion_tokens: 1 },
  });
const fail = (status: number, headers: Record<string, string> = {}) =>
  Response.json({ error: { message: `upstream ${status}` } }, { status, headers });

async function setup(
  keys: Array<{ providerId: string; apiKey: string; priority?: number; weight?: number }>,
  reply: Reply,
  routing: Partial<RoutingConfig> = {},
) {
  const keyManager = new KeyManager({ masterKey: "test" });
  for (const k of keys) {
    keyManager.addProviderKey({ label: k.apiKey, enabled: true, weight: 1, priority: 1, ...k });
  }
  const calls: Call[] = [];
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    const headers = init?.headers as Record<string, string>;
    const call = {
      host: new URL(String(url)).host,
      key: headers["x-api-key"] ?? headers.Authorization?.replace("Bearer ", "") ?? "",
      model: (JSON.parse(String(init?.body)) as { model: string }).model,
    };
    calls.push(call);
    return reply(call, init?.signal);
  });
  const logger = new RequestLogger(":memory:");
  const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", keyManager, fetchImpl, logger });
  const json = (path: string, method: string, body: unknown, signal?: AbortSignal) =>
    app.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  expect((await json("/api/routing", "PUT", { strategy: "manual", ...routing })).status).toBe(200);
  const chat = (model: string, extra: object = {}, signal?: AbortSignal) =>
    json("/v1/chat/completions", "POST", { model, messages, ...extra }, signal);
  const circuit = async (id: string) => {
    const body = (await (await app.request("/api/resilience")).json()) as { circuits: Array<{ id: string; state: string; cooldownUntil: number }> };
    return body.circuits.find((c) => c.id === id);
  };
  return { app, json, chat, calls, circuit, logger };
}

const groqTwoKeys = [
  { providerId: "groq", apiKey: "gsk_first_key" },
  { providerId: "groq", apiKey: "gsk_second_key" },
];
const chain = [
  { providerId: "groq", model: "llama-a", enabled: true },
  { providerId: "openrouter", model: "llama-b", enabled: true },
];
const bothProviders = [
  { providerId: "groq", apiKey: "gsk_key" },
  { providerId: "openrouter", apiKey: "sk-or-key" },
];

describe("multi-key rotation", () => {
  it("shares traffic between keys of equal priority, in proportion to weight", async () => {
    const t = await setup(
      [{ ...groqTwoKeys[0], weight: 3 }, groqTwoKeys[1]],
      () => ok(),
    );
    for (let i = 0; i < 8; i += 1) await t.chat("groq/llama-a");
    expect(t.calls.filter((c) => c.key === "gsk_first_key")).toHaveLength(6);
    expect(t.calls.filter((c) => c.key === "gsk_second_key")).toHaveLength(2);
  });

  it.each([429, 402, 401])("skips a key that gets %i, succeeds on the second and rests the first", async (status) => {
    const t = await setup(groqTwoKeys, (c) => (c.key === "gsk_first_key" ? fail(status) : ok()));
    const res = await t.chat("groq/llama-a");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-cinnabar-attempts")).toBe("2");
    expect(t.logger.list({ limit: 1 })[0]).toMatchObject({ providerId: "groq", attempts: 2, statusCode: 200 });

    await t.chat("groq/llama-a");
    await t.chat("groq/llama-a");
    expect(t.calls.map((c) => c.key)).toEqual(["gsk_first_key", "gsk_second_key", "gsk_second_key", "gsk_second_key"]);
  });

  it("uses a lower-priority key only when the preferred one is cooling down", async () => {
    let limited = false;
    const t = await setup(
      [{ ...groqTwoKeys[0], priority: 1 }, { ...groqTwoKeys[1], priority: 2 }],
      (c) => (limited && c.key === "gsk_first_key" ? fail(429) : ok()),
    );
    await t.chat("groq/llama-a");
    await t.chat("groq/llama-a");
    limited = true;
    await t.chat("groq/llama-a");
    expect(t.calls.map((c) => c.key)).toEqual(["gsk_first_key", "gsk_first_key", "gsk_first_key", "gsk_second_key"]);
  });

  it("does not burn other keys on an error that is not about the key", async () => {
    for (const status of [400, 503]) {
      const t = await setup(groqTwoKeys, () => fail(status));
      expect((await t.chat("groq/llama-a")).status).toBe(status);
      expect(t.calls).toHaveLength(1);
    }
  });

  it("returns the upstream's own answer when every key is limited, and keeps trying later", async () => {
    let limited = true;
    const t = await setup(groqTwoKeys, () => (limited ? fail(429, { "retry-after": "60" }) : ok()));
    expect((await t.chat("groq/llama-a")).status).toBe(429);
    expect(t.calls).toHaveLength(2);
    limited = false;
    expect((await t.chat("groq/llama-a")).status).toBe(200);
  });
});

describe("provider failover", () => {
  it.each([503, 500, 429])("moves to the next provider on %i with accurate headers and log", async (status) => {
    const t = await setup(bothProviders, (c) => (c.host === HOSTS.groq ? fail(status) : ok()), { fallbackChain: chain });
    const res = await t.chat("cinnabar/auto");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-cinnabar-provider")).toBe("openrouter");
    expect(res.headers.get("x-cinnabar-model")).toBe("llama-b");
    expect(t.calls.map((c) => c.model)).toEqual(["llama-a", "llama-b"]);
    expect(t.logger.list({ limit: 1 })[0]).toMatchObject({ providerId: "openrouter", model: "llama-b", attempts: 2 });
  });

  it("moves on after a network error", async () => {
    const t = await setup(
      bothProviders,
      (c) => {
        if (c.host === HOSTS.groq) throw new TypeError("fetch failed");
        return ok();
      },
      { fallbackChain: chain },
    );
    expect((await t.chat("cinnabar/auto")).headers.get("x-cinnabar-provider")).toBe("openrouter");
  });

  it("names the provider that actually answered when all of them fail", async () => {
    const t = await setup(
      bothProviders,
      (c) => {
        if (c.host === HOSTS.groq) return fail(503);
        throw new TypeError("fetch failed");
      },
      { fallbackChain: chain },
    );
    const res = await t.chat("cinnabar/auto");
    expect(res.status).toBe(503);
    expect(res.headers.get("x-cinnabar-provider")).toBe("groq");
  });

  it("never moves an explicit provider/model request to another provider", async () => {
    const t = await setup(bothProviders, () => fail(503), { fallbackChain: chain });
    expect((await t.chat("groq/llama-a")).status).toBe(503);
    expect(t.calls.map((c) => c.host)).toEqual([HOSTS.groq]);
  });

  it("opens the circuit after repeated failures and then skips that provider", async () => {
    const t = await setup(bothProviders, (c) => (c.host === HOSTS.groq ? fail(500) : ok()), { fallbackChain: chain });
    for (let i = 0; i < 3; i += 1) await t.chat("cinnabar/auto");
    expect((await t.circuit("groq"))?.state).toBe("open");
    t.calls.length = 0;
    await t.chat("cinnabar/auto");
    expect(t.calls.map((c) => c.host)).toEqual([HOSTS.openrouter]);
  });

  it("honors Retry-After, within the configured maximum cooldown", async () => {
    for (const [retryAfter, maxCooldownSeconds, expected] of [["120", 3600, 120], ["120", 10, 10]] as const) {
      const t = await setup(
        bothProviders,
        (c) => (c.host === HOSTS.groq ? fail(503, { "retry-after": retryAfter }) : ok()),
        { fallbackChain: chain, moreOptions: { maxCooldownSeconds } as RoutingConfig["moreOptions"] },
      );
      const before = Date.now();
      await t.chat("cinnabar/auto");
      const open = await t.circuit("groq");
      expect(open?.state).toBe("open");
      expect(Math.round((open!.cooldownUntil - before) / 1000)).toBe(expected);
    }
  });

  it("feeds real traffic into the strategies", async () => {
    const t = await setup(bothProviders, (c) => (c.host === HOSTS.groq ? fail(500) : ok()), { fallbackChain: chain, strategy: "most_reliable" });
    await t.chat("cinnabar/auto");
    t.calls.length = 0;
    await t.chat("cinnabar/auto");
    expect(t.calls.map((c) => c.host)).toEqual([HOSTS.openrouter]);
  });

  it("does not hold a bad client request against the provider", async () => {
    const t = await setup(bothProviders, () => fail(400), { fallbackChain: chain });
    expect((await t.chat("cinnabar/auto")).status).toBe(400);
    expect(t.calls).toHaveLength(1);
    const { scores } = (await (await t.app.request("/api/resilience")).json()) as { scores: unknown[] };
    expect(scores).toHaveLength(0);
  });
});

describe("routing chains", () => {
  const namedChains = { work: chain };

  it.each([
    ["/v1/chat/completions", { messages }],
    ["/v1/responses", { input: "ping" }],
    ["/v1/messages", { messages, max_tokens: 10 }],
  ])("runs auto:<chain> with failover through %s", async (path, body) => {
    const t = await setup(bothProviders, (c) => (c.host === HOSTS.groq ? fail(503) : ok()), { namedChains });
    const res = await t.json(path, "POST", { model: "auto:work", ...body });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-cinnabar-provider")).toBe("openrouter");
    expect(JSON.stringify(await res.json())).toContain("pong");
  });

  it("mixes native and translated providers in a /v1/messages chain", async () => {
    const t = await setup(
      [{ providerId: "anthropic", apiKey: "sk-ant-key" }, bothProviders[0]],
      (c) => (c.host === HOSTS.anthropic ? fail(529) : ok()),
      { namedChains: { work: [{ providerId: "anthropic", model: "claude-test", enabled: true }, chain[0]] } },
    );
    const res = await t.json("/v1/messages", "POST", { model: "auto:work", messages, max_tokens: 10 });
    expect(await res.json()).toMatchObject({ type: "message", content: [{ text: "pong" }] });
    expect(t.calls.map((c) => c.model)).toEqual(["claude-test", "llama-a"]);
  });

  it("skips steps that have no key", async () => {
    const t = await setup([bothProviders[1]], () => ok(), { namedChains });
    expect((await t.chat("auto:work")).headers.get("x-cinnabar-provider")).toBe("openrouter");
    expect(t.calls).toHaveLength(1);
  });

  it("keeps cinnabar/auto-free off paid providers", async () => {
    const t = await setup([...bothProviders, { providerId: "openai", apiKey: "sk-openai" }], () => ok(), {
      fallbackChain: [{ providerId: "openai", model: "gpt-4o-mini", enabled: true }, chain[0]],
    });
    expect((await t.chat("cinnabar/auto-free")).headers.get("x-cinnabar-provider")).toBe("groq");
  });

  it("explains an unknown chain and a chain with nothing usable", async () => {
    const t = await setup([], () => ok(), { namedChains });
    for (const name of ["auto:nope", "auto:constructor"]) expect((await t.chat(name)).status).toBe(404);
    expect((await t.chat("auto:work")).status).toBe(503);
    expect(t.calls).toHaveLength(0);
  });

  it("keeps saved chains when only the strategy is updated", async () => {
    const t = await setup(bothProviders, () => ok(), { namedChains, fallbackChain: chain });
    const res = await t.json("/api/routing", "PUT", { strategy: "fastest" });
    expect(await res.json()).toMatchObject({ strategy: "fastest", namedChains, fallbackChain: chain });
  });

  it("lists chains in /v1/models", async () => {
    const t = await setup([], () => ok(), { namedChains });
    const { data } = (await (await t.app.request("/v1/models")).json()) as { data: Array<{ id: string }> };
    expect(data.map((m) => m.id)).toContain("auto:work");
  });
});

describe("streaming and aborts", () => {
  it("fails over before the stream starts and then passes it through untouched", async () => {
    const sse = 'data: {"choices":[{"delta":{"content":"pong"}}]}\n\ndata: [DONE]\n\n';
    const t = await setup(
      bothProviders,
      (c) => (c.host === HOSTS.groq ? fail(429) : new Response(sse, { headers: { "content-type": "text/event-stream" } })),
      { fallbackChain: chain },
    );
    const res = await t.chat("cinnabar/auto", { stream: true });
    expect(res.headers.get("x-cinnabar-provider")).toBe("openrouter");
    expect(await res.text()).toBe(sse);
  });

  it("does not switch upstreams once a stream has started", async () => {
    const broken = () =>
      new ReadableStream({
        start: (c) => c.enqueue(new TextEncoder().encode("data: partial\n\n")),
        pull: (c) => c.error(new Error("connection lost")),
      });
    const t = await setup(bothProviders, () => new Response(broken(), { headers: { "content-type": "text/event-stream" } }), { fallbackChain: chain });
    const res = await t.chat("cinnabar/auto", { stream: true });
    await expect(res.text()).rejects.toThrow();
    expect(t.calls).toHaveLength(1);
  });

  it("stops when the client disconnects, without blaming the provider", async () => {
    const controller = new AbortController();
    const t = await setup(
      bothProviders,
      (_c, signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason as Error));
          controller.abort();
        }),
      { fallbackChain: chain },
    );
    await t.chat("cinnabar/auto", {}, controller.signal);
    expect(t.calls).toHaveLength(1);
    expect(await t.circuit("groq")).toBeUndefined();
  });
});

describe("executeWithFailover", () => {
  it("tries the first candidate when every circuit is open", async () => {
    const breaker = new CircuitBreaker();
    breaker.recordFailure("a", { forceOpen: true });
    breaker.recordFailure("b", { forceOpen: true });
    const candidates = ["a", "b"].map((id) => ({ id, execute: async () => ok() }));
    expect(await executeWithFailover(candidates, breaker, new LiveScorer())).toMatchObject({ providerId: "a", attempts: 1 });
  });
});

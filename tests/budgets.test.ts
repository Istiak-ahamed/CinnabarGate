import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";

function setup(options?: {
  reply?: unknown;
  settingsDir?: string;
  onWebhook?: (url: string, body: unknown) => void;
}) {
  const keyManager = new KeyManager({ masterKey: "test" });
  keyManager.addProviderKey({
    providerId: "groq",
    label: "g1",
    apiKey: "gsk_test_123456",
    enabled: true,
    weight: 1,
    priority: 1,
  });

  const webhookCalls: Array<{ url: string; body: unknown }> = [];
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://hooks.example.test")) {
      const parsed = JSON.parse(String(init?.body ?? "{}"));
      webhookCalls.push({ url, body: parsed });
      options?.onWebhook?.(url, parsed);
      return new Response("ok", { status: 200 });
    }
    const reply = options?.reply ?? {
      id: "chatcmpl_1",
      choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 600, completion_tokens: 400 },
    };
    if (typeof reply === "string") {
      return new Response(reply, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    return Response.json(reply);
  });

  const app = createApp(loadConfig({}), {
    webDistDir: "/nonexistent-dist-web",
    keyManager,
    settingsDir: options?.settingsDir,
    fetchImpl,
  });

  const chat = (token?: string, stream = false) =>
    app.request("/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        model: "groq/llama-3.3-70b-versatile",
        messages: [{ role: "user", content: "ping" }],
        ...(stream ? { stream: true } : {}),
      }),
    });

  return { app, keyManager, webhookCalls, chat };
}

describe("token/cost budget caps and webhook alerts (#28)", () => {
  it("fires a threshold webhook once per period without spamming on subsequent calls", async () => {
    const { app, webhookCalls, chat } = setup();

    await app.request("/api/settings/alerts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enabled: true,
        type: "discord",
        url: "https://hooks.example.test/discord",
        onQuota90: true,
      }),
    });
    await app.request("/api/settings/budgets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enabled: true,
        dailyTokenLimit: 1100,
        alertThresholdPct: 90,
        hardStop: false,
      }),
    });

    // 1st call: 1000 tokens -> 91% (>= 90%), fires 90% alert once.
    expect((await chat()).status).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(webhookCalls).toHaveLength(1);
    expect((webhookCalls[0].body as { content: string }).content).toContain("91%");

    // 2nd call: 2000 tokens -> crosses 100%, fires 100% alert once.
    expect((await chat()).status).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(webhookCalls).toHaveLength(2);

    // 3rd call: still over 100% in same day -> NO additional alerts (no spam).
    expect((await chat()).status).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(webhookCalls).toHaveLength(2);
  });

  it("enforces global hardStop returning 429 budget_exceeded while keeping /v1/models open", async () => {
    const { app, chat } = setup();
    await app.request("/api/settings/budgets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enabled: true,
        dailyTokenLimit: 1000,
        hardStop: true,
      }),
    });

    expect((await chat()).status).toBe(200); // consumes 1000 tokens
    const blocked = await chat();
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ error: { type: "budget_exceeded" } });

    // Listing models must remain allowed.
    expect((await app.request("/v1/models")).status).toBe(200);
  });

  it("enforces per-key virtual key budgets independently of other keys", async () => {
    const { keyManager, chat } = setup();
    const limited = keyManager.createClientKey({ name: "Limited", dailyTokenLimit: 1000 });
    const other = keyManager.createClientKey({ name: "Unlimited" });

    expect((await chat(limited.token)).status).toBe(200);
    const blocked = await chat(limited.token);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ error: { type: "budget_exceeded" } });

    // Another key is unaffected.
    expect((await chat(other.token)).status).toBe(200);
  });

  it("tracks streaming token usage toward budgets", async () => {
    const sse =
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n' +
      'data: {"choices":[],"usage":{"prompt_tokens":700,"completion_tokens":400}}\n\n' +
      "data: [DONE]\n\n";
    const { app, chat } = setup({ reply: sse });
    await app.request("/api/settings/budgets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, dailyTokenLimit: 1000, hardStop: true }),
    });

    const first = await chat(undefined, true);
    expect(first.status).toBe(200);
    await first.text(); // consume stream so meterStream records usage

    const second = await chat(undefined, true);
    expect(second.status).toBe(429);
  });

  it("persists budget config across restarts in settings.json", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cg-budgets-"));
    try {
      const first = setup({ settingsDir: tmp });
      await first.app.request("/api/settings/budgets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          dailyUsdLimit: 2.5,
          monthlyUsdLimit: 50,
          hardStop: true,
        }),
      });

      const second = setup({ settingsDir: tmp });
      const res = await second.app.request("/api/settings/budgets");
      expect(await res.json()).toMatchObject({
        config: {
          enabled: true,
          dailyUsdLimit: 2.5,
          monthlyUsdLimit: 50,
          hardStop: true,
        },
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

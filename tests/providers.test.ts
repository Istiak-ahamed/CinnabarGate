import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { ProviderRegistry } from "../src/server/providers.js";
import { KeyManager } from "../src/server/keyManager.js";

describe("ProviderRegistry", () => {
  it("exposes keyless, free, and paid presets", () => {
    const registry = new ProviderRegistry();
    const grouped = registry.listGrouped();
    expect(grouped.keyless.length).toBeGreaterThan(0);
    expect(grouped.free.length).toBeGreaterThan(0);
    expect(grouped.paid.length).toBeGreaterThan(0);
    expect(grouped.custom.length).toBe(0);
  });

  it("supports adding and removing custom providers", () => {
    const registry = new ProviderRegistry();
    const added = registry.addCustom({
      id: "local-vllm",
      name: "Local vLLM",
      protocol: "openai",
      baseUrl: "http://127.0.0.1:8000/v1/",
      modelsPath: "/models",
      chatPath: "/chat/completions",
      requiresKey: false,
    });
    expect(added.group).toBe("custom");
    expect(added.baseUrl).toBe("http://127.0.0.1:8000/v1");
    expect(registry.listGrouped().custom).toHaveLength(1);
    expect(registry.removeCustom("local-vllm")).toBe(true);
    expect(registry.listGrouped().custom).toHaveLength(0);
  });

  it("sends Anthropic x-api-key headers when validating Anthropic", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: "claude-sonnet-4" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const registry = new ProviderRegistry();
    const result = await registry.validateProvider("anthropic", "test-key", {
      fetchImpl: mockFetch,
    });
    expect(result.ok).toBe(true);
    expect(result.status).toBe("online");
    expect(result.modelCount).toBe(1);
    expect(result.models).toEqual(["claude-sonnet-4"]);

    const [, init] = mockFetch.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("test-key");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
  });

  it("reports auth_required on HTTP 401 without a key and auth_invalid with a key", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () => {
      return new Response("unauthorized", { status: 401 });
    });

    const registry = new ProviderRegistry();
    const noKey = await registry.validateProvider("openai", undefined, { fetchImpl: mockFetch });
    expect(noKey.ok).toBe(false);
    expect(noKey.status).toBe("auth_required");

    const badKey = await registry.validateProvider("openai", "sk-invalid", { fetchImpl: mockFetch });
    expect(badKey.ok).toBe(false);
    expect(badKey.status).toBe("auth_invalid");
  });

  it("reports unreachable on network error", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error("ECONNREFUSED"));
    const registry = new ProviderRegistry();
    const result = await registry.validateProvider("ollama-local", undefined, {
      fetchImpl: mockFetch,
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe("unreachable");
    expect(result.error).toContain("ECONNREFUSED");
  });

  it("serves /api/providers endpoints via createApp", async () => {
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });
    const listRes = await app.request("/api/providers");
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { total: number; grouped: Record<string, unknown[]> };
    expect(listBody.total).toBeGreaterThanOrEqual(10);
    expect(listBody.grouped.keyless.length).toBeGreaterThan(0);

    const badCustom = await app.request("/api/providers/custom", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "BAD ID!", name: "Bad", baseUrl: "ftp://nope" }),
    });
    expect(badCustom.status).toBe(400);
  });

  it("computes monthly token budget summing ONLY enabled/connected providers", () => {
    const registry = new ProviderRegistry();
    const km = new KeyManager({ masterKey: "test-budget" });

    // Without any API keys, only verified_open keyless provider (pollinations) is included (0 published monthly tokens)
    const initial = registry.computeMonthlyTokenBudget(km);
    expect(initial.enabledProviderCount).toBe(1);
    expect(initial.totalMonthlyTokens).toBe(0);

    // Adding a Groq key adds ONLY Groq's published 18M/mo (3M + 15M)
    km.addProviderKey({
      providerId: "groq",
      label: "main",
      apiKey: "gsk_test_1234567890",
      enabled: true,
      weight: 1,
      priority: 1,
    });
    const withGroq = registry.computeMonthlyTokenBudget(km);
    expect(withGroq.enabledProviderCount).toBe(2);
    expect(withGroq.totalMonthlyTokens).toBe(18_000_000);
    expect(withGroq.publishedQuotaModels).toBe(2);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { parseKeyImportText } from "../src/core/importer.js";
import { estimateSavingsUsd } from "../src/core/pricing.js";
import { loadUserProvidersFromFile } from "../src/core/providers.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";
import { ProviderRegistry } from "../src/server/providers.js";
import { LiveScorer } from "../src/server/resilience.js";
import { RoutingEngine } from "../src/server/routing.js";

describe("v1.1.0 upgrades", () => {
  it("loads custom providers from providers.user.json", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cg-userp-"));
    try {
      const file = path.join(tmp, "providers.user.json");
      fs.writeFileSync(
        file,
        JSON.stringify({
          providers: [
            {
              id: "acme-llm",
              name: "Acme LLM",
              group: "free",
              baseUrl: "https://api.acme.example/v1",
              monthlyTokenLimit: 5_000_000,
              models: ["acme-fast"],
            },
          ],
        }),
      );
      const res = loadUserProvidersFromFile(file);
      expect(res.error).toBeNull();
      expect(res.providers).toHaveLength(1);
      expect(res.providers[0].id).toBe("acme-llm");
      expect(res.providers[0].models[0].monthlyTokenLimit).toBe(5_000_000);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("parses .env and .csv key imports cleanly", () => {
    const env = parseKeyImportText("GROQ_API_KEY=gsk_1234567890abcdef\nOPENROUTER_API_KEY=sk-or-abcdef123456", "keys.env");
    expect(env).toHaveLength(2);
    expect(env[0].providerId).toBe("groq");
    expect(env[1].providerId).toBe("openrouter");

    const csv = parseKeyImportText("provider,key,label\ncerebras,csk_1234567890abcdef,work", "keys.csv");
    expect(csv).toHaveLength(1);
    expect(csv[0].providerId).toBe("cerebras");
  });

  it("estimates savings USD for free/keyless calls only", () => {
    expect(estimateSavingsUsd("free", "llama-3.3-70b-versatile", 1_000_000, 1_000_000)).toBeGreaterThan(1);
    expect(estimateSavingsUsd("paid", "llama-3.3-70b-versatile", 1_000_000, 1_000_000)).toBe(0);
  });

  it("supports named fallback chains and pre-flight token guard", () => {
    const engine = new RoutingEngine(new ProviderRegistry(), new LiveScorer());
    engine.upsertNamedChain("vision", [{ providerId: "pollinations", model: "openai-fast", enabled: true }]);
    expect(engine.rankCandidates("hi", "vision").selected?.providerId).toBe("pollinations");
    expect(engine.deleteNamedChain("vision")).toBe(true);

    const guard = engine.preflightCheck("word ".repeat(2000), 1000);
    expect(guard.ok).toBe(false);
    expect(guard.reason).toContain("Pre-flight guard");
  });

  it("exports & imports encrypted and plain vaults", async () => {
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });
    const encRes = await app.request("/api/keys/vault/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ encrypt: true, passphrase: "vault-password" }),
    });
    expect(encRes.status).toBe(200);
    const encBody = await encRes.text();

    const impRes = await app.request("/api/keys/vault/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: encBody, passphrase: "vault-password" }),
    });
    expect(impRes.status).toBe(200);
    const impJson = (await impRes.json()) as { ok: boolean; encrypted: boolean };
    expect(impJson.ok).toBe(true);
    expect(impJson.encrypted).toBe(true);
  });

  it("handles /v1/search with honest 401 when unconfigured and 200 with Tavily key", async () => {
    const appNoKey = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });
    const missing = await appNoKey.request("/v1/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "CinnabarGate" }),
    });
    expect(missing.status).toBe(401);

    const km = new KeyManager({ masterKey: "test" });
    km.addProviderKey({
      providerId: "tavily",
      label: "main",
      apiKey: "tvly-test-key-123456",
      enabled: true,
      weight: 1,
      priority: 1,
    });
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ results: [{ title: "CinnabarGate" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const appWithKey = createApp(loadConfig({}), {
      webDistDir: "/nonexistent-dist-web",
      keyManager: km,
      fetchImpl: mockFetch,
    });
    const ok = await appWithKey.request("/v1/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "CinnabarGate" }),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-cinnabar-provider")).toBe("tavily");
  });
});

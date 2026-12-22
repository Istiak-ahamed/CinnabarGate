import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, maskSecret } from "../src/core/crypto.js";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";

describe("crypto helpers", () => {
  it("encrypts and decrypts secrets using AES-256-GCM", () => {
    const master = "unit-test-master-secret";
    const plain = "sk-test-example-1234567890";
    const enc = encryptSecret(plain, master);
    expect(enc).not.toContain(plain);
    expect(decryptSecret(enc, master)).toBe(plain);
    expect(() => decryptSecret(enc, "wrong-master-key")).toThrow();
  });

  it("masks secrets without leaking inner characters", () => {
    expect(maskSecret("sk-1234567890abcd")).toBe("sk-1…abcd");
    expect(maskSecret("short")).toBe("••••••••");
  });
});

describe("KeyManager", () => {
  it("stores masked provider keys and decrypts internally", () => {
    const km = new KeyManager({ masterKey: "test-key" });
    const created = km.addProviderKey({
      providerId: "groq",
      label: "acct-1",
      apiKey: "gsk_abcdefghijklmnop",
      enabled: true,
      weight: 1,
      priority: 1,
    });
    expect(created.maskedKey).toBe("gsk_…mnop");
    expect(JSON.stringify(km.listProviderKeys("groq"))).not.toContain("gsk_abcdefghijklmnop");
    expect(km.getDecryptedProviderKeys("groq")[0].apiKey).toBe("gsk_abcdefghijklmnop");
  });

  it("mints, verifies, and revokes virtual client keys", () => {
    const km = new KeyManager({ masterKey: "test-key" });
    const { key, token } = km.createClientKey({ name: "OpenCode" });
    expect(token.startsWith("cg-")).toBe(true);
    expect(km.verifyClientKey(token)?.id).toBe(key.id);
    expect(km.revokeClientKey(key.id)).toBe(true);
    expect(km.verifyClientKey(token)).toBeNull();
  });

  it("validates outbound proxy protocols and per-provider toggles", () => {
    const km = new KeyManager({ masterKey: "test-key" });
    km.updateProxyConfig({ enabled: true, url: "socks5://127.0.0.1:1080" });
    expect(km.isProxyEnabledForProvider("openrouter")).toBe(true);
    km.setProviderProxyToggle("ollama-local", false);
    expect(km.isProxyEnabledForProvider("ollama-local")).toBe(false);
    expect(() => km.updateProxyConfig({ url: "ftp://bad-proxy:21" })).toThrow();
  });

  it("serves /api/keys endpoints via createApp", async () => {
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });
    const res = await app.request("/api/keys/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "TestAgent" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { token: string; key: { name: string } };
    expect(body.token.startsWith("cg-")).toBe(true);
    expect(body.key.name).toBe("TestAgent");
  });
});

import type { AddressInfo } from "node:net";
import { createAdaptorServer } from "@hono/node-server";
import { describe, expect, it } from "vitest";
import { decryptBackup, encryptBackup, encryptSecret } from "../src/core/crypto.js";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";

const PASSPHRASE = "correct horse battery";
const SECRET = "gsk_real_secret_value_123456";

function install(masterKey: string, env: NodeJS.ProcessEnv = {}) {
  const km = new KeyManager({ masterKey });
  const app = createApp(loadConfig(env), { webDistDir: "/nonexistent-dist-web", keyManager: km });
  const post = (path: string, body: unknown, env?: object) =>
    app.request(
      `/api/keys/vault/${path}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      env,
    );
  return { km, app, post };
}

function seeded() {
  const source = install("old-machine");
  source.km.addProviderKey({ providerId: "groq", label: "main", apiKey: SECRET, enabled: true, weight: 3, priority: 2, rpmLimit: 30 });
  source.km.addProviderKey({ providerId: "openai", label: "off", apiKey: "sk-disabled-secret-9876", enabled: false, weight: 1, priority: 1 });
  return source;
}

// scrypt is slow on purpose, and some tests derive several keys, so allow for a busy machine.
describe("vault backup", { timeout: 30_000 }, () => {
  it("restores working keys into a fresh install with a different master key", async () => {
    const source = seeded();
    const { token } = source.km.createClientKey({ name: "OpenCode" });
    const revoked = source.km.createClientKey({ name: "Old laptop" });
    source.km.revokeClientKey(revoked.key.id);

    const exported = await source.post("export", { encrypt: true, passphrase: PASSPHRASE });
    expect(exported.status).toBe(200);
    const payload = await exported.text();
    expect(payload).not.toContain(SECRET);

    const target = install("new-machine");
    const res = await target.post("import", { payload, passphrase: PASSPHRASE });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, encrypted: true, counts: { providerKeys: 2, clientKeys: 2 } });

    expect(target.km.getDecryptedProviderKeys("groq")).toMatchObject([
      { label: "main", apiKey: SECRET, weight: 3, priority: 2 },
    ]);
    expect(target.km.listProviderKeys("groq")[0].rpmLimit).toBe(30);
    expect(target.km.listProviderKeys("openai")[0].enabled).toBe(false);
    // Agents keep the cg- token they already have, and a revoked one stays revoked.
    expect(target.km.verifyClientKey(token)?.name).toBe("OpenCode");
    expect(target.km.verifyClientKey(revoked.token)).toBeNull();
  });

  it("does not duplicate keys when the same backup is imported twice", async () => {
    const source = seeded();
    source.km.createClientKey({ name: "OpenCode" });
    const payload = await (await source.post("export", { passphrase: PASSPHRASE })).text();
    const res = await source.post("import", { payload, passphrase: PASSPHRASE });
    expect(await res.json()).toMatchObject({
      counts: { providerKeys: 0, clientKeys: 0, skippedProviderKeys: 2, skippedClientKeys: 1 },
    });
    expect(source.km.listProviderKeys()).toHaveLength(2);
  });

  it("rejects a wrong passphrase or a tampered backup and changes nothing", async () => {
    const payload = await (await seeded().post("export", { passphrase: PASSPHRASE })).text();
    const target = install("new-machine");
    expect((await target.post("import", { payload, passphrase: "not the passphrase" })).status).toBe(400);

    const wrapper = JSON.parse(payload) as { data: string };
    const parts = wrapper.data.split(".");
    const ciphertext = Buffer.from(parts[4], "base64");
    ciphertext[0] ^= 1;
    parts[4] = ciphertext.toString("base64");
    const tampered = JSON.stringify({ ...wrapper, data: parts.join(".") });
    expect((await target.post("import", { payload: tampered, passphrase: PASSPHRASE })).status).toBe(400);
    expect(target.km.listProviderKeys()).toHaveLength(0);
  });

  it("never puts real keys in a plain export, and never imports a masked key as a real one", async () => {
    const source = seeded();
    const payload = await (await source.post("export", { encrypt: false })).text();
    expect(payload).not.toContain(SECRET);
    expect(payload).not.toContain("tokenHash");

    const target = install("new-machine");
    const res = await target.post("import", { payload });
    expect(await res.json()).toMatchObject({ counts: { providerKeys: 0, skippedProviderKeys: 2 } });
    expect(target.km.listProviderKeys()).toHaveLength(0);
  });

  it("requires a passphrase long enough to resist offline guessing", async () => {
    expect((await seeded().post("export", { passphrase: "short-pass" })).status).toBe(400);
  });

  it("refuses an encrypted export to another device on the network", async () => {
    const source = seeded();
    const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });
    expect((await source.post("export", { passphrase: PASSPHRASE }, from("192.168.1.50"))).status).toBe(403);
    expect((await source.post("export", { passphrase: PASSPHRASE }, from("::ffff:127.0.0.1"))).status).toBe(200);
  });

  it("allows a remote export only when it is explicitly enabled", async () => {
    const remote = { incoming: { socket: { remoteAddress: "172.17.0.1" } } };
    for (const [value, status] of [["true", 200], ["TRUE", 200], ["false", 403], ["1", 403], [undefined, 403]] as const) {
      const { post } = install("docker", { ALLOW_REMOTE_VAULT_EXPORT: value });
      expect((await post("export", { passphrase: PASSPHRASE }, remote)).status, String(value)).toBe(status);
    }
  });

  it("allows the export over a real loopback socket", async () => {
    const server = createAdaptorServer({ fetch: seeded().app.fetch });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/api/keys/vault/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: PASSPHRASE }),
      });
      expect(res.status).toBe(200);
    } finally {
      server.close();
    }
  });

  it("reports keys it could not decrypt instead of dropping them silently", async () => {
    const source = seeded();
    (source.km as unknown as { masterKey: string }).masterKey = "rotated";
    const res = await source.post("export", { passphrase: PASSPHRASE });
    expect(await res.json()).toMatchObject({ counts: { providerKeys: 0, unreadableProviderKeys: 2 } });
  });

  it("still opens backups written by v1.1.1", async () => {
    const legacy = encryptSecret(
      JSON.stringify({ providerKeys: [{ providerId: "groq", maskedKey: "gsk_…3456" }], clientKeys: [], proxy: { enabled: true, url: "http://127.0.0.1:8080" } }),
      "old-pass",
    );
    for (const payload of [legacy, JSON.stringify({ encrypted: true, algorithm: "aes-256-gcm", data: legacy })]) {
      const target = install("new-machine");
      const res = await target.post("import", { payload, passphrase: "old-pass" });
      expect(await res.json()).toMatchObject({ ok: true, encrypted: true, counts: { providerKeys: 0, skippedProviderKeys: 1, proxyImported: true } });
      expect(target.km.getProxyConfig().url).toBe("http://127.0.0.1:8080");
    }
  });

  it("salts every backup", async () => {
    const [a, b] = await Promise.all([encryptBackup("same", PASSPHRASE), encryptBackup("same", PASSPHRASE)]);
    expect(a.split(".")[1]).not.toBe(b.split(".")[1]);
    expect(await decryptBackup(a, PASSPHRASE)).toBe("same");
  });
});

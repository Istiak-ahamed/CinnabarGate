import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { encryptSecret } from "../src/core/crypto.js";
import { KeyManager } from "../src/server/keyManager.js";

describe("vault persistence + safe decrypt (C2/C4)", () => {
  it("persists provider keys across a restart and writes the vault 0600", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cg-persist-"));
    const vault = path.join(tmp, "vault.json");
    const km1 = new KeyManager({ masterKey: "master-A", persistPath: vault });
    km1.addProviderKey({ providerId: "groq", label: "x", apiKey: "gsk_secret_1234567890", enabled: true, weight: 1, priority: 1 });
    expect(fs.existsSync(vault)).toBe(true);
    // new instance = a restart; the key must come back and decrypt.
    const km2 = new KeyManager({ masterKey: "master-A", persistPath: vault });
    expect(km2.getDecryptedProviderKeys("groq")[0]?.apiKey).toBe("gsk_secret_1234567890");
    if (process.platform !== "win32") {
      expect(fs.statSync(vault).mode & 0o777).toBe(0o600);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("skips (does not throw on) a key that no longer decrypts", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cg-persist2-"));
    const vault = path.join(tmp, "vault.json");
    // hand-write a vault whose key was encrypted under a DIFFERENT master key.
    const snapshot = {
      providerKeys: [{
        id: "pk_stale", providerId: "groq", label: "stale",
        encryptedKey: encryptSecret("gsk_old", "OLD-master"),
        maskedKey: "gsk_…_old", enabled: true, weight: 1, priority: 1,
        createdAt: new Date().toISOString(),
      }],
      clientKeys: [], proxy: { enabled: false, url: "", providerToggles: {} },
    };
    fs.writeFileSync(vault, JSON.stringify(snapshot));
    const km = new KeyManager({ masterKey: "NEW-master", persistPath: vault });
    expect(km.hasProviderKeys("groq")).toBe(true);        // counted without decrypting
    expect(() => km.getDecryptedProviderKeys("groq")).not.toThrow();
    expect(km.getDecryptedProviderKeys("groq")).toHaveLength(0); // undecryptable -> skipped
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});

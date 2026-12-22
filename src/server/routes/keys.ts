import { Hono } from "hono";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "../../core/crypto.js";
import { parseKeyImportText } from "../../core/importer.js";
import {
  CreateClientKeyInputSchema,
  CreateProviderKeyInputSchema,
  PatchProviderKeyInputSchema,
  ProxyConfigSchema,
} from "../../core/keys.js";
import type { KeyManager } from "../keyManager.js";

const ToggleSchema = z.object({ enabled: z.boolean() });
const BulkAddSchema = z.object({
  providerId: z.string().min(1),
  label: z.string().default("bulk"),
  keys: z.array(z.string().min(1)).min(1),
});
const ImportPreviewSchema = z.object({
  content: z.string(),
  filename: z.string().default("import.env"),
});
const VaultExportSchema = z.object({
  encrypt: z.boolean().default(true),
  passphrase: z.string().optional(),
});
const VaultImportSchema = z.object({
  payload: z.string().min(1),
  passphrase: z.string().optional(),
});
const BulkToggleProxySchema = z.object({
  providerIds: z.array(z.string().min(1)),
  enabled: z.boolean(),
});

export function createKeysRouter(keyManager: KeyManager): Hono {
  const router = new Hono();

  // Provider keys (masked responses only)
  router.get("/providers", (c) => {
    const providerId = c.req.query("providerId");
    const keys = keyManager.listProviderKeys(providerId || undefined);
    return c.json({ keys, total: keys.length });
  });

  router.post("/providers", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CreateProviderKeyInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: { message: parsed.error.issues.map((i) => i.message).join("; "), type: "validation_error" } },
        400,
      );
    }
    return c.json(keyManager.addProviderKey(parsed.data), 201);
  });

  router.post("/providers/bulk", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = BulkAddSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "providerId and non-empty keys[] required", type: "validation_error" } }, 400);
    }
    const created = parsed.data.keys.map((apiKey, idx) =>
      keyManager.addProviderKey({
        providerId: parsed.data.providerId,
        label: `${parsed.data.label}-${idx + 1}`,
        apiKey: apiKey.trim(),
        enabled: true,
        weight: 1,
        priority: idx + 1,
      }),
    );
    return c.json({ added: created.length, keys: created }, 201);
  });

  router.post("/import/preview", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = ImportPreviewSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "content string required", type: "validation_error" } }, 400);
    }
    const detected = parseKeyImportText(parsed.data.content, parsed.data.filename);
    return c.json({ detected, total: detected.length });
  });

  router.patch("/providers/:id", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = PatchProviderKeyInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: { message: parsed.error.issues.map((i) => i.message).join("; "), type: "validation_error" } },
        400,
      );
    }
    const updated = keyManager.patchProviderKey(c.req.param("id"), parsed.data);
    if (!updated) {
      return c.json({ error: { message: "Provider key not found", type: "not_found" } }, 404);
    }
    return c.json(updated);
  });

  router.delete("/providers/:id", (c) => {
    const removed = keyManager.removeProviderKey(c.req.param("id"));
    if (!removed) {
      return c.json({ error: { message: "Provider key not found", type: "not_found" } }, 404);
    }
    return c.json({ deleted: true, id: c.req.param("id") });
  });

  // Vault Export / Import (AES-256-GCM encryption ON by default)
  router.post("/vault/export", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = VaultExportSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "Invalid export options", type: "validation_error" } }, 400);
    }
    const plain = {
      format: "cinnabargate-vault",
      version: "1.1.0",
      exportedAt: new Date().toISOString(),
      providerKeys: keyManager.listProviderKeys(),
      clientKeys: keyManager.listClientKeys(),
      proxy: keyManager.getProxyConfig(),
    };
    const json = JSON.stringify(plain, null, 2);
    if (parsed.data.encrypt) {
      const passphrase = parsed.data.passphrase?.trim();
      if (!passphrase || passphrase.length < 4) {
        return c.json(
          { error: { message: "Passphrase (4+ chars) required for encrypted export", type: "validation_error" } },
          400,
        );
      }
      return c.json({
        encrypted: true,
        algorithm: "aes-256-gcm",
        data: encryptSecret(json, passphrase),
      });
    }
    return c.json({ encrypted: false, warning: "Plain unencrypted JSON export", data: json });
  });

  router.post("/vault/import", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = VaultImportSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "payload string required", type: "validation_error" } }, 400);
    }
    try {
      let content = parsed.data.payload.trim();
      let encrypted = false;
      try {
        const wrapper = JSON.parse(content) as { encrypted?: boolean; data?: string };
        if (wrapper.encrypted && typeof wrapper.data === "string") {
          encrypted = true;
          if (!parsed.data.passphrase) {
            return c.json({ error: { message: "Passphrase required for encrypted vault", type: "validation_error" } }, 400);
          }
          content = decryptSecret(wrapper.data, parsed.data.passphrase);
        } else if (wrapper.encrypted === false && typeof wrapper.data === "string") {
          content = wrapper.data;
        }
      } catch {
        // Might be raw encrypted string or plain JSON
        if (content.split(".").length === 3 && !content.startsWith("{")) {
          encrypted = true;
          if (!parsed.data.passphrase) {
            return c.json({ error: { message: "Passphrase required", type: "validation_error" } }, 400);
          }
          content = decryptSecret(content, parsed.data.passphrase);
        }
      }

      const decoded = JSON.parse(content) as {
        providerKeys?: unknown[];
        clientKeys?: unknown[];
        proxy?: Partial<Record<string, unknown>>;
      };
      if (decoded.proxy) {
        keyManager.updateProxyConfig(decoded.proxy);
      }
      return c.json({
        ok: true,
        encrypted,
        counts: {
          providerKeys: decoded.providerKeys?.length ?? 0,
          clientKeys: decoded.clientKeys?.length ?? 0,
          proxyImported: Boolean(decoded.proxy),
        },
      });
    } catch (err) {
      return c.json(
        { error: { message: err instanceof Error ? err.message : "Vault decrypt/parse failed", type: "invalid_vault" } },
        400,
      );
    }
  });

  // Client virtual keys
  router.get("/clients", (c) => {
    const keys = keyManager.listClientKeys();
    return c.json({ keys, total: keys.length });
  });

  router.post("/clients", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CreateClientKeyInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: { message: parsed.error.issues.map((i) => i.message).join("; "), type: "validation_error" } },
        400,
      );
    }
    return c.json(keyManager.createClientKey(parsed.data), 201);
  });

  router.delete("/clients/:id", (c) => {
    const revoked = keyManager.revokeClientKey(c.req.param("id"));
    if (!revoked) {
      return c.json({ error: { message: "Client key not found", type: "not_found" } }, 404);
    }
    return c.json({ revoked: true, id: c.req.param("id") });
  });

  // Outbound proxy config
  router.get("/proxy", (c) => c.json(keyManager.getProxyConfig()));

  router.put("/proxy", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = ProxyConfigSchema.partial().safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: { message: parsed.error.issues.map((i) => i.message).join("; "), type: "validation_error" } },
        400,
      );
    }
    return c.json(keyManager.updateProxyConfig(parsed.data));
  });

  router.post("/proxy/test", async (c) => {
    const cfg = keyManager.getProxyConfig();
    if (!cfg.url) {
      return c.json({ ok: false, error: "No proxy URL configured" }, 400);
    }
    try {
      const parsed = new URL(cfg.url);
      return c.json({
        ok: true,
        protocol: parsed.protocol.replace(":", ""),
        host: parsed.hostname,
        port: parsed.port || (parsed.protocol === "https:" ? "443" : "80"),
        note: "Proxy URL syntax valid. Live tunneling executes on outbound provider requests.",
      });
    } catch {
      return c.json({ ok: false, error: "Invalid proxy URL" }, 400);
    }
  });

  router.put("/proxy/providers-bulk", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = BulkToggleProxySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "providerIds[] and enabled required", type: "validation_error" } }, 400);
    }
    let last = keyManager.getProxyConfig();
    for (const pid of parsed.data.providerIds) {
      last = keyManager.setProviderProxyToggle(pid, parsed.data.enabled);
    }
    return c.json(last);
  });

  router.put("/proxy/providers/:providerId", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = ToggleSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "enabled boolean required", type: "validation_error" } }, 400);
    }
    return c.json(keyManager.setProviderProxyToggle(c.req.param("providerId"), parsed.data.enabled));
  });

  return router;
}

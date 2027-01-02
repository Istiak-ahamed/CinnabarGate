import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  decryptBackup,
  encryptBackup,
  isEncryptedBackup,
  MIN_BACKUP_PASSPHRASE_LENGTH,
} from "../../core/crypto.js";
import { parseKeyImportText } from "../../core/importer.js";
import { sentFields } from "../../core/sentFields.js";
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
const VaultWrapperSchema = z.object({ encrypted: z.boolean(), data: z.string() });
const VaultContentSchema = z.object({
  providerKeys: z.array(z.unknown()).default([]),
  clientKeys: z.array(z.unknown()).default([]),
  proxy: ProxyConfigSchema.partial().optional(),
});
const BulkToggleProxySchema = z.object({
  providerIds: z.array(z.string().min(1)),
  enabled: z.boolean(),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** True when the TCP peer is this machine. In-process callers (tests) have no socket. */
function isLocalPeer(c: Context): boolean {
  if (!(c.env as { incoming?: unknown } | undefined)?.incoming) return true;
  const address = getConnInfo(c).remote.address ?? "";
  return address === "::1" || /^(::ffff:)?127\./.test(address);
}

export function createKeysRouter(keyManager: KeyManager, options?: { allowRemoteExport?: boolean }): Hono {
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
    const vault = {
      format: "cinnabargate-vault",
      version: "1.2.0",
      exportedAt: new Date().toISOString(),
      proxy: keyManager.getProxyConfig(),
    };

    if (!parsed.data.encrypt) {
      // Never write real secrets to a plain file: this export stays masked.
      const data = JSON.stringify(
        { ...vault, providerKeys: keyManager.listProviderKeys(), clientKeys: keyManager.listClientKeys() },
        null,
        2,
      );
      return c.json({
        encrypted: false,
        warning: "Plain export contains masked keys only and cannot restore them. Use an encrypted export for backups.",
        data,
      });
    }

    // An encrypted export carries real upstream keys, and the caller picks the passphrase.
    // In LAN mode that must not be available to other devices on the network.
    if (!options?.allowRemoteExport && !isLocalPeer(c)) {
      return c.json(
        {
          error: {
            message:
              "Encrypted vault export is only available from this machine. Inside Docker every request looks remote: set ALLOW_REMOTE_VAULT_EXPORT=true if only you can reach this port.",
            type: "forbidden",
          },
        },
        403,
      );
    }
    const passphrase = parsed.data.passphrase?.trim() ?? "";
    if (passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
      return c.json(
        {
          error: {
            message: `Passphrase (${MIN_BACKUP_PASSPHRASE_LENGTH}+ chars) required for encrypted export`,
            type: "validation_error",
          },
        },
        400,
      );
    }
    const { keys, unreadable } = keyManager.exportProviderKeys();
    const clientKeys = keyManager.exportClientKeys();
    return c.json({
      encrypted: true,
      algorithm: "aes-256-gcm",
      kdf: "scrypt",
      counts: { providerKeys: keys.length, unreadableProviderKeys: unreadable, clientKeys: clientKeys.length },
      data: await encryptBackup(JSON.stringify({ ...vault, providerKeys: keys, clientKeys }), passphrase),
    });
  });

  router.post("/vault/import", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = VaultImportSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "payload string required", type: "validation_error" } }, 400);
    }

    // Accepts the exported wrapper, the bare encrypted string, or plain vault JSON.
    const payload = parsed.data.payload.trim();
    const wrapper = VaultWrapperSchema.safeParse(parseJson(payload));
    let content = wrapper.success ? wrapper.data.data : payload;
    const encrypted = wrapper.success ? wrapper.data.encrypted : isEncryptedBackup(payload);

    if (encrypted) {
      if (!parsed.data.passphrase) {
        return c.json({ error: { message: "Passphrase required for encrypted vault", type: "validation_error" } }, 400);
      }
      try {
        content = await decryptBackup(content, parsed.data.passphrase);
      } catch {
        return c.json({ error: { message: "Wrong passphrase or damaged backup", type: "invalid_vault" } }, 400);
      }
    }

    // Validate everything before changing anything.
    const vault = VaultContentSchema.safeParse(parseJson(content));
    if (!vault.success) {
      return c.json({ error: { message: "Not a valid CinnabarGate vault", type: "invalid_vault" } }, 400);
    }
    const providerKeys = keyManager.importProviderKeys(vault.data.providerKeys);
    const clientKeys = keyManager.importClientKeys(vault.data.clientKeys);
    if (vault.data.proxy) keyManager.updateProxyConfig(vault.data.proxy);
    return c.json({
      ok: true,
      encrypted,
      counts: {
        providerKeys: providerKeys.restored,
        clientKeys: clientKeys.restored,
        skippedProviderKeys: providerKeys.skipped,
        skippedClientKeys: clientKeys.skipped,
        proxyImported: Boolean(vault.data.proxy),
      },
    });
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
    return c.json(keyManager.updateProxyConfig(sentFields(raw, parsed.data)));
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

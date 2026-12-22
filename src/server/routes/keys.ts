import { Hono } from "hono";
import { z } from "zod";
import {
  CreateClientKeyInputSchema,
  CreateProviderKeyInputSchema,
  PatchProviderKeyInputSchema,
  ProxyConfigSchema,
} from "../../core/keys.js";
import type { KeyManager } from "../keyManager.js";

const ToggleSchema = z.object({ enabled: z.boolean() });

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

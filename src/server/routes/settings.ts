import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { sentFields } from "../../core/sentFields.js";
import { BudgetConfigSchema, BudgetTracker, type BudgetAlertEvent } from "../budgets.js";
import { JsonStore } from "../jsonStore.js";
import type { ProviderRegistry } from "../providers.js";

const WebhookConfigSchema = z.object({
  enabled: z.boolean().default(false),
  type: z.enum(["http", "discord", "telegram"]).default("http"),
  url: z.string().default(""),
  onKeyRevoked: z.boolean().default(true),
  onQuota90: z.boolean().default(true),
  onErrorSpike: z.boolean().default(true),
});

const NetworkConfigSchema = z.object({
  lanMode: z.boolean().default(false),
  requireVirtualKeyInLan: z.boolean().default(true),
});

const SavedSettingsSchema = z.object({
  webhooks: WebhookConfigSchema.default(() => WebhookConfigSchema.parse({})),
  network: NetworkConfigSchema.default(() => NetworkConfigSchema.parse({})),
  budgets: BudgetConfigSchema.default(() => BudgetConfigSchema.parse({})),
});

function getLocalIps(): string[] {
  const out: string[] = [];
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces ?? []) {
      if (iface.family === "IPv4" && !iface.internal) out.push(iface.address);
    }
  }
  return out;
}

export function createSettingsRouter(
  dataDir: string,
  registry: ProviderRegistry,
  fetchImpl: typeof fetch = fetch,
  store: JsonStore = new JsonStore(),
  budgetTracker: BudgetTracker = new BudgetTracker(),
): Hono {
  const router = new Hono();
  const userProvidersPath = path.join(dataDir, "providers.user.json");
  const saved = SavedSettingsSchema.safeParse(store.load());
  const parsedSaved = saved.success ? saved.data : SavedSettingsSchema.parse({});
  let { webhooks, network } = parsedSaved;
  budgetTracker.updateConfig(parsedSaved.budgets);

  const persistAll = () => store.save({ webhooks, network, budgets: budgetTracker.getConfig() });

  const deliverBudgetAlert = (alert: BudgetAlertEvent) => {
    if (!webhooks.enabled || !webhooks.onQuota90 || !webhooks.url) return;
    const payload =
      webhooks.type === "discord"
        ? { content: alert.message }
        : webhooks.type === "telegram"
          ? { text: alert.message }
          : { app: "CinnabarGate", ...alert };
    void fetchImpl(webhooks.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {
      // Never let webhook delivery errors affect gateway traffic
    });
  };
  budgetTracker.setAlertListener(deliverBudgetAlert);

  // Webhooks / Alert Hooks
  router.get("/alerts", (c) => c.json(webhooks));

  router.put("/alerts", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = WebhookConfigSchema.partial().safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "Invalid alert config", type: "validation_error" } }, 400);
    }
    webhooks = WebhookConfigSchema.parse({ ...webhooks, ...sentFields(raw, parsed.data) });
    persistAll();
    return c.json(webhooks);
  });

  router.post("/alerts/test", async (c) => {
    if (!webhooks.url) {
      return c.json({ ok: false, error: "Webhook URL is empty" }, 400);
    }
    try {
      const payload =
        webhooks.type === "discord"
          ? { content: "CinnabarGate test alert: webhook connection verified." }
          : { event: "test", app: "CinnabarGate", message: "Webhook connection verified." };
      const res = await fetchImpl(webhooks.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      return c.json({ ok: res.ok, status: res.status });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : "Failed to deliver" }, 502);
    }
  });

  // Network / Headless LAN mode
  router.get("/network", (c) =>
    c.json({
      ...network,
      effectiveBind: network.lanMode ? "0.0.0.0" : "127.0.0.1",
      localIps: getLocalIps(),
      note: network.lanMode
        ? "LAN mode enabled: restart gateway to bind 0.0.0.0. Virtual cg-... key auth recommended/enforced."
        : "Local-only mode (127.0.0.1).",
    }),
  );

  router.put("/network", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = NetworkConfigSchema.partial().safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "Invalid network config", type: "validation_error" } }, 400);
    }
    network = NetworkConfigSchema.parse({ ...network, ...sentFields(raw, parsed.data) });
    persistAll();
    return c.json({
      ...network,
      effectiveBind: network.lanMode ? "0.0.0.0" : "127.0.0.1",
      localIps: getLocalIps(),
    });
  });

  // Token & Cost Budget Caps
  router.get("/budgets", (c) => c.json(budgetTracker.getStatus()));

  router.put("/budgets", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = BudgetConfigSchema.partial().safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "Invalid budget config", type: "validation_error" } }, 400);
    }
    budgetTracker.updateConfig(sentFields(raw, parsed.data));
    persistAll();
    return c.json(budgetTracker.getStatus());
  });

  // Developer option: providers.user.json editor
  router.get("/user-providers", (c) => {
    const exists = fs.existsSync(userProvidersPath);
    const content = exists
      ? fs.readFileSync(userProvidersPath, "utf-8")
      : JSON.stringify({ providers: [] }, null, 2);
    return c.json({ path: userProvidersPath, exists, content, error: registry.lastUserProvidersError });
  });

  router.put("/user-providers", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const content = raw && typeof raw.content === "string" ? raw.content : null;
    if (content === null) {
      return c.json({ error: { message: "content string required", type: "validation_error" } }, 400);
    }
    try {
      JSON.parse(content);
    } catch (err) {
      return c.json(
        { error: { message: `Invalid JSON: ${err instanceof Error ? err.message : "parse error"}`, type: "validation_error" } },
        400,
      );
    }
    fs.mkdirSync(path.dirname(userProvidersPath), { recursive: true });
    fs.writeFileSync(userProvidersPath, content, "utf-8");
    const reload = registry.reloadUserProviders(userProvidersPath);
    return c.json({ ok: reload.error === null, path: userProvidersPath, ...reload });
  });

  return router;
}

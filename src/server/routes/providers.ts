import { Hono } from "hono";
import { z } from "zod";
import { CustomProviderInputSchema } from "../../core/providers.js";
import type { ProviderRegistry } from "../providers.js";
import type { KeyManager } from "../keyManager.js";

const ValidateBodySchema = z.object({
  apiKey: z.string().optional(),
});

export function createProvidersRouter(
  registry: ProviderRegistry,
  fetchImpl?: typeof fetch,
  keyManager?: KeyManager,
): Hono {
  const router = new Hono();

  router.get("/", (c) => {
    const providers = registry.list();
    return c.json({
      providers,
      grouped: registry.listGrouped(),
      total: providers.length,
      catalogModelCount: registry.totalCatalogModels(),
      monthlyTokenBudget: registry.computeMonthlyTokenBudget(keyManager),
    });
  });

  router.get("/budget", (c) => c.json(registry.computeMonthlyTokenBudget(keyManager)));

  router.get("/:id", (c) => {
    const provider = registry.get(c.req.param("id"));
    if (!provider) {
      return c.json({ error: { message: "Provider not found", type: "not_found" } }, 404);
    }
    return c.json(provider);
  });

  router.post("/custom", async (c) => {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: { message: "Invalid JSON body", type: "invalid_request" } }, 400);
    }

    const parsed = CustomProviderInputSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
            type: "validation_error",
          },
        },
        400,
      );
    }

    try {
      const created = registry.addCustom(parsed.data);
      return c.json(created, 201);
    } catch (err) {
      return c.json(
        {
          error: {
            message: err instanceof Error ? err.message : "Failed to add custom provider",
            type: "conflict",
          },
        },
        409,
      );
    }
  });

  router.delete("/custom/:id", (c) => {
    const removed = registry.removeCustom(c.req.param("id"));
    if (!removed) {
      return c.json({ error: { message: "Custom provider not found", type: "not_found" } }, 404);
    }
    return c.json({ deleted: true, id: c.req.param("id") });
  });

  router.post("/:id/validate", async (c) => {
    const id = c.req.param("id");
    if (!registry.get(id)) {
      return c.json({ error: { message: "Provider not found", type: "not_found" } }, 404);
    }

    let apiKey: string | undefined;
    try {
      const body = await c.req.json();
      const parsed = ValidateBodySchema.safeParse(body);
      if (parsed.success) apiKey = parsed.data.apiKey;
    } catch {
      // Empty body is valid for keyless/unauthenticated checks
    }

    const result = await registry.validateProvider(id, apiKey, { fetchImpl });
    return c.json(result);
  });

  return router;
}

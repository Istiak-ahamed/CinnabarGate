import { Hono } from "hono";
import { z } from "zod";
import type { AgentConfigurator } from "../agents.js";

const PatchBodySchema = z.object({
  gatewayUrl: z.string().url().default("http://127.0.0.1:4100"),
  apiKey: z.string().optional(),
  model: z.string().optional(),
});

export function createAgentsRouter(configurator: AgentConfigurator): Hono {
  const router = new Hono();

  router.get("/", (c) => {
    const agents = configurator.list();
    return c.json({ agents, total: agents.length });
  });

  router.get("/:id", (c) => {
    try {
      return c.json(configurator.inspect(c.req.param("id")));
    } catch {
      return c.json({ error: { message: "Agent not found", type: "not_found" } }, 404);
    }
  });

  router.post("/:id/preview", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = PatchBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "Invalid patch options", type: "validation_error" } }, 400);
    }
    try {
      return c.json(configurator.previewPatch(c.req.param("id"), parsed.data));
    } catch (err) {
      if (!configurator.getSpec(c.req.param("id"))) {
        return c.json({ error: { message: "Agent not found", type: "not_found" } }, 404);
      }
      // For example a config file that is not valid JSON: say so instead of hiding it.
      return c.json(
        { error: { message: err instanceof Error ? err.message : "Preview failed", type: "invalid_config" } },
        422,
      );
    }
  });

  router.post("/:id/apply", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = PatchBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "Invalid patch options", type: "validation_error" } }, 400);
    }
    try {
      return c.json(configurator.applyPatch(c.req.param("id"), parsed.data));
    } catch (err) {
      return c.json(
        { error: { message: err instanceof Error ? err.message : "Apply failed", type: "error" } },
        500,
      );
    }
  });

  router.post("/:id/restore", (c) => {
    try {
      const result = configurator.restoreBackup(c.req.param("id"));
      if (!result.restored) {
        return c.json({ error: { message: "No .bak backup found", type: "not_found" } }, 404);
      }
      return c.json(result);
    } catch {
      return c.json({ error: { message: "Agent not found", type: "not_found" } }, 404);
    }
  });

  return router;
}

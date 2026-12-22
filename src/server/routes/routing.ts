import { Hono } from "hono";
import { z } from "zod";
import { RoutingConfigSchema } from "../../core/routing.js";
import type { RoutingEngine } from "../routing.js";

const SimulateSchema = z.object({
  prompt: z.string().default(""),
});

export function createRoutingRouter(engine: RoutingEngine): Hono {
  const router = new Hono();

  router.get("/", (c) => c.json(engine.getConfig()));

  router.put("/", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = RoutingConfigSchema.partial().safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: { message: parsed.error.issues.map((i) => i.message).join("; "), type: "validation_error" } },
        400,
      );
    }
    return c.json(engine.updateConfig(parsed.data));
  });

  router.post("/simulate", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = SimulateSchema.safeParse(raw);
    const prompt = parsed.success ? parsed.data.prompt : "";
    return c.json(engine.rankCandidates(prompt));
  });

  return router;
}

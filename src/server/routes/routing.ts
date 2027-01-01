import { Hono } from "hono";
import { z } from "zod";
import { ChainSlugSchema, FallbackStepSchema, RoutingConfigSchema } from "../../core/routing.js";
import type { RoutingEngine } from "../routing.js";

const SimulateSchema = z.object({
  prompt: z.string().default(""),
  chain: z.string().optional(),
});

const ChainBodySchema = z.object({
  steps: z.array(FallbackStepSchema).default([]),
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
    // The schema fills in defaults for fields that were not sent. Applying those would,
    // for example, delete every named chain when only the strategy changes.
    const sent = Object.fromEntries(Object.entries(parsed.data).filter(([field]) => Object.hasOwn(raw, field)));
    return c.json(engine.updateConfig(sent));
  });

  router.post("/chains/:slug", async (c) => {
    const slug = ChainSlugSchema.safeParse(c.req.param("slug"));
    if (!slug.success) {
      return c.json({ error: { message: slug.error.issues[0].message, type: "validation_error" } }, 400);
    }
    const raw = await c.req.json().catch(() => ({}));
    const body = ChainBodySchema.safeParse(raw);
    if (!body.success) {
      return c.json({ error: { message: "Invalid chain steps", type: "validation_error" } }, 400);
    }
    return c.json(engine.upsertNamedChain(slug.data, body.data.steps));
  });

  router.delete("/chains/:slug", (c) => {
    const removed = engine.deleteNamedChain(c.req.param("slug"));
    if (!removed) {
      return c.json({ error: { message: "Named chain not found", type: "not_found" } }, 404);
    }
    return c.json({ deleted: true, slug: c.req.param("slug") });
  });

  router.post("/simulate", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = SimulateSchema.safeParse(raw);
    const prompt = parsed.success ? parsed.data.prompt : "";
    const chain = parsed.success ? parsed.data.chain : undefined;
    return c.json(engine.rankCandidates(prompt, chain));
  });

  return router;
}

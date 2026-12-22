import { Hono } from "hono";
import { z } from "zod";
import { redactPii } from "../../core/pii.js";
import { estimateTokensOffline } from "../../core/tokenizer.js";
import type { ExactHashCache } from "../cache.js";

const TextBodySchema = z.object({ text: z.string() });
const ToggleSchema = z.object({ enabled: z.boolean() });

export function createToolsRouter(cache: ExactHashCache): Hono {
  const router = new Hono();
  let piiEnabled = true;

  router.post("/tokenize", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = TextBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "text string required", type: "validation_error" } }, 400);
    }
    return c.json(estimateTokensOffline(parsed.data.text));
  });

  router.post("/redact", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = TextBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "text string required", type: "validation_error" } }, 400);
    }
    if (!piiEnabled) {
      return c.json({
        redacted: parsed.data.text,
        redactionCount: 0,
        placeholders: {},
        typesDetected: [],
        enabled: false,
      });
    }
    return c.json({ ...redactPii(parsed.data.text), enabled: true });
  });

  router.get("/pii", (c) => c.json({ enabled: piiEnabled }));

  router.put("/pii", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = ToggleSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: { message: "enabled boolean required", type: "validation_error" } }, 400);
    }
    piiEnabled = parsed.data.enabled;
    return c.json({ enabled: piiEnabled });
  });

  router.get("/cache", (c) => c.json(cache.stats()));

  router.delete("/cache", (c) => {
    cache.clear();
    return c.json({ cleared: true });
  });

  return router;
}

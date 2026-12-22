import { Hono } from "hono";
import type { RequestLogger } from "../logger.js";

export function createLogsRouter(logger: RequestLogger): Hono {
  const router = new Hono();

  router.get("/", (c) => {
    const limit = Number(c.req.query("limit") ?? 100);
    const providerId = c.req.query("providerId") || undefined;
    const logs = logger.list({ limit: Number.isFinite(limit) ? limit : 100, providerId });
    return c.json({ logs, total: logs.length });
  });

  router.get("/metrics", (c) => c.json(logger.getMetrics()));

  router.get("/export", (c) => {
    const logs = logger.list({ limit: 1000 });
    return new Response(JSON.stringify(logs, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": 'attachment; filename="cinnabargate-logs.json"',
      },
    });
  });

  router.delete("/", (c) => {
    logger.clear();
    return c.json({ cleared: true });
  });

  return router;
}

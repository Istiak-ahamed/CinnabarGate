import { Hono } from "hono";
import type { CircuitBreaker, LiveScorer } from "../resilience.js";

export function createResilienceRouter(breaker: CircuitBreaker, scorer: LiveScorer): Hono {
  const router = new Hono();

  router.get("/", (c) =>
    c.json({
      circuits: breaker.listSnapshots(),
      scores: scorer.listScores(),
    }),
  );

  router.post("/reset/:id", (c) => {
    const id = c.req.param("id");
    breaker.reset(id);
    return c.json({ reset: true, id });
  });

  return router;
}

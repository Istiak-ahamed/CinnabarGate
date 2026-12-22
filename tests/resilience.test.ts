import { describe, expect, it } from "vitest";
import {
  CircuitBreaker,
  executeWithFailover,
  KeyPoolRotator,
  LiveScorer,
  parseRetryAfterMs,
  shouldFailoverStatus,
} from "../src/server/resilience.js";

describe("resilience primitives", () => {
  it("rotates keys round-robin and skips cooling-down keys", () => {
    let now = 1000;
    const rotator = new KeyPoolRotator(() => now);
    const keys = [{ id: "k1" }, { id: "k2" }, { id: "k3" }];

    expect(rotator.pickNext("groq", keys)?.id).toBe("k1");
    expect(rotator.pickNext("groq", keys)?.id).toBe("k2");

    rotator.markCooldown("k3", 5000);
    expect(rotator.isCoolingDown("k3")).toBe(true);
    expect(rotator.pickNext("groq", keys)?.id).toBe("k1");

    now += 6000;
    expect(rotator.isCoolingDown("k3")).toBe(false);
  });

  it("transitions circuit breaker closed -> open -> half_open -> closed", () => {
    let now = 1000;
    const breaker = new CircuitBreaker(2, 10_000, () => now);
    expect(breaker.canRequest("p1")).toBe(true);
    breaker.recordFailure("p1", { error: "timeout" });
    expect(breaker.getSnapshot("p1").state).toBe("closed");
    breaker.recordFailure("p1", { error: "timeout" });
    expect(breaker.getSnapshot("p1").state).toBe("open");
    expect(breaker.canRequest("p1")).toBe(false);

    now += 11_000;
    expect(breaker.canRequest("p1")).toBe(true);
    expect(breaker.getSnapshot("p1").state).toBe("half_open");

    breaker.recordSuccess("p1");
    expect(breaker.getSnapshot("p1").state).toBe("closed");
  });

  it("parses Retry-After seconds and failover status codes", () => {
    expect(shouldFailoverStatus(429)).toBe(true);
    expect(shouldFailoverStatus(402)).toBe(true);
    expect(shouldFailoverStatus(503)).toBe(true);
    expect(shouldFailoverStatus(200)).toBe(false);
    expect(shouldFailoverStatus(400)).toBe(false);
    expect(parseRetryAfterMs("15", 30_000)).toBe(15_000);
  });

  it("fails over across candidates on 429 and updates live scorer", async () => {
    const breaker = new CircuitBreaker(3, 30_000);
    const scorer = new LiveScorer();

    const result = await executeWithFailover(
      [
        {
          id: "groq",
          execute: async () =>
            new Response("rate limited", { status: 429, headers: { "retry-after": "5" } }),
        },
        {
          id: "openrouter",
          execute: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
        },
      ],
      breaker,
      scorer,
    );

    expect(result.providerId).toBe("openrouter");
    expect(result.attempts).toBe(2);
    expect(result.response.status).toBe(200);
    expect(breaker.getSnapshot("groq").state).toBe("open");
    expect(scorer.getScore("groq").failures).toBe(1);
    expect(scorer.getScore("openrouter").successes).toBe(1);
  });
});

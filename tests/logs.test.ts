import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { RequestLogger } from "../src/server/logger.js";

describe("RequestLogger (SQLite)", () => {
  it("inserts, lists, aggregates metrics, and clears", () => {
    const logger = new RequestLogger(":memory:");
    logger.log({
      timestamp: new Date().toISOString(),
      method: "POST",
      path: "/v1/chat/completions",
      providerId: "pollinations",
      model: "openai-fast",
      statusCode: 200,
      latencyMs: 120,
      inputTokens: 10,
      outputTokens: 20,
    });
    logger.log({
      timestamp: new Date().toISOString(),
      method: "POST",
      path: "/v1/chat/completions",
      providerId: "openai",
      model: "gpt-4o-mini",
      statusCode: 401,
      latencyMs: 40,
      inputTokens: 0,
      outputTokens: 0,
      errorMessage: "missing key",
    });

    const list = logger.list();
    expect(list).toHaveLength(2);
    const metrics = logger.getMetrics();
    expect(metrics.totalRequests).toBe(2);
    expect(metrics.errorRequests).toBe(1);
    expect(metrics.errorRate).toBe(0.5);
    expect(metrics.totalInputTokens).toBe(10);
    expect(metrics.totalOutputTokens).toBe(20);
    expect(metrics.avgLatencyMs).toBe(80);
    expect(metrics.byProvider).toHaveLength(2);

    logger.clear();
    expect(logger.list()).toHaveLength(0);
    logger.close();
  });

  it("logs /v1/* traffic automatically via createApp", async () => {
    const logger = new RequestLogger(":memory:");
    const app = createApp(loadConfig({}), {
      webDistDir: "/nonexistent-dist-web",
      logger,
    });
    await app.request("/v1/models");
    const res = await app.request("/api/logs/metrics");
    expect(res.status).toBe(200);
    const metrics = (await res.json()) as { totalRequests: number };
    expect(metrics.totalRequests).toBe(1);
    logger.close();
  });
});

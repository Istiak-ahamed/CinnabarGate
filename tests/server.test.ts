import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";

describe("createApp", () => {
  const config = loadConfig({});
  const app = createApp(config, { webDistDir: "/nonexistent-dist-web" });

  it("returns ok from GET /health", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body.app).toBe("CinnabarGate");
    expect(body.host).toBe("127.0.0.1");
    expect(body.port).toBe(4100);
    expect(typeof body.uptimeSeconds).toBe("number");
    expect(typeof body.timestamp).toBe("string");
  });

  it("returns honest Phase 01 status from GET /api/status", async () => {
    const res = await app.request("/api/status");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      phase: number;
      mode: string;
      features: Record<string, boolean>;
    };
    expect(body.phase).toBe(10);
    expect(body.mode).toBe("local-first");
    expect(body.features.providers).toBe(true);
    expect(body.features.proxy).toBe(true);
    expect(body.features.playground).toBe(true);
    expect(body.features.localExtras).toBe(true);
  });

  it("returns JSON 404 for unknown API paths", async () => {
    const res = await app.request("/api/does-not-exist");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { type: string } };
    expect(body.error.type).toBe("not_found");
  });
});

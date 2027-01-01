import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";

// Regression test for the local-access guard (DNS-rebinding + drive-by defense).
describe("local-access guard", () => {
  const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });

  it("allows a normal loopback request", async () => {
    const res = await app.request("/api/status", { headers: { host: "127.0.0.1:4100" } });
    expect(res.status).toBe(200);
  });

  it("blocks a cross-site browser POST to the agent-config apply route", async () => {
    const res = await app.request("/api/agents/claude-code/apply", {
      method: "POST",
      headers: {
        host: "127.0.0.1:4100",
        "content-type": "application/json",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ gatewayUrl: "http://evil.example" }),
    });
    expect(res.status).toBe(403);
  });

  it("blocks a DNS-rebinding request with a foreign Host header", async () => {
    const res = await app.request("/api/agents/claude-code/apply", {
      method: "POST",
      headers: { host: "evil.example", "content-type": "application/json" },
      body: JSON.stringify({ gatewayUrl: "http://evil.example" }),
    });
    expect(res.status).toBe(403);
  });

  it("does not write agent config when a cross-site apply is blocked", async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "cg-guard-"));
    const settings = path.join(tmpHome, ".claude", "settings.json");
    // The guard must reject before AgentConfigurator ever touches disk.
    const res = await app.request("/api/agents/claude-code/apply", {
      method: "POST",
      headers: { host: "attacker.test", "content-type": "application/json" },
      body: JSON.stringify({ gatewayUrl: "http://evil.example" }),
    });
    expect(res.status).toBe(403);
    expect(fs.existsSync(settings)).toBe(false);
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  it("still allows a non-browser client (no Sec-Fetch-Site header)", async () => {
    const res = await app.request("/v1/models", { headers: { host: "localhost:4100" } });
    expect(res.status).toBe(200);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { AgentConfigurator } from "../src/server/agents.js";
import { createApp } from "../src/server/app.js";
import { parseHostHeader } from "../src/server/localAccess.js";

const LOCAL = "127.0.0.1:4100";

describe("local-access guard", () => {
  // Every app in this file writes agent config under a throwaway home, never the real one.
  let tmpHome: string;
  let settingsFile: string;

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "cg-guard-"));
    settingsFile = path.join(tmpHome, ".claude", "settings.json");
  });
  afterEach(() => {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  function makeApp(env: NodeJS.ProcessEnv = {}) {
    return createApp(loadConfig(env), {
      webDistDir: "/nonexistent-dist-web",
      agentConfigurator: new AgentConfigurator(tmpHome),
    });
  }

  function applyAgent(headers: Record<string, string>, env?: NodeJS.ProcessEnv) {
    return makeApp(env).request("/api/agents/claude-code/apply", {
      method: "POST",
      headers: { host: LOCAL, "content-type": "application/json", ...headers },
      body: JSON.stringify({ gatewayUrl: "http://evil.example" }),
    });
  }

  async function status(pathname: string, headers: Record<string, string>, env?: NodeJS.ProcessEnv) {
    return (await makeApp(env).request(pathname, { headers })).status;
  }

  describe("agent config writes", () => {
    it("writes the config for a trusted local request (control for the blocked cases)", async () => {
      expect((await applyAgent({})).status).toBe(200);
      expect(fs.existsSync(settingsFile)).toBe(true);
    });

    it.each([
      ["cross-site fetch metadata", { "sec-fetch-site": "cross-site" }],
      ["same-site fetch metadata without an Origin", { "sec-fetch-site": "same-site" }],
      ["a foreign Origin from a browser without fetch metadata", { origin: "http://evil.example" }],
      ["an opaque Origin", { origin: "null" }],
      ["a rebound Host", { host: "evil.example:4100" }],
      ["a rebound Host with a matching Origin", { host: "evil.example:4100", origin: "http://evil.example:4100" }],
    ])("rejects %s and leaves the config untouched", async (_name, headers) => {
      expect((await applyAgent(headers)).status).toBe(403);
      expect(fs.existsSync(settingsFile)).toBe(false);
    });
  });

  describe("trusted browser origins", () => {
    it("allows the dashboard, a loopback dev server and non-browser clients", async () => {
      expect(await status("/api/status", { host: LOCAL, origin: `http://${LOCAL}`, "sec-fetch-site": "same-origin" })).toBe(200);
      expect(await status("/api/status", { host: LOCAL, origin: "http://localhost:3000", "sec-fetch-site": "cross-site" })).toBe(200);
      expect(await status("/v1/models", { host: "localhost:4100" })).toBe(200);
    });

    it("lets a configured CORS_ORIGIN through, including its preflight", async () => {
      const env = { CORS_ORIGIN: "https://ui.example.com" };
      const headers = { host: LOCAL, origin: "https://ui.example.com", "sec-fetch-site": "cross-site" };
      expect(await status("/api/status", headers, env)).toBe(200);

      const preflight = await makeApp(env).request("/api/status", {
        method: "OPTIONS",
        headers: { ...headers, "access-control-request-method": "POST" },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("https://ui.example.com");

      expect(await status("/api/status", { ...headers, origin: "https://other.example.com" }, env)).toBe(403);
    });

    it("does not treat CORS_ORIGIN=* as trust for every site", async () => {
      expect((await applyAgent({ origin: "http://evil.example" }, { CORS_ORIGIN: "*" })).status).toBe(403);
    });
  });

  describe("bind modes", () => {
    it.each(["0.0.0.0", "::"])("accepts LAN addresses but not DNS names when bound to %s", async (HOST) => {
      const lan = "192.168.1.20:4100";
      expect(await status("/api/status", { host: lan }, { HOST })).toBe(200);
      expect(await status("/api/status", { host: lan, origin: `http://${lan}` }, { HOST })).toBe(200);
      expect(await status("/api/status", { host: "[fe80::1]:4100" }, { HOST })).toBe(200);
      expect(await status("/api/status", { host: lan, origin: "http://evil.example" }, { HOST })).toBe(403);
      expect(await status("/api/status", { host: "evil.example:4100" }, { HOST })).toBe(403);
    });

    it("rejects LAN addresses in the default loopback mode", async () => {
      expect(await status("/api/status", { host: "192.168.1.20:4100" })).toBe(403);
    });

    it.each(["fe80::1", "[fe80::1]", "FE80:0:0::1"])("matches a configured IPv6 HOST written as %s", async (HOST) => {
      expect(await status("/api/status", { host: "[fe80::1]:4100" }, { HOST })).toBe(200);
      expect(await status("/api/status", { host: "[fe80::2]:4100" }, { HOST })).toBe(403);
    });
  });

  it("checks Host on /health and /openapi.json too", async () => {
    for (const pathname of ["/health", "/openapi.json"]) {
      expect(await status(pathname, { host: LOCAL })).toBe(200);
      expect(await status(pathname, { host: "evil.example" })).toBe(403);
    }
  });

  it("parses Host strictly", () => {
    expect(parseHostHeader("127.0.0.1:4100")).toBe("127.0.0.1");
    expect(parseHostHeader("LOCALHOST")).toBe("localhost");
    expect(parseHostHeader("[::1]:4100")).toBe("::1");
    for (const bad of ["", "127.0.0.1:4100, evil.com", "[::1]junk", "[::1", "::1", "localhost:", "localhost:99999", "localhost:4100x", "a@localhost"]) {
      expect(parseHostHeader(bad), bad).toBeNull();
    }
  });
});

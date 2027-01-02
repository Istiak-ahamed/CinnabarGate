import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";

describe("settings survive a restart", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cg-settings-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** A new app on the same folder is what a restart does. */
  const start = (settingsDir: string | undefined = dir) => {
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", settingsDir });
    const send = async (method: string, url: string, body?: object) => {
      const res = await app.request(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
      expect(res.status).toBe(200);
      return (await res.json()) as Record<string, any>;
    };
    return { get: (url: string) => send("GET", url), put: (url: string, b: object) => send("PUT", url, b), post: (url: string, b: object) => send("POST", url, b), del: (url: string) => send("DELETE", url) };
  };
  const steps = [{ providerId: "groq", model: "llama", enabled: true }];

  it("keeps the strategy, added chains and deleted chains", async () => {
    const first = start();
    await first.put("/api/routing", { strategy: "fastest" });
    await first.post("/api/routing/chains/work", { steps });
    await first.del("/api/routing/chains/coding");
    const after = await start().get("/api/routing");
    expect(after.strategy).toBe("fastest");
    expect(after.namedChains.work).toEqual(steps);
    expect(after.namedChains.coding).toBeUndefined();
  });

  it("keeps alert and network settings, in a file only the owner can read", async () => {
    const first = start();
    await first.put("/api/settings/alerts", { enabled: true, type: "discord", url: "https://hooks.example.com/secret" });
    await first.put("/api/settings/network", { lanMode: true });
    const second = start();
    expect(await second.get("/api/settings/alerts")).toMatchObject({ enabled: true, type: "discord", url: "https://hooks.example.com/secret" });
    expect(await second.get("/api/settings/network")).toMatchObject({ lanMode: true });
    // Windows has no POSIX modes, and the release workflow runs the tests there too.
    if (process.platform !== "win32") {
      expect(fs.statSync(path.join(dir, "settings.json")).mode & 0o777).toBe(0o600);
    }
  });

  it("starts with defaults when a settings file is damaged or invalid", async () => {
    for (const content of ["{not json", '{"strategy":"nonsense"}', "null"]) {
      fs.writeFileSync(path.join(dir, "routing.json"), content);
      fs.writeFileSync(path.join(dir, "settings.json"), content);
      const app = start();
      expect((await app.get("/api/routing")).strategy).toBe("balanced");
      expect((await app.get("/api/settings/alerts")).enabled).toBe(false);
    }
  });

  it("changes only the fields that were sent", async () => {
    const app = start();
    await app.put("/api/settings/alerts", { enabled: true, url: "https://hooks.example.com/x", onQuota90: false });
    expect(await app.put("/api/settings/alerts", { type: "discord" })).toMatchObject({ enabled: true, url: "https://hooks.example.com/x", onQuota90: false });
    await app.put("/api/keys/proxy/providers/groq", { enabled: false });
    expect(await app.put("/api/keys/proxy", { enabled: true, url: "http://127.0.0.1:8080" })).toMatchObject({ providerToggles: { groq: false } });
  });
});

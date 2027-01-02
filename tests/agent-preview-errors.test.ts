import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { AgentConfigurator } from "../src/server/agents.js";
import { createApp } from "../src/server/app.js";

it("explains why a config cannot be previewed, and never changes it", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cg-preview-"));
  try {
    const file = path.join(home, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"theme": ');
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", agentConfigurator: new AgentConfigurator(home) });
    const post = (url: string) => app.request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });

    const preview = await post("/api/agents/claude-code/preview");
    expect(preview.status).toBe(422);
    expect(await preview.text()).toContain("not a valid JSON object");
    expect((await post("/api/agents/claude-code/apply")).status).toBe(500);
    expect(fs.readFileSync(file, "utf-8")).toBe('{"theme": ');
    expect((await post("/api/agents/no-such-agent/preview")).status).toBe(404);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AGENT_SPECS, resolveAgentConfigPath } from "../src/core/agents.js";
import { AgentConfigurator } from "../src/server/agents.js";

describe("agent config backups", () => {
  let home: string;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "cg-bak-"));
  });
  afterEach(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });

  it.each(AGENT_SPECS.map((s) => [s.id, s] as const))("%s: restores the original after applying more than once", (id, spec) => {
    const file = resolveAgentConfigPath(spec, home);
    const original = spec.format === "json" ? '{\n  "mine": true\n}' : spec.format === "toml" ? 'mine = "yes"\n' : "mine: yes\n";
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, original);

    const agents = new AgentConfigurator(home);
    agents.applyPatch(id, { gatewayUrl: "http://127.0.0.1:4100", apiKey: "cg-first-key" });
    agents.applyPatch(id, { gatewayUrl: "http://192.168.1.5:4100", apiKey: "cg-second-key", model: "groq/llama" });
    agents.restoreBackup(id);
    expect(fs.readFileSync(file, "utf-8")).toBe(original);
  });

  it("takes a fresh backup when the user has replaced the config since", () => {
    const file = path.join(home, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"version":1}');
    const agents = new AgentConfigurator(home);
    const options = { gatewayUrl: "http://127.0.0.1:4100", apiKey: "cg-first-key" };
    agents.applyPatch("claude-code", options);
    agents.restoreBackup("claude-code");
    fs.writeFileSync(file, '{"version":2}');
    agents.applyPatch("claude-code", options);
    agents.restoreBackup("claude-code");
    expect(fs.readFileSync(file, "utf-8")).toBe('{"version":2}');
  });
});

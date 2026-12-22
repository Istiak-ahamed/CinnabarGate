import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_SPECS } from "../src/core/agents.js";
import { AgentConfigurator } from "../src/server/agents.js";

describe("AgentConfigurator", () => {
  it("supports all 21 coding agents including original 12", () => {
    expect(AGENT_SPECS.length).toBeGreaterThanOrEqual(21);
    const ids = AGENT_SPECS.map((a) => a.id);
    for (const required of [
      "claude-code",
      "cline",
      "opencode",
      "codex-cli",
      "continue",
      "aider",
      "goose",
      "qwen-code",
      "roo-code",
      "kilo-code",
      "crush",
      "deepseek-harness",
    ]) {
      expect(ids).toContain(required);
    }
  });

  it("previews diff, backs up to .bak, patches, and restores cleanly in temp dir", () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "cg-agents-"));
    try {
      const configurator = new AgentConfigurator(tmpHome);
      const claudePath = path.join(tmpHome, ".claude/settings.json");
      fs.mkdirSync(path.dirname(claudePath), { recursive: true });
      const original = JSON.stringify({ theme: "dark" }, null, 2);
      fs.writeFileSync(claudePath, original, "utf-8");

      const preview = configurator.previewPatch("claude-code", {
        gatewayUrl: "http://127.0.0.1:4100",
        apiKey: "cg-demo-key",
      });
      expect(preview.exists).toBe(true);
      expect(preview.diff.some((d) => d.type === "add" && d.text.includes("ANTHROPIC_BASE_URL"))).toBe(
        true,
      );

      const applied = configurator.applyPatch("claude-code", {
        gatewayUrl: "http://127.0.0.1:4100",
        apiKey: "cg-demo-key",
      });
      expect(applied.backupPath).toBe(`${claudePath}.bak`);
      expect(fs.readFileSync(claudePath, "utf-8")).toContain("http://127.0.0.1:4100");
      expect(fs.readFileSync(`${claudePath}.bak`, "utf-8")).toBe(original);

      const restored = configurator.restoreBackup("claude-code");
      expect(restored.restored).toBe(true);
      expect(fs.readFileSync(claudePath, "utf-8")).toBe(original);

      // TOML (Codex CLI) and YAML (Aider)
      const codex = configurator.applyPatch("codex-cli", { gatewayUrl: "http://127.0.0.1:4100" });
      expect(fs.readFileSync(codex.configPath, "utf-8")).toContain("[model_providers.cinnabargate]");

      const aider = configurator.applyPatch("aider", { gatewayUrl: "http://127.0.0.1:4100" });
      expect(fs.readFileSync(aider.configPath, "utf-8")).toContain("openai-api-base:");
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });
});

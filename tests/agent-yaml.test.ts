import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AGENT_SPECS, generatePatchedConfig, resolveAgentConfigPath } from "../src/core/agents.js";
import { AgentConfigurator } from "../src/server/agents.js";

const spec = (id: string) => AGENT_SPECS.find((s) => s.id === id)!;
const patch = (id: string, content: string, key = "cg-test-key", model?: string) =>
  generatePatchedConfig(spec(id), content, "http://127.0.0.1:4100", key, model);

describe("Aider and Goose YAML configs", () => {
  it("keeps the user's other Goose settings, extensions and comments", () => {
    const before = [
      "# my goose setup",
      "GOOSE_PROVIDER: anthropic  # work",
      "GOOSE_MODEL: claude",
      "extensions:",
      "  developer:",
      "    enabled: true",
      "    GOOSE_MODEL: nested, not ours",
      "GOOSE_MODE: approve",
      "",
    ].join("\n");
    expect(patch("goose", before)).toBe(
      [
        "# my goose setup",
        "GOOSE_PROVIDER: openai  # work",
        "GOOSE_MODEL: cinnabar/auto",
        "extensions:",
        "  developer:",
        "    enabled: true",
        "    GOOSE_MODEL: nested, not ours",
        "GOOSE_MODE: approve",
        "OPENAI_HOST: http://127.0.0.1:4100",
        "OPENAI_BASE_PATH: v1/chat/completions",
        "",
      ].join("\n"),
    );
  });

  it("replaces a value that spans several lines", () => {
    const before = "model: >-\n  some/\n  model\nread:\n- CONVENTIONS.md\n- notes.md\nauto-commits: false\n";
    const after = patch("aider", before);
    expect(after).toContain("model: openai/cinnabar/auto\nread:\n- CONVENTIONS.md\n- notes.md\nauto-commits: false\n");
    expect(after).not.toContain("some/");
  });

  it("never keeps part of an old quoted value as a comment", () => {
    expect(patch("aider", 'openai-api-key: "sk-old #secret"\n')).not.toContain("secret");
  });

  it("does not touch keys that only look similar, or comments", () => {
    const before = "model-settings-file: a.yml\n# model: old\nweak-model: small\n";
    expect(patch("aider", before).startsWith(before)).toBe(true);
  });

  it("gives the same file when applied twice, and keeps Windows line endings", () => {
    for (const before of ["", "dark-mode: true", "dark-mode: true\n\n\n", "dark-mode: true\r\nmodel: x\r\n"]) {
      const once = patch("aider", before);
      expect(patch("aider", once)).toBe(once);
      if (before.includes("\r\n")) expect(once.replace(/\r\n/g, "")).not.toContain("\n");
    }
  });

  it("quotes a value YAML could misread", () => {
    expect(patch("aider", "", "a key: with # signs")).toContain('openai-api-key: "a key: with # signs"');
  });

  describe("files", () => {
    let home: string;
    beforeEach(() => {
      home = fs.mkdtempSync(path.join(os.tmpdir(), "cg-yaml-"));
    });
    afterEach(() => {
      fs.rmSync(home, { recursive: true, force: true });
    });

    it("refuses inline YAML and leaves the file alone", () => {
      const file = resolveAgentConfigPath(spec("aider"), home);
      fs.writeFileSync(file, "{dark-mode: true}");
      expect(() => new AgentConfigurator(home).applyPatch("aider", { gatewayUrl: "http://127.0.0.1:4100" })).toThrow("nothing was changed");
      expect(fs.readFileSync(file, "utf-8")).toBe("{dark-mode: true}");
    });
  });
});

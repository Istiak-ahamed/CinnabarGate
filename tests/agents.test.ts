import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_SPECS, generatePatchedConfig, resolveAgentConfigPath } from "../src/core/agents.js";
import { parseJsonc, updateJsonc } from "../src/core/jsonc.js";
import { AgentConfigurator } from "../src/server/agents.js";

describe("AgentConfigurator", () => {
  it("supports all 25 coding agents including original 12", () => {
    expect(AGENT_SPECS.length).toBe(25);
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

const GATEWAY = { gatewayUrl: "http://127.0.0.1:4100", apiKey: "cg-demo-key" };

function patch(id: string, content: string, apiKey = "cg-demo-key"): string {
  const spec = AGENT_SPECS.find((s) => s.id === id);
  if (!spec) throw new Error(`no spec for ${id}`);
  return generatePatchedConfig(spec, content, GATEWAY.gatewayUrl, apiKey);
}

// The file Zed creates on first run, with its comments and trailing commas:
// https://github.com/zed-industries/zed/blob/main/assets/settings/initial_user_settings.json
const ZED_INITIAL_SETTINGS = `// Zed settings
//
// For information on how to configure Zed, see the Zed
// documentation: https://zed.dev/docs/configuring-zed
{
  "ui_font_size": 16,
  "buffer_font_size": 15,
  "theme": {
    "mode": "system",
    "light": "One Light",
    "dark": "One Dark",
  },
}
`;

describe("Zed, Factory Droid, Kimi Code and Nanocoder", () => {
  const cases: Array<{ id: string; original: string; keeps: string[]; adds: string[] }> = [
    {
      id: "zed",
      original: ZED_INITIAL_SETTINGS,
      keeps: ["// Zed settings", '"ui_font_size": 16,', '"dark": "One Dark",'],
      adds: ['"api_url": "http://127.0.0.1:4100/v1"', '"name": "cinnabar/auto"', '"max_tokens": 128000'],
    },
    {
      id: "factory-droid",
      original: '{\n  "autonomyMode": "normal",\n  "customModels": [{ "model": "mine", "provider": "openai" }]\n}\n',
      keeps: ['"autonomyMode": "normal"', '"model": "mine"'],
      adds: ['"provider": "generic-chat-completion-api"', '"baseUrl": "http://127.0.0.1:4100/v1"', "cg-demo-key"],
    },
    {
      id: "kimi-code",
      original: '# mine\ndefault_model = "k3"\n\n[providers."managed:kimi-code"]\ntype = "kimi"\n\n[thinking]\nenabled = true\n',
      keeps: ["# mine", 'default_model = "k3"', '[providers."managed:kimi-code"]', "[thinking]\nenabled = true"],
      adds: [
        '[providers.cinnabargate]\ntype = "openai"\nbase_url = "http://127.0.0.1:4100/v1"\napi_key = "cg-demo-key"',
        '[models.cinnabargate]\nprovider = "cinnabargate"\nmodel = "cinnabar/auto"\nmax_context_size = 128000',
      ],
    },
    {
      id: "nanocoder",
      original: '{ "nanocoder": { "providers": [{ "name": "Ollama", "models": ["qwen3"] }], "retries": {} } }',
      keeps: ['"name": "Ollama"', '"retries": {}'],
      adds: ['"name": "CinnabarGate"', '"baseUrl": "http://127.0.0.1:4100/v1"', "cg-demo-key"],
    },
  ];

  it.each(cases)("$id: preview, apply with .bak, restore, keeping user settings", ({ id, original, keeps, adds }) => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "cg-agents-"));
    try {
      const configurator = new AgentConfigurator(tmpHome);
      const file = configurator.inspect(id).configPath;
      expect(file.startsWith(tmpHome)).toBe(true);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, original, "utf-8");

      const preview = configurator.previewPatch(id, GATEWAY);
      for (const text of [...keeps, ...adds]) expect(preview.after).toContain(text);
      expect(fs.readFileSync(file, "utf-8")).toBe(original);

      const applied = configurator.applyPatch(id, GATEWAY);
      expect(fs.readFileSync(file, "utf-8")).toBe(preview.after);
      expect(fs.readFileSync(applied.backupPath ?? "", "utf-8")).toBe(original);

      configurator.restoreBackup(id);
      expect(fs.readFileSync(file, "utf-8")).toBe(original);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it.each(cases)("$id: patching twice changes nothing, and a new key replaces the old one", ({ id, original }) => {
    for (const start of ["", original]) {
      const once = patch(id, start);
      expect(patch(id, once)).toBe(once);
      if (id !== "zed") {
        const rekeyed = patch(id, once, "cg-second-key");
        expect(rekeyed).toBe(once.replace("cg-demo-key", "cg-second-key"));
      }
    }
  });

  it("never writes the key into Zed settings, which Zed would not read", () => {
    expect(patch("zed", "")).not.toContain("cg-demo-key");
  });

  it("uses each system's documented config path", () => {
    const resolve = (id: string, platform: NodeJS.Platform) => {
      const spec = AGENT_SPECS.find((s) => s.id === id)!;
      return path.relative("/home/me", resolveAgentConfigPath(spec, "/home/me", platform)).split(path.sep).join("/");
    };
    expect(resolve("zed", "linux")).toBe(".config/zed/settings.json");
    expect(resolve("zed", "darwin")).toBe(".config/zed/settings.json");
    expect(resolve("zed", "win32")).toBe("AppData/Roaming/Zed/settings.json");
    expect(resolve("nanocoder", "linux")).toBe(".config/nanocoder/agents.config.json");
    expect(resolve("nanocoder", "darwin")).toBe("Library/Preferences/nanocoder/agents.config.json");
    expect(resolve("claude-code", "win32")).toBe(".claude/settings.json");
  });

  it("keeps Nanocoder's older top-level providers list in use", () => {
    const after = JSON.parse(patch("nanocoder", '{"providers":[{"name":"Ollama"}]}')) as Record<string, unknown[]>;
    expect(after.providers).toHaveLength(2);
    expect(after).not.toHaveProperty("nanocoder");
  });

  it("keeps the values a user tuned in the Kimi Code table and refuses inline tables", () => {
    const tuned = patch("kimi-code", "").replace("max_context_size = 128000", "max_context_size = 32000 # mine");
    expect(patch("kimi-code", tuned)).toBe(tuned);
    expect(() => patch("kimi-code", "providers = {}\n")).toThrow("nothing was changed");
    expect(() => patch("kimi-code", "[providers]\n")).not.toThrow();
  });
});

describe("configs that are not plain JSON", () => {
  it("keeps comments and settings in an existing agent's file", () => {
    const original = '{\n  // my theme\n  "theme": "dark", // keep\n  "env": { "FOO": "1" }\n}\n';
    expect(patch("claude-code", original)).toBe(
      '{\n  // my theme\n  "theme": "dark", // keep\n  "env": { "FOO": "1",\n' +
        '    "ANTHROPIC_BASE_URL": "http://127.0.0.1:4100",\n    "ANTHROPIC_API_KEY": "cg-demo-key"\n  }\n}\n',
    );
  });

  it("refuses a broken file instead of replacing it", () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "cg-agents-"));
    try {
      const configurator = new AgentConfigurator(tmpHome);
      const file = configurator.inspect("claude-code").configPath;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      for (const broken of ['{ "theme": "dark"', '{ "a": 1 "b": 2 }', "[]", "null", "{} {}"]) {
        fs.writeFileSync(file, broken, "utf-8");
        expect(() => configurator.applyPatch("claude-code", GATEWAY)).toThrow("nothing was changed");
        expect(fs.readFileSync(file, "utf-8")).toBe(broken);
        expect(fs.existsSync(`${file}.bak`)).toBe(false);
      }
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it("still rewrites plain JSON the way it did before", () => {
    expect(patch("claude-code", '{"theme":"dark"}')).toBe(
      `${JSON.stringify(
        { theme: "dark", env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:4100", ANTHROPIC_API_KEY: "cg-demo-key" } },
        null,
        2,
      )}\n`,
    );
  });

  it("updateJsonc edits only what changed", () => {
    for (const [before, next, after] of [
      ["{}", { a: 1 }, '{\n  "a": 1\n}'],
      ["{ /* empty */ }", { a: 1 }, '{ /* empty */\n  "a": 1\n}'],
      ['{"a":1}', { a: 1, b: 2 }, '{"a":1,\n  "b": 2\n}'],
      ['{\n\t"a": 1, // one\n}', { a: 1, b: { c: 2 } }, '{\n\t"a": 1, // one\n\t"b": {\n\t\t"c": 2\n\t}\n}'],
      ['{\n  "a": 1 // one\n}', { a: 1, b: 2, c: 3 }, '{\n  "a": 1, // one\n  "b": 2,\n  "c": 3\n}'],
      ['{\r\n  "a": 1\r\n}', { a: 2, b: 2 }, '{\r\n  "a": 2,\r\n  "b": 2\r\n}'],
      ['{"a":1,"b":2,"a":3}', { a: 4, b: 2, c: 5 }, '{"a":1,"b":2,"a":4,\n  "c": 5\n}'],
      ['{"url":"http://x//y","s":"\\"}"}', { url: "z" }, '{"url":"z","s":"\\"}"}'],
    ] as Array<[string, Record<string, unknown>, string]>) {
      expect(updateJsonc(before, next)).toBe(after);
      expect(parseJsonc(after)).toMatchObject(next);
    }
  });
});

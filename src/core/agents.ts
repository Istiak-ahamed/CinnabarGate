import os from "node:os";
import path from "node:path";
import { parseJsonc, updateJsonc } from "./jsonc.js";

export type AgentFormat = "json" | "toml" | "yaml";

export interface AgentSpec {
  id: string;
  name: string;
  format: AgentFormat;
  relativePath: string;
  /** Used instead of relativePath on systems where the agent keeps its config elsewhere. */
  platformPaths?: Partial<Record<NodeJS.Platform, string>>;
  protocol: "openai" | "anthropic";
  notes: string;
}

export const AGENT_SPECS: AgentSpec[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    format: "json",
    relativePath: ".claude/settings.json",
    protocol: "anthropic",
    notes: "Sets ANTHROPIC_BASE_URL and ANTHROPIC_API_KEY env overrides.",
  },
  {
    id: "cline",
    name: "Cline",
    format: "json",
    relativePath: ".cline/config.json",
    protocol: "openai",
    notes: "Configures OpenAI-compatible base URL pointing to CinnabarGate /v1.",
  },
  {
    id: "opencode",
    name: "OpenCode",
    format: "json",
    relativePath: ".config/opencode/opencode.json",
    protocol: "openai",
    notes: "Adds CinnabarGate provider entry under provider.cinnabargate.",
  },
  {
    id: "codex-cli",
    name: "Codex CLI",
    format: "toml",
    relativePath: ".codex/config.toml",
    protocol: "openai",
    notes: "Configures [model_providers.cinnabargate] block.",
  },
  {
    id: "continue",
    name: "Continue",
    format: "json",
    relativePath: ".continue/config.json",
    protocol: "openai",
    notes: "Adds CinnabarGate model entry to models array.",
  },
  {
    id: "aider",
    name: "Aider",
    format: "yaml",
    relativePath: ".aider.conf.yml",
    protocol: "openai",
    notes: "Sets openai-api-base and openai-api-key.",
  },
  {
    id: "goose",
    name: "Goose",
    format: "yaml",
    relativePath: ".config/goose/config.yaml",
    protocol: "openai",
    notes: "Sets OPENAI_HOST and GOOSE_PROVIDER.",
  },
  {
    id: "qwen-code",
    name: "Qwen Code",
    format: "json",
    relativePath: ".qwen/settings.json",
    protocol: "openai",
    notes: "Configures OpenAI-compatible endpoint for Qwen Code.",
  },
  {
    id: "roo-code",
    name: "Roo Code",
    format: "json",
    relativePath: ".roo/config.json",
    protocol: "openai",
    notes: "Configures OpenAI-compatible base URL for Roo Code.",
  },
  {
    id: "kilo-code",
    name: "Kilo Code",
    format: "json",
    relativePath: ".kilo/config.json",
    protocol: "openai",
    notes: "Configures OpenAI-compatible base URL for Kilo Code.",
  },
  {
    id: "crush",
    name: "Crush",
    format: "json",
    relativePath: ".config/crush/crush.json",
    protocol: "openai",
    notes: "Adds cinnabargate provider block for Crush CLI.",
  },
  {
    id: "deepseek-harness",
    name: "DeepSeek Harness",
    format: "json",
    relativePath: ".deepseek-harness/config.json",
    protocol: "openai",
    notes: "Points DeepSeek Harness base_url to CinnabarGate /v1.",
  },
  {
    id: "mimo-code",
    name: "MiMo Code",
    format: "json",
    relativePath: ".mimo/config.json",
    protocol: "openai",
    notes: "Points MiMo Code OpenAI base URL to CinnabarGate /v1.",
  },
  {
    id: "atomcode",
    name: "AtomCode",
    format: "json",
    relativePath: ".atomcode/config.json",
    protocol: "openai",
    notes: "Configures AtomCode to route through CinnabarGate /v1.",
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    format: "json",
    relativePath: ".openclaw/config.json",
    protocol: "openai",
    notes: "Configures OpenClaw OpenAI-compatible gateway.",
  },
  {
    id: "hermes-agent",
    name: "Hermes Agent",
    format: "json",
    relativePath: ".hermes/config.json",
    protocol: "openai",
    notes: "Routes Hermes Agent through CinnabarGate /v1.",
  },
  {
    id: "pi",
    name: "Pi",
    format: "json",
    relativePath: ".pi/config.json",
    protocol: "openai",
    notes: "Configures Pi coding agent to use CinnabarGate /v1.",
  },
  {
    id: "reasonix",
    name: "Reasonix",
    format: "json",
    relativePath: ".reasonix/config.json",
    protocol: "openai",
    notes: "Points Reasonix to CinnabarGate /v1.",
  },
  {
    id: "zcode",
    name: "ZCode",
    format: "json",
    relativePath: ".zcode/config.json",
    protocol: "openai",
    notes: "Points ZCode to CinnabarGate /v1.",
  },
  {
    id: "zero",
    name: "Zero",
    format: "json",
    relativePath: ".zero/config.json",
    protocol: "openai",
    notes: "Points Zero agent to CinnabarGate /v1.",
  },
  {
    id: "cursor",
    name: "Cursor",
    format: "json",
    relativePath: ".cursor/cinnabargate.json",
    protocol: "openai",
    notes: "Requires public URL (tunnel) if Cursor cloud servers call your gateway.",
  },
  {
    // https://zed.dev/docs/ai/use-api-access#openai-compatible
    id: "zed",
    name: "Zed",
    format: "json",
    relativePath: ".config/zed/settings.json",
    platformPaths: { win32: "AppData/Roaming/Zed/settings.json" },
    protocol: "openai",
    notes: "Adds an openai_compatible provider. Zed never reads keys from this file: set CINNABARGATE_API_KEY or paste the key in Zed's LLM provider settings.",
  },
  {
    // https://docs.factory.ai/cli/byok/overview
    id: "factory-droid",
    name: "Factory Droid",
    format: "json",
    relativePath: ".factory/settings.json",
    protocol: "openai",
    notes: "Adds a CinnabarGate entry to customModels. Pick it with /model.",
  },
  {
    // https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/configuration/config-files.md
    id: "kimi-code",
    name: "Kimi Code",
    format: "toml",
    relativePath: ".kimi-code/config.toml",
    protocol: "openai",
    notes: "Adds [providers.cinnabargate] and [models.cinnabargate]. Pick it with /model.",
  },
  {
    // https://github.com/Nano-Collective/nanocoder/blob/main/docs/configuration/index.md
    id: "nanocoder",
    name: "Nanocoder",
    format: "json",
    relativePath: ".config/nanocoder/agents.config.json",
    platformPaths: {
      darwin: "Library/Preferences/nanocoder/agents.config.json",
      win32: "AppData/Roaming/nanocoder/agents.config.json",
    },
    protocol: "openai",
    notes: "Adds a CinnabarGate entry to nanocoder.providers.",
  },
];

export function resolveAgentConfigPath(
  spec: AgentSpec,
  homeDir = os.homedir(),
  platform: NodeJS.Platform = process.platform,
): string {
  return path.join(homeDir, spec.platformPaths?.[platform] ?? spec.relativePath);
}

// Zed and Kimi Code require a context size. The gateway picks the model per request, so
// this is a common size rather than a measured one.
const CONTEXT_TOKENS = 128000;

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Replaces the entry whose `key` matches, or appends the entry. Other entries are kept. */
function upsertEntry(list: unknown, key: string, entry: Record<string, unknown>): unknown[] {
  const entries: unknown[] = Array.isArray(list) ? [...list] : [];
  const index = entries.findIndex((e) => asObject(e)[key] === entry[key]);
  if (index < 0) return [...entries, entry];
  entries[index] = { ...asObject(entries[index]), ...entry };
  return entries;
}

/** Sets `values` in one TOML table, adding the table if needed. `defaults` never overwrite. */
function upsertTomlTable(
  content: string,
  table: string,
  values: Record<string, string>,
  defaults: Record<string, string> = {},
): string {
  const lines = content.split("\n");
  const start = lines.findIndex((l) => l.replace(/#.*/, "").trim() === `[${table}]`);
  if (start < 0) {
    const body = Object.entries({ ...values, ...defaults }).map(([k, v]) => `${k} = ${v}`);
    const prefix = content.trim() ? `${content.trimEnd()}\n\n` : "";
    return `${prefix}${[`[${table}]`, ...body].join("\n")}\n`;
  }
  const next = lines.findIndex((l, i) => i > start && /^\s*\[.*\]\s*(#.*)?$/.test(l));
  const section = lines.slice(start, next < 0 ? undefined : next);
  for (const [key, value] of Object.entries({ ...defaults, ...values })) {
    const at = section.findIndex((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
    if (at < 0) section.splice(1, 0, `${key} = ${value}`);
    else if (key in values) section[at] = `${key} = ${value}`;
  }
  lines.splice(start, next < 0 ? lines.length - start : next - start, ...section);
  return lines.join("\n");
}

/** Sets top-level keys in a YAML file and leaves every other line as it is. */
function upsertYamlKeys(content: string, values: Record<string, string>, agent: string): string {
  const scalar = (value: string) => (/^[\w./:@-]+$/.test(value) ? value : JSON.stringify(value));
  const entries = Object.entries(values);
  if (!content.trim()) {
    return ["# Managed by CinnabarGate", ...entries.map(([key, value]) => `${key}: ${scalar(value)}`), ""].join("\n");
  }
  if (/^\s*[{[]/.test(content)) {
    throw new Error(`${agent} config uses inline YAML ({...}). Write it as one key per line first; nothing was changed.`);
  }

  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  for (const [key, value] of entries) {
    const isKey = new RegExp(`^(?:${key}|"${key}"|'${key}')\\s*:(?:\\s|$)`);
    const at = lines.findIndex((line) => isKey.test(line));
    if (at < 0) {
      // Before trailing blank lines, so repeated patches do not add more of them.
      let end = lines.length;
      while (end > 0 && lines[end - 1].trim() === "") end -= 1;
      lines.splice(end, 0, `${key}: ${scalar(value)}`);
      continue;
    }
    // The old value may continue on indented lines, or as a list at the same indent.
    let next = at + 1;
    while (next < lines.length && /^(?:\s+\S|- )/.test(lines[next])) next += 1;
    // A "#" inside quotes belongs to the old value, which may be a secret, so it is not kept.
    const comment = next === at + 1 ? (/^[^"'#]*?(\s+#.*)$/.exec(lines[at])?.[1] ?? "") : "";
    lines.splice(at, next - at, `${key}: ${scalar(value)}${comment}`);
  }
  return lines.join(eol).replace(/(?:\r?\n)*$/, eol);
}

export function generatePatchedConfig(
  spec: AgentSpec,
  currentContent: string,
  gatewayUrl: string,
  apiKey: string,
  model = "cinnabar/auto",
): string {
  const base = gatewayUrl.replace(/\/+$/, "");
  const v1 = `${base}/v1`;
  const safeKey = apiKey.trim() || "cg-replace-with-virtual-key";

  if (spec.format === "json") {
    let data: Record<string, unknown> = {};
    let hasComments = false;
    if (currentContent.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(currentContent);
      } catch {
        try {
          parsed = parseJsonc(currentContent);
          hasComments = true;
        } catch {
          parsed = undefined;
        }
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`${spec.name} config is not a valid JSON object. Fix the file first; nothing was changed.`);
      }
      data = parsed as Record<string, unknown>;
    }

    switch (spec.id) {
      case "claude-code": {
        const env = (data.env && typeof data.env === "object" ? data.env : {}) as Record<
          string,
          unknown
        >;
        data.env = {
          ...env,
          ANTHROPIC_BASE_URL: base,
          ANTHROPIC_API_KEY: safeKey,
        };
        break;
      }
      case "opencode": {
        const providers = (
          data.provider && typeof data.provider === "object" ? data.provider : {}
        ) as Record<string, unknown>;
        data.provider = {
          ...providers,
          cinnabargate: {
            npm: "@ai-sdk/openai-compatible",
            name: "CinnabarGate",
            options: { baseURL: v1, apiKey: safeKey },
            models: { [model]: { name: model } },
          },
        };
        break;
      }
      case "continue": {
        const models = Array.isArray(data.models) ? [...data.models] : [];
        const filtered = models.filter(
          (m) => !(m && typeof m === "object" && (m as Record<string, unknown>).title === "CinnabarGate"),
        );
        filtered.unshift({
          title: "CinnabarGate",
          provider: "openai",
          model,
          apiBase: v1,
          apiKey: safeKey,
        });
        data.models = filtered;
        break;
      }
      case "crush": {
        const providers = (
          data.providers && typeof data.providers === "object" ? data.providers : {}
        ) as Record<string, unknown>;
        data.providers = {
          ...providers,
          cinnabargate: {
            type: "openai",
            base_url: v1,
            api_key: safeKey,
          },
        };
        break;
      }
      case "zed": {
        const languageModels = asObject(data.language_models);
        const compatible = asObject(languageModels.openai_compatible);
        const provider = asObject(compatible.cinnabargate);
        data.language_models = {
          ...languageModels,
          openai_compatible: {
            ...compatible,
            cinnabargate: {
              ...provider,
              api_url: v1,
              available_models: upsertEntry(provider.available_models, "name", {
                name: model,
                display_name: "CinnabarGate",
                max_tokens: CONTEXT_TOKENS,
              }),
            },
          },
        };
        break;
      }
      case "factory-droid": {
        data.customModels = upsertEntry(data.customModels, "id", {
          id: "custom:cinnabargate",
          model,
          displayName: "CinnabarGate",
          baseUrl: v1,
          apiKey: safeKey,
          provider: "generic-chat-completion-api",
        });
        break;
      }
      case "nanocoder": {
        const entry = { name: "CinnabarGate", baseUrl: v1, apiKey: safeKey, models: [model] };
        const nanocoder = asObject(data.nanocoder);
        // Nanocoder ignores the older top-level list once nanocoder.providers exists, so
        // adding that key would hide the providers the user already has.
        if (Array.isArray(data.providers) && !Array.isArray(nanocoder.providers)) {
          data.providers = upsertEntry(data.providers, "name", entry);
        } else {
          data.nanocoder = { ...nanocoder, providers: upsertEntry(nanocoder.providers, "name", entry) };
        }
        break;
      }
      default: {
        data.apiProvider = "openai";
        data.baseUrl = v1;
        data.base_url = v1;
        data.apiKey = safeKey;
        data.model = model;
        break;
      }
    }

    return hasComments ? updateJsonc(currentContent, data) : `${JSON.stringify(data, null, 2)}\n`;
  }

  if (spec.id === "kimi-code") {
    // TOML does not allow [providers.x] after "providers = {...}" or "providers.y = ...".
    const rootKeys = currentContent.split(/^\s*\[/m)[0];
    if (/^\s*(providers|models)\b[^\n=]*=/m.test(rootKeys)) {
      throw new Error("Kimi Code config sets providers or models inline. Move them to [tables] first; nothing was changed.");
    }
    const withProvider = upsertTomlTable(currentContent, "providers.cinnabargate", {
      type: '"openai"',
      base_url: JSON.stringify(v1),
      api_key: JSON.stringify(safeKey),
    });
    return upsertTomlTable(
      withProvider,
      "models.cinnabargate",
      { provider: '"cinnabargate"', model: JSON.stringify(model) },
      { max_context_size: String(CONTEXT_TOKENS), capabilities: '["tool_use"]' },
    );
  }

  if (spec.format === "toml") {
    const block = [
      `[model_providers.cinnabargate]`,
      `name = "CinnabarGate"`,
      `base_url = "${v1}"`,
      `env_key = "CINNABARGATE_API_KEY"`,
      // Codex removed "chat" and refuses to start when its config contains it.
      `wire_api = "responses"`,
    ].join("\n");
    const marker = "[model_providers.cinnabargate]";
    if (currentContent.includes(marker)) {
      return currentContent.replace(/\[model_providers\.cinnabargate\][\s\S]*?(?=\n\[|$)/, block);
    }
    const prefix = currentContent.trim().length > 0 ? `${currentContent.trimEnd()}\n\n` : "";
    return `${prefix}${block}\n`;
  }

  // YAML format (aider, goose)
  return upsertYamlKeys(
    currentContent,
    spec.id === "aider"
      ? { "openai-api-base": v1, "openai-api-key": safeKey, model: `openai/${model}` }
      : {
          GOOSE_PROVIDER: "openai",
          OPENAI_HOST: base,
          OPENAI_BASE_PATH: "v1/chat/completions",
          GOOSE_MODEL: model,
        },
    spec.name,
  );
}

export interface DiffLine {
  type: "same" | "add" | "remove";
  text: string;
}

export function buildLineDiff(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const out: DiffLine[] = [];
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === right) {
      if (left !== undefined) out.push({ type: "same", text: left });
    } else {
      if (left !== undefined) out.push({ type: "remove", text: left });
      if (right !== undefined) out.push({ type: "add", text: right });
    }
  }
  return out;
}

import os from "node:os";
import path from "node:path";

export type AgentFormat = "json" | "toml" | "yaml";

export interface AgentSpec {
  id: string;
  name: string;
  format: AgentFormat;
  relativePath: string;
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
];

export function resolveAgentConfigPath(spec: AgentSpec, homeDir = os.homedir()): string {
  return path.join(homeDir, spec.relativePath);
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
    if (currentContent.trim()) {
      try {
        data = JSON.parse(currentContent) as Record<string, unknown>;
      } catch {
        data = {};
      }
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
      default: {
        data.apiProvider = "openai";
        data.baseUrl = v1;
        data.base_url = v1;
        data.apiKey = safeKey;
        data.model = model;
        break;
      }
    }

    return `${JSON.stringify(data, null, 2)}\n`;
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
  if (spec.id === "aider") {
    const lines = [
      "# Managed by CinnabarGate",
      `openai-api-base: ${v1}`,
      `openai-api-key: ${safeKey}`,
      `model: openai/${model}`,
    ];
    return `${lines.join("\n")}\n`;
  }

  const lines = [
    "# Managed by CinnabarGate",
    `GOOSE_PROVIDER: openai`,
    `OPENAI_HOST: ${base}`,
    `OPENAI_BASE_PATH: v1/chat/completions`,
    `GOOSE_MODEL: ${model}`,
  ];
  return `${lines.join("\n")}\n`;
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

export interface DetectedKeyImport {
  providerId: string;
  label: string;
  apiKey: string;
  maskedKey: string;
  source: string;
}

const ENV_KEY_MAP: Array<{ pattern: RegExp; providerId: string }> = [
  { pattern: /^GROQ_API_KEY/i, providerId: "groq" },
  { pattern: /^CEREBRAS_API_KEY/i, providerId: "cerebras" },
  { pattern: /^(GEMINI|GOOGLE)_API_KEY/i, providerId: "gemini" },
  { pattern: /^OPENROUTER_API_KEY/i, providerId: "openrouter" },
  { pattern: /^MISTRAL_API_KEY/i, providerId: "mistral" },
  { pattern: /^COHERE_API_KEY/i, providerId: "cohere" },
  { pattern: /^(HF|HUGGINGFACE)_(TOKEN|API_KEY)/i, providerId: "huggingface" },
  { pattern: /^OPENAI_API_KEY/i, providerId: "openai" },
  { pattern: /^ANTHROPIC_API_KEY/i, providerId: "anthropic" },
  { pattern: /^DEEPSEEK_API_KEY/i, providerId: "deepseek" },
  { pattern: /^XAI_API_KEY/i, providerId: "xai" },
  { pattern: /^TOGETHER_API_KEY/i, providerId: "together" },
  { pattern: /^FIREWORKS_API_KEY/i, providerId: "fireworks" },
  { pattern: /^NVIDIA_API_KEY/i, providerId: "nvidia-nim" },
  { pattern: /^SAMBANOVA_API_KEY/i, providerId: "sambanova" },
  { pattern: /^SILICONFLOW_API_KEY/i, providerId: "siliconflow" },
  { pattern: /^TAVILY_API_KEY/i, providerId: "tavily" },
  { pattern: /^EXA_API_KEY/i, providerId: "exa-search" },
  { pattern: /^FIRECRAWL_API_KEY/i, providerId: "firecrawl" },
  { pattern: /^BRAVE_API_KEY/i, providerId: "brave-search" },
  { pattern: /^LINKUP_API_KEY/i, providerId: "linkup" },
];

function mask(secret: string): string {
  const t = secret.trim();
  if (t.length <= 8) return "••••••••";
  return `${t.slice(0, 4)}…${t.slice(-4)}`;
}

function guessProviderFromKeyName(name: string): string {
  for (const rule of ENV_KEY_MAP) {
    if (rule.pattern.test(name)) return rule.providerId;
  }
  return name.toLowerCase().replace(/_api_key$/i, "").replace(/_/g, "-") || "custom";
}

/**
 * Parses `.env`, `.json`, `.jsonc`, `.csv`, `.md`, or `.txt` content into
 * previewable provider key candidates without committing anything yet.
 */
export function parseKeyImportText(content: string, filename = "import.txt"): DetectedKeyImport[] {
  const trimmed = content.trim();
  if (!trimmed) return [];
  const lower = filename.toLowerCase();
  const out: DetectedKeyImport[] = [];

  if (lower.endsWith(".json") || lower.endsWith(".jsonc")) {
    const stripped = trimmed.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    try {
      const parsed = JSON.parse(stripped) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") {
            const rec = item as Record<string, unknown>;
            const apiKey = String(rec.apiKey ?? rec.key ?? "").trim();
            const providerId = String(rec.providerId ?? rec.provider ?? "").trim();
            if (apiKey && providerId) {
              out.push({
                providerId,
                label: String(rec.label ?? "import"),
                apiKey,
                maskedKey: mask(apiKey),
                source: filename,
              });
            }
          }
        }
        return out;
      }
      if (parsed && typeof parsed === "object") {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === "string" && v.trim().length > 6) {
            out.push({
              providerId: guessProviderFromKeyName(k),
              label: k,
              apiKey: v.trim(),
              maskedKey: mask(v.trim()),
              source: filename,
            });
          }
        }
        return out;
      }
    } catch {
      // Fall through to line-based parsing
    }
  }

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    // CSV: providerId,apiKey[,label]
    if (lower.endsWith(".csv") && line.includes(",")) {
      const [p, k, l] = line.split(",").map((s) => s.trim().replace(/^["']|["']$/g, ""));
      if (p && k && !/^provider/i.test(p)) {
        out.push({
          providerId: p,
          label: l || "csv-import",
          apiKey: k,
          maskedKey: mask(k),
          source: filename,
        });
      }
      continue;
    }

    // ENV: KEY=value
    const eqIdx = line.indexOf("=");
    if (eqIdx > 0) {
      // Shell profiles write `export NAME=value`, and .env files allow a comment after the value.
      const name = line.slice(0, eqIdx).trim().replace(/^export\s+/, "");
      const value = line
        .slice(eqIdx + 1)
        .trim()
        .replace(/\s+#.*$/, "")
        .replace(/^["']|["']$/g, "");
      if (value.length > 6 && !value.includes(" ")) {
        out.push({
          providerId: guessProviderFromKeyName(name),
          label: name,
          apiKey: value,
          maskedKey: mask(value),
          source: filename,
        });
      }
    }
  }

  return out;
}

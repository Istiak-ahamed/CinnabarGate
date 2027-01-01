import fs from "node:fs";
import { z } from "zod";
import {
  EXTRA_CATALOG_MODELS,
  EXTRA_FREELLMAPI_PROVIDERS,
  EXTRA_OPENROUTER_FREE_MODELS,
} from "./catalog-extra.js";

export const ProviderGroupSchema = z.enum(["keyless", "free", "paid", "custom", "search"]);
export type ProviderGroup = z.infer<typeof ProviderGroupSchema>;

export const ProviderProtocolSchema = z.enum(["openai", "anthropic"]);
export type ProviderProtocol = z.infer<typeof ProviderProtocolSchema>;

export const EndpointVerificationSchema = z.enum([
  "verified_open",
  "verified_auth_gated",
  "unverified",
  "dead",
]);
export type EndpointVerification = z.infer<typeof EndpointVerificationSchema>;

export const ValidationStatusSchema = z.enum([
  "online",
  "auth_required",
  "auth_invalid",
  "unreachable",
  "error",
]);
export type ValidationStatus = z.infer<typeof ValidationStatusSchema>;

export const ModelQuotaSpecSchema = z.object({
  id: z.string().min(1),
  contextWindow: z.number().int().positive().nullable().default(null),
  /** Published monthly token allowance; null when dynamic, rate-only, or unpublished. */
  monthlyTokenLimit: z.number().int().nonnegative().nullable().default(null),
  rpm: z.number().int().positive().nullable().default(null),
  rpd: z.number().int().positive().nullable().default(null),
  modality: z.enum(["chat", "embeddings", "search", "audio", "decision"]).default("chat"),
  quotaSource: z.string().default("unpublished"),
});
export type ModelQuotaSpec = z.infer<typeof ModelQuotaSpecSchema>;

export const ProviderPresetSchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9][a-z0-9-_]*$/),
  name: z.string().min(1),
  group: ProviderGroupSchema,
  protocol: ProviderProtocolSchema.default("openai"),
  baseUrl: z.string().url(),
  modelsPath: z.string().min(1).default("/models"),
  chatPath: z.string().min(1).default("/chat/completions"),
  requiresKey: z.boolean(),
  verification: EndpointVerificationSchema,
  lastHttpCode: z.number().int().optional(),
  docsUrl: z.string().url().optional(),
  notes: z.string().optional(),
  authHint: z.string().optional(),
  quotaLabel: z.string().optional(),
  capabilities: z
    .object({
      vision: z.boolean().default(false),
      tools: z.boolean().default(false),
    })
    .optional(),
  models: z.array(ModelQuotaSpecSchema).default([]),
  isCustom: z.boolean().default(false),
});
export type ProviderPreset = z.infer<typeof ProviderPresetSchema>;

export const UserProviderEntrySchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9][a-z0-9-_]*$/),
  name: z.string().min(1),
  group: ProviderGroupSchema.default("custom"),
  protocol: ProviderProtocolSchema.default("openai"),
  baseUrl: z.string().url(),
  modelsUrl: z.string().url().optional(),
  modelsPath: z.string().min(1).default("/models"),
  chatPath: z.string().min(1).default("/chat/completions"),
  authType: z.enum(["bearer", "x-api-key", "none"]).default("bearer"),
  quotaLabel: z.string().optional(),
  monthlyTokenLimit: z.number().int().nonnegative().nullable().optional(),
  rpm: z.number().int().positive().nullable().optional(),
  rpd: z.number().int().positive().nullable().optional(),
  models: z.array(z.union([z.string(), ModelQuotaSpecSchema])).default([]),
});
export type UserProviderEntry = z.infer<typeof UserProviderEntrySchema>;

export function loadUserProvidersFromFile(filePath: string): {
  providers: ProviderPreset[];
  error: string | null;
} {
  if (!fs.existsSync(filePath)) return { providers: [], error: null };
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as unknown;
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { providers?: unknown }).providers)
        ? (raw as { providers: unknown[] }).providers
        : [];
    const parsed: ProviderPreset[] = [];
    for (const item of list) {
      const entry = UserProviderEntrySchema.parse(item);
      parsed.push({
        id: entry.id,
        name: entry.name,
        group: entry.group,
        protocol: entry.protocol,
        baseUrl: entry.baseUrl.replace(/\/+$/, ""),
        modelsPath: entry.modelsPath,
        chatPath: entry.chatPath,
        requiresKey: entry.authType !== "none",
        verification: "unverified",
        quotaLabel: entry.quotaLabel,
        notes: "Loaded from providers.user.json",
        models: entry.models.map((m) =>
          typeof m === "string"
            ? {
                id: m,
                contextWindow: null,
                monthlyTokenLimit: entry.monthlyTokenLimit ?? null,
                rpm: entry.rpm ?? null,
                rpd: entry.rpd ?? null,
                modality: entry.group === "search" ? "search" : "chat",
                quotaSource: entry.quotaLabel ?? "providers.user.json",
              }
            : m,
        ),
        isCustom: true,
      });
    }
    return { providers: parsed, error: null };
  } catch (err) {
    return {
      providers: [],
      error: err instanceof Error ? err.message : "Invalid providers.user.json",
    };
  }
}

export const CustomProviderInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9][a-z0-9-_]*$/, "ID must be lowercase alphanumeric, hyphens, or underscores"),
  name: z.string().trim().min(1).max(80),
  protocol: ProviderProtocolSchema.default("openai"),
  baseUrl: z
    .string()
    .trim()
    .url()
    .refine((val) => val.startsWith("http://") || val.startsWith("https://"), {
      message: "baseUrl must use http:// or https://",
    }),
  modelsPath: z.string().trim().min(1).default("/models"),
  chatPath: z.string().trim().min(1).default("/chat/completions"),
  requiresKey: z.boolean().default(true),
  notes: z.string().max(240).optional(),
});
export type CustomProviderInput = z.infer<typeof CustomProviderInputSchema>;

export interface ValidationResult {
  providerId: string;
  ok: boolean;
  status: ValidationStatus;
  statusCode: number | null;
  latencyMs: number;
  modelCount: number;
  models: string[];
  checkedUrl: string;
  checkedAt: string;
  error?: string;
}

export interface MonthlyTokenBudget {
  totalMonthlyTokens: number;
  enabledProviderCount: number;
  enabledModelCount: number;
  publishedQuotaModels: number;
  byProvider: Array<{
    providerId: string;
    name: string;
    group: ProviderGroup;
    monthlyTokens: number;
    modelCount: number;
    reason: "keyless" | "key_configured";
  }>;
}

/**
 * Provider lineup cross-checked against live endpoint probes (2026-12-22) and
 * tashfeenahmed/freellmapi (read-only audit in E:\Tools\research-repos\freellmapi).
 *
 * Quota integrity rule:
 * - Only clearly published/documented limits are entered in `monthlyTokenLimit`.
 * - Dynamic, credit-based, or unpublished quotas stay `null` ("unpublished").
 * - Dead/retired providers (e.g., GitHub Models free tier, Auray) are excluded.
 */
export const PROVIDER_PRESETS: ProviderPreset[] = (() => {
  const base: ProviderPreset[] = [
  // ---- Group 1: Keyless / Local ----
  {
    id: "pollinations",
    name: "Pollinations AI",
    group: "keyless",
    protocol: "openai",
    baseUrl: "https://text.pollinations.ai/openai",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: false,
    verification: "verified_open",
    lastHttpCode: 200,
    docsUrl: "https://pollinations.ai",
    authHint: "none",
    notes: "Public OpenAI-compatible endpoint; live-verified chat completion without API key.",
    models: [
      {
        id: "openai-fast",
        contextWindow: 128_000,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "chat",
        quotaSource: "unpublished (public keyless rate-limited)",
      },
    ],
    isCustom: false,
  },
  {
    id: "aihorde",
    name: "AI Horde (OpenAI Proxy)",
    group: "keyless",
    protocol: "openai",
    baseUrl: "https://oai.aihorde.net/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: false,
    verification: "unverified",
    docsUrl: "https://aihorde.net",
    authHint: "optional-kudos-key",
    notes: "Community-distributed inference proxy; anonymous key `0000000000` accepted.",
    models: [
      {
        id: "koboldcpp/default",
        contextWindow: null,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "chat",
        quotaSource: "unpublished (community kudos queue)",
      },
    ],
    isCustom: false,
  },
  {
    id: "ollama-local",
    name: "Ollama (Local)",
    group: "keyless",
    protocol: "openai",
    baseUrl: "http://127.0.0.1:11434/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: false,
    verification: "unverified",
    docsUrl: "https://ollama.com",
    authHint: "none (local daemon)",
    notes: "Requires local Ollama daemon running on port 11434.",
    models: [],
    isCustom: false,
  },
  {
    id: "lmstudio-local",
    name: "LM Studio (Local)",
    group: "keyless",
    protocol: "openai",
    baseUrl: "http://127.0.0.1:1234/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: false,
    verification: "unverified",
    docsUrl: "https://lmstudio.ai",
    authHint: "none (local daemon)",
    notes: "Requires local LM Studio server running on port 1234.",
    models: [],
    isCustom: false,
  },
  {
    id: "vllm-local",
    name: "vLLM / llama.cpp (Local)",
    group: "keyless",
    protocol: "openai",
    baseUrl: "http://127.0.0.1:8000/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: false,
    verification: "unverified",
    authHint: "none (local server)",
    notes: "Local OpenAI-compatible inference server on port 8000.",
    models: [],
    isCustom: false,
  },

  // ---- Group 2: Free-Tier Presets ----
  {
    id: "groq",
    name: "Groq",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_auth_gated",
    lastHttpCode: 401,
    docsUrl: "https://console.groq.com/docs/rate-limits",
    authHint: "bearer",
    notes: "Ultra-fast LPU inference. Published free tier limits per model.",
    models: [
      {
        id: "llama-3.3-70b-versatile",
        contextWindow: 128_000,
        monthlyTokenLimit: 3_000_000, // 100K TPD × 30 days (Groq Developer Free Tier)
        rpm: 30,
        rpd: 1_000,
        modality: "chat",
        quotaSource: "Groq published free tier (100K TPD × 30)",
      },
      {
        id: "llama-3.1-8b-instant",
        contextWindow: 128_000,
        monthlyTokenLimit: 15_000_000, // 500K TPD × 30 days
        rpm: 30,
        rpd: 14_400,
        modality: "chat",
        quotaSource: "Groq published free tier (500K TPD × 30)",
      },
      {
        id: "openai/gpt-oss-120b",
        contextWindow: 128_000,
        monthlyTokenLimit: null,
        rpm: 30,
        rpd: 1_000,
        modality: "chat",
        quotaSource: "rate-limited (check Groq console)",
      },
    ],
    isCustom: false,
  },
  {
    id: "cerebras",
    name: "Cerebras",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.cerebras.ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_auth_gated",
    lastHttpCode: 403,
    docsUrl: "https://inference-docs.cerebras.ai",
    authHint: "bearer",
    notes: "High-throughput WSE inference; HTTP 403 unauthenticated.",
    models: [
      {
        id: "llama-3.3-70b",
        contextWindow: 128_000,
        monthlyTokenLimit: 30_000_000, // 1M TPD × 30 days (published free tier)
        rpm: 30,
        rpd: 14_400,
        modality: "chat",
        quotaSource: "Cerebras published free tier (1M TPD × 30)",
      },
      {
        id: "qwen-3-32b",
        contextWindow: 128_000,
        monthlyTokenLimit: 30_000_000,
        rpm: 30,
        rpd: 14_400,
        modality: "chat",
        quotaSource: "Cerebras published free tier (1M TPD × 30)",
      },
    ],
    isCustom: false,
  },
  {
    id: "gemini",
    name: "Google Gemini (OpenAI Compat)",
    group: "free",
    protocol: "openai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://ai.google.dev/gemini-api/docs/openai",
    authHint: "bearer",
    notes: "Google AI Studio free tier; API key required.",
    models: [
      {
        id: "gemini-3.5-flash-lite",
        contextWindow: null,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "chat",
        quotaSource: "rate-limited (Google AI Studio free tier)",
      },
      {
        id: "gemini-3.8-flash",
        contextWindow: null,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "chat",
        quotaSource: "rate-limited (Google AI Studio free tier)",
      },
    ],
    isCustom: false,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    group: "free",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_open",
    lastHttpCode: 200,
    docsUrl: "https://openrouter.ai/docs",
    authHint: "bearer",
    notes: "Public /models catalog (488 live models on 2026-12-22); `:free` models require key.",
    models: [
      {
        id: "meta-llama/llama-3.3-70b-instruct:free",
        contextWindow: 128_000,
        monthlyTokenLimit: null,
        rpm: 20,
        rpd: 50,
        modality: "chat",
        quotaSource: "OpenRouter free-model RPD limit (50 req/day without credits)",
      },
    ],
    isCustom: false,
  },
  {
    id: "mistral",
    name: "Mistral AI",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_auth_gated",
    lastHttpCode: 401,
    docsUrl: "https://docs.mistral.ai",
    authHint: "bearer",
    notes: "Experiment/free tier available; API key required.",
    models: [
      {
        id: "mistral-small-latest",
        contextWindow: 128_000,
        monthlyTokenLimit: null,
        rpm: 60,
        rpd: null,
        modality: "chat",
        quotaSource: "Mistral Experiment tier (RPM-capped, phone verification)",
      },
      {
        id: "codestral-latest",
        contextWindow: 256_000,
        monthlyTokenLimit: null,
        rpm: 60,
        rpd: null,
        modality: "chat",
        quotaSource: "Mistral Experiment tier",
      },
    ],
    isCustom: false,
  },
  {
    id: "cohere",
    name: "Cohere (OpenAI Compat)",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.cohere.ai/compatibility/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.cohere.com",
    authHint: "bearer",
    notes: "Trial API key offers 1,000 calls/month across Command & Embed models.",
    models: [
      {
        id: "command-a-03-2025",
        contextWindow: 256_000,
        monthlyTokenLimit: null,
        rpm: 20,
        rpd: null,
        modality: "chat",
        quotaSource: "Cohere trial tier (1,000 calls/month)",
      },
    ],
    isCustom: false,
  },
  {
    id: "huggingface",
    name: "Hugging Face Router",
    group: "free",
    protocol: "openai",
    baseUrl: "https://router.huggingface.co/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_open",
    lastHttpCode: 200,
    docsUrl: "https://huggingface.co/docs/inference-providers",
    authHint: "bearer",
    notes: "Public /models listing (110 live models on 2026-12-22); HF token required for chat.",
    models: [],
    isCustom: false,
  },
  {
    id: "kilo",
    name: "Kilo AI Gateway",
    group: "free",
    protocol: "openai",
    baseUrl: "https://ai-gateway.kilo.ai/api/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_open",
    lastHttpCode: 200,
    docsUrl: "https://kilo.ai",
    authHint: "bearer",
    notes: "Public /models endpoint verified live (HTTP 200).",
    models: [],
    isCustom: false,
  },
  {
    id: "cloudflare-ai",
    name: "Cloudflare Workers AI",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://developers.cloudflare.com/workers-ai",
    authHint: "bearer (replace ACCOUNT_ID)",
    notes: "10,000 neurons/day free tier; configure account ID in Custom URL or override.",
    models: [
      {
        id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        contextWindow: 128_000,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "chat",
        quotaSource: "Cloudflare 10K neurons/day free allocation",
      },
    ],
    isCustom: false,
  },
  {
    id: "freeinference",
    name: "FreeInference",
    group: "free",
    protocol: "openai",
    baseUrl: "https://freeinference.org/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://doc.freeinference.org",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog.",
    models: [],
    isCustom: false,
  },
  {
    id: "freemodel",
    name: "FreeModel",
    group: "free",
    protocol: "openai",
    baseUrl: "https://freemodel.in/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://freemodel.in",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog.",
    models: [],
    isCustom: false,
  },
  {
    id: "electronhub",
    name: "ElectronHub",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.electronhub.ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog; shared wallet free grant.",
    models: [],
    isCustom: false,
  },
  {
    id: "airforce",
    name: "Api.Airforce",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.airforce/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog.",
    models: [],
    isCustom: false,
  },
  {
    id: "nvidia-nim",
    name: "NVIDIA NIM",
    group: "free",
    protocol: "openai",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://build.nvidia.com",
    authHint: "bearer",
    notes: "Developer free credits available on build.nvidia.com.",
    models: [],
    isCustom: false,
  },
  {
    id: "sambanova",
    name: "SambaNova Cloud",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.sambanova.ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.sambanova.ai",
    authHint: "bearer",
    notes: "Free tier available with API key.",
    models: [],
    isCustom: false,
  },
  {
    id: "siliconflow",
    name: "SiliconFlow",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.siliconflow.cn/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.siliconflow.cn",
    authHint: "bearer",
    notes: "OpenAI-compatible router with free starter models.",
    models: [],
    isCustom: false,
  },
  {
    id: "b-ai",
    name: "B.AI",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.b.ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog.",
    models: [],
    isCustom: false,
  },
  {
    id: "clod",
    name: "CLōD",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.clod.io/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog.",
    models: [],
    isCustom: false,
  },
  {
    id: "blockrun",
    name: "BlockRun",
    group: "free",
    protocol: "openai",
    baseUrl: "https://api.blockrun.ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog.",
    models: [],
    isCustom: false,
  },
  {
    id: "dreamprompting",
    name: "DreamPrompting",
    group: "free",
    protocol: "openai",
    baseUrl: "https://dreamprompting.com/api/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI catalog.",
    models: [],
    isCustom: false,
  },
  // ---- Group 4: Search Providers (unified /v1/search) ----
  {
    id: "tavily",
    name: "Tavily Search",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.tavily.com",
    modelsPath: "/search",
    chatPath: "/search",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.tavily.com",
    authHint: "api_key",
    quotaLabel: "1,000 searches/month",
    notes: "AI-optimized web search API cross-checked from FreeLLMAPI.",
    models: [
      {
        id: "tavily-search",
        contextWindow: null,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "search",
        quotaSource: "Tavily free tier (1,000 searches/month)",
      },
    ],
    isCustom: false,
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.firecrawl.dev/v2",
    modelsPath: "/search",
    chatPath: "/search",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.firecrawl.dev",
    authHint: "bearer",
    quotaLabel: "free starter credits",
    notes: "Search & web scrape provider cross-checked from FreeLLMAPI.",
    models: [
      {
        id: "firecrawl-search",
        contextWindow: null,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "search",
        quotaSource: "Firecrawl free credits",
      },
    ],
    isCustom: false,
  },
  {
    id: "linkup",
    name: "Linkup Search",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.linkup.so/v1",
    modelsPath: "/search",
    chatPath: "/search",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    quotaLabel: "free starter credits",
    notes: "Cross-checked from FreeLLMAPI.",
    models: [],
    isCustom: false,
  },
  {
    id: "parallel",
    name: "Parallel Search",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.parallel.ai/v1",
    modelsPath: "/search",
    chatPath: "/search",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI.",
    models: [],
    isCustom: false,
  },
  {
    id: "serpsearch",
    name: "SerpSearch",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.serpsearch.com/api/v1",
    modelsPath: "/search",
    chatPath: "/search",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI.",
    models: [],
    isCustom: false,
  },
  {
    id: "keenable",
    name: "Keenable Search",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.keenable.ai/v1",
    modelsPath: "/search",
    chatPath: "/search",
    requiresKey: true,
    verification: "unverified",
    authHint: "bearer",
    notes: "Cross-checked from FreeLLMAPI.",
    models: [],
    isCustom: false,
  },
  {
    id: "brave-search",
    name: "Brave Search API",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.search.brave.com/res/v1",
    modelsPath: "/web/search",
    chatPath: "/web/search",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://brave.com/search/api/",
    authHint: "X-Subscription-Token",
    quotaLabel: "2,000 queries/month",
    notes: "Search-only provider for `:online` grounding; 2,000 queries/month free tier.",
    models: [
      {
        id: "brave-web-search",
        contextWindow: null,
        monthlyTokenLimit: null,
        rpm: 60,
        rpd: null,
        modality: "search",
        quotaSource: "Brave Search Free (2,000 queries/month)",
      },
    ],
    isCustom: false,
  },
  {
    id: "exa-search",
    name: "Exa Search API",
    group: "search",
    protocol: "openai",
    baseUrl: "https://api.exa.ai",
    modelsPath: "/search",
    chatPath: "/search",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.exa.ai",
    authHint: "x-api-key",
    quotaLabel: "free starter credits",
    notes: "Search-only provider cross-checked from FreeLLMAPI.",
    models: [
      {
        id: "exa-search",
        contextWindow: null,
        monthlyTokenLimit: null,
        rpm: null,
        rpd: null,
        modality: "search",
        quotaSource: "unpublished (credit grant)",
      },
    ],
    isCustom: false,
  },

  // ---- Group 3: Paid Presets ----
  {
    id: "openai",
    name: "OpenAI",
    group: "paid",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_auth_gated",
    lastHttpCode: 401,
    docsUrl: "https://platform.openai.com/docs",
    authHint: "bearer",
    notes: "Official OpenAI API; paid API key required.",
    models: [],
    isCustom: false,
  },
  {
    id: "anthropic",
    name: "Anthropic",
    group: "paid",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    modelsPath: "/models",
    chatPath: "/messages",
    requiresKey: true,
    verification: "verified_auth_gated",
    lastHttpCode: 401,
    docsUrl: "https://docs.anthropic.com",
    authHint: "x-api-key",
    notes: "Native Anthropic Messages API; x-api-key header required.",
    models: [],
    isCustom: false,
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    group: "paid",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "verified_auth_gated",
    lastHttpCode: 401,
    docsUrl: "https://api-docs.deepseek.com",
    authHint: "bearer",
    notes: "OpenAI-compatible DeepSeek endpoint; API key required.",
    models: [],
    isCustom: false,
  },
  {
    id: "xai",
    name: "xAI (Grok)",
    group: "paid",
    protocol: "openai",
    baseUrl: "https://api.x.ai/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.x.ai",
    authHint: "bearer",
    notes: "Unverified in current environment; paid API key required.",
    models: [],
    isCustom: false,
  },
  {
    id: "together",
    name: "Together AI",
    group: "paid",
    protocol: "openai",
    baseUrl: "https://api.together.xyz/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.together.ai",
    authHint: "bearer",
    notes: "Unverified in current environment; API key required.",
    models: [],
    isCustom: false,
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    group: "paid",
    protocol: "openai",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    modelsPath: "/models",
    chatPath: "/chat/completions",
    requiresKey: true,
    verification: "unverified",
    docsUrl: "https://docs.fireworks.ai",
    authHint: "bearer",
    notes: "High-speed serverless inference; API key required.",
    models: [],
    isCustom: false,
  },
  ];

  // Merge extra real FreeLLMAPI providers without duplicating IDs
  const seenIds = new Set(base.map((p) => p.id));
  for (const extra of EXTRA_FREELLMAPI_PROVIDERS) {
    if (!seenIds.has(extra.id)) {
      seenIds.add(extra.id);
      base.push(extra);
    }
  }

  // Enrich OpenRouter with real :free catalog models
  const openrouter = base.find((p) => p.id === "openrouter");
  if (openrouter) {
    const seenModels = new Set(openrouter.models.map((m) => m.id));
    for (const modelId of EXTRA_OPENROUTER_FREE_MODELS) {
      if (!seenModels.has(modelId)) {
        seenModels.add(modelId);
        openrouter.models.push({
          id: modelId,
          contextWindow: null,
          monthlyTokenLimit: null,
          rpm: null,
          rpd: null,
          modality: "chat",
          quotaSource: "OpenRouter :free catalog (FreeLLMAPI reference)",
        });
      }
    }
  }

  // Enrich Hugging Face Router with real catalog models
  const hf = base.find((p) => p.id === "huggingface");
  if (hf) {
    const seenModels = new Set(hf.models.map((m) => m.id));
    for (const modelId of EXTRA_CATALOG_MODELS) {
      if (!seenModels.has(modelId)) {
        seenModels.add(modelId);
        hf.models.push({
          id: modelId,
          contextWindow: null,
          monthlyTokenLimit: null,
          rpm: null,
          rpd: null,
          modality: "chat",
          quotaSource: "FreeLLMAPI catalog reference (dynamic quota)",
        });
      }
    }
  }

  return base;
})();

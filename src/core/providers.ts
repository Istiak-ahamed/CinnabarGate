import { z } from "zod";

export const ProviderGroupSchema = z.enum(["keyless", "free", "paid", "custom"]);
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
  isCustom: z.boolean().default(false),
});
export type ProviderPreset = z.infer<typeof ProviderPresetSchema>;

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

/**
 * Built-in presets verified against live endpoints on 2026-12-22 where noted.
 * Unverified local or key-gated endpoints are clearly marked — never assumed online.
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  // Group 1: Keyless / Local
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
    notes: "Public OpenAI-compatible endpoint; no API key required.",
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
    notes: "Requires local Ollama daemon running on port 11434.",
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
    notes: "Requires local LM Studio server running on port 1234.",
    isCustom: false,
  },

  // Group 2: Free-Tier Presets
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
    notes: "Public /models catalog; free-tier models require an OpenRouter key.",
    isCustom: false,
  },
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
    docsUrl: "https://console.groq.com/docs",
    notes: "High-speed inference; API key required (free tier available).",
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
    notes: "Google AI Studio free tier; API key required.",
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
    notes: "Unified HF router; public /models listing, token required for chat.",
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
    notes: "Public /models endpoint verified live.",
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
    notes: "Returned HTTP 403 unauthenticated; API key required.",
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
    notes: "Experiment/free tier available; API key required.",
    isCustom: false,
  },

  // Group 3: Paid Presets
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
    notes: "Official OpenAI API; paid API key required.",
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
    notes: "Native Anthropic Messages API; x-api-key header required.",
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
    notes: "OpenAI-compatible DeepSeek endpoint; API key required.",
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
    notes: "Unverified in current environment; API key required.",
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
    notes: "Unverified in current environment; API key required.",
    isCustom: false,
  },
];

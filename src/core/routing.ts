import { z } from "zod";

export const RoutingStrategySchema = z.enum([
  "manual",
  "balanced",
  "smartest",
  "fastest",
  "most_reliable",
  "custom",
  "decision",
]);
export type RoutingStrategy = z.infer<typeof RoutingStrategySchema>;

export const CustomWeightsSchema = z.object({
  reliability: z.number().min(0).max(100).default(40),
  speed: z.number().min(0).max(100).default(35),
  cost: z.number().min(0).max(100).default(25),
});
export type CustomWeights = z.infer<typeof CustomWeightsSchema>;

export const FallbackStepSchema = z.object({
  providerId: z.string().min(1),
  model: z.string().min(1),
  enabled: z.boolean().default(true),
  contextWindow: z.number().int().positive().nullable().optional(),
});
export type FallbackStep = z.infer<typeof FallbackStepSchema>;

export const ChainSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[a-zA-Z0-9_-]+$/, "Slug must use letters, digits, hyphens, or underscores (max 20 chars)");

export const MoreRoutingOptionsSchema = z.object({
  keySelection: z.enum(["auto", "round_robin", "fill_first"]).default("auto"),
  maxCooldownSeconds: z.number().int().min(10).max(86_400).default(3600),
  exploreUnmeasured: z.boolean().default(true),
  peakHoursAdjustment: z.boolean().default(false),
  minReliabilityFloor: z.number().min(0).max(100).default(0),
  attributeRateLimitToProvider: z.boolean().default(true),
  /** Optional per-attempt upstream first-byte timeout in seconds (0 disables; unset uses UPSTREAM_TIMEOUT_MS). */
  timeoutSeconds: z.number().int().min(0).max(600).optional(),
});
export type MoreRoutingOptions = z.infer<typeof MoreRoutingOptionsSchema>;

export const RoutingConfigSchema = z.object({
  strategy: RoutingStrategySchema.default("balanced"),
  weights: CustomWeightsSchema.default({ reliability: 40, speed: 35, cost: 25 }),
  fallbackChain: z.array(FallbackStepSchema).default([
    { providerId: "pollinations", model: "openai-fast", enabled: true },
    { providerId: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free", enabled: true },
    { providerId: "groq", model: "llama-3.3-70b-versatile", enabled: true },
    { providerId: "openai", model: "gpt-6-luna", enabled: true },
  ]),
  namedChains: z.record(z.string(), z.array(FallbackStepSchema)).default({
    default: [
      { providerId: "pollinations", model: "openai-fast", enabled: true },
      { providerId: "groq", model: "llama-3.3-70b-versatile", enabled: true },
    ],
    coding: [
      { providerId: "groq", model: "llama-3.3-70b-versatile", enabled: true },
      { providerId: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free", enabled: true },
    ],
    fast: [{ providerId: "pollinations", model: "openai-fast", enabled: true }],
  }),
  moreOptions: MoreRoutingOptionsSchema.default({
    keySelection: "auto",
    maxCooldownSeconds: 3600,
    exploreUnmeasured: true,
    peakHoursAdjustment: false,
    minReliabilityFloor: 0,
    attributeRateLimitToProvider: true,
  }),
  stickySessionTtlSeconds: z.number().int().min(0).max(3600).default(0),
});
export type RoutingConfig = z.infer<typeof RoutingConfigSchema>;

export interface RoutingCandidateScore {
  providerId: string;
  model: string;
  score: number;
  reason: string;
  skippedReason?: string;
}

export interface RoutingDecision {
  strategy: RoutingStrategy;
  complexity: "simple" | "moderate" | "complex";
  selected: RoutingCandidateScore | null;
  ranked: RoutingCandidateScore[];
  estimatedInputTokens?: number;
}

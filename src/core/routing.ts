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
});
export type FallbackStep = z.infer<typeof FallbackStepSchema>;

export const RoutingConfigSchema = z.object({
  strategy: RoutingStrategySchema.default("balanced"),
  weights: CustomWeightsSchema.default({ reliability: 40, speed: 35, cost: 25 }),
  fallbackChain: z.array(FallbackStepSchema).default([
    { providerId: "pollinations", model: "openai-fast", enabled: true },
    { providerId: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free", enabled: true },
    { providerId: "groq", model: "llama-3.3-70b-versatile", enabled: true },
    { providerId: "openai", model: "gpt-4o-mini", enabled: true },
  ]),
  stickySessionTtlSeconds: z.number().int().min(0).max(3600).default(0),
});
export type RoutingConfig = z.infer<typeof RoutingConfigSchema>;

export interface RoutingCandidateScore {
  providerId: string;
  model: string;
  score: number;
  reason: string;
}

export interface RoutingDecision {
  strategy: RoutingStrategy;
  complexity: "simple" | "moderate" | "complex";
  selected: RoutingCandidateScore | null;
  ranked: RoutingCandidateScore[];
}

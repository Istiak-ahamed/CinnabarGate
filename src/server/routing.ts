import {
  RoutingConfigSchema,
  type FallbackStep,
  type RoutingCandidateScore,
  type RoutingConfig,
  type RoutingDecision,
} from "../core/routing.js";
import type { ProviderRegistry } from "./providers.js";
import type { LiveScorer } from "./resilience.js";

const COMPLEX_KEYWORDS = [
  "architecture",
  "refactor",
  "algorithm",
  "proof",
  "debug",
  "security",
  "distributed",
  "optimize",
  "typescript",
  "compiler",
];

export function estimatePromptComplexity(prompt = ""): "simple" | "moderate" | "complex" {
  const text = prompt.trim().toLowerCase();
  if (!text) return "simple";
  const keywordHits = COMPLEX_KEYWORDS.filter((kw) => text.includes(kw)).length;
  if (text.length > 600 || keywordHits >= 2) return "complex";
  if (text.length > 180 || keywordHits === 1) return "moderate";
  return "simple";
}

function tierCostScore(group: string | undefined): number {
  if (group === "keyless") return 1.0;
  if (group === "free") return 0.8;
  if (group === "custom") return 0.6;
  return 0.25;
}

function tierSmartScore(group: string | undefined): number {
  if (group === "paid") return 1.0;
  if (group === "free") return 0.65;
  if (group === "custom") return 0.5;
  return 0.35;
}

export class RoutingEngine {
  private config: RoutingConfig;

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly scorer: LiveScorer,
    initialConfig?: Partial<RoutingConfig>,
  ) {
    this.config = RoutingConfigSchema.parse(initialConfig ?? {});
  }

  getConfig(): RoutingConfig {
    return {
      ...this.config,
      weights: { ...this.config.weights },
      fallbackChain: this.config.fallbackChain.map((s) => ({ ...s })),
    };
  }

  updateConfig(patch: Partial<RoutingConfig>): RoutingConfig {
    this.config = RoutingConfigSchema.parse({
      ...this.config,
      ...patch,
      weights: patch.weights ? { ...this.config.weights, ...patch.weights } : this.config.weights,
      fallbackChain: patch.fallbackChain ?? this.config.fallbackChain,
    });
    return this.getConfig();
  }

  rankCandidates(promptHint = ""): RoutingDecision {
    const complexity = estimatePromptComplexity(promptHint);
    const activeSteps: FallbackStep[] = this.config.fallbackChain.filter((s) => s.enabled);

    const ranked: RoutingCandidateScore[] = activeSteps.map((step, idx) => {
      const provider = this.registry.get(step.providerId);
      const metrics = this.scorer.getScore(step.providerId);
      const reliability = metrics.requests > 0 ? metrics.successRate : 0.7;
      const speed =
        metrics.requests > 0 ? Math.max(0, 1 - metrics.avgLatencyMs / 8000) : 0.6;
      const cost = tierCostScore(provider?.group);
      const smart = tierSmartScore(provider?.group);

      let score = 0;
      let reason = "";

      switch (this.config.strategy) {
        case "manual":
          score = Number((1 - idx * 0.05).toFixed(4));
          reason = `Chain position #${idx + 1}`;
          break;
        case "fastest":
          score = Number(speed.toFixed(4));
          reason = metrics.requests > 0 ? `${metrics.avgLatencyMs}ms avg` : "no latency samples yet";
          break;
        case "most_reliable":
          score = Number(reliability.toFixed(4));
          reason =
            metrics.requests > 0
              ? `${Math.round(metrics.successRate * 100)}% ok`
              : "no request samples yet";
          break;
        case "smartest":
          score = Number((smart * 0.75 + reliability * 0.25).toFixed(4));
          reason = `${provider?.group ?? "unknown"} tier priority`;
          break;
        case "custom": {
          const totalW =
            this.config.weights.reliability + this.config.weights.speed + this.config.weights.cost ||
            1;
          score = Number(
            (
              (reliability * this.config.weights.reliability +
                speed * this.config.weights.speed +
                cost * this.config.weights.cost) /
              totalW
            ).toFixed(4),
          );
          reason = "Custom weighted score";
          break;
        }
        case "decision":
          if (complexity === "complex") {
            score = Number((smart * 0.7 + reliability * 0.3).toFixed(4));
            reason = "Complex prompt -> frontier preference";
          } else if (complexity === "moderate") {
            score = Number((reliability * 0.4 + speed * 0.3 + cost * 0.3).toFixed(4));
            reason = "Moderate prompt -> balanced";
          } else {
            score = Number((cost * 0.6 + speed * 0.4).toFixed(4));
            reason = "Simple prompt -> free/fast preference";
          }
          break;
        case "balanced":
        default:
          score = Number(((reliability + speed + cost) / 3).toFixed(4));
          reason = "Balanced reliability/speed/cost";
          break;
      }

      return { providerId: step.providerId, model: step.model, score, reason };
    });

    if (this.config.strategy !== "manual") {
      ranked.sort((a, b) => b.score - a.score);
    }

    return {
      strategy: this.config.strategy,
      complexity,
      selected: ranked[0] ?? null,
      ranked,
    };
  }
}

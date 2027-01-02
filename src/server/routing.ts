import {
  ChainSlugSchema,
  RoutingConfigSchema,
  type FallbackStep,
  type RoutingCandidateScore,
  type RoutingConfig,
  type RoutingDecision,
} from "../core/routing.js";
import { estimateTokensOffline } from "../core/tokenizer.js";
import type { JsonStore } from "./jsonStore.js";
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
    private readonly store?: JsonStore,
  ) {
    const saved = RoutingConfigSchema.safeParse(store?.load());
    this.config = saved.success ? saved.data : RoutingConfigSchema.parse(initialConfig ?? {});
  }

  getConfig(): RoutingConfig {
    return {
      ...this.config,
      weights: { ...this.config.weights },
      fallbackChain: this.config.fallbackChain.map((s) => ({ ...s })),
      namedChains: Object.fromEntries(
        Object.entries(this.config.namedChains).map(([k, v]) => [k, v.map((s) => ({ ...s }))]),
      ),
      moreOptions: { ...this.config.moreOptions },
    };
  }

  updateConfig(patch: Partial<RoutingConfig>): RoutingConfig {
    this.config = RoutingConfigSchema.parse({
      ...this.config,
      ...patch,
      weights: patch.weights ? { ...this.config.weights, ...patch.weights } : this.config.weights,
      fallbackChain: patch.fallbackChain ?? this.config.fallbackChain,
      namedChains: patch.namedChains ?? this.config.namedChains,
      moreOptions: patch.moreOptions
        ? { ...this.config.moreOptions, ...patch.moreOptions }
        : this.config.moreOptions,
    });
    this.store?.save(this.config);
    return this.getConfig();
  }

  upsertNamedChain(slug: string, steps: FallbackStep[]): RoutingConfig {
    const valid = ChainSlugSchema.parse(slug);
    this.config.namedChains[valid] = steps;
    this.store?.save(this.config);
    return this.getConfig();
  }

  deleteNamedChain(slug: string): boolean {
    if (!(slug in this.config.namedChains)) return false;
    delete this.config.namedChains[slug];
    this.store?.save(this.config);
    return true;
  }

  /**
   * Pre-flight token guard: estimates input tokens offline and checks against
   * model context window to prevent burning failing 413/429 upstream calls.
   */
  preflightCheck(prompt: string, contextWindow?: number | null): {
    ok: boolean;
    estimatedTokens: number;
    reason?: string;
  } {
    const estimatedTokens = estimateTokensOffline(prompt).estimatedTokens;
    if (contextWindow && contextWindow > 0 && estimatedTokens > Math.floor(contextWindow * 0.92)) {
      return {
        ok: false,
        estimatedTokens,
        reason: `Pre-flight guard: ~${estimatedTokens} input tokens exceeds 92% of ${contextWindow} context window`,
      };
    }
    return { ok: true, estimatedTokens };
  }

  rankCandidates(promptHint = "", chainName?: string): RoutingDecision {
    const complexity = estimatePromptComplexity(promptHint);
    const estimatedInputTokens = estimateTokensOffline(promptHint).estimatedTokens;
    const baseSteps =
      chainName && this.config.namedChains[chainName]
        ? this.config.namedChains[chainName]
        : this.config.fallbackChain;
    const activeSteps: FallbackStep[] = baseSteps.filter((s) => s.enabled);
    const floor = this.config.moreOptions.minReliabilityFloor / 100;

    const ranked: RoutingCandidateScore[] = activeSteps.map((step, idx) => {
      const provider = this.registry.get(step.providerId);
      const metrics = this.scorer.getScore(step.providerId);
      const reliability = metrics.requests > 0 ? metrics.successRate : 0.7;
      const speed =
        metrics.requests > 0 ? Math.max(0, 1 - metrics.avgLatencyMs / 8000) : 0.6;
      const cost = tierCostScore(provider?.group);
      const smart = tierSmartScore(provider?.group);

      // Find model context window from preset metadata if not overridden
      const presetModel = provider?.models?.find((m) => m.id === step.model);
      const contextWindow = step.contextWindow ?? presetModel?.contextWindow ?? null;
      const preflight = this.preflightCheck(promptHint, contextWindow);

      let skippedReason: string | undefined;
      if (!preflight.ok) {
        skippedReason = preflight.reason;
      } else if (floor > 0 && metrics.requests > 0 && metrics.successRate < floor) {
        skippedReason = `Below reliability floor (${Math.round(metrics.successRate * 100)}% < ${this.config.moreOptions.minReliabilityFloor}%)`;
      } else if (!this.config.moreOptions.exploreUnmeasured && metrics.requests === 0) {
        skippedReason = "Unmeasured model skipped";
      }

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

      return { providerId: step.providerId, model: step.model, score, reason, skippedReason };
    });

    const eligible = ranked.filter((r) => !r.skippedReason);
    if (this.config.strategy !== "manual") {
      ranked.sort((a, b) => b.score - a.score);
      eligible.sort((a, b) => b.score - a.score);
    }

    return {
      strategy: this.config.strategy,
      complexity,
      selected: eligible[0] ?? ranked[0] ?? null,
      ranked,
      estimatedInputTokens,
    };
  }
}

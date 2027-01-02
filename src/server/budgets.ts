import { z } from "zod";
import type { PublicClientKey } from "../core/keys.js";
import { estimateUsageCostUsd } from "../core/pricing.js";

export const BudgetConfigSchema = z.object({
  enabled: z.boolean().default(false),
  dailyTokenLimit: z.number().int().positive().nullable().default(null),
  monthlyTokenLimit: z.number().int().positive().nullable().default(null),
  dailyUsdLimit: z.number().positive().nullable().default(null),
  monthlyUsdLimit: z.number().positive().nullable().default(null),
  alertThresholdPct: z.number().int().min(1).max(100).default(90),
  hardStop: z.boolean().default(false),
});
export type BudgetConfig = z.infer<typeof BudgetConfigSchema>;

export interface PeriodUsage {
  period: string;
  tokens: number;
  estimatedUsd: number;
}

export interface BudgetAlertEvent {
  event: "budget_threshold" | "budget_exceeded";
  scope: "global" | string;
  window: "daily" | "monthly";
  period: string;
  metric: "tokens" | "usd";
  used: number;
  limit: number;
  pct: number;
  message: string;
}

export interface BudgetCheckResult {
  allowed: boolean;
  reason?: string;
}

interface CounterBucket {
  daily: PeriodUsage;
  monthly: PeriodUsage;
}

export class BudgetTracker {
  private config: BudgetConfig;
  private globalBucket: CounterBucket;
  private readonly keyBuckets = new Map<string, CounterBucket>();
  private readonly firedAlerts = new Set<string>();
  private readonly alertHistory: BudgetAlertEvent[] = [];
  private alertListener?: (alert: BudgetAlertEvent) => void;

  constructor(
    initialConfig?: Partial<BudgetConfig>,
    private readonly nowFn: () => Date = () => new Date(),
  ) {
    this.config = BudgetConfigSchema.parse(initialConfig ?? {});
    this.globalBucket = this.freshBucket();
  }

  private periodKeys(): { day: string; month: string } {
    const iso = this.nowFn().toISOString();
    return { day: iso.slice(0, 10), month: iso.slice(0, 7) };
  }

  private freshBucket(): CounterBucket {
    const { day, month } = this.periodKeys();
    return {
      daily: { period: day, tokens: 0, estimatedUsd: 0 },
      monthly: { period: month, tokens: 0, estimatedUsd: 0 },
    };
  }

  private roll(bucket: CounterBucket): CounterBucket {
    const { day, month } = this.periodKeys();
    if (bucket.daily.period !== day) {
      bucket.daily = { period: day, tokens: 0, estimatedUsd: 0 };
    }
    if (bucket.monthly.period !== month) {
      bucket.monthly = { period: month, tokens: 0, estimatedUsd: 0 };
    }
    return bucket;
  }

  private getKeyBucket(keyId: string): CounterBucket {
    let bucket = this.keyBuckets.get(keyId);
    if (!bucket) {
      bucket = this.freshBucket();
      this.keyBuckets.set(keyId, bucket);
    }
    return this.roll(bucket);
  }

  setAlertListener(listener: (alert: BudgetAlertEvent) => void): void {
    this.alertListener = listener;
  }

  getConfig(): BudgetConfig {
    return { ...this.config };
  }

  updateConfig(patch: Partial<BudgetConfig>): BudgetConfig {
    this.config = BudgetConfigSchema.parse({ ...this.config, ...patch });
    return this.getConfig();
  }

  checkAllowed(clientKey: PublicClientKey | null): BudgetCheckResult {
    const global = this.roll(this.globalBucket);
    if (this.config.enabled && this.config.hardStop) {
      if (this.config.dailyTokenLimit !== null && global.daily.tokens >= this.config.dailyTokenLimit) {
        return {
          allowed: false,
          reason: `Global daily token budget (${this.config.dailyTokenLimit}) exceeded`,
        };
      }
      if (this.config.monthlyTokenLimit !== null && global.monthly.tokens >= this.config.monthlyTokenLimit) {
        return {
          allowed: false,
          reason: `Global monthly token budget (${this.config.monthlyTokenLimit}) exceeded`,
        };
      }
      if (this.config.dailyUsdLimit !== null && global.daily.estimatedUsd >= this.config.dailyUsdLimit) {
        return {
          allowed: false,
          reason: `Global daily spend budget ($${this.config.dailyUsdLimit}) exceeded`,
        };
      }
      if (this.config.monthlyUsdLimit !== null && global.monthly.estimatedUsd >= this.config.monthlyUsdLimit) {
        return {
          allowed: false,
          reason: `Global monthly spend budget ($${this.config.monthlyUsdLimit}) exceeded`,
        };
      }
    }

    if (clientKey) {
      const kb = this.getKeyBucket(clientKey.id);
      if (clientKey.dailyTokenLimit !== undefined && kb.daily.tokens >= clientKey.dailyTokenLimit) {
        return {
          allowed: false,
          reason: `Virtual key "${clientKey.name}" daily token budget (${clientKey.dailyTokenLimit}) exceeded`,
        };
      }
      if (clientKey.monthlyTokenLimit !== undefined && kb.monthly.tokens >= clientKey.monthlyTokenLimit) {
        return {
          allowed: false,
          reason: `Virtual key "${clientKey.name}" monthly token budget (${clientKey.monthlyTokenLimit}) exceeded`,
        };
      }
      if (clientKey.dailyUsdLimit !== undefined && kb.daily.estimatedUsd >= clientKey.dailyUsdLimit) {
        return {
          allowed: false,
          reason: `Virtual key "${clientKey.name}" daily spend budget ($${clientKey.dailyUsdLimit}) exceeded`,
        };
      }
      if (clientKey.monthlyUsdLimit !== undefined && kb.monthly.estimatedUsd >= clientKey.monthlyUsdLimit) {
        return {
          allowed: false,
          reason: `Virtual key "${clientKey.name}" monthly spend budget ($${clientKey.monthlyUsdLimit}) exceeded`,
        };
      }
    }

    return { allowed: true };
  }

  recordUsage(input: {
    clientKey: PublicClientKey | null;
    model: string;
    inputTokens: number;
    outputTokens: number;
  }): void {
    const totalTokens = Math.max(0, input.inputTokens) + Math.max(0, input.outputTokens);
    if (totalTokens === 0) return;

    const costUsd = estimateUsageCostUsd(input.model, input.inputTokens, input.outputTokens);
    const global = this.roll(this.globalBucket);
    global.daily.tokens += totalTokens;
    global.daily.estimatedUsd = Number((global.daily.estimatedUsd + costUsd).toFixed(6));
    global.monthly.tokens += totalTokens;
    global.monthly.estimatedUsd = Number((global.monthly.estimatedUsd + costUsd).toFixed(6));

    if (this.config.enabled) {
      this.checkThreshold("global", "daily", global.daily.period, "tokens", global.daily.tokens, this.config.dailyTokenLimit);
      this.checkThreshold("global", "monthly", global.monthly.period, "tokens", global.monthly.tokens, this.config.monthlyTokenLimit);
      this.checkThreshold("global", "daily", global.daily.period, "usd", global.daily.estimatedUsd, this.config.dailyUsdLimit);
      this.checkThreshold("global", "monthly", global.monthly.period, "usd", global.monthly.estimatedUsd, this.config.monthlyUsdLimit);
    }

    if (input.clientKey) {
      const kb = this.getKeyBucket(input.clientKey.id);
      kb.daily.tokens += totalTokens;
      kb.daily.estimatedUsd = Number((kb.daily.estimatedUsd + costUsd).toFixed(6));
      kb.monthly.tokens += totalTokens;
      kb.monthly.estimatedUsd = Number((kb.monthly.estimatedUsd + costUsd).toFixed(6));

      this.checkThreshold(input.clientKey.id, "daily", kb.daily.period, "tokens", kb.daily.tokens, input.clientKey.dailyTokenLimit ?? null);
      this.checkThreshold(input.clientKey.id, "monthly", kb.monthly.period, "tokens", kb.monthly.tokens, input.clientKey.monthlyTokenLimit ?? null);
      this.checkThreshold(input.clientKey.id, "daily", kb.daily.period, "usd", kb.daily.estimatedUsd, input.clientKey.dailyUsdLimit ?? null);
      this.checkThreshold(input.clientKey.id, "monthly", kb.monthly.period, "usd", kb.monthly.estimatedUsd, input.clientKey.monthlyUsdLimit ?? null);
    }
  }

  private checkThreshold(
    scope: "global" | string,
    window: "daily" | "monthly",
    period: string,
    metric: "tokens" | "usd",
    used: number,
    limit: number | null,
  ): void {
    if (limit === null || limit <= 0) return;
    const pct = Math.round((used / limit) * 100);
    const thresholds = this.config.alertThresholdPct < 100 ? [this.config.alertThresholdPct, 100] : [100];
    for (const threshold of thresholds) {
      if (pct < threshold) continue;
      const dedupeKey = `${scope}:${window}:${period}:${metric}:${threshold}`;
      if (this.firedAlerts.has(dedupeKey)) continue;
      this.firedAlerts.add(dedupeKey);
      const isCap = threshold >= 100;
      const alert: BudgetAlertEvent = {
        event: isCap ? "budget_exceeded" : "budget_threshold",
        scope,
        window,
        period,
        metric,
        used,
        limit,
        pct,
        message: `CinnabarGate ${scope} ${window} ${metric} budget reached ${pct}% (${used} / ${limit}).`,
      };
      this.alertHistory.push(alert);
      this.alertListener?.(alert);
    }
  }

  getStatus() {
    const global = this.roll(this.globalBucket);
    const perKey: Record<string, CounterBucket> = {};
    for (const [id, bucket] of this.keyBuckets.entries()) {
      const rolled = this.roll(bucket);
      perKey[id] = {
        daily: { ...rolled.daily },
        monthly: { ...rolled.monthly },
      };
    }
    return {
      config: this.getConfig(),
      usage: {
        daily: { ...global.daily },
        monthly: { ...global.monthly },
      },
      perKey,
      alertsSent: this.alertHistory.slice(-20),
    };
  }
}

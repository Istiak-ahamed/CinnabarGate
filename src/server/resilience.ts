export type CircuitState = "closed" | "open" | "half_open";

export interface CircuitSnapshot {
  id: string;
  state: CircuitState;
  failureCount: number;
  cooldownUntil: number | null;
  lastError?: string;
}

export interface ScoreSnapshot {
  id: string;
  requests: number;
  successes: number;
  failures: number;
  successRate: number;
  avgLatencyMs: number;
  lastStatus: number | null;
  lastUpdatedAt: string | null;
  score: number;
}

/** Statuses that say something about the key (rejected, out of credit, rate limited), not the request. */
export function isKeyFailureStatus(status: number): boolean {
  return status === 401 || status === 402 || status === 429;
}

export function shouldFailoverStatus(status: number): boolean {
  return status === 401 || status === 402 || status === 408 || status === 429 || status >= 500;
}

export function parseRetryAfterMs(headerValue: string | null | undefined, fallbackMs: number): number {
  if (!headerValue) return fallbackMs;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 10 * 60 * 1000);
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(delta, 10 * 60 * 1000);
  }
  return fallbackMs;
}

export class CircuitBreaker {
  private readonly states = new Map<
    string,
    { state: CircuitState; failures: number; openUntil: number | null; lastError?: string }
  >();

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 30_000,
    private readonly nowFn: () => number = Date.now,
  ) {}

  canRequest(id: string): boolean {
    const entry = this.states.get(id);
    if (!entry) return true;
    if (entry.state === "closed" || entry.state === "half_open") return true;
    if (entry.openUntil !== null && this.nowFn() >= entry.openUntil) {
      entry.state = "half_open";
      entry.openUntil = null;
      return true;
    }
    return false;
  }

  recordSuccess(id: string): void {
    this.states.set(id, { state: "closed", failures: 0, openUntil: null });
  }

  recordFailure(id: string, options?: { error?: string; cooldownMs?: number; forceOpen?: boolean }): void {
    const entry = this.states.get(id) ?? { state: "closed" as CircuitState, failures: 0, openUntil: null };
    entry.failures += 1;
    entry.lastError = options?.error;
    if (options?.forceOpen || entry.failures >= this.failureThreshold) {
      entry.state = "open";
      entry.openUntil = this.nowFn() + (options?.cooldownMs ?? this.cooldownMs);
    }
    this.states.set(id, entry);
  }

  reset(id: string): void {
    this.states.delete(id);
  }

  getSnapshot(id: string): CircuitSnapshot {
    const entry = this.states.get(id);
    if (!entry) {
      return { id, state: "closed", failureCount: 0, cooldownUntil: null };
    }
    return {
      id,
      state: entry.state,
      failureCount: entry.failures,
      cooldownUntil: entry.openUntil,
      lastError: entry.lastError,
    };
  }

  listSnapshots(): CircuitSnapshot[] {
    return [...this.states.keys()].map((id) => this.getSnapshot(id));
  }
}

export class KeyPoolRotator {
  private readonly cursors = new Map<string, number>();
  private readonly cooldowns = new Map<string, number>();

  constructor(private readonly nowFn: () => number = Date.now) {}

  pickNext<T extends { id: string }>(providerId: string, keys: T[]): T | null {
    if (keys.length === 0) return null;
    const now = this.nowFn();
    const available = keys.filter((k) => (this.cooldowns.get(k.id) ?? 0) <= now);
    const pool = available.length > 0 ? available : [];
    if (pool.length === 0) return null;

    const current = this.cursors.get(providerId) ?? 0;
    const chosen = pool[current % pool.length];
    this.cursors.set(providerId, (current + 1) % pool.length);
    return chosen;
  }

  markCooldown(keyId: string, cooldownMs: number): void {
    this.cooldowns.set(keyId, this.nowFn() + Math.max(cooldownMs, 0));
  }

  clearCooldown(keyId: string): void {
    this.cooldowns.delete(keyId);
  }

  isCoolingDown(keyId: string): boolean {
    return (this.cooldowns.get(keyId) ?? 0) > this.nowFn();
  }
}

export class LiveScorer {
  private readonly stats = new Map<
    string,
    {
      requests: number;
      successes: number;
      failures: number;
      totalLatencyMs: number;
      lastStatus: number | null;
      lastUpdatedAt: string | null;
    }
  >();

  record(id: string, ok: boolean, latencyMs: number, statusCode: number | null): void {
    const s = this.stats.get(id) ?? {
      requests: 0,
      successes: 0,
      failures: 0,
      totalLatencyMs: 0,
      lastStatus: null,
      lastUpdatedAt: null,
    };
    s.requests += 1;
    if (ok) s.successes += 1;
    else s.failures += 1;
    s.totalLatencyMs += Math.max(0, latencyMs);
    s.lastStatus = statusCode;
    s.lastUpdatedAt = new Date().toISOString();
    this.stats.set(id, s);
  }

  getScore(id: string): ScoreSnapshot {
    const s = this.stats.get(id);
    if (!s || s.requests === 0) {
      return {
        id,
        requests: 0,
        successes: 0,
        failures: 0,
        successRate: 0,
        avgLatencyMs: 0,
        lastStatus: null,
        lastUpdatedAt: null,
        score: 0,
      };
    }
    const successRate = s.successes / s.requests;
    const avgLatencyMs = Math.round(s.totalLatencyMs / s.requests);
    // Composite score: 70% reliability + 30% latency factor (lower latency -> higher score)
    const latencyFactor = Math.max(0, 1 - avgLatencyMs / 10_000);
    const score = Number((successRate * 0.7 + latencyFactor * 0.3).toFixed(4));
    return {
      id,
      requests: s.requests,
      successes: s.successes,
      failures: s.failures,
      successRate: Number(successRate.toFixed(4)),
      avgLatencyMs,
      lastStatus: s.lastStatus,
      lastUpdatedAt: s.lastUpdatedAt,
      score,
    };
  }

  listScores(): ScoreSnapshot[] {
    return [...this.stats.keys()].map((id) => this.getScore(id));
  }
}

export interface FailoverCandidate {
  id: string;
  execute: () => Promise<Response>;
}

export interface FailoverOptions {
  signal?: AbortSignal;
  maxCooldownMs?: number;
}

/**
 * Tries candidates in order until one gives an answer worth returning. Nothing is
 * read from a response body here, so a client never sees bytes from two upstreams.
 *
 * Candidates with an open circuit are skipped. If that would leave nothing to try,
 * the first candidate is tried anyway: a cooldown picks a better option, it never
 * turns a request away.
 */
export async function executeWithFailover(
  candidates: FailoverCandidate[],
  breaker: CircuitBreaker,
  scorer: LiveScorer,
  options: FailoverOptions = {},
): Promise<{ response: Response; providerId: string; attempts: number }> {
  const maxCooldownMs = options.maxCooldownMs ?? Number.POSITIVE_INFINITY;
  const allowed = candidates.filter((c) => breaker.canRequest(c.id));
  const queue = allowed.length > 0 ? allowed : candidates.slice(0, 1);
  let last: { response: Response; providerId: string } | null = null;
  let lastError: unknown = null;
  let attempts = 0;

  for (const candidate of queue) {
    attempts += 1;
    const start = Date.now();
    try {
      const res = await candidate.execute();
      const latency = Date.now() - start;
      if (!shouldFailoverStatus(res.status)) {
        breaker.recordSuccess(candidate.id);
        // Other 4xx answers are about the request, so they say nothing about the provider.
        if (res.ok) scorer.record(candidate.id, true, latency, res.status);
        void last?.response.body?.cancel().catch(() => {});
        return { response: res, providerId: candidate.id, attempts };
      }

      const retryAfter = res.headers.get("retry-after");
      breaker.recordFailure(candidate.id, {
        error: `HTTP ${res.status}`,
        cooldownMs: Math.min(parseRetryAfterMs(retryAfter, 30_000), maxCooldownMs),
        forceOpen: isKeyFailureStatus(res.status) || retryAfter !== null,
      });
      scorer.record(candidate.id, false, latency, res.status);
      void last?.response.body?.cancel().catch(() => {});
      last = { response: res, providerId: candidate.id };
    } catch (err) {
      // The client hung up. That is not the provider's fault, and nobody is waiting for a retry.
      if (options.signal?.aborted) throw err;
      breaker.recordFailure(candidate.id, {
        error: err instanceof Error ? err.message : "Network error",
      });
      scorer.record(candidate.id, false, Date.now() - start, null);
      lastError = err;
    }
  }

  if (last) return { ...last, attempts };
  throw lastError instanceof Error ? lastError : new Error("All failover targets unavailable");
}

import crypto from "node:crypto";

export interface CacheStats {
  type: "exact-hash" | "semantic-cosine";
  entries: number;
  hits: number;
  misses: number;
  hitRate: number;
}

export interface ResponseCache {
  get(key: string): string | null;
  set(key: string, value: string, ttlMs?: number): void;
  clear(): void;
  stats(): CacheStats;
}

export function hashCacheKey(parts: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export class ExactHashCache implements ResponseCache {
  private readonly store = new Map<string, { value: string; expiresAt: number }>();
  private hits = 0;
  private misses = 0;

  constructor(private readonly defaultTtlMs = 5 * 60 * 1000) {}

  get(key: string): string | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    return entry.value;
  }

  set(key: string, value: string, ttlMs?: number): void {
    this.store.set(key, { value, expiresAt: Date.now() + (ttlMs ?? this.defaultTtlMs) });
  }

  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }

  stats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      type: "exact-hash",
      entries: this.store.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? Number((this.hits / total).toFixed(4)) : 0,
    };
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Pluggable semantic cache interface ready for local ONNX embeddings.
 */
export class CosineSemanticCache {
  private readonly items: Array<{ vector: number[]; value: string }> = [];
  private hits = 0;
  private misses = 0;

  constructor(private readonly threshold = 0.94) {}

  findSimilar(vector: number[]): string | null {
    let bestScore = -1;
    let bestValue: string | null = null;
    for (const item of this.items) {
      const score = cosineSimilarity(vector, item.vector);
      if (score > bestScore) {
        bestScore = score;
        bestValue = item.value;
      }
    }
    if (bestValue !== null && bestScore >= this.threshold) {
      this.hits += 1;
      return bestValue;
    }
    this.misses += 1;
    return null;
  }

  put(vector: number[], value: string): void {
    this.items.push({ vector, value });
  }

  clear(): void {
    this.items.length = 0;
    this.hits = 0;
    this.misses = 0;
  }

  stats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      type: "semantic-cosine",
      entries: this.items.length,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? Number((this.hits / total).toFixed(4)) : 0,
    };
  }
}

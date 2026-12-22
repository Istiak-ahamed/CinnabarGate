import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { redactPii, restorePii } from "../src/core/pii.js";
import { estimateTokensOffline } from "../src/core/tokenizer.js";
import { createApp } from "../src/server/app.js";
import { CosineSemanticCache, ExactHashCache } from "../src/server/cache.js";

describe("local-first extras", () => {
  it("estimates tokens offline deterministically", () => {
    const empty = estimateTokensOffline("");
    expect(empty.estimatedTokens).toBe(0);
    const res = estimateTokensOffline("Hello world from CinnabarGate!");
    expect(res.estimatedTokens).toBeGreaterThan(3);
    expect(res.method).toBe("offline-bpe-approx");
  });

  it("redacts and restores PII/secrets cleanly", () => {
    const input = "Email me at alice@example.com with sk-1234567890abcdefghij";
    const result = redactPii(input);
    expect(result.redactionCount).toBe(2);
    expect(result.redacted).not.toContain("alice@example.com");
    expect(result.redacted).not.toContain("sk-1234567890abcdefghij");
    expect(restorePii(result.redacted, result.placeholders)).toBe(input);
  });

  it("supports ExactHashCache and CosineSemanticCache", () => {
    const exact = new ExactHashCache(60_000);
    expect(exact.get("k1")).toBeNull();
    exact.set("k1", "cached-response");
    expect(exact.get("k1")).toBe("cached-response");
    expect(exact.stats().hits).toBe(1);

    const semantic = new CosineSemanticCache(0.95);
    semantic.put([1, 0, 0], "hello");
    expect(semantic.findSimilar([0.99, 0.05, 0])).toBe("hello");
    expect(semantic.findSimilar([0, 1, 0])).toBeNull();
  });

  it("serves offline OpenAPI 3.1 spec at /openapi.json", async () => {
    const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web" });
    const res = await app.request("/openapi.json");
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/v1/chat/completions"]).toBeDefined();
  });
});

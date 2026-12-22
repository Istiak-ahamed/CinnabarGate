import { describe, expect, it } from "vitest";
import { ProviderRegistry } from "../src/server/providers.js";
import { LiveScorer } from "../src/server/resilience.js";
import { estimatePromptComplexity, RoutingEngine } from "../src/server/routing.js";

describe("RoutingEngine", () => {
  it("estimates prompt complexity deterministically", () => {
    expect(estimatePromptComplexity("hi")).toBe("simple");
    expect(estimatePromptComplexity("help me debug this issue")).toBe("moderate");
    expect(estimatePromptComplexity("refactor distributed architecture and optimize compiler")).toBe(
      "complex",
    );
  });

  it("respects manual fallback order", () => {
    const engine = new RoutingEngine(new ProviderRegistry(), new LiveScorer(), {
      strategy: "manual",
      fallbackChain: [
        { providerId: "groq", model: "llama-3.3-70b", enabled: true },
        { providerId: "openai", model: "gpt-4o-mini", enabled: true },
      ],
    });
    const decision = engine.rankCandidates("anything");
    expect(decision.selected?.providerId).toBe("groq");
  });

  it("selects fastest provider using live latency metrics", () => {
    const scorer = new LiveScorer();
    scorer.record("openai", true, 1200, 200);
    scorer.record("groq", true, 120, 200);

    const engine = new RoutingEngine(new ProviderRegistry(), scorer, {
      strategy: "fastest",
      fallbackChain: [
        { providerId: "openai", model: "gpt-4o-mini", enabled: true },
        { providerId: "groq", model: "llama-3.3-70b", enabled: true },
      ],
    });
    expect(engine.rankCandidates().selected?.providerId).toBe("groq");
  });

  it("selects smartest (paid) for complex prompts in decision mode", () => {
    const engine = new RoutingEngine(new ProviderRegistry(), new LiveScorer(), {
      strategy: "decision",
      fallbackChain: [
        { providerId: "pollinations", model: "openai-fast", enabled: true },
        { providerId: "anthropic", model: "claude-sonnet-4", enabled: true },
      ],
    });
    expect(engine.rankCandidates("hi").selected?.providerId).toBe("pollinations");
    expect(
      engine.rankCandidates("Design a distributed security architecture and optimize algorithm")
        .selected?.providerId,
    ).toBe("anthropic");
  });
});

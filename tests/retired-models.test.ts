import { expect, it } from "vitest";
import { PROVIDER_PRESETS } from "../src/core/providers.js";
import { RoutingConfigSchema } from "../src/core/routing.js";

/**
 * Model ids their vendor has shut down or set a date for. Read on 2 January 2027:
 * https://developers.openai.com/api/docs/deprecations and https://aistudio.google.com/docs/deprecations
 */
const RETIRED: Record<string, string[]> = {
  openai: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "gpt-5", "gpt-5-mini", "gpt-5-nano", "o3"],
  gemini: ["gemini-2.0-flash", "gemini-2.0-flash-lite", "gemini-2.5-flash", "gemini-2.5-pro"],
};

it("does not route to or list a retired model by default", () => {
  const config = RoutingConfigSchema.parse({});
  const steps = [...config.fallbackChain, ...Object.values(config.namedChains).flat()];
  const offered = [
    ...steps.map((s) => [s.providerId, s.model]),
    ...PROVIDER_PRESETS.flatMap((p) => p.models.map((m) => [p.id, m.id])),
  ];
  expect(offered.filter(([provider, model]) => RETIRED[provider]?.includes(model))).toEqual([]);
});

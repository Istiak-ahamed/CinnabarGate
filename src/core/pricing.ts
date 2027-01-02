export interface ModelPricing {
  inputPer1M: number;
  outputPer1M: number;
}

/**
 * Editable reference pricing (USD per 1M tokens) used solely to estimate
 * how much a free/keyless call would have cost on a comparable paid API.
 * Always labeled as an estimate in the UI.
 */
export const DEFAULT_REFERENCE_PRICING: Record<string, ModelPricing> = {
  default: { inputPer1M: 0.15, outputPer1M: 0.6 },
  "llama-3.3-70b": { inputPer1M: 0.59, outputPer1M: 0.79 },
  "llama-3.1-8b": { inputPer1M: 0.05, outputPer1M: 0.08 },
  "qwen-3-32b": { inputPer1M: 0.29, outputPer1M: 0.39 },
  "gemini-3.5-flash-lite": { inputPer1M: 0.3, outputPer1M: 2.5 },
  "gemini-2.5-flash": { inputPer1M: 0.3, outputPer1M: 2.5 },
  "gemini-2.5-pro": { inputPer1M: 1.25, outputPer1M: 10.0 },
  "mistral-small": { inputPer1M: 0.1, outputPer1M: 0.3 },
  "codestral": { inputPer1M: 0.3, outputPer1M: 0.9 },
  "command-a": { inputPer1M: 2.5, outputPer1M: 10.0 },
  "openai-fast": { inputPer1M: 0.15, outputPer1M: 0.6 },
};

export function findReferencePricing(model: string): ModelPricing {
  const lower = model.toLowerCase();
  for (const [key, price] of Object.entries(DEFAULT_REFERENCE_PRICING)) {
    if (key !== "default" && lower.includes(key)) return price;
  }
  return DEFAULT_REFERENCE_PRICING.default;
}

export function estimateUsageCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const pricing = findReferencePricing(model);
  const raw =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.inputPer1M +
    (Math.max(0, outputTokens) / 1_000_000) * pricing.outputPer1M;
  return Number(raw.toFixed(6));
}

export function estimateSavingsUsd(
  group: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  if (group !== "keyless" && group !== "free") return 0;
  return estimateUsageCostUsd(model, inputTokens, outputTokens);
}

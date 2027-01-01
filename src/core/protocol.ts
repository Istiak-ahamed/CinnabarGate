export type { AnthropicRequestBody } from "./anthropicBridge.js";

export interface ParsedModelTarget {
  providerId: string | null;
  model: string;
  modifier: string | null;
}

/**
 * Parses model strings such as:
 * - "pollinations/openai-fast" -> { providerId: "pollinations", model: "openai-fast", modifier: null }
 * - "groq/llama-3.3-70b-versatile:free" -> { providerId: "groq", model: "llama-3.3-70b-versatile", modifier: "free" }
 * - "cinnabar/auto" -> { providerId: "cinnabar", model: "auto", modifier: null }
 * - "gpt-4o-mini" -> { providerId: null, model: "gpt-4o-mini", modifier: null }
 */
export function parseModelTarget(rawModel: string): ParsedModelTarget {
  let model = rawModel.trim();
  let modifier: string | null = null;

  const knownModifiers = ["free", "floor", "nitro", "local", "zdr", "online"];
  const lastColon = model.lastIndexOf(":");
  if (lastColon > 0) {
    const candidate = model.slice(lastColon + 1).toLowerCase();
    if (knownModifiers.includes(candidate)) {
      modifier = candidate;
      model = model.slice(0, lastColon);
    }
  }

  const slashIdx = model.indexOf("/");
  if (slashIdx > 0) {
    return {
      providerId: model.slice(0, slashIdx),
      model: model.slice(slashIdx + 1),
      modifier,
    };
  }

  return { providerId: null, model, modifier };
}

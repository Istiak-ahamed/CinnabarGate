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

export interface AnthropicMessage {
  role: "user" | "assistant";
  content: string | Array<{ type: string; text?: string }>;
}

export interface AnthropicRequestBody {
  model: string;
  max_tokens?: number;
  system?: string | Array<{ type: string; text?: string }>;
  messages: AnthropicMessage[];
  temperature?: number;
  top_p?: number;
  stream?: boolean;
  stop_sequences?: string[];
}

function flattenContent(content: string | Array<{ type: string; text?: string }> | undefined): string {
  if (!content) return "";
  if (typeof content === "string") return content;
  return content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text ?? "")
    .join("");
}

export function anthropicToOpenAIRequest(
  body: AnthropicRequestBody,
  targetModel: string,
): Record<string, unknown> {
  const messages: Array<{ role: string; content: string }> = [];
  if (body.system) {
    const sysText = flattenContent(body.system);
    if (sysText) messages.push({ role: "system", content: sysText });
  }
  for (const msg of body.messages ?? []) {
    messages.push({ role: msg.role, content: flattenContent(msg.content) });
  }
  const out: Record<string, unknown> = {
    model: targetModel,
    messages,
    stream: Boolean(body.stream),
  };
  if (body.max_tokens !== undefined) out.max_tokens = body.max_tokens;
  if (body.temperature !== undefined) out.temperature = body.temperature;
  if (body.top_p !== undefined) out.top_p = body.top_p;
  if (body.stop_sequences !== undefined) out.stop = body.stop_sequences;
  return out;
}

export function openAIToAnthropicResponse(
  data: Record<string, unknown>,
  requestedModel: string,
): Record<string, unknown> {
  const choices = Array.isArray(data.choices) ? (data.choices as Array<Record<string, unknown>>) : [];
  const first = choices[0] ?? {};
  const message = (first.message ?? {}) as Record<string, unknown>;
  const text = typeof message.content === "string" ? message.content : "";
  const finishReason = typeof first.finish_reason === "string" ? first.finish_reason : "stop";
  const usage = (data.usage ?? {}) as Record<string, number>;

  return {
    id: typeof data.id === "string" ? data.id : `msg_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: requestedModel,
    content: [{ type: "text", text }],
    stop_reason: finishReason === "length" ? "max_tokens" : "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: usage.prompt_tokens ?? 0,
      output_tokens: usage.completion_tokens ?? 0,
    },
  };
}

export function responsesToChatRequest(
  body: Record<string, unknown>,
  targetModel: string,
): Record<string, unknown> {
  const input = body.input;
  const messages: Array<{ role: string; content: string }> = [];

  if (typeof body.instructions === "string" && body.instructions.length > 0) {
    messages.push({ role: "system", content: body.instructions });
  }

  if (typeof input === "string") {
    messages.push({ role: "user", content: input });
  } else if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === "string") {
        messages.push({ role: "user", content: item });
      } else if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const role = typeof rec.role === "string" ? rec.role : "user";
        const content =
          typeof rec.content === "string"
            ? rec.content
            : Array.isArray(rec.content)
              ? flattenContent(rec.content as Array<{ type: string; text?: string }>)
              : "";
        messages.push({ role, content });
      }
    }
  }

  const out: Record<string, unknown> = {
    model: targetModel,
    messages,
    stream: Boolean(body.stream),
  };
  if (typeof body.max_output_tokens === "number") out.max_tokens = body.max_output_tokens;
  if (typeof body.temperature === "number") out.temperature = body.temperature;
  if (typeof body.top_p === "number") out.top_p = body.top_p;
  return out;
}

export function chatToResponsesResponse(
  data: Record<string, unknown>,
  requestedModel: string,
): Record<string, unknown> {
  const choices = Array.isArray(data.choices) ? (data.choices as Array<Record<string, unknown>>) : [];
  const first = choices[0] ?? {};
  const message = (first.message ?? {}) as Record<string, unknown>;
  const text = typeof message.content === "string" ? message.content : "";
  const usage = (data.usage ?? {}) as Record<string, number>;

  return {
    id: typeof data.id === "string" ? data.id : `resp_${Date.now()}`,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model: requestedModel,
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text }],
      },
    ],
    output_text: text,
    usage: {
      input_tokens: usage.prompt_tokens ?? 0,
      output_tokens: usage.completion_tokens ?? 0,
      total_tokens: usage.total_tokens ?? (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0),
    },
  };
}

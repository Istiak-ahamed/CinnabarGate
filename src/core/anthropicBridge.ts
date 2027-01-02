/**
 * Translates the Anthropic Messages API to and from OpenAI Chat Completions, so a
 * client such as Claude Code can use any OpenAI-compatible provider.
 */

type Json = Record<string, unknown>;

interface ContentBlock extends Json {
  type: string;
  text?: string;
}

export interface AnthropicMessage {
  role: "user" | "assistant";
  content: string | ContentBlock[];
}

export interface AnthropicRequestBody {
  model: string;
  max_tokens?: number;
  system?: string | ContentBlock[];
  messages: AnthropicMessage[];
  temperature?: number;
  top_p?: number;
  stream?: boolean;
  stop_sequences?: string[];
  thinking?: { type?: string; budget_tokens?: number };
  tools?: Array<{ name: string; description?: string; input_schema?: Json }>;
  tool_choice?: { type: string; name?: string; disable_parallel_tool_use?: boolean };
}

interface OpenAIToolCall {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

function blocksOf(content: string | ContentBlock[] | undefined): ContentBlock[] {
  if (!content) return [];
  return typeof content === "string" ? [{ type: "text", text: content }] : content;
}

function textOf(blocks: ContentBlock[], separator = ""): string {
  return blocks
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join(separator);
}

function imagePart(block: ContentBlock): Json | null {
  const source = (block.source ?? {}) as { type?: string; url?: string; media_type?: string; data?: string };
  const url = source.type === "base64" ? `data:${source.media_type};base64,${source.data}` : source.url;
  return url ? { type: "image_url", image_url: { url } } : null;
}

function toolResultParts(block: ContentBlock): { text: string; images: Json[] } {
  const blocks = blocksOf(block.content as string | ContentBlock[] | undefined);
  const text = textOf(blocks, "\n");
  const images = blocks
    .filter((b) => b.type === "image")
    .flatMap((b): Json[] => {
      const part = imagePart(b);
      return part ? [part] : [];
    });
  // Chat Completions tool messages are text only; images are forwarded in a follow-up user message.
  const hasOtherNonText = blocks.some((b) => b.type !== "text" && b.type !== "image");
  const imageNote = images.length > 0 ? "[image attached in follow-up user message]" : "";
  const omitted = hasOtherNonText ? "[non-text tool output omitted]" : "";
  return {
    text: [block.is_error ? "Error:" : "", text, imageNote, omitted].filter(Boolean).join("\n"),
    images,
  };
}

function toOpenAIMessages(message: AnthropicMessage): Json[] {
  const blocks = blocksOf(message.content);

  if (message.role === "assistant") {
    const toolCalls = blocks
      .filter((b) => b.type === "tool_use")
      .map((b) => ({
        id: b.id,
        type: "function",
        function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
      }));
    const text = textOf(blocks);
    if (toolCalls.length === 0) return [{ role: "assistant", content: text }];
    return [{ role: "assistant", content: text || null, tool_calls: toolCalls }];
  }

  // Tool results must directly follow the assistant message that asked for them, so they come first.
  const toolImages: Json[] = [];
  const out: Json[] = blocks
    .filter((b) => b.type === "tool_result")
    .map((b) => {
      const { text, images } = toolResultParts(b);
      toolImages.push(...images);
      return { role: "tool", tool_call_id: b.tool_use_id, content: text };
    });
  const images = [...toolImages, ...blocks.filter((b) => b.type === "image").flatMap((b) => imagePart(b) ?? [])];
  const text = textOf(blocks);
  if (images.length > 0) {
    out.push({ role: "user", content: [...(text ? [{ type: "text", text }] : []), ...images] });
  } else if (text || out.length === 0) {
    out.push({ role: "user", content: text });
  }
  return out;
}

function toOpenAIToolChoice(choice: NonNullable<AnthropicRequestBody["tool_choice"]>): unknown {
  if (choice.type === "any") return "required";
  if (choice.type === "tool") return { type: "function", function: { name: choice.name } };
  return choice.type; // "auto" and "none" are the same in both APIs
}

export function anthropicToOpenAIRequest(body: AnthropicRequestBody, targetModel: string): Json {
  const system = textOf(blocksOf(body.system), "\n");
  const out: Json = {
    model: targetModel,
    messages: [
      ...(system ? [{ role: "system", content: system }] : []),
      ...(body.messages ?? []).flatMap(toOpenAIMessages),
    ],
    stream: Boolean(body.stream),
  };
  if (body.stream) out.stream_options = { include_usage: true };
  if (body.max_tokens !== undefined) out.max_tokens = body.max_tokens;
  if (body.temperature !== undefined) out.temperature = body.temperature;
  if (body.top_p !== undefined) out.top_p = body.top_p;
  if (body.stop_sequences !== undefined) out.stop = body.stop_sequences;
  if (body.thinking?.type === "enabled") {
    const budget = body.thinking.budget_tokens ?? 4096;
    out.reasoning_effort = budget <= 2048 ? "low" : budget >= 16_000 ? "high" : "medium";
  }

  // Tools without a schema run on Anthropic's servers (web search, for example). No other provider has them.
  const tools = (body.tools ?? []).filter((t) => t.input_schema);
  if (tools.length > 0) {
    out.tools = tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    }));
    if (body.tool_choice) {
      out.tool_choice = toOpenAIToolChoice(body.tool_choice);
      if (body.tool_choice.disable_parallel_tool_use) out.parallel_tool_calls = false;
    }
  }
  return out;
}

function toStopReason(finishReason: unknown, usedTools: boolean): string {
  if (finishReason === "length") return "max_tokens";
  // Some providers finish with "stop" even though they called a tool.
  return usedTools ? "tool_use" : "end_turn";
}

function parseToolInput(args: string | undefined): Json {
  try {
    const parsed: unknown = JSON.parse(args || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Json) : {};
  } catch {
    // The client validates tool input and tells the model what is missing, so it can try again.
    return {};
  }
}

let fallbackIds = 0;
const newToolId = () => `toolu_cg_${Date.now().toString(36)}_${(fallbackIds += 1)}`;

function reasoningOf(obj: { reasoning_content?: unknown; reasoning?: unknown }): string {
  if (typeof obj.reasoning_content === "string" && obj.reasoning_content) return obj.reasoning_content;
  if (typeof obj.reasoning === "string" && obj.reasoning) return obj.reasoning;
  return "";
}

export function openAIToAnthropicResponse(data: Json, requestedModel: string): Json {
  const choice = (Array.isArray(data.choices) ? (data.choices as Json[])[0] : undefined) ?? {};
  const message = (choice.message ?? {}) as {
    content?: unknown;
    reasoning_content?: unknown;
    reasoning?: unknown;
    tool_calls?: OpenAIToolCall[];
  };
  const thinking = reasoningOf(message);
  const text = typeof message.content === "string" ? message.content : "";
  const toolCalls = message.tool_calls ?? [];
  const usage = (data.usage ?? {}) as Record<string, number>;

  return {
    id: typeof data.id === "string" ? data.id : `msg_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: requestedModel,
    content: [
      ...(thinking ? [{ type: "thinking", thinking }] : []),
      ...(text || (toolCalls.length === 0 && !thinking) ? [{ type: "text", text }] : []),
      ...toolCalls.map((call) => ({
        type: "tool_use",
        id: call.id || newToolId(),
        name: call.function?.name ?? "",
        input: parseToolInput(call.function?.arguments),
      })),
    ],
    stop_reason: toStopReason(choice.finish_reason, toolCalls.length > 0),
    stop_sequence: null,
    usage: { input_tokens: usage.prompt_tokens ?? 0, output_tokens: usage.completion_tokens ?? 0 },
  };
}

interface PendingTool {
  id: string;
  name: string;
  args: string;
}

/**
 * Rewrites a Chat Completions SSE stream as an Anthropic Messages SSE stream.
 *
 * Anthropic allows one open content block at a time, while OpenAI may mix chunks of
 * several tool calls. The first tool call is streamed live and the others are sent
 * whole at the end.
 */
export function openAIToAnthropicStream(requestedModel: string): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const tools = new Map<number, PendingTool>();
  let buffer = "";
  let started = false;
  let ended = false;
  let blockIndex = -1;
  let open: "thinking" | "text" | "tool" | null = null;
  let liveTool: number | null = null;
  let lateText = "";
  let finishReason: unknown = null;
  let sawDone = false;
  let usage = { input_tokens: 0, output_tokens: 0 };

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(bytes, controller) {
      buffer += decoder.decode(bytes, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) handleLine(line, controller);
    },
    flush(controller) {
      handleLine(buffer + decoder.decode(), controller);
      if (finishReason !== null || sawDone) finish(controller);
      else fail(controller, "The provider ended the stream early");
    },
  });

  type Controller = TransformStreamDefaultController<Uint8Array>;

  function emit(controller: Controller, type: string, data: Json): void {
    controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`));
  }

  function openBlock(controller: Controller, kind: "thinking" | "text" | "tool", block: Json): void {
    closeBlock(controller);
    blockIndex += 1;
    open = kind;
    emit(controller, "content_block_start", { index: blockIndex, content_block: block });
  }

  function closeBlock(controller: Controller): void {
    if (open === null) return;
    emit(controller, "content_block_stop", { index: blockIndex });
    open = null;
  }

  function sendThinking(controller: Controller, thinking: string): void {
    if (open !== "thinking") openBlock(controller, "thinking", { type: "thinking", thinking: "" });
    emit(controller, "content_block_delta", { index: blockIndex, delta: { type: "thinking_delta", thinking } });
  }

  function sendText(controller: Controller, text: string): void {
    if (open !== "text") openBlock(controller, "text", { type: "text", text: "" });
    emit(controller, "content_block_delta", { index: blockIndex, delta: { type: "text_delta", text } });
  }

  function startTool(controller: Controller, tool: PendingTool): void {
    openBlock(controller, "tool", { type: "tool_use", id: tool.id || newToolId(), name: tool.name, input: {} });
    sendToolInput(controller, tool.args);
  }

  function sendToolInput(controller: Controller, json: string): void {
    if (!json) return;
    emit(controller, "content_block_delta", { index: blockIndex, delta: { type: "input_json_delta", partial_json: json } });
  }

  function start(controller: Controller, id: unknown): void {
    if (started) return;
    started = true;
    emit(controller, "message_start", {
      message: {
        id: typeof id === "string" && id ? id : `msg_${Date.now()}`,
        type: "message",
        role: "assistant",
        model: requestedModel,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    });
  }

  function handleLine(line: string, controller: Controller): void {
    if (ended || !line.startsWith("data:")) return; // blank lines, comments and other SSE fields
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") {
      sawDone = true;
      return;
    }
    let chunk: Json;
    try {
      chunk = JSON.parse(payload) as Json;
    } catch {
      return;
    }
    if (chunk.error) {
      const message = (chunk.error as { message?: unknown }).message;
      fail(controller, typeof message === "string" ? message : "The provider reported an error");
      return;
    }

    start(controller, chunk.id);
    const reported = chunk.usage as Record<string, number> | null | undefined;
    if (reported) {
      usage = { input_tokens: reported.prompt_tokens ?? 0, output_tokens: reported.completion_tokens ?? 0 };
    }
    const choice = Array.isArray(chunk.choices) ? (chunk.choices as Json[])[0] : undefined;
    if (!choice) return;
    const delta = (choice.delta ?? {}) as {
      content?: unknown;
      reasoning_content?: unknown;
      reasoning?: unknown;
      tool_calls?: OpenAIToolCall[];
    };
    const thinking = reasoningOf(delta);
    if (thinking && tools.size === 0) {
      sendThinking(controller, thinking);
    }
    if (typeof delta.content === "string" && delta.content) {
      if (tools.size === 0) sendText(controller, delta.content);
      else lateText += delta.content;
    }
    (delta.tool_calls ?? []).forEach((call, position) => handleToolCall(call, call.index ?? position, controller));
    if (choice.finish_reason) finishReason = choice.finish_reason;
  }

  function handleToolCall(call: OpenAIToolCall, index: number, controller: Controller): void {
    const args = call.function?.arguments ?? "";
    const known = tools.get(index);
    const tool = known ?? { id: "", name: "", args: "" };
    if (!known) tools.set(index, tool);
    tool.id ||= call.id ?? "";
    tool.name ||= call.function?.name ?? "";
    tool.args += args;
    if (liveTool === index) {
      sendToolInput(controller, args);
    } else if (liveTool === null && tool.name) {
      liveTool = index;
      startTool(controller, tool);
    }
  }

  function finish(controller: Controller): void {
    if (ended) return;
    start(controller, null);
    for (const [index, tool] of tools) {
      if (index !== liveTool && tool.name) startTool(controller, tool);
    }
    if (lateText) sendText(controller, lateText);
    if (blockIndex === -1) openBlock(controller, "text", { type: "text", text: "" });
    closeBlock(controller);
    emit(controller, "message_delta", {
      delta: { stop_reason: toStopReason(finishReason, tools.size > 0), stop_sequence: null },
      usage,
    });
    emit(controller, "message_stop", {});
    ended = true;
  }

  function fail(controller: Controller, message: string): void {
    if (ended) return;
    emit(controller, "error", { error: { type: "api_error", message } });
    ended = true;
  }
}

/** Re-wraps a complete reply as SSE, for providers that ignore `stream: true`. */
export function chatCompletionAsSse(data: Json): string {
  const choice = (Array.isArray(data.choices) ? (data.choices as Json[])[0] : undefined) ?? {};
  const chunk = {
    id: data.id,
    choices: [{ delta: choice.message ?? {}, finish_reason: choice.finish_reason ?? "stop" }],
    usage: data.usage,
  };
  return `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
}

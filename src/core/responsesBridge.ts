/**
 * Translates the OpenAI Responses API to and from Chat Completions, so a client such
 * as Codex CLI can use any OpenAI-compatible provider.
 */

type Json = Record<string, unknown>;

interface ChatToolCall {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

const asArray = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((v): v is Json => typeof v === "object" && v !== null) : [];

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  return asArray(content)
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("");
}

/** Plain text stays a string, because not every provider accepts content parts. */
function toChatContent(content: unknown): unknown {
  const images = asArray(content).filter((part) => part.type === "input_image" && typeof part.image_url === "string");
  const text = contentText(content);
  if (images.length === 0) return text;
  return [
    ...(text ? [{ type: "text", text }] : []),
    ...images.map((part) => ({ type: "image_url", image_url: { url: part.image_url } })),
  ];
}

function toChatMessages(input: unknown): Json[] {
  if (typeof input === "string") return [{ role: "user", content: input }];
  const messages: Json[] = [];

  for (const item of Array.isArray(input) ? (input as unknown[]) : []) {
    if (typeof item === "string") {
      messages.push({ role: "user", content: item });
      continue;
    }
    if (typeof item !== "object" || item === null) continue;
    const entry = item as Json;

    if (entry.type === "function_call") {
      const call = { id: entry.call_id, type: "function", function: { name: entry.name, arguments: entry.arguments ?? "{}" } };
      // Parallel calls are separate items here but belong to one assistant message in Chat Completions.
      const last = messages.at(-1);
      if (last?.role === "assistant") last.tool_calls = [...asArray(last.tool_calls), call];
      else messages.push({ role: "assistant", content: null, tool_calls: [call] });
    } else if (entry.type === "function_call_output") {
      messages.push({ role: "tool", tool_call_id: entry.call_id, content: contentText(entry.output) });
    } else if (entry.type === undefined || entry.type === "message") {
      // "developer" is OpenAI's newer name for "system", and most other providers reject it.
      const role = entry.role === "developer" ? "system" : typeof entry.role === "string" ? entry.role : "user";
      messages.push({ role, content: toChatContent(entry.content) });
    }
    // Reasoning items and OpenAI's hosted tool calls mean nothing to other providers.
  }
  return messages;
}

function toResponseFormat(text: unknown): Json | undefined {
  const format = (text as { format?: Json } | undefined)?.format;
  if (format?.type === "json_object") return { type: "json_object" };
  if (format?.type !== "json_schema") return undefined;
  return { type: "json_schema", json_schema: { name: format.name, schema: format.schema, strict: format.strict } };
}

export function responsesToChatRequest(body: Json, targetModel: string): Json {
  const out: Json = {
    model: targetModel,
    messages: [
      ...(typeof body.instructions === "string" && body.instructions
        ? [{ role: "system", content: body.instructions }]
        : []),
      ...toChatMessages(body.input),
    ],
    stream: Boolean(body.stream),
  };
  if (body.stream) out.stream_options = { include_usage: true };
  if (typeof body.max_output_tokens === "number") out.max_tokens = body.max_output_tokens;
  if (typeof body.temperature === "number") out.temperature = body.temperature;
  if (typeof body.top_p === "number") out.top_p = body.top_p;
  const responseFormat = toResponseFormat(body.text);
  if (responseFormat) out.response_format = responseFormat;

  // Only function tools exist outside OpenAI. Hosted tools such as web_search are left out.
  const tools = asArray(body.tools).filter((tool) => tool.type === "function");
  if (tools.length > 0) {
    out.tools = tools.map(({ name, description, parameters, strict }) => ({
      type: "function",
      function: { name, description, parameters, ...(strict ? { strict } : {}) },
    }));
    const choice = body.tool_choice;
    if (typeof choice === "string") out.tool_choice = choice;
    else if ((choice as Json | undefined)?.type === "function") {
      out.tool_choice = { type: "function", function: { name: (choice as Json).name } };
    }
    if (typeof body.parallel_tool_calls === "boolean") out.parallel_tool_calls = body.parallel_tool_calls;
  }
  return out;
}

function toUsage(usage: unknown): Json | null {
  if (!usage || typeof usage !== "object") return null;
  const u = usage as Record<string, unknown>;
  const count = (value: unknown) => (typeof value === "number" ? value : 0);
  const input = count(u.prompt_tokens);
  const output = count(u.completion_tokens);
  return {
    input_tokens: input,
    input_tokens_details: { cached_tokens: count((u.prompt_tokens_details as Json | undefined)?.cached_tokens) },
    output_tokens: output,
    output_tokens_details: {
      reasoning_tokens: count((u.completion_tokens_details as Json | undefined)?.reasoning_tokens),
    },
    total_tokens: count(u.total_tokens) || input + output,
  };
}

let counter = 0;
const newId = (prefix: string) => `${prefix}_cg_${Date.now().toString(36)}_${(counter += 1)}`;

const messageItem = (id: string, text: string, status = "completed"): Json => ({
  type: "message",
  id,
  status,
  role: "assistant",
  content: [{ type: "output_text", text, annotations: [] }],
});

const functionItem = (id: string, callId: string, name: string, args: string, status = "completed"): Json => ({
  type: "function_call",
  id,
  status,
  call_id: callId,
  name,
  arguments: args,
});

/** A cut-off or filtered reply is "incomplete", so the client does not take it for a full answer. */
function outcome(finishReason: unknown): Json {
  if (finishReason === "length") return { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } };
  if (finishReason === "content_filter") return { status: "incomplete", incomplete_details: { reason: "content_filter" } };
  return { status: "completed", incomplete_details: null };
}

export function chatToResponsesResponse(data: Json, requestedModel: string): Json {
  const choice = asArray(data.choices)[0] ?? {};
  const message = (choice.message ?? {}) as { content?: unknown; tool_calls?: ChatToolCall[] };
  const text = typeof message.content === "string" ? message.content : "";
  const calls = message.tool_calls ?? [];
  return {
    id: typeof data.id === "string" ? data.id : newId("resp"),
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    ...outcome(choice.finish_reason),
    model: requestedModel,
    output: [
      ...(text || calls.length === 0 ? [messageItem(newId("msg"), text)] : []),
      ...calls.map((call) =>
        functionItem(newId("fc"), call.id || newId("call"), call.function?.name ?? "", call.function?.arguments || "{}"),
      ),
    ],
    output_text: text,
    usage: toUsage(data.usage) ?? toUsage({}),
  };
}

interface OpenItem {
  kind: "message" | "function_call";
  index: number;
  id: string;
  callId: string;
  name: string;
  /** Text for a message, JSON arguments for a function call. */
  value: string;
  announced: boolean;
}

/** Rewrites a Chat Completions SSE stream as Responses API events. */
export function chatToResponsesStream(requestedModel: string): TransformStream<Uint8Array, Uint8Array> {
  type Controller = TransformStreamDefaultController<Uint8Array>;
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const response = {
    id: newId("resp"),
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    model: requestedModel,
  };
  const output: Json[] = [];
  const calls = new Map<number, OpenItem>();
  let message: OpenItem | null = null;
  let nextIndex = 0;
  let sequence = 0;
  let buffer = "";
  let usage: Json | null = null;
  let finishReason: unknown = null;
  let sawDone = false;
  let ended = false;

  function emit(controller: Controller, type: string, data: Json): void {
    controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence, ...data })}\n\n`));
    sequence += 1;
  }

  function itemOf(item: OpenItem, status: string): Json {
    return item.kind === "message"
      ? messageItem(item.id, item.value, status)
      : functionItem(item.id, item.callId, item.name, item.value, status);
  }

  function announce(controller: Controller, item: OpenItem): void {
    item.announced = true;
    const empty = { ...itemOf({ ...item, value: "" }, "in_progress"), ...(item.kind === "message" ? { content: [] } : {}) };
    emit(controller, "response.output_item.added", { output_index: item.index, item: empty });
    if (item.kind === "message") {
      emit(controller, "response.content_part.added", {
        item_id: item.id,
        output_index: item.index,
        content_index: 0,
        part: { type: "output_text", text: "", annotations: [] },
      });
    }
  }

  function sendDelta(controller: Controller, item: OpenItem, delta: string): void {
    if (!delta) return;
    const at = { item_id: item.id, output_index: item.index };
    if (item.kind === "message") emit(controller, "response.output_text.delta", { ...at, content_index: 0, delta, logprobs: [] });
    else emit(controller, "response.function_call_arguments.delta", { ...at, delta });
  }

  function close(controller: Controller, item: OpenItem): void {
    const at = { item_id: item.id, output_index: item.index };
    if (item.kind === "message") {
      emit(controller, "response.output_text.done", { ...at, content_index: 0, text: item.value, logprobs: [] });
      emit(controller, "response.content_part.done", {
        ...at,
        content_index: 0,
        part: { type: "output_text", text: item.value, annotations: [] },
      });
    } else {
      item.value ||= "{}";
      emit(controller, "response.function_call_arguments.done", { ...at, name: item.name, arguments: item.value });
    }
    const done = itemOf(item, "completed");
    output[item.index] = done;
    emit(controller, "response.output_item.done", { output_index: item.index, item: done });
  }

  function newItem(kind: OpenItem["kind"]): OpenItem {
    const id = newId(kind === "message" ? "msg" : "fc");
    return { kind, index: nextIndex++, id, callId: "", name: "", value: "", announced: false };
  }

  function onText(controller: Controller, text: string): void {
    if (!message) {
      message = newItem("message");
      announce(controller, message);
    }
    message.value += text;
    sendDelta(controller, message, text);
  }

  function onToolCall(controller: Controller, call: ChatToolCall, key: number): void {
    if (message) {
      close(controller, message);
      message = null;
    }
    let item = calls.get(key);
    if (!item) {
      item = newItem("function_call");
      calls.set(key, item);
    }
    item.callId ||= call.id ?? "";
    item.name ||= call.function?.name ?? "";
    const args = call.function?.arguments ?? "";
    item.value += args;
    if (item.announced) {
      sendDelta(controller, item, args);
    } else if (item.name) {
      item.callId ||= newId("call");
      announce(controller, item);
      sendDelta(controller, item, item.value);
    }
  }

  function onLine(line: string, controller: Controller): void {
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
      const reason = (chunk.error as { message?: unknown }).message;
      fail(controller, typeof reason === "string" ? reason : "The provider reported an error");
      return;
    }
    usage = toUsage(chunk.usage) ?? usage;
    const choice = asArray(chunk.choices)[0];
    if (!choice) return;
    const delta = (choice.delta ?? {}) as { content?: unknown; tool_calls?: ChatToolCall[] };
    if (typeof delta.content === "string" && delta.content) onText(controller, delta.content);
    (delta.tool_calls ?? []).forEach((call, position) => onToolCall(controller, call, call.index ?? position));
    if (choice.finish_reason) finishReason = choice.finish_reason;
  }

  function finish(controller: Controller): void {
    if (ended) return;
    if (!message && nextIndex === 0) onText(controller, "");
    const open = [...(message ? [message] : []), ...calls.values()].filter((item) => item.announced);
    open.sort((a, b) => a.index - b.index).forEach((item) => close(controller, item));
    const result = outcome(finishReason);
    emit(controller, `response.${String(result.status)}`, {
      response: { ...response, ...result, error: null, output: output.filter(Boolean), usage },
    });
    ended = true;
  }

  function fail(controller: Controller, reason: string): void {
    if (ended) return;
    emit(controller, "response.failed", {
      response: { ...response, status: "failed", error: { code: "server_error", message: reason }, output: output.filter(Boolean), usage },
    });
    ended = true;
  }

  return new TransformStream<Uint8Array, Uint8Array>({
    start(controller) {
      const pending = { ...response, status: "in_progress", error: null, incomplete_details: null, output: [], usage: null };
      emit(controller, "response.created", { response: pending });
      emit(controller, "response.in_progress", { response: pending });
    },
    transform(bytes, controller) {
      buffer += decoder.decode(bytes, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) onLine(line, controller);
    },
    flush(controller) {
      onLine(buffer + decoder.decode(), controller);
      if (finishReason !== null || sawDone) finish(controller);
      else fail(controller, "The provider ended the stream early");
    },
  });
}

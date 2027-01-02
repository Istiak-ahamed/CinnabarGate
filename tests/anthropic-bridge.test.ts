import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";

type Json = Record<string, any>;

function setup(upstream: () => Response) {
  const keyManager = new KeyManager({ masterKey: "test" });
  keyManager.addProviderKey({ providerId: "groq", label: "main", apiKey: "gsk_test_key", enabled: true, weight: 1, priority: 1 });
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => upstream());
  const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", keyManager, fetchImpl });
  const send = (body: Json) =>
    app.request("/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "groq/test-model", max_tokens: 100, messages: [{ role: "user", content: "hi" }], ...body }),
    });
  const sent = () => JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)) as Json;
  return { send, sent };
}

const completion = (message: Json, finish_reason = "stop") =>
  Response.json({ id: "chatcmpl_1", choices: [{ message, finish_reason }], usage: { prompt_tokens: 7, completion_tokens: 3 } });

/** Streams the payloads split into small byte chunks, so events and characters are cut mid-way. */
function sse(chunks: Array<Json | string>, size = 7): Response {
  const bytes = new TextEncoder().encode(
    chunks.map((c) => (typeof c === "string" ? c : `data: ${JSON.stringify(c)}`) + "\n\n").join(""),
  );
  let at = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream" } });
}
const delta = (d: Json, finish_reason: string | null = null) => ({ id: "chatcmpl_1", choices: [{ delta: d, finish_reason }] });
const tool = (index: number, fn: Json, id?: string) => delta({ tool_calls: [{ index, id, function: fn }] });

async function events(res: Response): Promise<Json[]> {
  return (await res.text())
    .split("\n\n")
    .filter(Boolean)
    .map((e) => {
      const [name, data] = e.split("\n");
      const parsed = JSON.parse(data.slice(6)) as Json;
      expect(name).toBe(`event: ${parsed.type}`);
      return parsed;
    });
}

/** Rebuilds the message the way an Anthropic client does, and fails on invalid event order. */
function assemble(list: Json[]): Json {
  expect(list[0].type).toBe("message_start");
  expect(list.at(-1)!.type).toBe("message_stop");
  const message = structuredClone(list[0].message) as Json;
  let open: number | null = null;
  const inputs: Record<number, string> = {};
  for (const e of list.slice(1)) {
    if (e.type === "content_block_start") {
      expect(open).toBeNull();
      expect(e.index).toBe(message.content.length);
      open = e.index;
      message.content.push(structuredClone(e.content_block));
    } else if (e.type === "content_block_delta") {
      expect(e.index).toBe(open);
      if (e.delta.type === "text_delta") message.content[e.index].text += e.delta.text;
      else if (e.delta.type === "thinking_delta") message.content[e.index].thinking += e.delta.thinking;
      else inputs[e.index] = (inputs[e.index] ?? "") + e.delta.partial_json;
    } else if (e.type === "content_block_stop") {
      expect(e.index).toBe(open);
      if (message.content[e.index].type === "tool_use") message.content[e.index].input = JSON.parse(inputs[e.index] || "{}");
      open = null;
    } else if (e.type === "message_delta") {
      expect(open).toBeNull();
      Object.assign(message, e.delta, { usage: e.usage });
    }
  }
  return message;
}

describe("/v1/messages to an OpenAI-compatible provider", () => {
  it("translates tools, tool calls, tool results and images in the request", async () => {
    const t = setup(() => completion({ content: "ok" }));
    await t.send({
      system: [{ type: "text", text: "Be brief.", cache_control: { type: "ephemeral" } }, { type: "text", text: "Use tools." }],
      tools: [
        { name: "read_file", description: "Reads a file", input_schema: { type: "object", properties: { path: { type: "string" } } } },
        { type: "web_search_20250305", name: "web_search" },
      ],
      tool_choice: { type: "any", disable_parallel_tool_use: true },
      messages: [
        { role: "user", content: "Read a.txt" },
        {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "private", signature: "x" },
            { type: "text", text: "Reading." },
            { type: "tool_use", id: "toolu_1", name: "read_file", input: { path: "a.txt" } },
          ],
        },
        {
          role: "user",
          content: [
            { type: "text", text: "And this image:" },
            { type: "tool_result", tool_use_id: "toolu_1", is_error: true, content: [{ type: "text", text: "not found" }] },
            { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
          ],
        },
      ],
    });
    expect(t.sent()).toMatchObject({
      model: "test-model",
      stream: false,
      tool_choice: "required",
      parallel_tool_calls: false,
      messages: [
        { role: "system", content: "Be brief.\nUse tools." },
        { role: "user", content: "Read a.txt" },
        {
          role: "assistant",
          content: "Reading.",
          tool_calls: [{ id: "toolu_1", type: "function", function: { name: "read_file", arguments: '{"path":"a.txt"}' } }],
        },
        { role: "tool", tool_call_id: "toolu_1", content: "Error:\nnot found" },
        { role: "user", content: [{ type: "text", text: "And this image:" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] },
      ],
    });
    // Only tools the provider can run are offered, and private thinking is never forwarded.
    expect(t.sent().tools.map((x: Json) => x.function.name)).toEqual(["read_file"]);
    expect(JSON.stringify(t.sent())).not.toContain("private");
  });

  it("returns tool calls as tool_use blocks", async () => {
    const t = setup(() =>
      completion({ content: null, tool_calls: [{ id: "call_1", function: { name: "read_file", arguments: '{"path":"a.txt"}' } }] }, "tool_calls"),
    );
    expect(await (await t.send({})).json()).toMatchObject({
      content: [{ type: "tool_use", id: "call_1", name: "read_file", input: { path: "a.txt" } }],
      stop_reason: "tool_use",
      usage: { input_tokens: 7, output_tokens: 3 },
    });
  });

  it("streams text as Anthropic events, even when bytes are cut mid-character", async () => {
    for (const size of [1, 7, 4096]) {
      const t = setup(() =>
        sse([": keep-alive comment", delta({ role: "assistant", content: "" }), delta({ content: "Héllo " }), delta({ content: "世界" }), delta({}, "stop"), { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } }, "data: [DONE]"], size),
      );
      const res = await t.send({ stream: true });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      expect(assemble(await events(res))).toMatchObject({
        role: "assistant",
        model: "groq/test-model",
        content: [{ type: "text", text: "Héllo 世界" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 7, output_tokens: 3 },
      });
      expect(t.sent()).toMatchObject({ stream: true, stream_options: { include_usage: true } });
    }
  });

  it("streams text followed by parallel tool calls, including interleaved chunks", async () => {
    const t = setup(() =>
      sse([
        delta({ content: "Reading." }),
        tool(0, { name: "read_file", arguments: "" }, "call_a"),
        tool(0, { arguments: '{"path":' }),
        tool(1, { name: "list_dir", arguments: '{"dir"' }, "call_b"),
        tool(0, { arguments: '"a.txt"}' }),
        tool(1, { arguments: ':"."}' }),
        delta({}, "tool_calls"),
        "data: [DONE]",
      ]),
    );
    expect(assemble(await events(await t.send({ stream: true })))).toMatchObject({
      content: [
        { type: "text", text: "Reading." },
        { type: "tool_use", id: "call_a", name: "read_file", input: { path: "a.txt" } },
        { type: "tool_use", id: "call_b", name: "list_dir", input: { dir: "." } },
      ],
      stop_reason: "tool_use",
    });
  });

  it("reports max_tokens, and tool use from providers that finish with stop", async () => {
    const cut = setup(() => sse([delta({ content: "a" }, "length"), "data: [DONE]"]));
    expect(assemble(await events(await cut.send({ stream: true }))).stop_reason).toBe("max_tokens");
    const odd = setup(() => sse([tool(0, { name: "x", arguments: "{}" }, "c"), delta({}, "stop"), "data: [DONE]"]));
    expect(assemble(await events(await odd.send({ stream: true }))).stop_reason).toBe("tool_use");
  });

  it("sends an error event when the provider fails or stops mid-stream", async () => {
    const broken = setup(() => sse([delta({ content: "par" }), { error: { message: "overloaded" } }]));
    expect((await events(await broken.send({ stream: true }))).at(-1)).toEqual({ type: "error", error: { type: "api_error", message: "overloaded" } });
    const cut = setup(() => sse([delta({ content: "par" })]));
    const list = await events(await cut.send({ stream: true }));
    expect(list.at(-1)!.type).toBe("error");
    expect(list.some((e) => e.type === "message_stop")).toBe(false);
  });

  it("still streams when the provider ignores stream and answers with JSON", async () => {
    const t = setup(() => completion({ content: "pong", tool_calls: [{ id: "c1", function: { name: "x", arguments: "{}" } }] }, "tool_calls"));
    expect(assemble(await events(await t.send({ stream: true })))).toMatchObject({
      content: [{ type: "text", text: "pong" }, { type: "tool_use", id: "c1", name: "x", input: {} }],
      stop_reason: "tool_use",
      usage: { input_tokens: 7, output_tokens: 3 },
    });
  });

  it("passes an upstream error through with its status", async () => {
    const t = setup(() => Response.json({ error: { message: "bad model" } }, { status: 404 }));
    expect((await t.send({ stream: true })).status).toBe(404);
  });

  it("maps non-streaming reasoning_content to an Anthropic thinking block", async () => {
    const t = setup(() => completion({ reasoning_content: "step 1", content: "answer" }));
    expect(await (await t.send({})).json()).toMatchObject({
      content: [
        { type: "thinking", thinking: "step 1" },
        { type: "text", text: "answer" },
      ],
      stop_reason: "end_turn",
    });
  });

  it("streams reasoning_content as thinking_delta events ahead of text and tool calls", async () => {
    const t = setup(() =>
      sse([
        delta({ reasoning_content: "think " }),
        delta({ reasoning: "more" }),
        delta({ content: "done" }),
        tool(0, { name: "read_file", arguments: '{"path":"a.txt"}' }, "call_1"),
        delta({}, "tool_calls"),
        "data: [DONE]",
      ]),
    );
    expect(assemble(await events(await t.send({ stream: true })))).toMatchObject({
      content: [
        { type: "thinking", thinking: "think more" },
        { type: "text", text: "done" },
        { type: "tool_use", id: "call_1", name: "read_file", input: { path: "a.txt" } },
      ],
      stop_reason: "tool_use",
    });
  });

  it("maps Anthropic thinking budget_tokens to reasoning_effort", async () => {
    const t = setup(() => completion({ content: "ok" }));
    await t.send({ thinking: { type: "enabled", budget_tokens: 20000 } });
    expect(t.sent().reasoning_effort).toBe("high");
  });

  it("forwards images inside tool_result blocks in a follow-up user multimodal message", async () => {
    const t = setup(() => completion({ content: "saw screenshot" }));
    await t.send({
      messages: [
        {
          role: "assistant",
          content: [{ type: "tool_use", id: "toolu_img", name: "screenshot", input: {} }],
        },
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "toolu_img",
              content: [
                { type: "text", text: "Captured viewport" },
                { type: "image", source: { type: "base64", media_type: "image/png", data: "BBBB" } },
              ],
            },
          ],
        },
      ],
    });
    expect(t.sent().messages).toEqual([
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "toolu_img", type: "function", function: { name: "screenshot", arguments: "{}" } }],
      },
      {
        role: "tool",
        tool_call_id: "toolu_img",
        content: "Captured viewport\n[image attached in follow-up user message]",
      },
      {
        role: "user",
        content: [{ type: "image_url", image_url: { url: "data:image/png;base64,BBBB" } }],
      },
    ]);
  });
});

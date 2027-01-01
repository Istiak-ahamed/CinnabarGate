import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/core/config.js";
import { AgentConfigurator } from "../src/server/agents.js";
import { createApp } from "../src/server/app.js";
import { KeyManager } from "../src/server/keyManager.js";

type Json = Record<string, any>;

function setup(upstream: () => Response = () => completion({ content: "ok" })) {
  const keyManager = new KeyManager({ masterKey: "test" });
  keyManager.addProviderKey({ providerId: "groq", label: "main", apiKey: "gsk_test_key", enabled: true, weight: 1, priority: 1 });
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => upstream());
  const app = createApp(loadConfig({}), { webDistDir: "/nonexistent-dist-web", keyManager, fetchImpl });
  const send = (body: Json) =>
    app.request("/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "groq/test-model", input: "hi", ...body }),
    });
  const sent = () => JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)) as Json;
  return { send, sent, fetchImpl };
}

const usage = { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10, prompt_tokens_details: { cached_tokens: 5 } };
const completion = (message: Json, finish_reason = "stop") => Response.json({ id: "chatcmpl_1", choices: [{ message, finish_reason }], usage });

/** Streams the payloads in small byte chunks, so events and characters are cut mid-way. */
function sse(chunks: Array<Json | string>, size = 7): Response {
  const bytes = new TextEncoder().encode(chunks.map((c) => (typeof c === "string" ? c : `data: ${JSON.stringify(c)}`) + "\n\n").join(""));
  let at = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.length) return c.close();
      c.enqueue(bytes.slice(at, (at += size)));
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream" } });
}
const delta = (d: Json, finish_reason: string | null = null) => ({ choices: [{ delta: d, finish_reason }] });
const tool = (index: number, fn: Json, id?: string) => delta({ tool_calls: [{ index, id, function: fn }] });

/**
 * Reads the stream by the rules in Codex's own parser (codex-rs/codex-api/src/sse/responses.rs):
 * items count when "done", and the stream must end with a completed response that has an id.
 */
async function read(res: Response): Promise<{ items: Json[]; final: Json; text: string }> {
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  const events = (await res.text()).split("\n\n").filter(Boolean).map((e) => {
    const [name, data] = e.split("\n");
    const parsed = JSON.parse(data.slice(6)) as Json;
    expect(name).toBe(`event: ${parsed.type}`);
    return parsed;
  });
  expect(events.map((e) => e.sequence_number)).toEqual(events.map((_, i) => i));
  expect(events[0].type).toBe("response.created");
  const items: Json[] = [];
  const open = new Map<number, { item: Json; value: string }>();
  let text = "";
  for (const e of events) {
    const current = open.get(e.output_index);
    if (e.type === "response.output_item.added") open.set(e.output_index, { item: e.item, value: "" });
    else if (e.type === "response.output_text.delta" || e.type === "response.function_call_arguments.delta") {
      expect(e.item_id).toBe(current!.item.id);
      current!.value += e.delta;
      if (e.type === "response.output_text.delta") text += e.delta;
    } else if (e.type === "response.output_item.done") {
      expect(e.item.id).toBe(current!.item.id);
      expect(e.item.type === "message" ? e.item.content[0].text : e.item.arguments).toBe(current!.value || (e.item.type === "message" ? "" : "{}"));
      items.push(e.item);
      open.delete(e.output_index);
    }
  }
  const final = events.at(-1)!;
  expect(final.response.id).toBe(events[0].response.id);
  if (final.type !== "response.failed") {
    expect(open.size).toBe(0);
    expect(final.response.output).toEqual(items);
  }
  return { items, final, text };
}

describe("/v1/responses to an OpenAI-compatible provider", () => {
  it("translates a tool conversation the way Codex sends it", async () => {
    const t = setup();
    await t.send({
      instructions: "You are a coding agent.",
      tools: [
        { type: "function", name: "shell", description: "Runs a command", parameters: { type: "object" }, strict: false },
        { type: "web_search" },
      ],
      tool_choice: "auto",
      parallel_tool_calls: true,
      store: false,
      max_output_tokens: 50,
      input: [
        { type: "message", role: "developer", content: [{ type: "input_text", text: "Be careful." }] },
        { type: "message", role: "user", content: [{ type: "input_text", text: "List files" }, { type: "input_image", image_url: "data:image/png;base64,AAAA" }] },
        { type: "message", role: "assistant", content: [{ type: "output_text", text: "Looking." }] },
        { type: "reasoning", summary: [], encrypted_content: "private" },
        { type: "function_call", call_id: "call_1", name: "shell", arguments: '{"cmd":"ls"}' },
        { type: "function_call", call_id: "call_2", name: "shell", arguments: '{"cmd":"pwd"}' },
        { type: "function_call_output", call_id: "call_1", output: "a.txt" },
        { type: "function_call_output", call_id: "call_2", output: [{ type: "input_text", text: "/work" }] },
      ],
    });
    expect(t.sent()).toEqual({
      model: "test-model",
      stream: false,
      max_tokens: 50,
      tools: [{ type: "function", function: { name: "shell", description: "Runs a command", parameters: { type: "object" } } }],
      tool_choice: "auto",
      parallel_tool_calls: true,
      messages: [
        { role: "system", content: "You are a coding agent." },
        { role: "system", content: "Be careful." },
        { role: "user", content: [{ type: "text", text: "List files" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] },
        {
          role: "assistant",
          content: "Looking.",
          tool_calls: [
            { id: "call_1", type: "function", function: { name: "shell", arguments: '{"cmd":"ls"}' } },
            { id: "call_2", type: "function", function: { name: "shell", arguments: '{"cmd":"pwd"}' } },
          ],
        },
        { role: "tool", tool_call_id: "call_1", content: "a.txt" },
        { role: "tool", tool_call_id: "call_2", content: "/work" },
      ],
    });
  });

  it("passes a JSON schema and a forced tool on", async () => {
    const t = setup();
    await t.send({
      text: { format: { type: "json_schema", name: "answer", schema: { type: "object" }, strict: true } },
      tools: [{ type: "function", name: "save", parameters: {} }],
      tool_choice: { type: "function", name: "save" },
    });
    expect(t.sent()).toMatchObject({
      response_format: { type: "json_schema", json_schema: { name: "answer", schema: { type: "object" }, strict: true } },
      tool_choice: { type: "function", function: { name: "save" } },
    });
  });

  it("returns tool calls and usage without streaming", async () => {
    const t = setup(() => completion({ content: null, tool_calls: [{ id: "call_1", function: { name: "shell", arguments: '{"cmd":"ls"}' } }] }, "tool_calls"));
    const body = (await (await t.send({})).json()) as Json;
    expect(body).toMatchObject({
      status: "completed",
      output: [{ type: "function_call", call_id: "call_1", name: "shell", arguments: '{"cmd":"ls"}' }],
      usage: { input_tokens: 7, input_tokens_details: { cached_tokens: 5 }, output_tokens: 3, total_tokens: 10 },
    });
    expect(body.output).toHaveLength(1);
  });

  it("streams text, even when bytes are cut mid-character", async () => {
    for (const size of [1, 7, 4096]) {
      const t = setup(() => sse([": keep-alive", delta({ role: "assistant", content: "" }), delta({ content: "Héllo " }), delta({ content: "世界" }), delta({}, "stop"), { choices: [], usage }, "data: [DONE]"], size));
      const { items, final, text } = await read(await t.send({ stream: true }));
      expect(text).toBe("Héllo 世界");
      expect(items).toMatchObject([{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Héllo 世界" }] }]);
      expect(final).toMatchObject({ type: "response.completed", response: { status: "completed", usage: { input_tokens: 7, output_tokens: 3, total_tokens: 10 } } });
      expect(t.sent()).toMatchObject({ stream: true, stream_options: { include_usage: true } });
    }
  });

  it("streams text and interleaved parallel tool calls", async () => {
    const t = setup(() =>
      sse([
        delta({ content: "Looking." }),
        tool(0, { name: "shell", arguments: "" }, "call_a"),
        tool(0, { arguments: '{"cmd":' }),
        tool(1, { name: "read", arguments: "" }, "call_b"),
        tool(0, { arguments: '"ls"}' }),
        delta({}, "tool_calls"),
        "data: [DONE]",
      ]),
    );
    const { items } = await read(await t.send({ stream: true }));
    expect(items).toMatchObject([
      { type: "message" },
      { type: "function_call", call_id: "call_a", name: "shell", arguments: '{"cmd":"ls"}' },
      { type: "function_call", call_id: "call_b", name: "read", arguments: "{}" },
    ]);
  });

  it("never presents a cut-off, failed or broken reply as complete", async () => {
    const end = async (chunks: Array<Json | string>) => (await read(await setup(() => sse(chunks)).send({ stream: true }))).final;
    expect(await end([delta({ content: "a" }, "length"), "data: [DONE]"])).toMatchObject({
      type: "response.incomplete",
      response: { incomplete_details: { reason: "max_output_tokens" } },
    });
    expect(await end([delta({ content: "a" }), { error: { message: "overloaded" } }])).toMatchObject({
      type: "response.failed",
      response: { status: "failed", error: { message: "overloaded" } },
    });
    expect((await end([delta({ content: "a" })])).type).toBe("response.failed");
  });

  it("streams a provider's plain JSON answer, and passes errors through", async () => {
    const { items } = await read(await setup(() => completion({ content: "pong" })).send({ stream: true }));
    expect(items).toMatchObject([{ content: [{ text: "pong" }] }]);
    expect((await setup(() => Response.json({}, { status: 404 })).send({ stream: true })).status).toBe(404);
  });

  it("refuses previous_response_id instead of silently losing the conversation", async () => {
    const t = setup();
    expect((await t.send({ previous_response_id: "resp_1" })).status).toBe(400);
    expect(t.fetchImpl).not.toHaveBeenCalled();
  });
});

describe("Codex CLI config", () => {
  it('uses wire_api "responses", and repairs a config written with the removed "chat"', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "cg-codex-"));
    try {
      const file = path.join(home, ".codex", "config.toml");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'model = "x"\n\n[model_providers.cinnabargate]\nname = "CinnabarGate"\nwire_api = "chat"\n\n[tools]\nkeep = true\n');
      new AgentConfigurator(home).applyPatch("codex-cli", { gatewayUrl: "http://127.0.0.1:4100" });
      const after = fs.readFileSync(file, "utf-8");
      expect(after).toContain('wire_api = "responses"');
      expect(after).not.toContain('"chat"');
      expect(after).toContain("keep = true");
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it, vi } from "vitest";
import { CinnabarGate, CinnabarGateError, RateLimitError } from "../packages/sdk/src/index.js";

describe("@cinnabargate/sdk", () => {
  it("defaults to http://127.0.0.1:4100 and calls health, models, tools, logs", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith("/health")) return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      if (u.endsWith("/v1/models")) {
        return new Response(JSON.stringify({ object: "list", data: [{ id: "cinnabar/auto" }] }), { status: 200 });
      }
      if (u.endsWith("/api/tools/tokenize")) {
        return new Response(
          JSON.stringify({ textLength: 5, wordCount: 1, estimatedTokens: 2, method: "offline-bpe-approx", sampleTokens: ["hel", "lo"] }),
          { status: 200 },
        );
      }
      if (u.endsWith("/api/tools/redact")) {
        return new Response(
          JSON.stringify({ redacted: "[REDACTED_EMAIL_1]", redactionCount: 1, placeholders: {}, typesDetected: ["EMAIL"], enabled: true }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ totalRequests: 1 }), { status: 200 });
    });

    const client = new CinnabarGate({ fetchImpl: mockFetch, apiKey: "cg-unit-test" });
    expect(client.baseUrl).toBe("http://127.0.0.1:4100");
    expect((await client.health()).status).toBe("ok");
    expect((await client.models.list()).data[0].id).toBe("cinnabar/auto");
    expect((await client.tools.tokenize("hello")).estimatedTokens).toBe(2);
    expect((await client.tools.redact("a@b.com")).redactionCount).toBe(1);
    expect((await client.logs.metrics()).totalRequests).toBe(1);

    const [, init] = mockFetch.mock.calls[0];
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer cg-unit-test");
  });

  it("streams SSE chunks from chat.completions.create({ stream: true })", async () => {
    const sse =
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n' +
      'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n' +
      "data: [DONE]\n\n";
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } }),
    );
    const client = new CinnabarGate({ fetchImpl: mockFetch });
    const stream = await client.chat.completions.create({
      model: "pollinations/openai-fast",
      messages: [{ role: "user", content: "hi" }],
      stream: true,
    });
    let out = "";
    for await (const chunk of stream) {
      out += chunk.choices?.[0]?.delta?.content ?? "";
    }
    expect(out).toBe("Hello");
  });

  it("throws RateLimitError on 429 and CinnabarGateError on 401", async () => {
    const mock429 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Too many requests", type: "rate_limit" } }), {
        status: 429,
        headers: { "retry-after": "12" },
      }),
    );
    const c1 = new CinnabarGate({ fetchImpl: mock429 });
    await expect(c1.health()).rejects.toBeInstanceOf(RateLimitError);

    const mock401 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Invalid key", type: "invalid_api_key" } }), {
        status: 401,
      }),
    );
    const c2 = new CinnabarGate({ fetchImpl: mock401 });
    await expect(c2.models.list()).rejects.toBeInstanceOf(CinnabarGateError);
  });
});

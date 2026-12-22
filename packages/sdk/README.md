# `@cinnabargate/sdk`

Official TypeScript / Node.js SDK for **CinnabarGate** (`http://127.0.0.1:4100`).

## Usage

```ts
import { CinnabarGate, RateLimitError } from "@cinnabargate/sdk";

const client = new CinnabarGate({
  baseUrl: "http://127.0.0.1:4100",
  apiKey: process.env.CINNABARGATE_API_KEY, // optional cg-... virtual key
});

// Health & models
const health = await client.health();
const models = await client.models.list();

// Non-streaming chat completion
const res = await client.chat.completions.create({
  model: "pollinations/openai-fast",
  messages: [{ role: "user", content: "Reply with OK" }],
});

// Streaming chat completion (AsyncIterable)
const stream = await client.chat.completions.create({
  model: "pollinations/openai-fast",
  messages: [{ role: "user", content: "Count to 3" }],
  stream: true,
});
for await (const chunk of stream) {
  process.stdout.write(chunk.choices?.[0]?.delta?.content ?? "");
}

// Responses, Anthropic Messages, Embeddings
await client.responses.create({ model: "cinnabar/auto", input: "Hi" });
await client.messages.create({
  model: "cinnabar/auto",
  max_tokens: 64,
  messages: [{ role: "user", content: "Hi" }],
});
await client.embeddings.create({ model: "openai/text-embedding-3-small", input: "hello" });

// Local tools & analytics
await client.tools.tokenize("Hello CinnabarGate");
await client.tools.redact("alice@example.com");
await client.logs.metrics();
```

## Error Handling & Cancellation

- Throws `RateLimitError` on HTTP `429` (with `retryAfterMs`) and `CinnabarGateError` on other non-2xx responses.
- Supports `AbortSignal` and per-request `timeoutMs` on every method.

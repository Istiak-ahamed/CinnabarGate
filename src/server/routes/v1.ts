import { Hono } from "hono";
import type { AnthropicRequestBody } from "../../core/anthropicBridge.js";
import { ProxyError, type GatewayProxy } from "../proxy.js";

function handleProxyError(err: unknown) {
  if (err instanceof ProxyError) {
    return {
      status: err.statusCode as 400 | 401 | 404 | 500 | 502 | 503,
      body: { error: { message: err.message, type: err.errorType } },
    };
  }
  return {
    status: 502 as const,
    body: {
      error: {
        message: err instanceof Error ? err.message : "Upstream proxy error",
        type: "upstream_error",
      },
    },
  };
}

export function createV1Router(proxy: GatewayProxy): Hono {
  const router = new Hono();

  router.use("*", async (c, next) => {
    try {
      proxy.authenticateVirtualKey(c.req.header("authorization"), c.req.header("x-api-key"));
    } catch (err) {
      const mapped = handleProxyError(err);
      return c.json(mapped.body, mapped.status);
    }
    await next();
  });

  router.get("/models", (c) => c.json(proxy.listModels()));

  router.post("/chat/completions", async (c) => {
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      return await proxy.forwardChatCompletions(body, c.req.raw.signal);
    } catch (err) {
      const mapped = handleProxyError(err);
      return c.json(mapped.body, mapped.status);
    }
  });

  router.post("/responses", async (c) => {
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      return await proxy.forwardResponses(body, c.req.raw.signal);
    } catch (err) {
      const mapped = handleProxyError(err);
      return c.json(mapped.body, mapped.status);
    }
  });

  router.post("/embeddings", async (c) => {
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      return await proxy.forwardEmbeddings(body, c.req.raw.signal);
    } catch (err) {
      const mapped = handleProxyError(err);
      return c.json(mapped.body, mapped.status);
    }
  });

  router.post("/messages", async (c) => {
    try {
      const body = (await c.req.json()) as AnthropicRequestBody;
      return await proxy.forwardAnthropicMessages(body, c.req.raw.signal);
    } catch (err) {
      const mapped = handleProxyError(err);
      return c.json(mapped.body, mapped.status);
    }
  });

  return router;
}

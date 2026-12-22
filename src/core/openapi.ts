import { APP_NAME, APP_VERSION } from "./config.js";

export function buildOpenApiSpec(serverUrl = "http://127.0.0.1:4100"): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: `${APP_NAME} Local-First LLM Gateway`,
      version: APP_VERSION,
      description:
        "Unified local OpenAI- and Anthropic-compatible LLM gateway with encrypted key vault, routing, failover, SQLite logs, and coding-agent auto-configurator.",
    },
    servers: [{ url: serverUrl }],
    paths: {
      "/health": { get: { summary: "Gateway liveness health check" } },
      "/api/status": { get: { summary: "Current phase and enabled feature flags" } },
      "/api/providers": { get: { summary: "List 4-group provider registry" } },
      "/api/providers/custom": { post: { summary: "Add custom OpenAI/Anthropic provider" } },
      "/api/providers/{id}/validate": {
        post: { summary: "Live HTTP /models validation for a provider" },
      },
      "/api/keys/providers": {
        get: { summary: "List masked upstream provider keys" },
        post: { summary: "Add encrypted upstream provider key" },
      },
      "/api/keys/clients": {
        get: { summary: "List virtual client keys" },
        post: { summary: "Mint a scoped cg- virtual client key" },
      },
      "/api/keys/proxy": {
        get: { summary: "Get outbound proxy settings (HTTP/HTTPS/SOCKS5)" },
        put: { summary: "Update outbound proxy settings" },
      },
      "/api/resilience": { get: { summary: "Inspect circuit breakers and live scores" } },
      "/api/routing": {
        get: { summary: "Get routing strategy and fallback chain" },
        put: { summary: "Update routing strategy and fallback chain" },
      },
      "/api/routing/simulate": { post: { summary: "Simulate routing decision for a prompt" } },
      "/api/logs": {
        get: { summary: "List SQLite request logs" },
        delete: { summary: "Clear SQLite request logs" },
      },
      "/api/logs/metrics": { get: { summary: "Aggregate token, latency, and error metrics" } },
      "/api/logs/export": { get: { summary: "Export request logs as JSON" } },
      "/api/agents": { get: { summary: "List 12 supported coding agents" } },
      "/api/agents/{id}/preview": { post: { summary: "Preview config diff before patching" } },
      "/api/agents/{id}/apply": { post: { summary: "Create .bak backup and apply patch" } },
      "/api/agents/{id}/restore": { post: { summary: "Restore config from .bak backup" } },
      "/api/tools/tokenize": { post: { summary: "Offline BPE-style token estimate" } },
      "/api/tools/redact": { post: { summary: "Redact PII/secrets deterministically" } },
      "/api/tools/cache": {
        get: { summary: "Cache stats" },
        delete: { summary: "Clear cache" },
      },
      "/v1/models": { get: { summary: "OpenAI-compatible models list" } },
      "/v1/chat/completions": { post: { summary: "OpenAI Chat Completions proxy (SSE supported)" } },
      "/v1/responses": { post: { summary: "OpenAI Responses API proxy" } },
      "/v1/embeddings": { post: { summary: "OpenAI Embeddings proxy" } },
      "/v1/messages": { post: { summary: "Anthropic Messages API proxy" } },
    },
  };
}

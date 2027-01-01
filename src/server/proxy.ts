import {
  anthropicToOpenAIRequest,
  chatToResponsesResponse,
  openAIToAnthropicResponse,
  parseModelTarget,
  responsesToChatRequest,
  type AnthropicRequestBody,
} from "../core/protocol.js";
import type { ProviderPreset } from "../core/providers.js";
import type { KeyManager } from "./keyManager.js";
import type { ProviderRegistry } from "./providers.js";

function joinUrl(baseUrl: string, subPath: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  const suffix = subPath.startsWith("/") ? subPath : `/${subPath}`;
  return `${base}${suffix}`;
}

interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Reads `usage` from an OpenAI- or Anthropic-shaped body. Null when the upstream reported none. */
export function extractUsage(body: unknown): TokenUsage | null {
  const usage = (body as { usage?: unknown } | null)?.usage;
  if (!usage || typeof usage !== "object") return null;
  const u = usage as Record<string, unknown>;
  return {
    // OpenAI's prompt_tokens already includes cached tokens; Anthropic reports them separately.
    inputTokens:
      u.prompt_tokens !== undefined
        ? tokenCount(u.prompt_tokens)
        : tokenCount(u.input_tokens) +
          tokenCount(u.cache_creation_input_tokens) +
          tokenCount(u.cache_read_input_tokens),
    outputTokens: tokenCount(u.completion_tokens ?? u.output_tokens),
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Headers the /v1/* request logger reads. Token headers are sent only when the
 * upstream reported usage.
 */
function gatewayHeaders(target: UpstreamTarget, body?: unknown): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Cinnabar-Provider": target.provider.id,
    // The model name is client input, and a non-ASCII header value would throw.
    "X-Cinnabar-Model": target.model.replace(/[^\x20-\x7e]/g, "?").slice(0, 200),
  };
  const usage = extractUsage(body);
  if (usage) {
    headers["X-Cinnabar-Input-Tokens"] = String(usage.inputTokens);
    headers["X-Cinnabar-Output-Tokens"] = String(usage.outputTokens);
  }
  return headers;
}

export interface UpstreamTarget {
  provider: ProviderPreset;
  model: string;
  apiKey: string | null;
}

export class ProxyError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly errorType: string,
  ) {
    super(message);
  }
}

export class GatewayProxy {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly keyManager: KeyManager,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  authenticateVirtualKey(authHeader?: string | null, xApiKey?: string | null): void {
    const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const candidate = bearer || xApiKey?.trim() || "";
    if (!candidate.startsWith("cg-")) return;

    const valid = this.keyManager.verifyClientKey(candidate);
    if (!valid) {
      throw new ProxyError("Invalid or revoked CinnabarGate virtual API key", 401, "invalid_api_key");
    }
  }

  resolveTarget(rawModel: string): UpstreamTarget {
    const parsed = parseModelTarget(rawModel);

    let provider: ProviderPreset | undefined;
    let model = parsed.model;

    if (parsed.providerId && parsed.providerId !== "cinnabar") {
      provider = this.registry.get(parsed.providerId);
      if (!provider) {
        throw new ProxyError(`Unknown provider "${parsed.providerId}"`, 404, "provider_not_found");
      }
    } else if (parsed.providerId === "cinnabar") {
      // Pick first configured provider with a key, else keyless verified_open provider (e.g. pollinations)
      const candidates = this.registry.list();
      provider =
        candidates.find(
          (p) =>
            p.id !== "cinnabar" &&
            (parsed.model === "auto-free" ? p.group === "keyless" || p.group === "free" : true) &&
            (!p.requiresKey && p.verification === "verified_open"),
        ) ??
        candidates.find((p) => this.keyManager.getDecryptedProviderKeys(p.id).length > 0);
      if (!provider) {
        throw new ProxyError(
          "No configured or verified keyless provider available for cinnabar/auto",
          503,
          "no_provider_available",
        );
      }
      model = provider.id === "pollinations" ? "openai-fast" : parsed.model;
    } else {
      // Bare model name: try finding a provider that has a key configured
      const withKeys = this.registry
        .list()
        .filter((p) => this.keyManager.getDecryptedProviderKeys(p.id).length > 0);
      if (withKeys.length > 0) {
        provider = withKeys[0];
      } else {
        provider = this.registry.get("pollinations");
      }
      if (!provider) {
        throw new ProxyError("No provider available to serve request", 503, "no_provider_available");
      }
    }

    const keys = this.keyManager.getDecryptedProviderKeys(provider.id);
    if (provider.requiresKey && keys.length === 0) {
      throw new ProxyError(
        `No API key configured for provider "${provider.id}". Add one in API Keys.`,
        401,
        "missing_provider_key",
      );
    }

    return {
      provider,
      model,
      apiKey: keys[0]?.apiKey ?? null,
    };
  }

  private buildHeaders(provider: ProviderPreset, apiKey: string | null): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey) {
      if (provider.protocol === "anthropic") {
        headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
      } else {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }
    return headers;
  }

  listModels(): {
    object: "list";
    data: Array<Record<string, unknown>>;
    meta: { monthlyTokenBudget: ReturnType<ProviderRegistry["computeMonthlyTokenBudget"]> };
  } {
    const now = Math.floor(Date.now() / 1000);
    const data: Array<Record<string, unknown>> = [
      { id: "cinnabar/auto", object: "model", created: now, owned_by: "cinnabargate" },
      { id: "cinnabar/auto-free", object: "model", created: now, owned_by: "cinnabargate" },
    ];
    for (const p of this.registry.list()) {
      const hasKey = this.keyManager.getDecryptedProviderKeys(p.id).length > 0;
      if (!p.requiresKey || hasKey) {
        if (p.models && p.models.length > 0) {
          for (const m of p.models) {
            data.push({
              id: `${p.id}/${m.id}`,
              object: "model",
              created: now,
              owned_by: p.id,
              cinnabar_protocol: p.protocol,
              cinnabar_group: p.group,
              context_window: m.contextWindow,
              monthly_token_limit: m.monthlyTokenLimit,
              rpm: m.rpm,
              rpd: m.rpd,
              quota_source: m.quotaSource,
            });
          }
        } else {
          data.push({
            id: `${p.id}/default`,
            object: "model",
            created: now,
            owned_by: p.id,
            cinnabar_protocol: p.protocol,
            cinnabar_group: p.group,
          });
        }
      }
    }
    return {
      object: "list",
      data,
      meta: {
        monthlyTokenBudget: this.registry.computeMonthlyTokenBudget(this.keyManager),
      },
    };
  }

  async forwardChatCompletions(
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    const rawModel = typeof body.model === "string" ? body.model : "cinnabar/auto";
    const target = this.resolveTarget(rawModel);
    const url = joinUrl(target.provider.baseUrl, target.provider.chatPath);
    const payload = { ...body, model: target.model };

    const upstream = await this.fetchImpl(url, {
      method: "POST",
      headers: this.buildHeaders(target.provider, target.apiKey),
      body: JSON.stringify(payload),
      signal,
    });

    if (body.stream && upstream.ok && upstream.body) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          ...gatewayHeaders(target),
        },
      });
    }

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
        ...gatewayHeaders(target, parseJson(text)),
      },
    });
  }

  async forwardResponses(
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    const rawModel = typeof body.model === "string" ? body.model : "cinnabar/auto";
    const target = this.resolveTarget(rawModel);
    const chatPayload = responsesToChatRequest(body, target.model);
    const url = joinUrl(target.provider.baseUrl, "/chat/completions");

    const upstream = await this.fetchImpl(url, {
      method: "POST",
      headers: this.buildHeaders(target.provider, target.apiKey),
      body: JSON.stringify(chatPayload),
      signal,
    });

    if (!upstream.ok) {
      return new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          ...gatewayHeaders(target),
        },
      });
    }

    if (body.stream && upstream.body) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          ...gatewayHeaders(target),
        },
      });
    }

    const json = (await upstream.json()) as Record<string, unknown>;
    return new Response(JSON.stringify(chatToResponsesResponse(json, rawModel)), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...gatewayHeaders(target, json),
      },
    });
  }

  async forwardEmbeddings(
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    const rawModel = typeof body.model === "string" ? body.model : "openai/text-embedding-3-small";
    const target = this.resolveTarget(rawModel);
    const url = joinUrl(target.provider.baseUrl, "/embeddings");

    const upstream = await this.fetchImpl(url, {
      method: "POST",
      headers: this.buildHeaders(target.provider, target.apiKey),
      body: JSON.stringify({ ...body, model: target.model }),
      signal,
    });

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
        ...gatewayHeaders(target, parseJson(text)),
      },
    });
  }

  async forwardAnthropicMessages(
    body: AnthropicRequestBody,
    signal?: AbortSignal,
  ): Promise<Response> {
    const rawModel = body.model || "cinnabar/auto";
    const target = this.resolveTarget(rawModel);

    if (target.provider.protocol === "anthropic") {
      const url = joinUrl(target.provider.baseUrl, target.provider.chatPath);
      const upstream = await this.fetchImpl(url, {
        method: "POST",
        headers: this.buildHeaders(target.provider, target.apiKey),
        body: JSON.stringify({ ...body, model: target.model }),
        signal,
      });
      // Streams pass straight through; anything else is buffered so its usage can be read.
      const responseBody = body.stream && upstream.ok ? upstream.body : await upstream.text();
      return new Response(responseBody, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          ...gatewayHeaders(target, typeof responseBody === "string" ? parseJson(responseBody) : undefined),
        },
      });
    }

    // Translate Anthropic Messages -> OpenAI Chat Completions
    const chatPayload = anthropicToOpenAIRequest(body, target.model);
    const url = joinUrl(target.provider.baseUrl, target.provider.chatPath);
    const upstream = await this.fetchImpl(url, {
      method: "POST",
      headers: this.buildHeaders(target.provider, target.apiKey),
      body: JSON.stringify(chatPayload),
      signal,
    });

    if (!upstream.ok) {
      return new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          ...gatewayHeaders(target),
        },
      });
    }

    const json = (await upstream.json()) as Record<string, unknown>;
    return new Response(JSON.stringify(openAIToAnthropicResponse(json, rawModel)), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...gatewayHeaders(target, json),
      },
    });
  }
}

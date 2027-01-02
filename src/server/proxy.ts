import {
  anthropicToOpenAIRequest,
  chatCompletionAsSse,
  openAIToAnthropicResponse,
  openAIToAnthropicStream,
  type AnthropicRequestBody,
} from "../core/anthropicBridge.js";
import { chatToResponsesResponse, chatToResponsesStream, responsesToChatRequest } from "../core/responsesBridge.js";
import { parseModelTarget } from "../core/protocol.js";
import type { ProviderPreset, ProviderProtocol } from "../core/providers.js";
import type { PublicClientKey } from "../core/keys.js";
import { mayUseModel, mayUseProvider } from "./clientKeys.js";
import type { KeyManager } from "./keyManager.js";
import type { ProviderRegistry } from "./providers.js";
import {
  CircuitBreaker,
  executeWithFailover,
  isKeyFailureStatus,
  KeyPoolRotator,
  LiveScorer,
  parseRetryAfterMs,
} from "./resilience.js";
import { RoutingEngine } from "./routing.js";

/** A rejected key will not fix itself in seconds, so rest it longer than a rate-limited one. */
const REJECTED_KEY_COOLDOWN_MS = 10 * 60 * 1000;
const DEFAULT_COOLDOWN_MS = 30_000;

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
function gatewayHeaders({ target, attempts }: UpstreamResult, body?: unknown): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Cinnabar-Attempts": String(attempts),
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
}

interface UpstreamResult {
  upstream: Response;
  target: UpstreamTarget;
  /** Upstream calls made, counting every key and provider tried. */
  attempts: number;
}

interface PoolKey {
  id: string;
  apiKey: string;
  weight: number;
  priority: number;
}

export interface GatewayRouting {
  breaker: CircuitBreaker;
  scorer: LiveScorer;
  engine: RoutingEngine;
  upstreamTimeoutMs?: number;
}

/** Prompt text used to rank a chain (complexity and the pre-flight token guard). */
function promptText(body: Record<string, unknown>): string {
  const textOf = (content: unknown): string => {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        const block = (part ?? {}) as { text?: unknown; content?: unknown };
        return typeof block.text === "string" ? block.text : textOf(block.content);
      })
      .join("\n");
  };
  return [body.system, body.instructions, body.messages, body.input].map(textOf).filter(Boolean).join("\n");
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
  private readonly routing: GatewayRouting;
  private readonly rotator = new KeyPoolRotator();

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly keyManager: KeyManager,
    fetchImpl?: typeof fetch,
    routing?: GatewayRouting,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
    const scorer = routing?.scorer ?? new LiveScorer();
    this.routing = routing ?? {
      breaker: new CircuitBreaker(),
      scorer,
      engine: new RoutingEngine(registry, scorer),
    };
  }

  authenticateVirtualKey(authHeader?: string | null, xApiKey?: string | null): PublicClientKey | null {
    const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const candidate = bearer || xApiKey?.trim() || "";
    if (!candidate.startsWith("cg-")) return null;

    const valid = this.keyManager.verifyClientKey(candidate);
    if (!valid) {
      throw new ProxyError("Invalid or revoked CinnabarGate virtual API key", 401, "invalid_api_key");
    }
    return valid;
  }

  /** resolveTargets, limited to what the caller's virtual key may use. */
  private targetsFor(
    rawModel: string,
    body: Record<string, unknown>,
    accepts: ProviderProtocol[],
    client: PublicClientKey | null,
  ): UpstreamTarget[] {
    const targets = this.resolveTargets(rawModel, body, accepts);
    const permitted = targets.filter(
      ({ provider, model }) =>
        mayUseProvider(client, provider.id) && mayUseModel(client, rawModel.trim(), provider.id, model),
    );
    if (permitted.length === 0) {
      throw new ProxyError(`This virtual key may not use "${rawModel}"`, 403, "model_not_allowed");
    }
    return permitted;
  }

  /**
   * Turns a model name into the upstreams to try, best first.
   *
   * - `provider/model` and bare model names give exactly one target. Keys may rotate,
   *   but the request never moves to a provider the client did not ask for.
   * - `cinnabar/auto`, `cinnabar/auto-free` and `auto:<chain>` give a ranked chain.
   */
  resolveTargets(rawModel: string, body: Record<string, unknown>, accepts: ProviderProtocol[]): UpstreamTarget[] {
    const requested = rawModel.trim();
    const chainName = /^(?:cinnabar\/)?auto:([\w-]+)$/.exec(requested)?.[1];
    if (chainName && Object.hasOwn(this.routing.engine.getConfig().namedChains, chainName)) {
      return this.resolveChain(requested, body, accepts, { chainName });
    }
    if (requested.startsWith("auto:")) {
      throw new ProxyError(`Unknown routing chain "${requested}"`, 404, "chain_not_found");
    }

    const parsed = parseModelTarget(requested);
    if (parsed.providerId === "cinnabar") {
      return this.resolveChain(requested, body, accepts, { freeOnly: parsed.model === "auto-free" });
    }

    let provider: ProviderPreset | undefined;
    if (parsed.providerId) {
      provider = this.registry.get(parsed.providerId);
      if (!provider) {
        throw new ProxyError(`Unknown provider "${parsed.providerId}"`, 404, "provider_not_found");
      }
    } else {
      // Bare model name: try finding a provider that has a key configured
      provider =
        this.registry.list().find((p) => this.keyManager.getDecryptedProviderKeys(p.id).length > 0) ??
        this.registry.get("pollinations");
      if (!provider) {
        throw new ProxyError("No provider available to serve request", 503, "no_provider_available");
      }
    }
    if (!this.isConfigured(provider)) {
      throw new ProxyError(
        `No API key configured for provider "${provider.id}". Add one in API Keys.`,
        401,
        "missing_provider_key",
      );
    }
    return [{ provider, model: parsed.model }];
  }

  private isConfigured(provider: ProviderPreset): boolean {
    return !provider.requiresKey || this.keyManager.getDecryptedProviderKeys(provider.id).length > 0;
  }

  private resolveChain(
    requested: string,
    body: Record<string, unknown>,
    accepts: ProviderProtocol[],
    options: { chainName?: string; freeOnly?: boolean },
  ): UpstreamTarget[] {
    const { ranked } = this.routing.engine.rankCandidates(promptText(body), options.chainName);
    const usable = ranked.flatMap((step) => {
      const provider = this.registry.get(step.providerId);
      if (!provider || !accepts.includes(provider.protocol) || !this.isConfigured(provider)) return [];
      if (options.freeOnly && provider.group !== "keyless" && provider.group !== "free") return [];
      return [{ provider, model: step.model, skipped: step.skippedReason !== undefined }];
    });
    // Steps the engine advises against are used only when there is nothing else.
    const preferred = usable.filter((t) => !t.skipped);
    const targets = (preferred.length > 0 ? preferred : usable).map(({ provider, model }) => ({ provider, model }));
    if (targets.length === 0) {
      throw new ProxyError(
        `No usable provider in the routing chain for "${requested}". Add a key for one of its providers or enable another step in Routing.`,
        503,
        "no_provider_available",
      );
    }
    return targets;
  }

  /** The key to use next: not tried yet, not cooling down, then by the configured selection mode. */
  private nextKey(providerId: string, keys: PoolKey[], tried: Set<string>): PoolKey | null {
    const ready = keys.filter((k) => !tried.has(k.id) && !this.rotator.isCoolingDown(k.id));
    if (ready.length === 0) return null;
    const mode = this.routing.engine.getConfig().moreOptions.keySelection;
    if (mode === "fill_first") return ready[0]; // keys arrive sorted by priority
    if (mode === "round_robin") return this.rotator.pickNext(providerId, ready);
    // auto: the lowest priority number wins, and keys that share it split traffic by weight.
    const tier = ready.filter((k) => k.priority === ready[0].priority);
    return this.rotator.pickNext(
      providerId,
      tier.flatMap((k) => Array<PoolKey>(k.weight).fill(k)),
    );
  }

  /** Sends to one provider, moving to its next key when a key is rejected or rate limited. */
  private async sendWithKeys(
    provider: ProviderPreset,
    send: (apiKey: string | null) => Promise<Response>,
    maxCooldownMs: number,
  ): Promise<Response> {
    const keys: PoolKey[] = this.keyManager.getDecryptedProviderKeys(provider.id);
    if (keys.length === 0) return send(null);

    const tried = new Set<string>();
    // When every key is cooling down, still try one: the upstream gives the real answer.
    let key = this.nextKey(provider.id, keys, tried) ?? keys[0];
    for (;;) {
      tried.add(key.id);
      const res = await send(key.apiKey);
      if (!isKeyFailureStatus(res.status)) {
        if (res.ok) this.rotator.clearCooldown(key.id);
        return res;
      }
      const fallbackMs = res.status === 401 ? REJECTED_KEY_COOLDOWN_MS : DEFAULT_COOLDOWN_MS;
      this.rotator.markCooldown(
        key.id,
        Math.min(parseRetryAfterMs(res.headers.get("retry-after"), fallbackMs), maxCooldownMs),
      );
      const next = this.nextKey(provider.id, keys, tried);
      if (!next) return res;
      void res.body?.cancel().catch(() => {});
      key = next;
    }
  }

  private resolveTimeoutMs(): number {
    const override = this.routing.engine.getConfig().moreOptions.timeoutSeconds;
    if (override !== undefined) return override * 1000;
    return this.routing.upstreamTimeoutMs ?? 30_000;
  }

  /**
   * Applies a first-byte timeout to a single upstream fetch without aborting an active
   * stream after response headers arrive. Client disconnects still propagate mid-stream.
   */
  private async fetchWithTimeout(
    url: string,
    init: Omit<RequestInit, "signal">,
    clientSignal: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<Response> {
    if (timeoutMs <= 0) {
      return this.fetchImpl(url, { ...init, signal: clientSignal });
    }
    const controller = new AbortController();
    const onClientAbort = () => controller.abort(clientSignal?.reason);
    if (clientSignal) {
      if (clientSignal.aborted) {
        controller.abort(clientSignal.reason);
      } else {
        clientSignal.addEventListener("abort", onClientAbort, { once: true });
      }
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new ProxyError(`Upstream timed out after ${timeoutMs}ms`, 504, "upstream_timeout"));
    }, timeoutMs);
    try {
      const res = await this.fetchImpl(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      clientSignal?.removeEventListener("abort", onClientAbort);
      if (timedOut && !clientSignal?.aborted) {
        throw new ProxyError(`Upstream timed out after ${timeoutMs}ms`, 504, "upstream_timeout");
      }
      throw err;
    }
  }

  private async send(
    targets: UpstreamTarget[],
    request: (target: UpstreamTarget) => { path: string; payload: unknown },
    signal?: AbortSignal,
  ): Promise<UpstreamResult> {
    const maxCooldownMs = this.routing.engine.getConfig().moreOptions.maxCooldownSeconds * 1000;
    const timeoutMs = this.resolveTimeoutMs();
    let attempts = 0;
    let target = targets[0];
    const { response } = await executeWithFailover(
      targets.map((candidate) => ({
        id: candidate.provider.id,
        execute: async () => {
          const { path, payload } = request(candidate);
          const body = JSON.stringify(payload);
          const res = await this.sendWithKeys(
            candidate.provider,
            (apiKey) => {
              attempts += 1;
              return this.fetchWithTimeout(
                joinUrl(candidate.provider.baseUrl, path),
                {
                  method: "POST",
                  headers: this.buildHeaders(candidate.provider, apiKey),
                  body,
                },
                signal,
                timeoutMs,
              );
            },
            maxCooldownMs,
          );
          target = candidate; // the last response received is the one returned
          return res;
        },
      })),
      this.routing.breaker,
      this.routing.scorer,
      { signal, maxCooldownMs },
    );
    return { upstream: response, target, attempts };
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

  listModels(client: PublicClientKey | null = null): {
    object: "list";
    data: Array<Record<string, unknown>>;
    meta: { monthlyTokenBudget: ReturnType<ProviderRegistry["computeMonthlyTokenBudget"]> };
  } {
    const now = Math.floor(Date.now() / 1000);
    const data: Array<Record<string, unknown>> = [
      { id: "cinnabar/auto", object: "model", created: now, owned_by: "cinnabargate" },
      { id: "cinnabar/auto-free", object: "model", created: now, owned_by: "cinnabargate" },
    ];
    for (const slug of Object.keys(this.routing.engine.getConfig().namedChains)) {
      data.push({ id: `auto:${slug}`, object: "model", created: now, owned_by: "cinnabargate" });
    }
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
      data: data.filter(({ id, owned_by }) => {
        const [name, owner] = [String(id), String(owned_by)];
        // Routing names have no single provider. Their steps are checked on each request.
        if (owner === "cinnabargate") return !client?.allowedModels?.length || client.allowedModels.includes(name);
        return mayUseProvider(client, owner) && mayUseModel(client, name, owner, name.slice(owner.length + 1));
      }),
      meta: {
        monthlyTokenBudget: this.registry.computeMonthlyTokenBudget(this.keyManager),
      },
    };
  }

  async forwardChatCompletions(
    body: Record<string, unknown>,
    signal?: AbortSignal,
    client: PublicClientKey | null = null,
  ): Promise<Response> {
    const rawModel = typeof body.model === "string" ? body.model : "cinnabar/auto";
    const result = await this.send(
      this.targetsFor(rawModel, body, ["openai"], client),
      (t) => ({ path: t.provider.chatPath, payload: { ...body, model: t.model } }),
      signal,
    );
    const { upstream } = result;

    if (body.stream && upstream.ok && upstream.body) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          ...gatewayHeaders(result),
        },
      });
    }

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
        ...gatewayHeaders(result, parseJson(text)),
      },
    });
  }

  async forwardResponses(
    body: Record<string, unknown>,
    signal?: AbortSignal,
    client: PublicClientKey | null = null,
  ): Promise<Response> {
    if (body.previous_response_id) {
      // Nothing is stored here, so the earlier turns would be lost without a word.
      throw new ProxyError(
        "previous_response_id is not supported. Send the full conversation in input.",
        400,
        "unsupported_parameter",
      );
    }
    const rawModel = typeof body.model === "string" ? body.model : "cinnabar/auto";
    const result = await this.send(
      this.targetsFor(rawModel, body, ["openai"], client),
      (t) => ({ path: "/chat/completions", payload: responsesToChatRequest(body, t.model) }),
      signal,
    );
    const { upstream } = result;

    if (!upstream.ok) {
      return new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          ...gatewayHeaders(result),
        },
      });
    }

    if (body.stream && upstream.body) {
      const isSse = upstream.headers.get("content-type")?.includes("text/event-stream");
      const chunks = isSse
        ? upstream.body
        : new Response(chatCompletionAsSse((await upstream.json()) as Record<string, unknown>)).body!;
      return new Response(chunks.pipeThrough(chatToResponsesStream(rawModel)), {
        status: upstream.status,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          ...gatewayHeaders(result),
        },
      });
    }

    const json = (await upstream.json()) as Record<string, unknown>;
    return new Response(JSON.stringify(chatToResponsesResponse(json, rawModel)), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...gatewayHeaders(result, json),
      },
    });
  }

  async forwardEmbeddings(
    body: Record<string, unknown>,
    signal?: AbortSignal,
    client: PublicClientKey | null = null,
  ): Promise<Response> {
    const rawModel = typeof body.model === "string" ? body.model : "openai/text-embedding-3-small";
    const result = await this.send(
      this.targetsFor(rawModel, body, ["openai"], client),
      (t) => ({ path: "/embeddings", payload: { ...body, model: t.model } }),
      signal,
    );
    const { upstream } = result;

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/json",
        ...gatewayHeaders(result, parseJson(text)),
      },
    });
  }

  async forwardAnthropicMessages(
    body: AnthropicRequestBody,
    signal?: AbortSignal,
    client: PublicClientKey | null = null,
  ): Promise<Response> {
    const rawModel = body.model || "cinnabar/auto";
    // OpenAI-compatible providers get a translated request; Anthropic ones get it as is.
    const result = await this.send(
      this.targetsFor(rawModel, body as unknown as Record<string, unknown>, ["anthropic", "openai"], client),
      (t) => ({
        path: t.provider.chatPath,
        payload:
          t.provider.protocol === "anthropic"
            ? { ...body, model: t.model }
            : anthropicToOpenAIRequest(body, t.model),
      }),
      signal,
    );
    const { upstream, target } = result;

    if (target.provider.protocol === "anthropic") {
      // Streams pass straight through; anything else is buffered so its usage can be read.
      const responseBody = body.stream && upstream.ok ? upstream.body : await upstream.text();
      return new Response(responseBody, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          ...gatewayHeaders(result, typeof responseBody === "string" ? parseJson(responseBody) : undefined),
        },
      });
    }

    if (!upstream.ok) {
      return new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          ...gatewayHeaders(result),
        },
      });
    }

    if (body.stream && upstream.body) {
      const isSse = upstream.headers.get("content-type")?.includes("text/event-stream");
      const chunks = isSse
        ? upstream.body
        : new Response(chatCompletionAsSse((await upstream.json()) as Record<string, unknown>)).body!;
      return new Response(chunks.pipeThrough(openAIToAnthropicStream(rawModel)), {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          ...gatewayHeaders(result),
        },
      });
    }

    const json = (await upstream.json()) as Record<string, unknown>;
    return new Response(JSON.stringify(openAIToAnthropicResponse(json, rawModel)), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...gatewayHeaders(result, json),
      },
    });
  }
}

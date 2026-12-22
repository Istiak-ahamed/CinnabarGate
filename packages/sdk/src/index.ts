import { CinnabarGateError, RateLimitError } from "./errors.js";

export { CinnabarGateError, RateLimitError } from "./errors.js";

export interface CinnabarGateOptions {
  baseUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
}

export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
  stream?: boolean;
  [key: string]: unknown;
}

export interface ChatCompletionChunk {
  id?: string;
  model?: string;
  choices?: Array<{
    index?: number;
    delta?: { role?: string; content?: string };
    finish_reason?: string | null;
  }>;
}

export interface ChatCompletionResponse {
  id: string;
  object: string;
  model: string;
  choices: Array<{
    index: number;
    message: { role: string; content: string };
    finish_reason: string | null;
  }>;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

export interface ResponsesRequest {
  model: string;
  input: string | Array<{ role: string; content: string }>;
  instructions?: string;
  max_output_tokens?: number;
  temperature?: number;
  top_p?: number;
  stream?: boolean;
}

export interface AnthropicMessageRequest {
  model: string;
  max_tokens?: number;
  system?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
  stream?: boolean;
}

export interface EmbeddingsRequest {
  model: string;
  input: string | string[];
}

function combineSignals(timeoutMs: number, external?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);
  const onAbort = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) {
      controller.abort(external.reason);
    } else {
      external.addEventListener("abort", onAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (external) external.removeEventListener("abort", onAbort);
    },
  };
}

function parseRetryAfterMs(val: string | null): number | null {
  if (!val) return null;
  const secs = Number(val);
  return Number.isFinite(secs) && secs >= 0 ? secs * 1000 : null;
}

export class CinnabarGate {
  public readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  public readonly chat: {
    completions: {
      create: {
        (req: ChatCompletionRequest & { stream: true }, opts?: RequestOptions): Promise<AsyncIterable<ChatCompletionChunk>>;
        (req: ChatCompletionRequest & { stream?: false }, opts?: RequestOptions): Promise<ChatCompletionResponse>;
        (req: ChatCompletionRequest, opts?: RequestOptions): Promise<ChatCompletionResponse | AsyncIterable<ChatCompletionChunk>>;
      };
    };
  };

  public readonly responses: {
    create: (req: ResponsesRequest, opts?: RequestOptions) => Promise<Record<string, unknown>>;
  };

  public readonly messages: {
    create: (req: AnthropicMessageRequest, opts?: RequestOptions) => Promise<Record<string, unknown>>;
  };

  public readonly embeddings: {
    create: (req: EmbeddingsRequest, opts?: RequestOptions) => Promise<Record<string, unknown>>;
  };

  public readonly models: {
    list: (opts?: RequestOptions) => Promise<{
      object: "list";
      data: Array<Record<string, unknown>>;
      meta?: Record<string, unknown>;
    }>;
  };

  public readonly tools: {
    tokenize: (text: string, opts?: RequestOptions) => Promise<{
      textLength: number;
      wordCount: number;
      estimatedTokens: number;
      method: string;
      sampleTokens: string[];
    }>;
    redact: (text: string, opts?: RequestOptions) => Promise<{
      redacted: string;
      redactionCount: number;
      placeholders: Record<string, string>;
      typesDetected: string[];
      enabled: boolean;
    }>;
  };

  public readonly logs: {
    metrics: (opts?: RequestOptions) => Promise<Record<string, unknown>>;
  };

  constructor(options: CinnabarGateOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "http://127.0.0.1:4100").replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.fetchImpl = options.fetchImpl ?? fetch;

    this.chat = {
      completions: {
        create: ((req: ChatCompletionRequest, opts?: RequestOptions) => {
          if (req.stream) {
            return this.requestStream("/v1/chat/completions", req, opts);
          }
          return this.requestJson<ChatCompletionResponse>("POST", "/v1/chat/completions", req, opts);
        }) as CinnabarGate["chat"]["completions"]["create"],
      },
    };

    this.responses = {
      create: (req, opts) => this.requestJson("POST", "/v1/responses", req, opts),
    };

    this.messages = {
      create: (req, opts) => this.requestJson("POST", "/v1/messages", req, opts),
    };

    this.embeddings = {
      create: (req, opts) => this.requestJson("POST", "/v1/embeddings", req, opts),
    };

    this.models = {
      list: (opts) => this.requestJson("GET", "/v1/models", undefined, opts),
    };

    this.tools = {
      tokenize: (text, opts) => this.requestJson("POST", "/api/tools/tokenize", { text }, opts),
      redact: (text, opts) => this.requestJson("POST", "/api/tools/redact", { text }, opts),
    };

    this.logs = {
      metrics: (opts) => this.requestJson("GET", "/api/logs/metrics", undefined, opts),
    };
  }

  async health(opts?: RequestOptions): Promise<Record<string, unknown>> {
    return this.requestJson("GET", "/health", undefined, opts);
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(extra ?? {}),
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  private async throwForStatus(res: Response): Promise<never> {
    let body: unknown;
    let message = `HTTP ${res.status}`;
    let type = "api_error";
    try {
      const text = await res.text();
      if (text) {
        try {
          body = JSON.parse(text);
          const errObj = (body as { error?: { message?: string; type?: string } }).error;
          if (errObj?.message) message = errObj.message;
          if (errObj?.type) type = errObj.type;
        } catch {
          body = text;
          message = text.slice(0, 300);
        }
      }
    } catch {
      // Ignore body read error
    }
    if (res.status === 429) {
      throw new RateLimitError(message, parseRetryAfterMs(res.headers.get("retry-after")), body);
    }
    throw new CinnabarGateError(message, res.status, type, body);
  }

  private async requestJson<T>(
    method: string,
    path: string,
    body?: unknown,
    opts?: RequestOptions,
  ): Promise<T> {
    const { signal, cleanup } = combineSignals(opts?.timeoutMs ?? this.timeoutMs, opts?.signal);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: this.buildHeaders(opts?.headers),
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      });
      if (!res.ok) await this.throwForStatus(res);
      return (await res.json()) as T;
    } finally {
      cleanup();
    }
  }

  private async requestStream(
    path: string,
    body: unknown,
    opts?: RequestOptions,
  ): Promise<AsyncIterable<ChatCompletionChunk>> {
    const { signal, cleanup } = combineSignals(opts?.timeoutMs ?? this.timeoutMs, opts?.signal);
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: this.buildHeaders(opts?.headers),
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      cleanup();
      await this.throwForStatus(res);
    }
    if (!res.body) {
      cleanup();
      throw new CinnabarGateError("Streaming response contained no body", 502, "stream_error");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();

    return {
      async *[Symbol.asyncIterator]() {
        let buffer = "";
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const raw of lines) {
              const line = raw.trim();
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (payload === "[DONE]") return;
              try {
                yield JSON.parse(payload) as ChatCompletionChunk;
              } catch {
                // Skip non-JSON SSE keepalives
              }
            }
          }
        } finally {
          cleanup();
          await reader.cancel().catch(() => undefined);
        }
      },
    };
  }
}

export default CinnabarGate;

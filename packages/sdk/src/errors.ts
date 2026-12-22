export class CinnabarGateError extends Error {
  public readonly status: number;
  public readonly type: string;
  public readonly body?: unknown;

  constructor(message: string, status: number, type = "api_error", body?: unknown) {
    super(message);
    this.name = "CinnabarGateError";
    this.status = status;
    this.type = type;
    this.body = body;
  }
}

export class RateLimitError extends CinnabarGateError {
  public readonly retryAfterMs: number | null;

  constructor(message: string, retryAfterMs: number | null = null, body?: unknown) {
    super(message, 429, "rate_limit_error", body);
    this.name = "RateLimitError";
    this.retryAfterMs = retryAfterMs;
  }
}

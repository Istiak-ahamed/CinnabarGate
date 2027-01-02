import type { Context, Next } from "hono";
import type { PublicClientKey } from "../core/keys.js";
import type { BudgetTracker } from "./budgets.js";
import { ProxyError, type GatewayProxy } from "./proxy.js";

const WINDOW_MS = 60_000;
const CONTEXT_KEY = "clientKey";

/** Sliding one-minute window per key. In memory, so it starts fresh after a restart. */
export class RequestRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly nowFn: () => number = Date.now) {}

  /** Counts the request and returns 0, or returns how many seconds to wait. */
  take(id: string, limit: number): number {
    const now = this.nowFn();
    const recent = (this.hits.get(id) ?? []).filter((at) => now - at < WINDOW_MS);
    const allowed = recent.length < limit;
    if (allowed) recent.push(now);
    this.hits.set(id, recent);
    return allowed ? 0 : Math.max(1, Math.ceil((recent[recent.length - limit] + WINDOW_MS - now) / 1000));
  }
}

/** Checks the virtual key on every /v1 route, its RPM limit, and active token/USD budgets. */
export function clientKeyGuard(proxy: GatewayProxy, budgetTracker?: BudgetTracker) {
  const limiter = new RequestRateLimiter();
  return async (c: Context, next: Next): Promise<Response | void> => {
    try {
      const key = proxy.authenticateVirtualKey(c.req.header("authorization"), c.req.header("x-api-key"));
      if (key) {
        // Listing models costs nothing upstream, so only real requests count.
        const wait = key.rpmLimit && c.req.method === "POST" ? limiter.take(key.id, key.rpmLimit) : 0;
        if (wait > 0) {
          c.header("Retry-After", String(wait));
          return c.json(
            { error: { message: `This virtual key is limited to ${key.rpmLimit} requests per minute`, type: "rate_limit_exceeded" } },
            429,
          );
        }
        c.set(CONTEXT_KEY, key);
      }
      if (budgetTracker && c.req.method === "POST") {
        const budget = budgetTracker.checkAllowed(key);
        if (!budget.allowed) {
          return c.json(
            { error: { message: budget.reason ?? "Budget limit exceeded", type: "budget_exceeded" } },
            429,
          );
        }
      }
    } catch (err) {
      if (!(err instanceof ProxyError)) throw err;
      return c.json({ error: { message: err.message, type: err.errorType } }, err.statusCode as 401);
    }
    await next();
  };
}

export function clientKeyOf(c: Context): PublicClientKey | null {
  return (c.get(CONTEXT_KEY) as PublicClientKey | undefined) ?? null;
}

export function mayUseProvider(key: PublicClientKey | null, providerId: string): boolean {
  return !key?.allowedProviders?.length || key.allowedProviders.includes(providerId);
}

/** An allowed model may be written as `model`, `provider/model` or a routing name such as `auto:coding`. */
export function mayUseModel(key: PublicClientKey | null, requested: string, providerId: string, model: string): boolean {
  const allowed = key?.allowedModels;
  return !allowed?.length || [requested, `${providerId}/${model}`, model].some((name) => allowed.includes(name));
}

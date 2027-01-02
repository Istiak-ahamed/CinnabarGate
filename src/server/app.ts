import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Hono, type Context, type Next } from "hono";
import { cors } from "hono/cors";
import { APP_NAME, APP_VERSION, type AppConfig } from "../core/config.js";
import { buildOpenApiSpec } from "../core/openapi.js";
import type { HealthResponse, ServiceStatus } from "../core/types.js";
import { ProviderRegistry } from "./providers.js";
import { meterStream } from "./streamUsage.js";
import { KeyManager } from "./keyManager.js";
import { GatewayProxy } from "./proxy.js";
import { CircuitBreaker, LiveScorer } from "./resilience.js";
import { RoutingEngine } from "./routing.js";
import { JsonStore } from "./jsonStore.js";
import { RequestLogger } from "./logger.js";
import { AgentConfigurator } from "./agents.js";
import { BudgetTracker } from "./budgets.js";
import { createLocalAccessPolicy, forbidden } from "./localAccess.js";
import { ExactHashCache } from "./cache.js";
import { createProvidersRouter } from "./routes/providers.js";
import { createKeysRouter } from "./routes/keys.js";
import { createV1Router } from "./routes/v1.js";
import { createResilienceRouter } from "./routes/health.js";
import { createRoutingRouter } from "./routes/routing.js";
import { clientKeyGuard, clientKeyOf } from "./clientKeys.js";
import { createLogsRouter } from "./routes/logs.js";
import { createAgentsRouter } from "./routes/agents.js";
import { createToolsRouter } from "./routes/tools.js";
import { createSearchRouter } from "./routes/search.js";
import { createSettingsRouter } from "./routes/settings.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Resolve the vault master key. If CINNABAR_MASTER_KEY is set, use it. Otherwise
 * read-or-create a per-install random key file (0600) under dataDir, so the vault
 * is never encrypted with the public fallback string and keys still persist.
 */
export function resolveMasterKey(config: AppConfig): string {
  if (config.masterKey && config.masterKey.trim().length > 0) return config.masterKey.trim();
  if (process.env.VITEST) return config.masterKey;
  const keyFile = path.join(config.dataDir, ".master.key");
  try {
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, "utf-8").trim();
      if (existing.length > 0) return existing;
    }
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(keyFile, generated, { encoding: "utf-8", mode: 0o600 });
    try { fs.chmodSync(keyFile, 0o600); } catch { /* best effort */ }
    return generated;
  } catch {
    // If the key file cannot be managed, fall back to the configured (possibly empty) key.
    return config.masterKey;
  }
}

export function createApp(
  config: AppConfig,
  options?: {
    webDistDir?: string;
    registry?: ProviderRegistry;
    keyManager?: KeyManager;
    logger?: RequestLogger;
    agentConfigurator?: AgentConfigurator;
    /** Where routing and settings are saved. Defaults to dataDir, or memory only under Vitest. */
    settingsDir?: string;
    fetchImpl?: typeof fetch;
  },
): Hono {
  const app = new Hono();
  const startedAt = Date.now();
  const webDistDir =
    options?.webDistDir ?? config.webDistDir ?? path.resolve(process.cwd(), "dist/web");
  const registry = options?.registry ?? new ProviderRegistry();
  const keyManager = options?.keyManager ?? new KeyManager({
    masterKey: resolveMasterKey(config),
    // Persist the vault so keys survive a restart (the README promises this).
    // Tests run in-memory.
    persistPath: process.env.VITEST ? undefined : path.join(config.dataDir, "vault.json"),
  });
  const breaker = new CircuitBreaker();
  const scorer = new LiveScorer();
  const settingsDir = options?.settingsDir ?? (process.env.VITEST ? undefined : config.dataDir);
  const storeFor = (name: string) => new JsonStore(settingsDir && path.join(settingsDir, name));
  const routingEngine = new RoutingEngine(registry, scorer, undefined, storeFor("routing.json"));
  const proxy = new GatewayProxy(registry, keyManager, options?.fetchImpl, {
    breaker,
    scorer,
    engine: routingEngine,
    upstreamTimeoutMs: config.upstreamTimeoutMs,
  });
  const logger =
    options?.logger ?? new RequestLogger(process.env.VITEST ? ":memory:" : config.databasePath);
  const agentConfigurator = options?.agentConfigurator ?? new AgentConfigurator();
  const budgetTracker = new BudgetTracker();
  const cache = new ExactHashCache();

  // Runs before every route (including /health and /openapi.json) and before cors().
  const localAccess = createLocalAccessPolicy(config);
  app.use("*", async (c, next) => {
    if (!localAccess.isHostAllowed(c.req.header("host"))) {
      return forbidden(c, "Host not allowed");
    }
    await next();
  });
  const requireTrustedOrigin = async (c: Context, next: Next) => {
    const allowed = localAccess.isBrowserOriginAllowed({
      origin: c.req.header("origin"),
      host: c.req.header("host"),
      secFetchSite: c.req.header("sec-fetch-site"),
    });
    if (!allowed) return forbidden(c, "Cross-site request blocked");
    await next();
  };
  app.use("/api/*", requireTrustedOrigin);
  app.use("/v1/*", requireTrustedOrigin);

  app.use(
    "/api/*",
    cors({
      origin: config.corsOrigin,
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization", "X-Api-Key"],
    }),
  );

  app.get("/health", (c) => {
    const body: HealthResponse = {
      status: "ok",
      app: APP_NAME,
      version: APP_VERSION,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
      host: config.host,
      port: config.port,
    };
    return c.json(body);
  });

  app.get("/api/status", (c) => {
    const body: ServiceStatus = {
      app: APP_NAME,
      version: APP_VERSION,
      phase: 10,
      mode: "local-first",
      bind: `${config.host}:${config.port}`,
      providerCount: registry.list().length,
      modelCount: registry.totalCatalogModels(),
      monthlyTokenBudget: registry.computeMonthlyTokenBudget(keyManager),
      features: {
        providers: true,
        proxy: true,
        routing: true,
        logging: true,
        agents: true,
        playground: true,
        localExtras: true,
      },
    };
    return c.json(body);
  });

  app.get("/openapi.json", (c) => c.json(buildOpenApiSpec(`http://${config.host}:${config.port}`)));

  app.use("/v1/*", async (c, next) => {
    const start = Date.now();
    await next();
    // GatewayProxy reports model and usage through these headers.
    const { headers, status, body } = c.res;
    const headersMs = Date.now() - start;
    const tokens = (name: string) => Number(headers.get(name)) || 0;
    const entry = {
      timestamp: new Date().toISOString(),
      method: c.req.method,
      path: c.req.path,
      providerId: headers.get("x-cinnabar-provider") ?? "gateway",
      model: headers.get("x-cinnabar-model") ?? "-",
      statusCode: status,
      attempts: tokens("x-cinnabar-attempts") || 1,
    };
    if (body && headers.get("content-type")?.includes("text/event-stream")) {
      // A stream carries its usage in the body, so it is logged when it ends.
      const key = clientKeyOf(c);
      c.res = new Response(
        meterStream(body, (stream) => {
          budgetTracker.recordUsage({
            clientKey: key,
            model: entry.model,
            inputTokens: stream.inputTokens,
            outputTokens: stream.outputTokens,
          });
          logger.log({
            ...entry,
            latencyMs: Date.now() - start,
            ttftMs: headersMs + (stream.firstByteMs ?? 0),
            inputTokens: stream.inputTokens,
            outputTokens: stream.outputTokens,
            canceled: stream.canceled,
            errorMessage: stream.error,
          });
        }),
        c.res,
      );
      return;
    }
    const inputTokens = tokens("x-cinnabar-input-tokens");
    const outputTokens = tokens("x-cinnabar-output-tokens");
    budgetTracker.recordUsage({
      clientKey: clientKeyOf(c),
      model: entry.model,
      inputTokens,
      outputTokens,
    });
    logger.log({
      ...entry,
      latencyMs: headersMs,
      inputTokens,
      outputTokens,
    });
  });

  app.route("/api/providers", createProvidersRouter(registry, options?.fetchImpl, keyManager));
  app.route("/api/keys", createKeysRouter(keyManager, { allowRemoteExport: config.allowRemoteVaultExport }));
  app.route("/api/resilience", createResilienceRouter(breaker, scorer));
  app.route("/api/routing", createRoutingRouter(routingEngine));
  app.use("/v1/*", clientKeyGuard(proxy, budgetTracker));
  app.route("/api/logs", createLogsRouter(logger));
  app.route("/api/agents", createAgentsRouter(agentConfigurator));
  app.route("/api/tools", createToolsRouter(cache));
  app.route(
    "/api/settings",
    createSettingsRouter(config.dataDir, registry, options?.fetchImpl, storeFor("settings.json"), budgetTracker),
  );
  app.route("/v1/search", createSearchRouter(registry, keyManager, options?.fetchImpl));
  app.route("/v1", createV1Router(proxy));

  // Serve built dashboard static assets when dist/web exists
  app.get("*", (c) => {
    if (c.req.path.startsWith("/api/") || c.req.path.startsWith("/v1/")) {
      return c.json({ error: { message: `Not found: ${c.req.path}`, type: "not_found" } }, 404);
    }

    if (!fs.existsSync(webDistDir)) {
      return c.json({
        app: APP_NAME,
        version: APP_VERSION,
        message: "Gateway running. Run `npm run build:web` to serve the dashboard.",
      });
    }

    const reqPath = c.req.path === "/" ? "index.html" : c.req.path.replace(/^\/+/, "");
    const resolved = path.resolve(webDistDir, reqPath);
    const isInside = resolved.startsWith(path.resolve(webDistDir));

    if (isInside && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      const ext = path.extname(resolved).toLowerCase();
      const content = fs.readFileSync(resolved);
      return c.body(content, 200, {
        "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
      });
    }

    const indexPath = path.resolve(webDistDir, "index.html");
    if (fs.existsSync(indexPath)) {
      return c.html(fs.readFileSync(indexPath, "utf-8"));
    }

    return c.text("Not Found", 404);
  });

  return app;
}

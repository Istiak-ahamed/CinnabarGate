import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { APP_NAME, APP_VERSION, type AppConfig } from "../core/config.js";
import { buildOpenApiSpec } from "../core/openapi.js";
import type { HealthResponse, ServiceStatus } from "../core/types.js";
import { ProviderRegistry } from "./providers.js";
import { KeyManager } from "./keyManager.js";
import { GatewayProxy } from "./proxy.js";
import { CircuitBreaker, LiveScorer } from "./resilience.js";
import { RoutingEngine } from "./routing.js";
import { RequestLogger } from "./logger.js";
import { AgentConfigurator } from "./agents.js";
import { ExactHashCache } from "./cache.js";
import { createProvidersRouter } from "./routes/providers.js";
import { createKeysRouter } from "./routes/keys.js";
import { createV1Router } from "./routes/v1.js";
import { createResilienceRouter } from "./routes/health.js";
import { createRoutingRouter } from "./routes/routing.js";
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

export function createApp(
  config: AppConfig,
  options?: {
    webDistDir?: string;
    registry?: ProviderRegistry;
    keyManager?: KeyManager;
    logger?: RequestLogger;
    fetchImpl?: typeof fetch;
  },
): Hono {
  const app = new Hono();
  const startedAt = Date.now();
  const webDistDir =
    options?.webDistDir ?? config.webDistDir ?? path.resolve(process.cwd(), "dist/web");
  const registry = options?.registry ?? new ProviderRegistry();
  const keyManager = options?.keyManager ?? new KeyManager({ masterKey: config.masterKey });
  const proxy = new GatewayProxy(registry, keyManager, options?.fetchImpl);
  const breaker = new CircuitBreaker();
  const scorer = new LiveScorer();
  const routingEngine = new RoutingEngine(registry, scorer);
  const logger =
    options?.logger ?? new RequestLogger(process.env.VITEST ? ":memory:" : config.databasePath);
  const agentConfigurator = new AgentConfigurator();
  const cache = new ExactHashCache();

  // --- Local-access guard (DNS-rebinding + drive-by defense) ---------------
  // The gateway binds to loopback, but a browser page or a rebinding attack can
  // still reach it. We require the Host header to name a loopback authority, and
  // we reject cross-site browser requests, on every state-changing surface.
  const allowedHostnames = new Set([
    "127.0.0.1",
    "localhost",
    "[::1]",
    "::1",
    config.host.toLowerCase(),
  ]);

  function hostnameOf(hostHeader: string): string {
    const h = hostHeader.trim().toLowerCase();
    if (h.startsWith("[")) {
      const end = h.indexOf("]");
      return end > 0 ? h.slice(0, end + 1) : h;
    }
    const colon = h.lastIndexOf(":");
    return colon > 0 ? h.slice(0, colon) : h;
  }

  function localAccessGuard(c: Parameters<Parameters<Hono["use"]>[1]>[0]): Response | null {
    // A present Host header must name a loopback authority (DNS-rebinding defense).
    // A browser always sends Host, so a rebinding page resolving to 127.0.0.1 is
    // still caught. An absent Host (in-process/test clients) is not a browser
    // cross-origin vector, so it is allowed.
    const host = c.req.header("host");
    if (host && !allowedHostnames.has(hostnameOf(host))) {
      return c.json({ error: { message: "Host not allowed", type: "forbidden" } }, 403);
    }
    // Sec-Fetch-Site is set by every modern browser. A non-browser client
    // (CLI, SDK, curl) omits it, so those are unaffected.
    const site = c.req.header("sec-fetch-site");
    if (site !== undefined && site !== "same-origin" && site !== "none") {
      return c.json({ error: { message: "Cross-site request blocked", type: "forbidden" } }, 403);
    }
    return null;
  }

  app.use("/api/*", async (c, next) => {
    const blocked = localAccessGuard(c);
    if (blocked) return blocked;
    await next();
  });
  app.use("/v1/*", async (c, next) => {
    const blocked = localAccessGuard(c);
    if (blocked) return blocked;
    await next();
  });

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
    logger.log({
      timestamp: new Date().toISOString(),
      method: c.req.method,
      path: c.req.path,
      providerId: c.res.headers.get("x-cinnabar-provider") ?? "gateway",
      model: "-",
      statusCode: c.res.status,
      latencyMs: Date.now() - start,
      inputTokens: 0,
      outputTokens: 0,
    });
  });

  app.route("/api/providers", createProvidersRouter(registry, options?.fetchImpl, keyManager));
  app.route("/api/keys", createKeysRouter(keyManager));
  app.route("/api/resilience", createResilienceRouter(breaker, scorer));
  app.route("/api/routing", createRoutingRouter(routingEngine));
  app.route("/api/logs", createLogsRouter(logger));
  app.route("/api/agents", createAgentsRouter(agentConfigurator));
  app.route("/api/tools", createToolsRouter(cache));
  app.route("/api/settings", createSettingsRouter(config.dataDir, registry, options?.fetchImpl));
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

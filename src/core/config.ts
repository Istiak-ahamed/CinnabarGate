import { z } from "zod";

export const APP_NAME = "CinnabarGate";
export const APP_VERSION = "1.1.1";
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 4100;

export const LogLevelSchema = z.enum(["debug", "info", "warn", "error"]);

export const ConfigSchema = z.object({
  host: z.string().min(1).default(DEFAULT_HOST),
  port: z.coerce.number().int().min(1).max(65535).default(DEFAULT_PORT),
  logLevel: LogLevelSchema.default("info"),
  dataDir: z.string().min(1).default("./data"),
  databasePath: z.string().min(1).default("./data/cinnabargate.db"),
  webDistDir: z.string().optional(),
  corsOrigin: z.string().min(1).default(`http://${DEFAULT_HOST}:${DEFAULT_PORT}`),
  masterKey: z.string().optional().default(""),
  /** Lets devices other than this machine request an encrypted vault export, which contains real keys. */
  allowRemoteVaultExport: z.boolean().default(false),
  /** Per-attempt upstream first-byte timeout in milliseconds (0 disables). */
  upstreamTimeoutMs: z.coerce.number().int().min(0).max(600_000).default(30_000),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return ConfigSchema.parse({
    host: env.HOST ?? DEFAULT_HOST,
    port: env.PORT ?? DEFAULT_PORT,
    logLevel: env.LOG_LEVEL ?? "info",
    dataDir: env.DATA_DIR ?? "./data",
    databasePath: env.DATABASE_PATH ?? "./data/cinnabargate.db",
    webDistDir: env.WEB_DIST_DIR || undefined,
    corsOrigin: env.CORS_ORIGIN ?? `http://${env.HOST ?? DEFAULT_HOST}:${env.PORT ?? DEFAULT_PORT}`,
    masterKey: env.CINNABAR_MASTER_KEY ?? "",
    allowRemoteVaultExport: env.ALLOW_REMOTE_VAULT_EXPORT?.trim().toLowerCase() === "true",
    upstreamTimeoutMs: env.UPSTREAM_TIMEOUT_MS ?? 30_000,
  });
}

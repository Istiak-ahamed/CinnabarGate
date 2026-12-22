import type { MonthlyTokenBudget } from "./providers.js";

export type NavSection =
  | "overview"
  | "providers"
  | "keys"
  | "routing"
  | "logs"
  | "agents"
  | "playground"
  | "tools"
  | "settings";

export interface HealthResponse {
  status: "ok";
  app: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
  host: string;
  port: number;
}

export interface FeatureFlags {
  providers: boolean;
  proxy: boolean;
  routing: boolean;
  logging: boolean;
  agents: boolean;
  playground: boolean;
  localExtras: boolean;
}

export interface ServiceStatus {
  app: string;
  version: string;
  phase: number;
  mode: "local-first";
  bind: string;
  providerCount?: number;
  modelCount?: number;
  monthlyTokenBudget?: MonthlyTokenBudget;
  features: FeatureFlags;
}

import {
  CustomProviderInputSchema,
  loadUserProvidersFromFile,
  PROVIDER_PRESETS,
  type CustomProviderInput,
  type MonthlyTokenBudget,
  type ProviderGroup,
  type ProviderPreset,
  type ValidationResult,
} from "../core/providers.js";
import type { KeyManager } from "./keyManager.js";

function joinUrl(baseUrl: string, subPath: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  const suffix = subPath.startsWith("/") ? subPath : `/${subPath}`;
  return `${base}${suffix}`;
}

function extractModelIds(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (Array.isArray(data)) {
    return data
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "id" in item && typeof item.id === "string") {
          return item.id;
        }
        return null;
      })
      .filter((id): id is string => Boolean(id));
  }
  if (Array.isArray(payload)) {
    return payload
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "id" in item && typeof item.id === "string") {
          return item.id;
        }
        if (item && typeof item === "object" && "name" in item && typeof item.name === "string") {
          return item.name;
        }
        return null;
      })
      .filter((id): id is string => Boolean(id));
  }
  return [];
}

export class ProviderRegistry {
  private readonly presets: ProviderPreset[];
  private readonly customProviders = new Map<string, ProviderPreset>();
  private readonly userProviders = new Map<string, ProviderPreset>();
  public lastUserProvidersError: string | null = null;

  constructor(presets: ProviderPreset[] = PROVIDER_PRESETS, userProvidersPath?: string) {
    this.presets = [...presets];
    if (userProvidersPath) {
      this.reloadUserProviders(userProvidersPath);
    }
  }

  reloadUserProviders(filePath: string): { loaded: number; error: string | null } {
    const result = loadUserProvidersFromFile(filePath);
    this.userProviders.clear();
    this.lastUserProvidersError = result.error;
    for (const p of result.providers) {
      this.userProviders.set(p.id, p);
    }
    return { loaded: this.userProviders.size, error: result.error };
  }

  list(): ProviderPreset[] {
    return [...this.presets, ...this.userProviders.values(), ...this.customProviders.values()];
  }

  listGrouped(): Record<ProviderGroup, ProviderPreset[]> {
    const grouped: Record<ProviderGroup, ProviderPreset[]> = {
      keyless: [],
      free: [],
      paid: [],
      search: [],
      custom: [],
    };
    for (const provider of this.list()) {
      grouped[provider.group].push(provider);
    }
    return grouped;
  }

  get(id: string): ProviderPreset | undefined {
    const preset = this.presets.find((p) => p.id === id);
    if (preset) return preset;
    return this.customProviders.get(id) ?? this.userProviders.get(id);
  }

  addCustom(raw: CustomProviderInput): ProviderPreset {
    const parsed = CustomProviderInputSchema.parse(raw);
    if (this.get(parsed.id)) {
      throw new Error(`Provider with id "${parsed.id}" already exists`);
    }
    const entry: ProviderPreset = {
      id: parsed.id,
      name: parsed.name,
      group: "custom",
      protocol: parsed.protocol,
      baseUrl: parsed.baseUrl.replace(/\/+$/, ""),
      modelsPath: parsed.modelsPath,
      chatPath: parsed.chatPath,
      requiresKey: parsed.requiresKey,
      verification: "unverified",
      models: parsed.notes ? [] : [],
      notes: parsed.notes,
      isCustom: true,
    };
    this.customProviders.set(entry.id, entry);
    return entry;
  }

  removeCustom(id: string): boolean {
    return this.customProviders.delete(id);
  }

  /**
   * Computes the published monthly token budget summing ONLY enabled/connected providers:
   * - Keyless providers marked `verified_open`
   * - Any provider with at least one enabled API key stored in KeyManager
   * Unconfigured/disabled providers never inflate the total.
   */
  computeMonthlyTokenBudget(keyManager?: KeyManager): MonthlyTokenBudget {
    let totalMonthlyTokens = 0;
    let enabledProviderCount = 0;
    let enabledModelCount = 0;
    let publishedQuotaModels = 0;
    const byProvider: MonthlyTokenBudget["byProvider"] = [];

    for (const provider of this.list()) {
      const hasKey = keyManager
        ? keyManager.getDecryptedProviderKeys(provider.id).length > 0
        : false;
      const isKeylessOpen = !provider.requiresKey && provider.verification === "verified_open";
      if (!hasKey && !isKeylessOpen) continue;

      let providerMonthly = 0;
      for (const m of provider.models ?? []) {
        if (typeof m.monthlyTokenLimit === "number" && m.monthlyTokenLimit > 0) {
          providerMonthly += m.monthlyTokenLimit;
          publishedQuotaModels += 1;
        }
      }

      totalMonthlyTokens += providerMonthly;
      enabledProviderCount += 1;
      enabledModelCount += Math.max(provider.models?.length ?? 0, 1);
      byProvider.push({
        providerId: provider.id,
        name: provider.name,
        group: provider.group,
        monthlyTokens: providerMonthly,
        modelCount: provider.models?.length ?? 0,
        reason: hasKey ? "key_configured" : "keyless",
      });
    }

    return {
      totalMonthlyTokens,
      enabledProviderCount,
      enabledModelCount,
      publishedQuotaModels,
      byProvider,
    };
  }

  totalCatalogModels(): number {
    return this.list().reduce((sum, p) => sum + (p.models?.length ?? 0), 0);
  }

  async validateProvider(
    id: string,
    apiKey?: string,
    options?: { timeoutMs?: number; fetchImpl?: typeof fetch },
  ): Promise<ValidationResult> {
    const provider = this.get(id);
    if (!provider) {
      throw new Error(`Unknown provider "${id}"`);
    }

    const fetchFn = options?.fetchImpl ?? fetch;
    const timeoutMs = options?.timeoutMs ?? 8000;
    const checkedUrl = joinUrl(provider.baseUrl, provider.modelsPath);
    const headers: Record<string, string> = { Accept: "application/json" };

    if (apiKey && apiKey.trim().length > 0) {
      const trimmed = apiKey.trim();
      if (provider.protocol === "anthropic") {
        headers["x-api-key"] = trimmed;
        headers["anthropic-version"] = "2023-06-01";
      } else {
        headers.Authorization = `Bearer ${trimmed}`;
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();

    try {
      const res = await fetchFn(checkedUrl, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
      const latencyMs = Date.now() - start;

      if (res.status === 401 || res.status === 403) {
        return {
          providerId: id,
          ok: false,
          status: apiKey && apiKey.trim().length > 0 ? "auth_invalid" : "auth_required",
          statusCode: res.status,
          latencyMs,
          modelCount: 0,
          models: [],
          checkedUrl,
          checkedAt: new Date().toISOString(),
          error:
            apiKey && apiKey.trim().length > 0
              ? `HTTP ${res.status}: API key rejected`
              : `HTTP ${res.status}: API key required`,
        };
      }

      if (!res.ok) {
        return {
          providerId: id,
          ok: false,
          status: "error",
          statusCode: res.status,
          latencyMs,
          modelCount: 0,
          models: [],
          checkedUrl,
          checkedAt: new Date().toISOString(),
          error: `HTTP ${res.status} from ${checkedUrl}`,
        };
      }

      const contentType = res.headers.get("content-type") ?? "";
      let models: string[] = [];
      if (contentType.includes("json")) {
        const json = (await res.json()) as unknown;
        models = extractModelIds(json);
      }

      return {
        providerId: id,
        ok: true,
        status: "online",
        statusCode: res.status,
        latencyMs,
        modelCount: models.length,
        models: models.slice(0, 100),
        checkedUrl,
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = err instanceof Error && err.name === "AbortError";
      return {
        providerId: id,
        ok: false,
        status: "unreachable",
        statusCode: null,
        latencyMs,
        modelCount: 0,
        models: [],
        checkedUrl,
        checkedAt: new Date().toISOString(),
        error: isAbort
          ? `Timeout after ${timeoutMs}ms`
          : err instanceof Error
            ? err.message
            : "Network error",
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

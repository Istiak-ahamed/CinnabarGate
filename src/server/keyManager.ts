import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  decryptSecret,
  encryptSecret,
  generateVirtualKey,
  hashToken,
  maskSecret,
} from "../core/crypto.js";
import {
  ClientKeyBackupSchema,
  CreateClientKeyInputSchema,
  CreateProviderKeyInputSchema,
  PatchProviderKeyInputSchema,
  ProxyConfigSchema,
  type ClientKeyBackup,
  type CreateClientKeyInput,
  type CreateProviderKeyInput,
  type PatchProviderKeyInput,
  type ProxyConfig,
  type PublicClientKey,
  type PublicProviderKey,
} from "../core/keys.js";

interface StoredProviderKey {
  id: string;
  providerId: string;
  label: string;
  encryptedKey: string;
  maskedKey: string;
  enabled: boolean;
  weight: number;
  priority: number;
  rpmLimit?: number;
  createdAt: string;
}

interface StoredClientKey {
  id: string;
  name: string;
  prefix: string;
  tokenHash: string;
  allowedProviders?: string[];
  allowedModels?: string[];
  rpmLimit?: number;
  dailyTokenLimit?: number;
  monthlyTokenLimit?: number;
  dailyUsdLimit?: number;
  monthlyUsdLimit?: number;
  revoked: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

interface VaultSnapshot {
  providerKeys: StoredProviderKey[];
  clientKeys: StoredClientKey[];
  proxy: ProxyConfig;
}

export class KeyManager {
  private readonly masterKey: string;
  private readonly persistPath?: string;
  private readonly providerKeys = new Map<string, StoredProviderKey>();
  private readonly clientKeys = new Map<string, StoredClientKey>();
  private proxyConfig: ProxyConfig = {
    enabled: false,
    url: "",
    providerToggles: {},
  };

  constructor(options?: { masterKey?: string; persistPath?: string }) {
    this.masterKey = options?.masterKey ?? process.env.CINNABAR_MASTER_KEY ?? "";
    this.persistPath = options?.persistPath;
    if (this.persistPath) {
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    if (!this.persistPath || !fs.existsSync(this.persistPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.persistPath, "utf-8")) as VaultSnapshot;
      for (const item of raw.providerKeys ?? []) this.providerKeys.set(item.id, item);
      for (const item of raw.clientKeys ?? []) this.clientKeys.set(item.id, item);
      if (raw.proxy) this.proxyConfig = ProxyConfigSchema.parse(raw.proxy);
    } catch {
      // Ignore corrupt/empty snapshot during initialization
    }
  }

  private saveToDisk(): void {
    if (!this.persistPath) return;
    const dir = path.dirname(this.persistPath);
    fs.mkdirSync(dir, { recursive: true });
    const snapshot: VaultSnapshot = {
      providerKeys: [...this.providerKeys.values()],
      clientKeys: [...this.clientKeys.values()],
      proxy: this.proxyConfig,
    };
    // 0600: the vault holds AES-GCM ciphertext, but the file should still not be
    // world-readable on a shared machine.
    fs.writeFileSync(this.persistPath, JSON.stringify(snapshot, null, 2), { encoding: "utf-8", mode: 0o600 });
    try {
      fs.chmodSync(this.persistPath, 0o600);
    } catch {
      // best-effort on platforms without POSIX modes
    }
  }

  // ---- Provider API keys ----

  addProviderKey(raw: CreateProviderKeyInput): PublicProviderKey {
    const input = CreateProviderKeyInputSchema.parse(raw);
    const id = `pk_${crypto.randomUUID().slice(0, 12)}`;
    const stored: StoredProviderKey = {
      id,
      providerId: input.providerId,
      label: input.label,
      encryptedKey: encryptSecret(input.apiKey, this.masterKey),
      maskedKey: maskSecret(input.apiKey),
      enabled: input.enabled,
      weight: input.weight,
      priority: input.priority,
      rpmLimit: input.rpmLimit,
      createdAt: new Date().toISOString(),
    };
    this.providerKeys.set(id, stored);
    this.saveToDisk();
    return this.toPublicProviderKey(stored);
  }

  listProviderKeys(providerId?: string): PublicProviderKey[] {
    const items = [...this.providerKeys.values()];
    const filtered = providerId ? items.filter((k) => k.providerId === providerId) : items;
    return filtered.map((k) => this.toPublicProviderKey(k));
  }

  /** Count enabled keys for a provider WITHOUT decrypting (safe when the master
   *  key changed and some ciphertext no longer opens). */
  hasProviderKeys(providerId: string): boolean {
    for (const k of this.providerKeys.values()) {
      if (k.providerId === providerId && k.enabled) return true;
    }
    return false;
  }

  getDecryptedProviderKeys(
    providerId: string,
  ): Array<{ id: string; label: string; apiKey: string; weight: number; priority: number }> {
    const out: Array<{ id: string; label: string; apiKey: string; weight: number; priority: number }> = [];
    for (const k of [...this.providerKeys.values()]
      .filter((k) => k.providerId === providerId && k.enabled)
      .sort((a, b) => a.priority - b.priority)) {
      let apiKey: string;
      try {
        apiKey = decryptSecret(k.encryptedKey, this.masterKey);
      } catch {
        // A key encrypted under a different master key can no longer be opened.
        // Skip it instead of throwing, so one stale key cannot 500 the whole gateway.
        continue;
      }
      out.push({ id: k.id, label: k.label, apiKey, weight: k.weight, priority: k.priority });
    }
    return out;
  }

  patchProviderKey(id: string, raw: PatchProviderKeyInput): PublicProviderKey | null {
    const existing = this.providerKeys.get(id);
    if (!existing) return null;
    const patch = PatchProviderKeyInputSchema.parse(raw);
    if (patch.label !== undefined) existing.label = patch.label;
    if (patch.enabled !== undefined) existing.enabled = patch.enabled;
    if (patch.weight !== undefined) existing.weight = patch.weight;
    if (patch.priority !== undefined) existing.priority = patch.priority;
    if (patch.rpmLimit !== undefined) {
      existing.rpmLimit = patch.rpmLimit === null ? undefined : patch.rpmLimit;
    }
    this.saveToDisk();
    return this.toPublicProviderKey(existing);
  }

  removeProviderKey(id: string): boolean {
    const deleted = this.providerKeys.delete(id);
    if (deleted) this.saveToDisk();
    return deleted;
  }

  /**
   * Provider keys with their real secrets, for an encrypted backup. Includes disabled
   * keys. `unreadable` counts keys the current master key can no longer decrypt.
   */
  exportProviderKeys(): { keys: CreateProviderKeyInput[]; unreadable: number } {
    const keys: CreateProviderKeyInput[] = [];
    let unreadable = 0;
    for (const k of this.providerKeys.values()) {
      try {
        keys.push({
          providerId: k.providerId,
          label: k.label,
          apiKey: decryptSecret(k.encryptedKey, this.masterKey),
          enabled: k.enabled,
          weight: k.weight,
          priority: k.priority,
          rpmLimit: k.rpmLimit,
        });
      } catch {
        unreadable += 1;
      }
    }
    return { keys, unreadable };
  }

  /**
   * Re-encrypts backed-up keys under this install's master key. Entries without a
   * usable secret, and keys already stored for that provider, are skipped.
   */
  importProviderKeys(entries: unknown[]): { restored: number; skipped: number } {
    const identity = (k: CreateProviderKeyInput) => `${k.providerId}\n${k.apiKey}`;
    const existing = new Set(this.exportProviderKeys().keys.map(identity));
    let restored = 0;
    for (const entry of entries) {
      const parsed = CreateProviderKeyInputSchema.safeParse(entry);
      if (!parsed.success || existing.has(identity(parsed.data))) continue;
      this.addProviderKey(parsed.data);
      existing.add(identity(parsed.data));
      restored += 1;
    }
    return { restored, skipped: entries.length - restored };
  }

  private toPublicProviderKey(item: StoredProviderKey): PublicProviderKey {
    return {
      id: item.id,
      providerId: item.providerId,
      label: item.label,
      maskedKey: item.maskedKey,
      enabled: item.enabled,
      weight: item.weight,
      priority: item.priority,
      rpmLimit: item.rpmLimit,
      createdAt: item.createdAt,
    };
  }

  // ---- Per-client virtual keys ----

  createClientKey(raw: CreateClientKeyInput): { key: PublicClientKey; token: string } {
    const input = CreateClientKeyInputSchema.parse(raw);
    const id = `ck_${crypto.randomUUID().slice(0, 12)}`;
    const token = generateVirtualKey();
    const stored: StoredClientKey = {
      id,
      name: input.name,
      prefix: `${token.slice(0, 9)}…${token.slice(-4)}`,
      tokenHash: hashToken(token),
      allowedProviders: input.allowedProviders,
      allowedModels: input.allowedModels,
      rpmLimit: input.rpmLimit,
      dailyTokenLimit: input.dailyTokenLimit,
      monthlyTokenLimit: input.monthlyTokenLimit,
      dailyUsdLimit: input.dailyUsdLimit,
      monthlyUsdLimit: input.monthlyUsdLimit,
      revoked: false,
      createdAt: new Date().toISOString(),
    };
    this.clientKeys.set(id, stored);
    this.saveToDisk();
    return { key: this.toPublicClientKey(stored), token };
  }

  listClientKeys(): PublicClientKey[] {
    return [...this.clientKeys.values()].map((k) => this.toPublicClientKey(k));
  }

  verifyClientKey(rawToken: string): PublicClientKey | null {
    const digest = hashToken(rawToken.trim());
    for (const stored of this.clientKeys.values()) {
      if (stored.revoked) continue;
      if (stored.tokenHash === digest) {
        stored.lastUsedAt = new Date().toISOString();
        return this.toPublicClientKey(stored);
      }
    }
    return null;
  }

  revokeClientKey(id: string): boolean {
    const stored = this.clientKeys.get(id);
    if (!stored) return false;
    stored.revoked = true;
    this.saveToDisk();
    return true;
  }

  /** Client keys as token hashes, so agents keep working with the `cg-` token they already hold. */
  exportClientKeys(): ClientKeyBackup[] {
    return [...this.clientKeys.values()].map(({ id: _id, lastUsedAt: _lastUsedAt, ...rest }) => rest);
  }

  importClientKeys(entries: unknown[]): { restored: number; skipped: number } {
    const existing = new Set([...this.clientKeys.values()].map((k) => k.tokenHash));
    let restored = 0;
    for (const entry of entries) {
      const parsed = ClientKeyBackupSchema.safeParse(entry);
      if (!parsed.success || existing.has(parsed.data.tokenHash)) continue;
      const id = `ck_${crypto.randomUUID().slice(0, 12)}`;
      this.clientKeys.set(id, { id, ...parsed.data });
      existing.add(parsed.data.tokenHash);
      restored += 1;
    }
    if (restored > 0) this.saveToDisk();
    return { restored, skipped: entries.length - restored };
  }

  private toPublicClientKey(item: StoredClientKey): PublicClientKey {
    return {
      id: item.id,
      name: item.name,
      prefix: item.prefix,
      allowedProviders: item.allowedProviders,
      allowedModels: item.allowedModels,
      rpmLimit: item.rpmLimit,
      dailyTokenLimit: item.dailyTokenLimit,
      monthlyTokenLimit: item.monthlyTokenLimit,
      dailyUsdLimit: item.dailyUsdLimit,
      monthlyUsdLimit: item.monthlyUsdLimit,
      revoked: item.revoked,
      createdAt: item.createdAt,
      lastUsedAt: item.lastUsedAt,
    };
  }

  // ---- Outbound Proxy ----

  getProxyConfig(): ProxyConfig {
    return {
      enabled: this.proxyConfig.enabled,
      url: this.proxyConfig.url,
      providerToggles: { ...this.proxyConfig.providerToggles },
    };
  }

  updateProxyConfig(raw: Partial<ProxyConfig>): ProxyConfig {
    this.proxyConfig = ProxyConfigSchema.parse({
      ...this.proxyConfig,
      ...raw,
      providerToggles: raw.providerToggles ?? this.proxyConfig.providerToggles,
    });
    this.saveToDisk();
    return this.getProxyConfig();
  }

  setProviderProxyToggle(providerId: string, enabled: boolean): ProxyConfig {
    this.proxyConfig.providerToggles[providerId] = enabled;
    this.saveToDisk();
    return this.getProxyConfig();
  }

  isProxyEnabledForProvider(providerId: string): boolean {
    if (!this.proxyConfig.enabled || !this.proxyConfig.url) return false;
    const override = this.proxyConfig.providerToggles[providerId];
    return override !== undefined ? override : true;
  }
}

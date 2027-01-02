import { z } from "zod";

export const CreateProviderKeyInputSchema = z.object({
  providerId: z.string().trim().min(1),
  label: z.string().trim().min(1).max(80).default("default"),
  apiKey: z.string().trim().min(1),
  enabled: z.boolean().default(true),
  weight: z.number().int().min(1).max(100).default(1),
  priority: z.number().int().min(1).max(100).default(1),
  rpmLimit: z.number().int().positive().optional(),
});
export type CreateProviderKeyInput = z.infer<typeof CreateProviderKeyInputSchema>;

export const PatchProviderKeyInputSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
  weight: z.number().int().min(1).max(100).optional(),
  priority: z.number().int().min(1).max(100).optional(),
  rpmLimit: z.number().int().positive().nullable().optional(),
});
export type PatchProviderKeyInput = z.infer<typeof PatchProviderKeyInputSchema>;

export interface PublicProviderKey {
  id: string;
  providerId: string;
  label: string;
  maskedKey: string;
  enabled: boolean;
  weight: number;
  priority: number;
  rpmLimit?: number;
  createdAt: string;
}

export const CreateClientKeyInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  allowedProviders: z.array(z.string().min(1)).optional(),
  allowedModels: z.array(z.string().min(1)).optional(),
  rpmLimit: z.number().int().positive().optional(),
  dailyTokenLimit: z.number().int().positive().optional(),
  monthlyTokenLimit: z.number().int().positive().optional(),
  dailyUsdLimit: z.number().positive().optional(),
  monthlyUsdLimit: z.number().positive().optional(),
});
export type CreateClientKeyInput = z.infer<typeof CreateClientKeyInputSchema>;

export interface PublicClientKey {
  id: string;
  name: string;
  prefix: string;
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

/**
 * Backup entries. These carry secrets (`apiKey`, `tokenHash`), so they only ever
 * appear inside an encrypted export.
 */
export const ClientKeyBackupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  prefix: z.string().min(1).max(80),
  tokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  allowedProviders: z.array(z.string().min(1)).optional(),
  allowedModels: z.array(z.string().min(1)).optional(),
  rpmLimit: z.number().int().positive().optional(),
  dailyTokenLimit: z.number().int().positive().optional(),
  monthlyTokenLimit: z.number().int().positive().optional(),
  dailyUsdLimit: z.number().positive().optional(),
  monthlyUsdLimit: z.number().positive().optional(),
  revoked: z.boolean().default(false),
  createdAt: z.string().min(1),
});
export type ClientKeyBackup = z.infer<typeof ClientKeyBackupSchema>;

const PROXY_PROTOCOLS = ["http://", "https://", "socks5://"];

export const ProxyConfigSchema = z.object({
  enabled: z.boolean().default(false),
  url: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || PROXY_PROTOCOLS.some((p) => val.toLowerCase().startsWith(p)),
      { message: "Proxy URL must start with http://, https://, or socks5://" },
    )
    .default(""),
  providerToggles: z.record(z.string(), z.boolean()).default({}),
});
export type ProxyConfig = z.infer<typeof ProxyConfigSchema>;

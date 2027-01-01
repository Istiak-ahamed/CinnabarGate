import crypto from "node:crypto";
import { promisify } from "node:util";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

export function deriveKey(masterKey: string): Buffer {
  const source = masterKey.trim().length > 0 ? masterKey.trim() : "cinnabargate-ephemeral-dev-key";
  return crypto.createHash("sha256").update(source, "utf8").digest();
}

export function encryptSecret(plaintext: string, masterKey: string): string {
  const key = deriveKey(masterKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${authTag.toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string, masterKey: string): string {
  const parts = payload.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveKey(masterKey);
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

const scrypt = promisify<crypto.BinaryLike, crypto.BinaryLike, number, crypto.ScryptOptions, Buffer>(
  crypto.scrypt,
);
const BACKUP_PREFIX = "scrypt1";
// ~64 MB per guess. Tied to the prefix above: new parameters need a new prefix.
const BACKUP_SCRYPT: crypto.ScryptOptions = { N: 2 ** 16, r: 8, p: 2, maxmem: 128 * 1024 * 1024 };

export const MIN_BACKUP_PASSPHRASE_LENGTH = 12;

/**
 * Encrypts a vault backup under a passphrase. Unlike the live vault, a backup file
 * leaves the machine and can be guessed against offline, so the key comes from a
 * salted, memory-hard KDF instead of a single SHA-256.
 *
 * Format: scrypt1.<salt>.<iv>.<tag>.<ciphertext>, each part base64.
 */
export async function encryptBackup(plaintext: string, passphrase: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = await scrypt(passphrase.trim(), salt, 32, BACKUP_SCRYPT);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const parts = [salt, iv, cipher.getAuthTag(), encrypted].map((b) => b.toString("base64"));
  return [BACKUP_PREFIX, ...parts].join(".");
}

/** True for both the current format and the three-part format used up to v1.1.1. */
export function isEncryptedBackup(payload: string): boolean {
  const parts = payload.split(".");
  return (
    (parts.length === 5 && parts[0] === BACKUP_PREFIX) ||
    (parts.length === 3 && parts.every((p) => /^[A-Za-z0-9+/]+={0,2}$/.test(p)))
  );
}

export async function decryptBackup(payload: string, passphrase: string): Promise<string> {
  const parts = payload.split(".");
  if (parts[0] !== BACKUP_PREFIX) return decryptSecret(payload, passphrase);
  if (parts.length !== 5) throw new Error("Invalid encrypted backup format");
  const [salt, iv, authTag, encrypted] = parts.slice(1).map((p) => Buffer.from(p, "base64"));
  // Node accepts shorter GCM tags, which would weaken tamper detection.
  if (authTag.length !== 16) throw new Error("Invalid encrypted backup format");
  const key = await scrypt(passphrase.trim(), salt, 32, BACKUP_SCRYPT);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateVirtualKey(): string {
  return `cg-${crypto.randomBytes(24).toString("hex")}`;
}

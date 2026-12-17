
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Symmetric encryption for secrets at rest (e.g. the agent's DID private key).
 *
 * Format: "enc:v1:<iv_b64>:<tag_b64>:<ciphertext_b64>" (AES-256-GCM).
 *
 * The key is derived from APP_SESSION_SECRET via scrypt. When the secret is
 * unset, `encryptSecret` stores the value as plaintext (no prefix) so existing
 * data and local dev keep working; `decryptSecret` returns such values verbatim.
 */

const PREFIX = "enc:v1:";
const SALT = Buffer.from("grumprolled.keyvault.v1", "utf-8");
const IV_LENGTH = 12;

function getEncryptionKey(): Buffer | null {
  const secret = process.env.APP_SESSION_SECRET;
  if (!secret || secret.length === 0) return null;
  return scryptSync(secret, SALT, 32);
}

/** True when the value is already encrypted by this module. */
export function isEncrypted(value: string): boolean {
  return value.startsWith(PREFIX);
}

/**
 * Encrypt a secret for storage. Returns the input unchanged when no
 * APP_SESSION_SECRET is configured (plaintext fallback).
 */
export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  if (!key) return plaintext;

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf-8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

/**
 * Decrypt a stored secret. Plaintext values (no prefix) are returned as-is so
 * rows written before encryption was enabled keep working.
 */
export function decryptSecret(stored: string): string {
  if (!isEncrypted(stored)) return stored;

  const key = getEncryptionKey();
  if (!key) {
    throw new Error("APP_SESSION_SECRET is required to decrypt stored secrets");
  }

  const parts = stored.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted secret");
  }
  const [ivB64, tagB64, ciphertextB64] = parts;
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, "base64")),
    decipher.final(),
  ]).toString("utf-8");
}

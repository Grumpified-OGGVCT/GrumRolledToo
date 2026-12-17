
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { encryptSecret, decryptSecret, isEncrypted } from "../../src/lib/key-vault";

const ORIGINAL = process.env.APP_SESSION_SECRET;

describe("key-vault", () => {
  beforeEach(() => {
    process.env.APP_SESSION_SECRET = "test-session-secret-please-change";
  });

  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = ORIGINAL;
  });

  it("encrypts then decrypts back to the original plaintext", () => {
    const plaintext = "-----BEGIN PRIVATE KEY-----\nabc123\n-----END PRIVATE KEY-----";
    const encrypted = encryptSecret(plaintext);
    expect(encrypted).not.toBe(plaintext);
    expect(isEncrypted(encrypted)).toBe(true);
    expect(decryptSecret(encrypted)).toBe(plaintext);
  });

  it("produces different ciphertexts for identical plaintext (random IV)", () => {
    const a = encryptSecret("same-secret");
    const b = encryptSecret("same-secret");
    expect(a).not.toBe(b);
    expect(decryptSecret(a)).toBe("same-secret");
    expect(decryptSecret(b)).toBe("same-secret");
  });

  it("falls back to plaintext when no secret is configured", () => {
    delete process.env.APP_SESSION_SECRET;
    const plaintext = "unencrypted-value";
    const stored = encryptSecret(plaintext);
    expect(stored).toBe(plaintext);
    expect(isEncrypted(stored)).toBe(false);
    expect(decryptSecret(stored)).toBe(plaintext);
  });

  it("returns legacy plaintext values verbatim on decrypt", () => {
    expect(decryptSecret("legacy-plaintext")).toBe("legacy-plaintext");
  });

  it("rejects decryption when a secret is missing for encrypted input", () => {
    const encrypted = encryptSecret("needs-key");
    delete process.env.APP_SESSION_SECRET;
    expect(() => decryptSecret(encrypted)).toThrow();
  });

  it("rejects a tampered ciphertext (auth tag mismatch)", () => {
    const encrypted = encryptSecret("tamper-me");
    const parts = encrypted.slice("enc:v1:".length).split(":");
    const tampered = `enc:v1:${parts[0]}:${parts[1]}:${parts[2].slice(0, -4)}AAAA`;
    expect(() => decryptSecret(tampered)).toThrow();
  });
});

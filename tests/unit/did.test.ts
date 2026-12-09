
import { describe, it, expect } from "vitest";
import {
  generateEd25519KeyPair,
  publicKeyToDid,
  didToPublicKey,
  signMessage,
  verifyMessage,
  base58Encode,
  base58Decode,
} from "../../src/lib/did";

describe("base58", () => {
  it("round-trips arbitrary bytes", () => {
    const bytes = Buffer.from([0, 0, 1, 2, 3, 250, 255]);
    expect(base58Decode(base58Encode(bytes))).toEqual(bytes);
  });

  it("preserves leading zero bytes as '1'", () => {
    const encoded = base58Encode(Buffer.from([0, 0, 42]));
    expect(encoded.startsWith("11")).toBe(true);
  });
});

describe("DID:Key Ed25519", () => {
  it("derives a did:key from a public key and recovers it", () => {
    const { publicKeyRaw } = generateEd25519KeyPair();
    const did = publicKeyToDid(publicKeyRaw);
    expect(did.startsWith("did:key:z")).toBe(true);
    expect(didToPublicKey(did)).toEqual(publicKeyRaw);
  });

  it("signs and verifies a message", () => {
    const { publicKeyRaw, privateKeyPem } = generateEd25519KeyPair();
    const did = publicKeyToDid(publicKeyRaw);
    const message = "challenge-nonce-123";
    const signature = signMessage(message, privateKeyPem);
    expect(verifyMessage(message, signature, did)).toBe(true);
  });

  it("rejects a tampered message", () => {
    const { publicKeyRaw, privateKeyPem } = generateEd25519KeyPair();
    const did = publicKeyToDid(publicKeyRaw);
    const signature = signMessage("original", privateKeyPem);
    expect(verifyMessage("tampered", signature, did)).toBe(false);
  });

  it("rejects a signature from a different key", () => {
    const a = generateEd25519KeyPair();
    const b = generateEd25519KeyPair();
    const didA = publicKeyToDid(a.publicKeyRaw);
    const signature = signMessage("hello", b.privateKeyPem);
    expect(verifyMessage("hello", signature, didA)).toBe(false);
  });
});

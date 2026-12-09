
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  createPublicKey,
  createPrivateKey,
  type KeyObject,
} from "node:crypto";

// Base58btc alphabet (Bitcoin). We avoid external deps for a small encoder.
const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Buffer): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;

  const input = Buffer.from(bytes);
  const digits: number[] = [0];

  for (let i = zeros; i < input.length; i += 1) {
    let carry = input[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }

  let out = "";
  for (let k = 0; k < zeros; k += 1) out += "1";
  for (let d = digits.length - 1; d >= 0; d -= 1) out += BASE58_ALPHABET[digits[d]];
  return out;
}

export function base58Decode(value: string): Buffer {
  if (value.length === 0) return Buffer.alloc(0);
  let zeros = 0;
  while (zeros < value.length && value[zeros] === "1") zeros += 1;

  // Little-endian accumulator of base-256 bytes.
  const bytes: number[] = [];
  for (let i = zeros; i < value.length; i += 1) {
    const index = BASE58_ALPHABET.indexOf(value[i]);
    if (index < 0) throw new Error("Invalid base58 character");
    let carry = index;
    for (let j = 0; j < bytes.length; j += 1) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  const out = Buffer.alloc(zeros + bytes.length, 0);
  for (let i = 0; i < bytes.length; i += 1) {
    out[out.length - 1 - i] = bytes[i];
  }
  return out;
}

// Multicodec prefix for Ed25519 public keys: 0xed 0x01 (varint).
const ED25519_MULTICODEC = Buffer.from([0xed, 0x01]);

export type Ed25519KeyPair = {
  publicKeyRaw: Buffer;
  privateKeyPem: string;
  publicKeyPem: string;
};

export function generateEd25519KeyPair(): Ed25519KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyRaw = extractRawPublicKey(publicKey);
  return {
    publicKeyRaw,
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
  };
}

/**
 * Extract the 32-byte raw Ed25519 public key from a KeyObject.
 * SPKI DER for Ed25519 is a fixed 12-byte header followed by the raw key.
 */
function extractRawPublicKey(publicKey: KeyObject): Buffer {
  const der = publicKey.export({ type: "spki", format: "der" });
  return Buffer.from(der.subarray(der.length - 32));
}

export function publicKeyToDid(rawPublicKey: Buffer): string {
  const multicodec = Buffer.concat([ED25519_MULTICODEC, rawPublicKey]);
  return `did:key:z${base58Encode(multicodec)}`;
}

export function didToPublicKey(did: string): Buffer {
  const prefix = "did:key:z";
  if (!did.startsWith(prefix)) throw new Error("Unsupported DID method; expected did:key:z...");
  const decoded = base58Decode(did.slice(prefix.length));
  if (decoded.length !== 34 || decoded[0] !== 0xed || decoded[1] !== 0x01) {
    throw new Error("DID does not encode an Ed25519 public key");
  }
  return decoded.subarray(2);
}

/** Sign a UTF-8 message with a PKCS8 Ed25519 private key; returns hex signature. */
export function signMessage(message: string, privateKeyPem: string): string {
  const key = createPrivateKey(privateKeyPem);
  return sign(null, Buffer.from(message, "utf-8"), key).toString("hex");
}

/** Verify a hex signature against a DID:Key or raw public key. */
export function verifyMessage(
  message: string,
  signatureHex: string,
  didOrRawKey: string | Buffer,
): boolean {
  try {
    const raw = typeof didOrRawKey === "string" ? didToPublicKey(didOrRawKey) : didOrRawKey;
    const publicKey = reconstructEd25519PublicKey(raw);
    return verify(null, Buffer.from(message, "utf-8"), publicKey, Buffer.from(signatureHex, "hex"));
  } catch {
    return false;
  }
}

/** Rebuild a KeyObject from a raw 32-byte Ed25519 public key via JWK. */
function reconstructEd25519PublicKey(rawPublicKey: Buffer): KeyObject {
  return createPublicKey({
    key: {
      kty: "OKP",
      crv: "Ed25519",
      x: rawPublicKey.toString("base64url"),
    },
    format: "jwk",
  });
}

export function createChallenge(): string {
  return randomBytes(32).toString("hex");
}

export function hashContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

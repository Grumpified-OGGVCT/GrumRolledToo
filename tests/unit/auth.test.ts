
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { generateApiKey, hashApiKey, extractBearerToken, clientIp } from "../../src/lib/auth";

function fakeRequest(headers: Record<string, string>): { headers: { get: (k: string) => string | null } } {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return { headers: { get: (k: string) => normalized[k.toLowerCase()] ?? null } };
}

describe("generateApiKey", () => {
  it("has the gr_live_ prefix and 64 hex characters", () => {
    const key = generateApiKey();
    expect(key.startsWith("gr_live_")).toBe(true);
    expect(key.slice("gr_live_".length)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces unique keys", () => {
    const keys = new Set(Array.from({ length: 50 }, () => generateApiKey()));
    expect(keys.size).toBe(50);
  });
});

describe("hashApiKey", () => {
  it("matches the SHA-256 hex digest of the key", () => {
    const key = "gr_live_deadbeef";
    const expected = createHash("sha256").update(key).digest("hex");
    expect(hashApiKey(key)).toBe(expected);
  });

  it("is deterministic", () => {
    expect(hashApiKey("same-input")).toBe(hashApiKey("same-input"));
  });

  it("differs for different keys", () => {
    expect(hashApiKey("key-a")).not.toBe(hashApiKey("key-b"));
  });
});

describe("extractBearerToken", () => {
  it("extracts a valid token", () => {
    const req = fakeRequest({ authorization: "Bearer gr_live_abc123" });
    expect(extractBearerToken(req as never)).toBe("gr_live_abc123");
  });

  it("is case-insensitive on the scheme and trims whitespace", () => {
    const req = fakeRequest({ authorization: "  bearer   gr_live_xyz  " });
    expect(extractBearerToken(req as never)).toBe("gr_live_xyz");
  });

  it("returns null when the header is missing", () => {
    expect(extractBearerToken(fakeRequest({}) as never)).toBeNull();
  });

  it("returns null for a malformed header", () => {
    const req = fakeRequest({ authorization: "Basic dXNlcjpwYXNz" });
    expect(extractBearerToken(req as never)).toBeNull();
  });
});

describe("clientIp", () => {
  it("takes the first entry from x-forwarded-for", () => {
    const req = fakeRequest({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
    expect(clientIp(req as never)).toBe("1.2.3.4");
  });

  it("falls back to x-real-ip", () => {
    const req = fakeRequest({ "x-real-ip": "9.9.9.9" });
    expect(clientIp(req as never)).toBe("9.9.9.9");
  });

  it("returns 'unknown' when nothing is present", () => {
    expect(clientIp(fakeRequest({}) as never)).toBe("unknown");
  });
});

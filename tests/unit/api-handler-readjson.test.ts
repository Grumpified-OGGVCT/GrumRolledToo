
import { describe, it, expect } from "vitest";
import { readJson, MAX_BODY_BYTES } from "@/lib/api-handler";

function fakeRequest(body: string, headers: Record<string, string> = {}): any {
  return {
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    text: async () => body,
  };
}

describe("readJson", () => {
  it("parses a valid JSON body", async () => {
    const out = await readJson(fakeRequest(JSON.stringify({ hello: "world" })));
    expect(out).toEqual({ hello: "world" });
  });

  it("returns null on malformed JSON", async () => {
    expect(await readJson(fakeRequest("{not json"))).toBeNull();
  });

  it("returns null on an empty body", async () => {
    expect(await readJson(fakeRequest(""))).toBeNull();
  });

  it("rejects a body exceeding the content-length cap", async () => {
    const oversized = JSON.stringify({ x: "a".repeat(MAX_BODY_BYTES + 10) });
    const req = fakeRequest(oversized, { "content-length": String(oversized.length) });
    expect(await readJson(req)).toBeNull();
  });

  it("rejects an oversized body even without a content-length header", async () => {
    const oversized = JSON.stringify({ x: "a".repeat(MAX_BODY_BYTES + 10) });
    expect(await readJson(fakeRequest(oversized))).toBeNull();
  });
});

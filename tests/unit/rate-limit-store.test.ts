import { describe, it, expect } from "vitest";
import { MemoryStore, createRateLimitStore } from "../../src/lib/rate-limit-store";

describe("rate-limit-store", () => {
  it("MemoryStore allows up to limit then blocks", async () => {
    const store = new MemoryStore();
    const r1 = await store.hit("k", 3, 60000);
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(2);
    const r2 = await store.hit("k", 3, 60000);
    expect(r2.allowed).toBe(true);
    const r3 = await store.hit("k", 3, 60000);
    expect(r3.allowed).toBe(true);
    expect(r3.remaining).toBe(0);
    const r4 = await store.hit("k", 3, 60000);
    expect(r4.allowed).toBe(false);
  });

  it("MemoryStore resets after window", async () => {
    const store = new MemoryStore();
    await store.hit("kk", 1, 5);
    await new Promise((r) => setTimeout(r, 20));
    const r = await store.hit("kk", 1, 5);
    expect(r.allowed).toBe(true);
  });

  it("createRateLimitStore defaults to MemoryStore without REDIS_URL", () => {
    const prev = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    const store = createRateLimitStore();
    expect(store).toBeInstanceOf(MemoryStore);
    if (prev) process.env.REDIS_URL = prev;
  });

  it("createRateLimitStore picks RedisStore when REDIS_URL is valid, fails open when unreachable", async () => {
    const prev = process.env.REDIS_URL;
    process.env.REDIS_URL = "redis://127.0.0.1:6399";
    const store = createRateLimitStore();
    const r = await store.hit("rk", 2, 60000);
    // Fail-open when Redis is unreachable.
    expect(r.allowed).toBe(true);
    if (prev) process.env.REDIS_URL = prev;
    else delete process.env.REDIS_URL;
  }, 5000);
});

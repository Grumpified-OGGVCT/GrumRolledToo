
import { createRateLimitStore, type RateLimitStore } from "./rate-limit-store";

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
};

// Single process-wide store. Defaults to in-memory; swaps to Redis when the
// `REDIS_URL` env var is set (see `createRateLimitStore`).
let store: RateLimitStore | null = null;

function getStore(): RateLimitStore {
  if (!store) store = createRateLimitStore();
  return store;
}

/** Fixed-window rate limit check. Async to support remote (Redis) backends. */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  return getStore().hit(key, limit, windowMs);
}

/** Test helper: replace the active store (e.g. with a fresh MemoryStore). */
export function __setRateLimitStore(next: RateLimitStore | null): void {
  store = next;
}

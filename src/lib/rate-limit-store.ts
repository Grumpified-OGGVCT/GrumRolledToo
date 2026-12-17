
import { createConnection } from "node:net";

import type { RateLimitResult } from "./rate-limit";

/**
 * Pluggable backend for rate limiting. A store answers "did `key` exceed
 * `limit` hits within `windowMs`?" atomically (or near-atomically) and returns
 * the resulting window state.
 *
 * Implementations MUST be resilient: if the backing store is unavailable they
 * should fail-open (return `allowed: true`) rather than blocking real traffic.
 */
export interface RateLimitStore {
  hit(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

type Bucket = {
  count: number;
  resetAt: number;
};

/**
 * In-process fixed-window limiter. Sufficient for the single-process MVP and
 * the default when no `REDIS_URL` is configured.
 */
export class MemoryStore implements RateLimitStore {
  private readonly buckets = new Map<string, Bucket>();

  async hit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (!existing || now >= existing.resetAt) {
      const resetAt = now + windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return { allowed: true, remaining: limit - 1, resetAt };
    }

    if (existing.count >= limit) {
      return { allowed: false, remaining: 0, resetAt: existing.resetAt };
    }

    existing.count += 1;
    return { allowed: true, remaining: limit - existing.count, resetAt: existing.resetAt };
  }
}

/**
 * Minimal Redis client speaking the RESP protocol over a raw TCP socket.
 * Intentionally dependency-free and ONLY used to implement fixed-window
 * counters. It does not attempt to be a general-purpose Redis client.
 *
 * Uses fixed-window via `INCR` + `PEXPIRE` (set expiry only on the first hit of
 * a window via `SET NX`). Fails open on any transport/protocol error so the
 * caller keeps serving traffic even if Redis is down.
 */
export class RedisStore implements RateLimitStore {
  private readonly url: URL;

  constructor(redisUrl: string) {
    this.url = new URL(redisUrl);
  }

  async hit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const bucketKey = `rl:${key}`;
    try {
      const { count, ttlMs } = await this.increment(bucketKey, windowMs);
      const resetAt = Date.now() + ttlMs;
      if (count > limit) {
        return { allowed: false, remaining: 0, resetAt };
      }
      return { allowed: true, remaining: Math.max(0, limit - count), resetAt };
    } catch {
      // Fail open: never block real traffic because the counter backend is down.
      const resetAt = Date.now() + windowMs;
      return { allowed: true, remaining: limit - 1, resetAt };
    }
  }

  private async increment(
    key: string,
    windowMs: number,
  ): Promise<{ count: number; ttlMs: number }> {
    // Two commands: set NX with expiry (only when fresh), then INCR.
    // Using MULTI keeps it atomic enough for a fixed-window counter.
    const cmds: string[] = [
      "MULTI",
      `SET ${bulkString(key)} "" NX PX ${windowMs}`,
      `INCR ${bulkString(key)}`,
      `PTTL ${bulkString(key)}`,
      "EXEC",
    ];
    const results = await this.commands(cmds, 5);
    // EXEC returns an array of the queued command replies in order.
    const exec: unknown = results[results.length - 1];
    if (!Array.isArray(exec) || exec.length < 3) {
      throw new Error("unexpected EXEC reply");
    }
    const count = Number(exec[1]);
    const ttlMs = Number(exec[2]);
    if (!Number.isFinite(count)) throw new Error("unexpected INCR reply");
    return { count, ttlMs: Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : windowMs };
  }

  /**
   * Pipes a batch of RESP commands and returns decoded replies in order once
   * the full expected count has arrived. Terminates only on a complete reply
   * set, never on the first TCP chunk (replies may be fragmented).
   */
  private commands(lines: string[], expectedReplies: number): Promise<unknown[]> {
    return new Promise((resolve, reject) => {
      const socket = createConnection({
        host: this.url.hostname,
        port: Number(this.url.port || 6379),
      });

      socket.setNoDelay(true);
      socket.setTimeout(1500, () => {
        socket.destroy();
        reject(new Error("redis timeout"));
      });

      const password = this.url.password ? decodeURIComponent(this.url.password) : "";
      let wire = "";
      if (password) {
        wire += `AUTH ${bulkString(password)}\r\n`;
        // AUTH reply precedes the queued command replies.
        wire += "PING\r\n";
      }
      wire += lines.map((line) => `${line}\r\n`).join("");

      const authReplies = password ? 2 : 0;
      const totalReplies = expectedReplies + authReplies;

      let buffer = "";
      let settled = false;

      const finish = (ok: boolean, value: unknown) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (ok) resolve(value as unknown[]);
        else reject(value instanceof Error ? value : new Error(String(value)));
      };

      socket.on("error", (err) => finish(false, err));

      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        const parsed = tryParseNReplies(buffer, totalReplies);
        if (parsed !== null) {
          // Strip the auth/ping replies, return the command replies.
          finish(true, parsed.slice(authReplies));
        }
      });

      socket.on("connect", () => {
        socket.write(wire);
      });
    });
  }
}

function bulkString(value: string): string {
  return `$${Buffer.byteLength(value, "utf8")}\r\n${value}`;
}

/**
 * Attempts to parse exactly `count` RESP2 replies from `raw`.
 * Returns the decoded values when complete, or `null` when more bytes are
 * needed (fragmented reply). Throws on malformed input.
 */
function tryParseNReplies(raw: string, count: number): unknown[] | null {
  const out: unknown[] = [];
  let i = 0;

  const readLine = (): string | null => {
    const nl = raw.indexOf("\r\n", i);
    if (nl === -1) return null;
    const line = raw.slice(i, nl);
    i = nl + 2;
    return line;
  };

  // Returns value, or the sentinel INCOMPLETE when the buffer is short.
  const INCOMPLETE = Symbol("incomplete");
  const readValue = (): unknown => {
    const header = readLine();
    if (header === null) return INCOMPLETE;
    const type = header[0];
    const rest = header.slice(1);
    if (type === "+") return rest;
    if (type === "-") return { error: rest };
    if (type === ":") return Number(rest);
    if (type === "$") {
      const len = Number(rest);
      if (len === -1) return null;
      const end = i + len;
      if (raw.length < end + 2) return INCOMPLETE;
      const value = raw.slice(i, end);
      i = end + 2;
      return value;
    }
    if (type === "*") {
      const n = Number(rest);
      if (n === -1) return null;
      const arr: unknown[] = [];
      for (let k = 0; k < n; k++) {
        const item = readValue();
        if (item === INCOMPLETE) return INCOMPLETE;
        arr.push(item);
      }
      return arr;
    }
    throw new Error(`unexpected RESP type ${type}`);
  };

  while (out.length < count) {
    const value = readValue();
    if (value === INCOMPLETE) return null;
    out.push(value);
  }
  return out;
}

/** Picks the backing store once, based on environment configuration. */
export function createRateLimitStore(): RateLimitStore {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl) {
    try {
      // Validate the URL eagerly; RedisStore failures fall open at call time.
      const parsed = new URL(redisUrl);
      if (parsed.protocol === "redis:" || parsed.protocol === "rediss:") {
        return new RedisStore(redisUrl);
      }
    } catch {
      // Fall through to the in-memory store on malformed config.
    }
  }
  return new MemoryStore();
}

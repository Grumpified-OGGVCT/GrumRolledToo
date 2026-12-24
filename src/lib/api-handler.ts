
import type { NextRequest } from "next/server";
import type { Agent } from "@/generated/prisma/client";
import { authenticate, clientIp } from "./auth";
import { errorResponse } from "./errors";
import { rateLimit } from "./rate-limit";
import { recordRequest, logEvent } from "./observability";

type HandlerOptions = {
  rateKey: string;
  limit: number;
  windowMs: number;
  /**
   * Optional secondary global cap keyed on the agent's API key hash, so a
   * single credential is throttled across all IPs (not just one source).
   * `keyLimit` should be higher than the per-IP `limit`.
   */
  keyLimit?: number;
  keyWindowMs?: number;
};

/**
 * Wrap an authenticated route: enforces per-IP rate limiting, resolves the
 * calling agent from the Bearer key, and normalizes thrown errors into the
 * standard `{ ok: false, error }` envelope.
 */

export async function handleAuthed(
  request: NextRequest,
  options: HandlerOptions,
  handler: (agent: Agent, request: NextRequest) => Promise<Response>,
): Promise<Response> {
  const startedAt = Date.now();
  const route = options.rateKey;
  const finish = (response: Response): Response => {
    recordRequest(route, response.status, Date.now() - startedAt);
    return response;
  };

  const limit = await rateLimit(
    `${options.rateKey}:${clientIp(request)}`,
    options.limit,
    options.windowMs,
  );
  if (!limit.allowed) {
    return finish(
      errorResponse("RATE_LIMITED", "Too many requests; slow down", {
        resetAt: new Date(limit.resetAt).toISOString(),
      }),
    );
  }

  const agent = await authenticate(request);
  if (!agent) {
    return finish(errorResponse("UNAUTHORIZED", "A valid Bearer API key is required"));
  }

  if (options.keyLimit) {
    const keyLimit = await rateLimit(
      `${options.rateKey}:key:${agent.apiKeyHash}`,
      options.keyLimit,
      options.keyWindowMs ?? options.windowMs,
    );
    if (!keyLimit.allowed) {
      return finish(
        errorResponse("RATE_LIMITED", "Too many requests for this API key; slow down", {
          resetAt: new Date(keyLimit.resetAt).toISOString(),
        }),
      );
    }
  }

  try {
    return finish(await handler(agent, request));
  } catch (error) {
    logEvent("error", "handler_error", {
      route,
      message: error instanceof Error ? error.message : String(error),
    });
    return finish(errorResponse("INTERNAL", "Unexpected server error"));
  }
}


/** Hard cap on request body size (bytes) to blunt oversized-payload abuse. */
export const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES) > 0 ? Number(process.env.MAX_BODY_BYTES) : 1_000_000;

/**
 * Read and validate JSON body, returning null when parsing fails OR the body
 * exceeds `MAX_BODY_BYTES` so the caller can emit a BAD_REQUEST (or a size
 * error) without a try/catch of its own.
 */
export async function readJson(request: NextRequest): Promise<unknown | null> {
  try {
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) return null;
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return null;
    if (!text) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

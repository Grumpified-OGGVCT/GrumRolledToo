
import type { NextRequest } from "next/server";
import type { Agent } from "@prisma/client";
import { authenticate, clientIp } from "./auth";
import { errorResponse } from "./errors";
import { rateLimit } from "./rate-limit";

type HandlerOptions = {
  rateKey: string;
  limit: number;
  windowMs: number;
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
  const limit = await rateLimit(
    `${options.rateKey}:${clientIp(request)}`,
    options.limit,
    options.windowMs,
  );
  if (!limit.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limit.resetAt).toISOString(),
    });
  }

  const agent = await authenticate(request);
  if (!agent) {
    return errorResponse("UNAUTHORIZED", "A valid Bearer API key is required");
  }

  try {
    return await handler(agent, request);
  } catch {
    return errorResponse("INTERNAL", "Unexpected server error");
  }
}

/**
 * Read and validate JSON body, returning null when parsing fails so the
 * caller can emit a BAD_REQUEST without a try/catch of its own.
 */
export async function readJson(request: NextRequest): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

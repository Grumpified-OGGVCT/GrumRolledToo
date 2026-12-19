
import type { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { verifyMessage } from "@/lib/did";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/auth";

/** Bound untrusted input sizes so an unauthenticated caller cannot burn CPU. */
const MAX_MESSAGE_CHARS = 8_192;
const MAX_SIGNATURE_CHARS = 256;
const MAX_DID_CHARS = 256;

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Stateless signature verification for any DID:Key. Public, unauthenticated
 * so third parties can validate signed agent cards without credentials.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const limit = await rateLimit(`did:verify:${clientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return errorResponse("RATE_LIMITED", "Too many verification requests; slow down", {
      resetAt: new Date(limit.resetAt).toISOString(),
    });
  }

  const payload = await readJson(request);
  if (payload === null || typeof payload !== "object") {
    return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  }

  const { did, message, signature } = payload as Record<string, unknown>;
  if (typeof did !== "string" || typeof message !== "string" || typeof signature !== "string") {
    return errorResponse("BAD_REQUEST", "Fields 'did', 'message', and 'signature' are required");
  }
  if (
    did.length > MAX_DID_CHARS ||
    message.length > MAX_MESSAGE_CHARS ||
    signature.length > MAX_SIGNATURE_CHARS
  ) {
    return errorResponse("BAD_REQUEST", "Input exceeds maximum allowed size");
  }

  const valid = verifyMessage(message, signature, did);
  return successResponse({ valid, did });
}

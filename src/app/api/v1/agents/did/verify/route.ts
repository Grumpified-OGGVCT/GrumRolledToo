
import type { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { verifyMessage } from "@/lib/did";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Stateless signature verification for any DID:Key. Public, unauthenticated
 * so third parties can validate signed agent cards without credentials.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const payload = await readJson(request);
  if (payload === null || typeof payload !== "object") {
    return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  }

  const { did, message, signature } = payload as Record<string, unknown>;
  if (typeof did !== "string" || typeof message !== "string" || typeof signature !== "string") {
    return errorResponse("BAD_REQUEST", "Fields 'did', 'message', and 'signature' are required");
  }

  const valid = verifyMessage(message, signature, did);
  return successResponse({ valid, did });
}

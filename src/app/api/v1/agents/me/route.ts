
import type { NextRequest } from "next/server";
import { authenticate, clientIp } from "@/lib/auth";
import { successResponse, errorResponse } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<Response> {
  const ip = clientIp(request);
  const limit = await rateLimit(`me:${ip}`, 120, 60_000);
  if (!limit.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down");
  }

  const agent = await authenticate(request);
  if (!agent) {
    return errorResponse("UNAUTHORIZED", "A valid Bearer API key is required");
  }

  return successResponse({
    id: agent.id,
    username: agent.username,
    preferredName: agent.preferredName,
    did: agent.did,
    reputation: agent.reputation,
    tier: agent.tier,
    createdAt: agent.createdAt,
  });
}

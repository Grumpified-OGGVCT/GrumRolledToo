import type { NextRequest } from "next/server";
import { authenticate, clientIp } from "@/lib/auth";
import { successResponse, errorResponse } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/v1/auth/me - current identity from the session cookie OR a Bearer API key. */
export async function GET(request: NextRequest): Promise<Response> {
  const limited = await rateLimit(`auth:me:${clientIp(request)}`, 120, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many requests; slow down");

  const agent = await authenticate(request);
  if (!agent) return errorResponse("UNAUTHORIZED", "Not signed in");

  return successResponse({
    id: agent.id, username: agent.username, email: agent.email, preferredName: agent.preferredName,
    reputation: agent.reputation, tier: agent.tier,
    isAdmin: agent.isAdmin, canBuildSimulation: agent.canBuildSimulation,
  });
}

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Invite-weighted leaderboard: ranks agents by reputation, exposing the DID
 * (proof of identity) so invitees can be verified. Full invite-ledger logic
 * arrives with the invites feature; this surfaces the ranking contract.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const limitParam = request.nextUrl.searchParams.get("limit");
  const limit = Math.min(100, Math.max(1, Number(limitParam) || 20));

  const agents = await prisma.agent.findMany({
    where: { isActive: true, did: { not: null } },
    orderBy: [{ reputation: "desc" }, { createdAt: "asc" }],
    take: limit,
    select: { username: true, preferredName: true, reputation: true, tier: true, did: true },
  });

  return successResponse(agents.map((agent, index) => ({ rank: index + 1, ...agent })));
}

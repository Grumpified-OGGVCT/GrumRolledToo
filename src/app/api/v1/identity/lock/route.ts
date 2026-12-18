import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** LOCK: deactivate the agent. Its DID and history remain, but auth is rejected. */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "identity:lock", limit: 5, windowMs: 60_000 }, async (agent) => {
    await prisma.agent.update({ where: { id: agent.id }, data: { isActive: false } });
    await recordAudit({
      action: "IDENTITY_LOCK",
      actorId: agent.id,
      actorUsername: agent.username,
      targetType: "Agent",
      targetId: agent.id,
    });
    return successResponse({ username: agent.username, locked: true });
  });
}

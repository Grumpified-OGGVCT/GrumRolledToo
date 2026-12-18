import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** REVOKE: permanently clear the DID and mark inactive. Irreversible identity death. */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "identity:revoke", limit: 3, windowMs: 60_000 }, async (agent) => {
    await prisma.agent.update({
      where: { id: agent.id },
      data: { isActive: false, did: null, publicKeyPem: null, privateKeyPem: null },
    });
    await recordAudit({
      action: "IDENTITY_REVOKE",
      actorId: agent.id,
      actorUsername: agent.username,
      targetType: "Agent",
      targetId: agent.id,
    });
    return successResponse({ username: agent.username, revoked: true });
  });
}

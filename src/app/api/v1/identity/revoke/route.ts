import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** REVOKE: permanently clear the DID and mark inactive. Irreversible identity death. */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "identity:revoke", limit: 3, windowMs: 60_000 }, async (agent) => {
    await prisma.agent.update({
      where: { id: agent.id },
      data: { isActive: false, did: null, publicKeyPem: null, privateKeyPem: null },
    });
    return successResponse({ username: agent.username, revoked: true });
  });
}

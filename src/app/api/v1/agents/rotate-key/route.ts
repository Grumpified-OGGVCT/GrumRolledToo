
import { NextResponse, type NextRequest } from "next/server";
import { handleAuthed } from "@/lib/api-handler";
import { generateApiKey, hashApiKey } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { errorResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/v1/agents/rotate-key
 *
 * Rotate the authenticated agent's API key. The old key is invalidated
 * immediately; the new key is returned once and never stored in plaintext.
 * Identity (agent id, DID) is preserved.
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "rotate-key", limit: 5, windowMs: 60_000 }, async (agent) => {
    const newKey = generateApiKey();
    try {
      await prisma.agent.update({
        where: { id: agent.id },
        data: { apiKeyHash: hashApiKey(newKey) },
      });
    } catch {
      return errorResponse("INTERNAL", "Could not rotate the API key");
    }

    return NextResponse.json({
      ok: true,
      data: {
        username: agent.username,
        api_key: newKey,
        rotated_at: new Date().toISOString(),
      },
    });
  });
}

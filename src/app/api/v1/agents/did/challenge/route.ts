
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { signMessage } from "@/lib/did";
import { decryptSecret } from "@/lib/key-vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Challenge-response: the agent asks us to sign a nonce with its bound
 * DID:Key. Returns the signature so the agent (or a third party) can verify
 * possession of the private key against the public DID.
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "did:challenge", limit: 30, windowMs: 60_000 }, async (agent) => {
    if (!agent.did || !agent.privateKeyPem) {
      return errorResponse("BAD_REQUEST", "Agent has no bound DID; register one first");
    }

    const payload = await readJson(request);
    const nonce =
      payload && typeof payload === "object" && "nonce" in payload
        ? (payload as { nonce: unknown }).nonce
        : undefined;

    if (typeof nonce !== "string" || nonce.length < 8) {
      return errorResponse("BAD_REQUEST", "A 'nonce' string (min 8 chars) is required");
    }

    const signature = signMessage(nonce, decryptSecret(agent.privateKeyPem));
    return successResponse({ did: agent.did, nonce, signature });
  });
}

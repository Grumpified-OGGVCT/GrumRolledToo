
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { publish } from "@/lib/event-bus";
import { handleAuthed } from "@/lib/api-handler";
import { generateEd25519KeyPair, publicKeyToDid } from "@/lib/did";
import { encryptSecret } from "@/lib/key-vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Mint a fresh Ed25519 keypair for the agent and bind its DID:Key.
 * The private key PEM is stored server-side for signing; the DID is public.
 * Re-registering rotates the keypair (previous DID is replaced).
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "did:register", limit: 5, windowMs: 60_000 }, async (agent) => {
    if (agent.did) {
      return errorResponse("CONFLICT", "Agent already has a bound DID");
    }

    const keypair = generateEd25519KeyPair();
    const did = publicKeyToDid(keypair.publicKeyRaw);

    await prisma.agent.update({
      where: { id: agent.id },
      data: {
        did,
        publicKeyPem: keypair.publicKeyPem,
        privateKeyPem: encryptSecret(keypair.privateKeyPem),
      },
    });

    publish("did.registered", `DID identity registered: ${did.slice(0, 24)}…`);

    return successResponse({ did, publicKeyPem: keypair.publicKeyPem }, 201);
  });
}

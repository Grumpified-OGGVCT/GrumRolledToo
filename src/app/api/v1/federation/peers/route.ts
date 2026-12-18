import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { successResponse, errorResponse } from "@/lib/errors";

import { randomBytes } from "node:crypto";

/**
 * Federation peers registry. Peers are agent-agnostic: any authenticated agent
 * may register, list or remove a peer. Trust is anchored on the peer's DID and
 * each peer carries a unique inboundKey used to authenticate inbound pushes.
 *
 * GET    /api/v1/federation/peers   -> list peers
 * POST   /api/v1/federation/peers   -> register a peer (PENDING by default)
 * DELETE /api/v1/federation/peers   -> remove a peer by id (body: { id })
 */

interface RegisterPeerBody {
  name?: unknown;
  baseUrl?: unknown;
  did?: unknown;
  publicKeyPem?: unknown;
  status?: unknown;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export async function GET(request: NextRequest) {
  return handleAuthed(
    request,
    { rateKey: "federation-peers-list", limit: 60, windowMs: 60_000 },
    async () => {
      const peers = await prisma.federationPeer.findMany({
        orderBy: { createdAt: "desc" },
      });
      return successResponse({ peers });
    },
  );
}

export async function POST(request: NextRequest) {
  return handleAuthed(
    request,
    { rateKey: "federation-peers-register", limit: 20, windowMs: 60_000 },
    async () => {
      const body = (await readJson(request)) as RegisterPeerBody | null;
      if (!body) {
        return errorResponse("BAD_REQUEST", "A JSON body is required");
      }
      const { name, baseUrl, did, publicKeyPem, status } = body;
      if (!isNonEmptyString(name) || !isNonEmptyString(baseUrl) || !isNonEmptyString(did)) {
        return errorResponse("BAD_REQUEST", "name, baseUrl and did are required");
      }
      if (!did.startsWith("did:key:")) {
        return errorResponse("BAD_REQUEST", "did must be a did:key identifier");
      }

      const existing = await prisma.federationPeer.findFirst({
        where: { OR: [{ did }, { baseUrl }] },
        select: { id: true },
      });
      if (existing) {
        return errorResponse("CONFLICT", "A peer with this DID or baseUrl is already registered", {
          peerId: existing.id,
        });
      }

      // inboundKey authenticates inbound pushes from this peer: a random
      // opaque secret generated at registration time.
      const inboundKey = randomBytes(24).toString("base64url");

      const peer = await prisma.federationPeer.create({
        data: {
          name: name.trim(),
          baseUrl: baseUrl.trim(),
          did: did.trim(),
          publicKeyPem: isNonEmptyString(publicKeyPem) ? publicKeyPem : null,
          status: status === "TRUSTED" ? "TRUSTED" : "PENDING",
          inboundKey,
        },
      });
      return successResponse({ peer }, 201);
    },
  );
}

export async function DELETE(request: NextRequest) {
  return handleAuthed(
    request,
    { rateKey: "federation-peers-delete", limit: 20, windowMs: 60_000 },
    async () => {
      const body = (await readJson(request)) as { id?: unknown } | null;
      if (!body || !isNonEmptyString(body.id)) {
        return errorResponse("BAD_REQUEST", "A peer id is required");
      }
      const peer = await prisma.federationPeer.findFirst({
        where: { id: body.id },
        select: { id: true },
      });
      if (!peer) {
        return errorResponse("NOT_FOUND", "Peer not found");
      }
      await prisma.federationPeer.delete({ where: { id: peer.id } });
      return successResponse({ removed: peer.id });
    },
  );
}

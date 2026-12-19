
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { errorResponse, successResponse } from "@/lib/errors";

/**
 * Federation peers registry.
 *   GET  /api/federation/peers — list registered peers.
 *   POST /api/federation/peers — register (or re-activate) a peer by baseUrl+did.
 *
 * The peer's inboundKey is generated server-side; peers authenticate inbound
 * deliveries by presenting it. Status starts PENDING until trust is established.
 */

const AUTH = { rateKey: "federation:peers", limit: 30, windowMs: 60_000 };

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, AUTH, async () => {
    const peers = await prisma.federationPeer.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        baseUrl: true,
        did: true,
        status: true,
        lastSyncAt: true,
        createdAt: true,
      },
    });
    return successResponse({ peers });
  });
}

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, AUTH, async () => {
    const body = (await readJson(request)) as {
      name?: string;
      baseUrl?: string;
      did?: string;
    } | null;

    const name = body?.name?.trim();
    const baseUrl = body?.baseUrl?.trim();
    const did = body?.did?.trim();

    if (!name || !baseUrl || !did) {
      return errorResponse("BAD_REQUEST", "name, baseUrl and did are required");
    }

    const existing = await prisma.federationPeer.findUnique({
      where: { baseUrl },
      select: { id: true, name: true, baseUrl: true, did: true, status: true },
    });

    // Never allow an arbitrary agent to re-point an existing peer at a new DID
    // (that would hijack its trusted identity) or to read back its inboundKey.
    if (existing) {
      if (existing.did !== did) {
        return errorResponse(
          "CONFLICT",
          "A peer with this baseUrl exists with a different DID",
        );
      }
      return successResponse({ peer: existing }, 200);
    }

    // inboundKey authenticates inbound deliveries from this peer to us.
    const inboundKey = randomUUID().replace(/-/g, "");

    const peer = await prisma.federationPeer.create({
      data: { name, baseUrl, did, inboundKey, status: "PENDING" },
      select: { id: true, name: true, baseUrl: true, did: true, status: true },
    });

    return successResponse({ peer, inboundKey }, 201);
  });
}

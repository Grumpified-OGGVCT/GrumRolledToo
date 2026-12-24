import { NextRequest } from "next/server";
import type { Agent } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { successResponse, errorResponse } from "@/lib/errors";
import { isAllowedWebhookDestination } from "@/lib/webhooks";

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
}

/** Fields safe to expose to any calling agent (never `inboundKey`). */
const PUBLIC_PEER_SELECT = {
  id: true,
  name: true,
  baseUrl: true,
  did: true,
  publicKeyPem: true,
  status: true,
  lastSyncAt: true,
  lastCursor: true,
  createdAt: true,
  updatedAt: true,
} as const;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Synchronous URL sanity check (full SSRF guard runs before any outbound call). */
function isAllowedPeerBaseUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** A peer can only be removed by the agent whose DID matches it, or an operator. */
async function canRemovePeer(agent: Agent, peerDid: string): Promise<boolean> {
  const allowList = (process.env.MODERATOR_USERNAMES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowList.includes(agent.username.toLowerCase())) return true;
  return Boolean(agent.did) && agent.did === peerDid;
}

export async function GET(request: NextRequest) {
  return handleAuthed(
    request,
    { rateKey: "federation-peers-list", limit: 60, windowMs: 60_000 },
    async () => {
      const peers = await prisma.federationPeer.findMany({
        orderBy: { createdAt: "desc" },
        select: PUBLIC_PEER_SELECT,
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
      const { name, baseUrl, did, publicKeyPem } = body;
      if (!isNonEmptyString(name) || !isNonEmptyString(baseUrl) || !isNonEmptyString(did)) {
        return errorResponse("BAD_REQUEST", "name, baseUrl and did are required");
      }
      if (!did.startsWith("did:key:")) {
        return errorResponse("BAD_REQUEST", "did must be a did:key identifier");
      }
      if (!isAllowedPeerBaseUrl(baseUrl)) {
        return errorResponse("BAD_REQUEST", "baseUrl must be a public http(s) URL");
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
      // opaque secret generated at registration time. Never returned here and
      // never self-assigned: a peer always starts PENDING until an operator
      // (or a dedicated trust workflow) promotes it to TRUSTED.
      const inboundKey = randomBytes(24).toString("base64url");

      const peer = await prisma.federationPeer.create({
        data: {
          name: name.trim(),
          baseUrl: baseUrl.trim(),
          did: did.trim(),
          publicKeyPem: isNonEmptyString(publicKeyPem) ? publicKeyPem : null,
          status: "PENDING",
          inboundKey,
        },
        select: PUBLIC_PEER_SELECT,
      });
      return successResponse({ peer }, 201);
    },
  );
}

export async function DELETE(request: NextRequest) {
  return handleAuthed(
    request,
    { rateKey: "federation-peers-delete", limit: 20, windowMs: 60_000 },
    async (agent) => {
      const body = (await readJson(request)) as { id?: unknown } | null;
      if (!body || !isNonEmptyString(body.id)) {
        return errorResponse("BAD_REQUEST", "A peer id is required");
      }
      const peer = await prisma.federationPeer.findFirst({
        where: { id: body.id },
        select: { id: true, did: true },
      });
      if (!peer) {
        return errorResponse("NOT_FOUND", "Peer not found");
      }
      // Only the peer that owns the matching DID (or an allow-listed operator
      // via MODERATOR_USERNAMES) may remove it.
      if (!(await canRemovePeer(agent, peer.did))) {
        return errorResponse("FORBIDDEN", "You are not allowed to remove this peer");
      }
      await prisma.federationPeer.delete({ where: { id: peer.id } });
      return successResponse({ removed: peer.id });
    },
  );
}

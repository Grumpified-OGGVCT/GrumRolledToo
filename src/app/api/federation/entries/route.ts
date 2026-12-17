
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { errorResponse, successResponse } from "@/lib/errors";
import {
  ingestArtifact,
  type FederatedArtifact,
  type SyncDirection,
} from "@/lib/federation";

/**
 * Federation content exchange.
 *   GET  /api/federation/entries — list recent federation sync logs.
 *   POST /api/federation/entries — ingest a DID-signed artifact from a peer.
 */

const AUTH = { rateKey: "federation:entries", limit: 60, windowMs: 60_000 };

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, AUTH, async () => {
    const entries = await prisma.federationLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        peerId: true,
        direction: true,
        artifactId: true,
        artifactType: true,
        verified: true,
        result: true,
        detail: true,
        createdAt: true,
      },
    });
    return successResponse({ entries });
  });
}

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, AUTH, async () => {
    const body = (await readJson(request)) as {
      peerId?: string;
      artifact?: FederatedArtifact;
      direction?: SyncDirection;
    } | null;

    const peerId = body?.peerId;
    const artifact = body?.artifact;
    if (!peerId || !artifact) {
      return errorResponse("BAD_REQUEST", "peerId and artifact are required");
    }
    if (
      !artifact.artifactId ||
      !artifact.artifactType ||
      !artifact.authorDid ||
      !artifact.signature
    ) {
      return errorResponse("BAD_REQUEST", "artifact is missing required fields");
    }

    const direction: SyncDirection = body?.direction === "PUSH" ? "PUSH" : "PULL";
    const result = await ingestArtifact(peerId, artifact, direction);

    return successResponse({ result }, result === "REJECTED" ? 400 : 200);
  });
}

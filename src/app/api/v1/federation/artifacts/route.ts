import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { successResponse, errorResponse } from "@/lib/errors";
import {
  ingestArtifact,
  recordPush,
  type FederatedArtifact,
} from "@/lib/federation";

/**
 * Federated artifact exchange.
 *
 * GET  /api/v1/federation/artifacts   -> list the federation log (latest 100)
 * POST /api/v1/federation/artifacts   -> ingest or record a peer artifact
 *
 * The POST body is `{ peerId, artifact, direction? }`. When direction is PULL
 * (default) the artifact is passed through the trust gate + signature check via
 * ingestArtifact. When direction is PUSH the outcome is recorded via recordPush.
 */

interface ArtifactBody {
  peerId?: unknown;
  artifact?: unknown;
  direction?: unknown;
}

function isArtifact(value: unknown): value is FederatedArtifact {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.artifactId === "string" &&
    typeof a.artifactType === "string" &&
    typeof a.authorDid === "string" &&
    typeof a.signature === "string" &&
    typeof a.createdAt === "string"
  );
}

export async function GET(request: NextRequest) {
  return handleAuthed(
    request,
    { rateKey: "federation-artifacts-list", limit: 60, windowMs: 60_000 },
    async () => {
      const log = await prisma.federationLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      return successResponse({ log });
    },
  );
}

export async function POST(request: NextRequest) {
  return handleAuthed(
    request,
    { rateKey: "federation-artifacts-ingest", limit: 30, windowMs: 60_000 },
    async () => {
      const body = (await readJson(request)) as ArtifactBody | null;
      if (!body) {
        return errorResponse("BAD_REQUEST", "A JSON body is required");
      }
      const { peerId, artifact, direction } = body;
      if (typeof peerId !== "string" || !isArtifact(artifact)) {
        return errorResponse("BAD_REQUEST", "peerId and a well-formed artifact are required");
      }

      const peer = await prisma.federationPeer.findFirst({
        where: { id: peerId },
        select: { id: true },
      });
      if (!peer) {
        return errorResponse("NOT_FOUND", "Peer not found");
      }

      if (direction === "PUSH") {
        await recordPush(peerId, artifact, "OK");
        return successResponse({ result: "OK", direction: "PUSH" });
      }

      const result = await ingestArtifact(peerId, artifact, "PULL");
      return successResponse({ result, direction: "PULL" });
    },
  );
}

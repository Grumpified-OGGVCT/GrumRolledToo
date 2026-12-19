
import type { NextRequest } from "next/server";
import { z } from "zod";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { receiveAttestation, listAttestationsForSubject, type Attestation } from "@/lib/attestations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const attestationSchema = z.object({
  peerId: z.string().min(1),
  attribution: z.object({
    attestationId: z.string().min(1),
    subjectUsername: z.string().min(1),
    subjectDid: z.string().nullable(),
    claim: z.string().min(1),
    reputation: z.number().int(),
    tier: z.string().min(1),
    authorDid: z.string().min(1),
    createdAt: z.string().min(1),
    signature: z.string().min(1),
  }),
});

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "federation:attestation", limit: 30, windowMs: 60_000 }, async () => {
    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = attestationSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const result = await receiveAttestation(parsed.data.peerId, parsed.data.attribution as Attestation);
    if (!result.ok) return errorResponse("FORBIDDEN", `Attestation rejected: ${result.reason}`);
    return successResponse({ id: result.id, verified: true }, 201);
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "federation:attestation:list", limit: 60, windowMs: 60_000 }, async () => {
    const url = new URL(request.url);
    const username = url.searchParams.get("username");
    if (!username) return errorResponse("BAD_REQUEST", "username query param is required");
    const items = await listAttestationsForSubject(username);
    return successResponse({ items });
  });
}

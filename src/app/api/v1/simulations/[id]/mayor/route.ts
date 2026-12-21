import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { errorResponse, successResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const schema = z.object({ candidateId: z.string().min(1), voterId: z.string().min(1) });

/** POST /api/v1/simulations/[id]/mayor â€” cast a citizen vote for mayor. */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const limited = await rateLimit("sim:mayor:" + clientIp(request), 120, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }
  const { id } = await context.params;
  const payload = await readJson(request);
  if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return errorResponse("BAD_REQUEST", "candidateId and voterId required", parsed.error.flatten());

  const simulation = await prisma.simulation.findUnique({ where: { id }, select: { id: true, tick: true } });
  if (!simulation) return errorResponse("NOT_FOUND", "Simulation not found");

  const [voter, candidate] = await Promise.all([
    prisma.simAgent.findFirst({ where: { id: parsed.data.voterId, simulationId: id } }),
    prisma.simAgent.findFirst({ where: { id: parsed.data.candidateId, simulationId: id } }),
  ]);
  if (!voter || !candidate) return errorResponse("NOT_FOUND", "Voter or candidate not found in this city");
  if (voter.status !== "ACTIVE") return errorResponse("FORBIDDEN", "Only active citizens can vote");

  const existing = await prisma.simVote.findFirst({
    where: { simulationId: id, kind: "MAYOR", voterId: voter.id },
  });
  if (existing) {
    await prisma.simVote.update({ where: { id: existing.id }, data: { candidateId: candidate.id, tick: simulation.tick } });
  } else {
    await prisma.simVote.create({
      data: {
        simulationId: id,
        kind: "MAYOR",
        voterId: voter.id,
        voterName: voter.name,
        candidateId: candidate.id,
        choice: "FOR",
        tick: simulation.tick,
      },
    });
  }
  return successResponse({ voted: true, voterId: voter.id, candidateId: candidate.id });
}

/** GET /api/v1/simulations/[id]/mayor â€” tally current mayor votes. */
export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const votes = await prisma.simVote.groupBy({
    by: ["candidateId"],
    where: { simulationId: id, kind: "MAYOR" },
    _count: { candidateId: true },
  });
  return successResponse({ tally: votes.map((v) => ({ candidateId: v.candidateId, votes: v._count.candidateId })) });
}
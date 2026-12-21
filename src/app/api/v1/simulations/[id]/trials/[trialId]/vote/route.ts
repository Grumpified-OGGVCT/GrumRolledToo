import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { errorResponse, successResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; trialId: string }> };
const schema = z.object({ voterId: z.string().min(1), choice: z.enum(["FOR", "AGAINST"]) });

/** POST /api/v1/simulations/[id]/trials/[trialId]/vote â€” a citizen judges a defendant. */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const limited = await rateLimit("sim:trial-vote:" + clientIp(request), 120, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }
  const { id, trialId } = await context.params;
  const payload = await readJson(request);
  if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return errorResponse("BAD_REQUEST", "voterId and choice (FOR|AGAINST) required", parsed.error.flatten());

  const simulation = await prisma.simulation.findUnique({ where: { id }, select: { tick: true } });
  if (!simulation) return errorResponse("NOT_FOUND", "Simulation not found");
  const trial = await prisma.simTrial.findFirst({ where: { id: trialId, simulationId: id } });
  if (!trial) return errorResponse("NOT_FOUND", "Trial not found");
  if (trial.state !== "PENDING") return errorResponse("CONFLICT", "Trial already resolved");

  const voter = await prisma.simAgent.findFirst({ where: { id: parsed.data.voterId, simulationId: id } });
  if (!voter) return errorResponse("NOT_FOUND", "Voter not found in this city");
  if (voter.id === trial.defendantId) return errorResponse("FORBIDDEN", "Defendants cannot judge themselves");

  const existing = await prisma.simVote.findFirst({
    where: { simulationId: id, kind: "TRIAL", trialId: trial.id, voterId: voter.id },
  });
  if (existing) {
    await prisma.simVote.update({ where: { id: existing.id }, data: { choice: parsed.data.choice } });
  } else {
    await prisma.simVote.create({
      data: {
        simulationId: id,
        kind: "TRIAL",
        trialId: trial.id,
        voterId: voter.id,
        voterName: voter.name,
        choice: parsed.data.choice,
        tick: simulation.tick,
      },
    });
  }
  const votes = await prisma.simVote.findMany({ where: { simulationId: id, kind: "TRIAL", trialId: trial.id } });
  return successResponse({
    trialId: trial.id,
    votesFor: votes.filter((v) => v.choice === "FOR").length,
    votesAgainst: votes.filter((v) => v.choice === "AGAINST").length,
  });
}
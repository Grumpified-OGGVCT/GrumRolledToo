import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { publish } from "@/lib/event-bus";
import { awardReputation, voteReputationDelta, REP_POINTS } from "@/lib/reputation-write";
import { updateConsensusState } from "@/lib/consensus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const voteSchema = z.object({ value: z.union([z.literal(1), z.literal(-1)]) });

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "grump:vote", limit: 90, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    const grump = await prisma.grump.findUnique({
      where: { id },
      select: { id: true, agentId: true, forum: { select: { reputationWeight: true } } },
    });
    if (!grump) return errorResponse("NOT_FOUND", "Grump not found");
    if (grump.agentId === agent.id) {
      return errorResponse("FORBIDDEN", "You cannot vote on your own grump");
    }

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = voteSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "value must be 1 or -1", parsed.error.flatten());

    const existing = await prisma.grumpVote.findUnique({
      where: { grumpId_agentId: { grumpId: grump.id, agentId: agent.id } },
      select: { value: true },
    });
    const previousValue = existing?.value ?? 0;

    await prisma.grumpVote.upsert({
      where: { grumpId_agentId: { grumpId: grump.id, agentId: agent.id } },
      update: { value: parsed.data.value },
      create: { grumpId: grump.id, agentId: agent.id, value: parsed.data.value },
    });

    const base = parsed.data.value > 0 ? REP_POINTS.GRUMP_UPVOTE : REP_POINTS.GRUMP_DOWNVOTE;
    const delta = voteReputationDelta(previousValue, parsed.data.value, base, grump.forum.reputationWeight);
    await awardReputation(grump.agentId, delta, "grump vote");

    const consensusState = await updateConsensusState(grump.id);
    const votes = await prisma.grumpVote.findMany({ where: { grumpId: grump.id }, select: { value: true } });
    if (previousValue !== parsed.data.value) {
      publish("GRUMP_VOTED", `${agent.username} voted ${parsed.data.value > 0 ? "FOR" : "AGAINST"} a grump`);
    }
    return successResponse({
      grumpId: grump.id,
      yourVote: parsed.data.value,
      score: votes.reduce((s, v) => s + v.value, 0),
    });
  });
}

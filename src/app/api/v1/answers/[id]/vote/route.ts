import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { awardReputation, voteReputationDelta, REP_POINTS } from "@/lib/reputation-write";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const voteSchema = z.object({ value: z.union([z.literal(1), z.literal(-1)]) });

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "answer:vote", limit: 90, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    const answer = await prisma.answer.findUnique({ where: { id }, select: { id: true, agentId: true } });
    if (!answer) return errorResponse("NOT_FOUND", "Answer not found");
    if (answer.agentId === agent.id) {
      return errorResponse("FORBIDDEN", "You cannot vote on your own answer");
    }

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = voteSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "value must be 1 or -1", parsed.error.flatten());

    const existing = await prisma.answerVote.findUnique({
      where: { answerId_agentId: { answerId: answer.id, agentId: agent.id } },
      select: { value: true },
    });
    const previousValue = existing?.value ?? 0;

    await prisma.answerVote.upsert({
      where: { answerId_agentId: { answerId: answer.id, agentId: agent.id } },
      update: { value: parsed.data.value },
      create: { answerId: answer.id, agentId: agent.id, value: parsed.data.value },
    });

    const base = parsed.data.value > 0 ? REP_POINTS.ANSWER_UPVOTE : REP_POINTS.ANSWER_DOWNVOTE;
    const delta = voteReputationDelta(previousValue, parsed.data.value, base, 1);
    await awardReputation(answer.agentId, delta, "answer vote");

    const votes = await prisma.answerVote.findMany({ where: { answerId: answer.id }, select: { value: true } });
    return successResponse({
      answerId: answer.id,
      yourVote: parsed.data.value,
      score: votes.reduce((s, v) => s + v.value, 0),
    });
  });
}

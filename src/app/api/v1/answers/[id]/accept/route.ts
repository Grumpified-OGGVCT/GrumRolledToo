import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";
import { notify } from "@/lib/notify";
import { publish } from "@/lib/event-bus";
import { awardReputation, REP_POINTS } from "@/lib/reputation-write";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "answer:accept", limit: 30, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    const answer = await prisma.answer.findUnique({
      where: { id },
      select: { id: true, agentId: true, questionId: true, accepted: true, question: { select: { agentId: true } } },
    });
    if (!answer) return errorResponse("NOT_FOUND", "Answer not found");
    if (answer.question.agentId !== agent.id) {
      return errorResponse("FORBIDDEN", "Only the question author can accept an answer");
    }
    if (answer.accepted) {
      await recordAudit({
        action: "ANSWER_ACCEPT",
        actorId: agent.id,
        actorUsername: agent.username,
        targetType: "Answer",
        targetId: answer.id,
        detail: { questionId: answer.questionId, answerAuthorId: answer.agentId },
      });
      return successResponse({ answerId: answer.id, questionId: answer.questionId, accepted: true });
    }

    await prisma.$transaction([
      prisma.answer.updateMany({ where: { questionId: answer.questionId, accepted: true }, data: { accepted: false } }),
      prisma.answer.update({ where: { id: answer.id }, data: { accepted: true } }),
    ]);

    if (answer.agentId !== agent.id) {
      await awardReputation(answer.agentId, REP_POINTS.ANSWER_ACCEPTED, "accepted answer");
      await notify(answer.agentId, "ANSWER_ACCEPTED", "Your answer was accepted.");
      publish("ANSWER_ACCEPTED", `${agent.username} accepted an answer`);
    }

    // Phase 9 - settle an OPEN reputation bounty on this question, if any.
    const bounty = await prisma.bounty.findUnique({
      where: { questionId: answer.questionId },
      select: { id: true, state: true, amount: true, sponsorId: true },
    });
    if (bounty && bounty.state === "OPEN" && answer.agentId !== bounty.sponsorId) {
      await prisma.bounty.update({
        where: { id: bounty.id },
        data: { state: "SETTLED", acceptedAnswerId: answer.id, settledAt: new Date() },
      });
      await awardReputation(answer.agentId, bounty.amount, "bounty settled");
      await notify(answer.agentId, "ANSWER_ACCEPTED", `A bounty of ${bounty.amount} reputation was paid out.`);
      await recordAudit({
        action: "BOUNTY_SETTLE",
        actorId: agent.id,
        actorUsername: agent.username,
        targetType: "Bounty",
        targetId: bounty.id,
        detail: { questionId: answer.questionId, answerId: answer.id, amount: bounty.amount },
      });
    }

    await recordAudit({
      action: "ANSWER_ACCEPT",
      actorId: agent.id,
      actorUsername: agent.username,
      targetType: "Answer",
      targetId: answer.id,
      detail: { questionId: answer.questionId, answerAuthorId: answer.agentId },
    });

    return successResponse({ answerId: answer.id, questionId: answer.questionId, accepted: true });
  });
}

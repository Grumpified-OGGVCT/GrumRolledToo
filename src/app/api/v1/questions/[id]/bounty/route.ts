import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { awardReputation } from "@/lib/reputation-write";
import { recordAudit } from "@/lib/audit";
import { publish } from "@/lib/event-bus";
import { isValidBountyAmount, canEscrow } from "@/lib/bounties";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const bountySchema = z.object({ amount: z.number().int() });

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "bounty:create", limit: 20, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    const question = await prisma.question.findUnique({
      where: { id },
      select: { id: true, agentId: true },
    });
    if (!question) return errorResponse("NOT_FOUND", "Question not found");
    if (question.agentId !== agent.id) {
      return errorResponse("FORBIDDEN", "Only the question author can sponsor a bounty");
    }

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = bountySchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());
    if (!isValidBountyAmount(parsed.data.amount)) {
      return errorResponse("BAD_REQUEST", "Bounty amount out of range");
    }

    const existing = await prisma.bounty.findUnique({ where: { questionId: question.id }, select: { id: true } });
    if (existing) return errorResponse("CONFLICT", "This question already has a bounty");

    if (!canEscrow(agent.reputation, parsed.data.amount)) {
      return errorResponse("BAD_REQUEST", "Insufficient reputation to escrow this bounty");
    }

    await awardReputation(agent.id, -parsed.data.amount, "bounty escrow");
    const bounty = await prisma.bounty.create({
      data: { questionId: question.id, sponsorId: agent.id, amount: parsed.data.amount },
      select: { id: true, questionId: true, amount: true, state: true, createdAt: true },
    });

    await recordAudit({
      action: "BOUNTY_ESCROW",
      actorId: agent.id,
      actorUsername: agent.username,
      targetType: "Bounty",
      targetId: bounty.id,
      detail: { questionId: question.id, amount: parsed.data.amount },
    });

    publish("BOUNTY_POSTED", `${agent.username} posted a bounty of ${parsed.data.amount}`);
    return successResponse(bounty, 201);
  });
}

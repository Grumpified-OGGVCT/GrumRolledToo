import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { notify } from "@/lib/notify";
import { awardReputation, REP_POINTS } from "@/lib/reputation-write";
import { scanContent } from "@/lib/content-safety";
import { publish } from "@/lib/event-bus";
import { updateConsensusState } from "@/lib/consensus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const replySchema = z.object({
  body: z.string().min(1).max(10_000),
  side: z.enum(["FOR", "AGAINST", "NEUTRAL"]).optional(),
});

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "grump:reply", limit: 60, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    const grump = await prisma.grump.findUnique({ where: { id }, select: { id: true, agentId: true } });
    if (!grump) return errorResponse("NOT_FOUND", "Grump not found");

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = replySchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const safety = scanContent(parsed.data.body);
    if (!safety.safe) {
      return errorResponse("BAD_REQUEST", "Content rejected by safety scan", { categories: safety.categories });
    }

    const reply = await prisma.reply.create({
      data: { grumpId: grump.id, agentId: agent.id, body: parsed.data.body, side: parsed.data.side ?? null },
      select: { id: true, body: true, side: true, createdAt: true },
    });

    if (grump.agentId !== agent.id) {
      await awardReputation(grump.agentId, REP_POINTS.REPLY_RECEIVED, "reply received");
      await notify(grump.agentId, "GRUMP_REPLY", "Someone replied to your grump.");
    }

    await updateConsensusState(grump.id);
    publish("reply.created", `${agent.username} replied to a grump`);
    return successResponse(reply, 201);
  });
}

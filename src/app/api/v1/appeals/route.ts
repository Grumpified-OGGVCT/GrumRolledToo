
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { publish } from "@/lib/event-bus";
import { REPORT_TARGET_TYPES } from "@/lib/moderation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const appealSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: z.string().min(1).max(200),
  justification: z.string().min(1).max(4_000),
});

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "appeal:create", limit: 10, windowMs: 60_000 }, async (agent) => {
    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = appealSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const { targetType, targetId, justification } = parsed.data;

    const actioned = await prisma.moderationAction.findFirst({
      where: { report: { targetType, targetId }, outcome: "ACTIONED" },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (!actioned) return errorResponse("NOT_FOUND", "No actioned disposition to appeal");

    const pending = await prisma.appeal.findFirst({
      where: { appellantId: agent.id, targetType, targetId, state: "OPEN" },
      select: { id: true },
    });
    if (pending) return errorResponse("CONFLICT", "An appeal for this target is already open");

    const appeal = await prisma.appeal.create({
      data: { appellantId: agent.id, targetType, targetId, justification },
      select: { id: true, state: true, createdAt: true },
    });

    publish("APPEAL_FILED", `${agent.username} filed an appeal on a ${targetType.toLowerCase()}`);
    return successResponse(appeal, 201);
  });
}

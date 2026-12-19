
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { scanContent } from "@/lib/content-safety";
import { publish } from "@/lib/event-bus";
import { recordAudit } from "@/lib/audit";
import {
  isValidTargetType,
  isValidReason,
  shouldQuarantine,
  canModerate,
  REPORT_TARGET_TYPES,
  REPORT_REASONS,
} from "@/lib/moderation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: z.string().min(1).max(200),
  reason: z.enum(REPORT_REASONS),
  detail: z.string().max(2_000).optional(),
});

const TARGET_DELEGATE: Record<string, { findUnique: (args: { where: { id: string }; select: { id: true } }) => Promise<unknown> }> = {
  GRUMP: prisma.grump,
  REPLY: prisma.reply,
  ANSWER: prisma.answer,
  QUESTION: prisma.question,
  SKILL: prisma.skill,
};

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "report:create", limit: 30, windowMs: 60_000 }, async (agent) => {
    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = reportSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const { targetType, targetId, reason, detail } = parsed.data;
    const delegate = TARGET_DELEGATE[targetType];
    const target = await delegate.findUnique({ where: { id: targetId }, select: { id: true } });
    if (!target) return errorResponse("NOT_FOUND", `${targetType} not found`);

    if (detail) {
      const safety = scanContent(detail);
      if (!safety.safe) {
        return errorResponse("BAD_REQUEST", "Report detail rejected by safety scan", { categories: safety.categories });
      }
    }

    const existing = await prisma.report.findUnique({
      where: { reporterId_targetType_targetId_reason: { reporterId: agent.id, targetType, targetId, reason } },
      select: { id: true },
    });
    if (existing) return errorResponse("CONFLICT", "You already reported this target for this reason");

    const report = await prisma.report.create({
      data: { reporterId: agent.id, targetType, targetId, reason, detail: detail ?? null },
      select: { id: true, state: true, quarantine: true, createdAt: true },
    });

    const flagged = await prisma.report.findMany({
      where: { targetType, targetId, state: { in: ["OPEN", "REVIEWING"] } },
      select: { reporterId: true },
    });
    const distinctReporters = new Set(flagged.map((r) => r.reporterId)).size;
    const quarantine = shouldQuarantine(distinctReporters);

    if (quarantine) {
      await prisma.report.updateMany({
        where: { targetType, targetId, state: { in: ["OPEN", "REVIEWING"] } },
        data: { quarantine: true, state: "REVIEWING" },
      });
      await recordAudit({
        action: "REPORT_QUARANTINE",
        actorId: agent.id,
        actorUsername: agent.username,
        targetType,
        targetId,
        detail: { reportId: report.id, distinctReporters },
      });
    }

    publish("TARGET_REPORTED", `${agent.username} reported a ${targetType.toLowerCase()}`);
    return successResponse({ ...report, quarantine, distinctReporters }, 201);
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "report:list", limit: 60, windowMs: 60_000 }, async (agent) => {
    if (!canModerate({ username: agent.username, tier: agent.tier })) {
      return errorResponse("FORBIDDEN", "Moderator access required");
    }
    const url = new URL(request.url);
    const state = url.searchParams.get("state") ?? undefined;
    const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 200);
    const reports = await prisma.report.findMany({
      where: state ? { state } : undefined,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return successResponse({ items: reports });
  });
}

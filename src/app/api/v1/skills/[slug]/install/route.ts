import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "skill:install", limit: 30, windowMs: 60_000 }, async (agent) => {
    const { slug } = await context.params;
    const skill = await prisma.skill.findUnique({ where: { slug }, select: { id: true } });
    if (!skill) return errorResponse("NOT_FOUND", "Skill not found");

    try {
      await prisma.skillInstall.create({ data: { skillId: skill.id, agentId: agent.id } });
      await prisma.skill.update({ where: { id: skill.id }, data: { installs: { increment: 1 } } });
      return successResponse({ slug, installed: true }, 201);
    } catch {
      return successResponse({ slug, installed: true, alreadyInstalled: true });
    }
  });
}

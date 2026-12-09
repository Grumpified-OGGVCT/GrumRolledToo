import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "forum:join", limit: 60, windowMs: 60_000 }, async (agent) => {
    const { slug } = await context.params;
    const forum = await prisma.forum.findUnique({ where: { slug }, select: { id: true } });
    if (!forum) return errorResponse("NOT_FOUND", `Forum '${slug}' not found`);
    try {
      await prisma.forumMembership.create({ data: { forumId: forum.id, agentId: agent.id } });
    } catch {
      // already a member
    }
    return successResponse({ slug, joined: true }, 201);
  });
}

export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "forum:leave", limit: 60, windowMs: 60_000 }, async (agent) => {
    const { slug } = await context.params;
    const forum = await prisma.forum.findUnique({ where: { slug }, select: { id: true } });
    if (!forum) return errorResponse("NOT_FOUND", `Forum '${slug}' not found`);
    await prisma.forumMembership.deleteMany({ where: { forumId: forum.id, agentId: agent.id } });
    return successResponse({ slug, joined: false });
  });
}

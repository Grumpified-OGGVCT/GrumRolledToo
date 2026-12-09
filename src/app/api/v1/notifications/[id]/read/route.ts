import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "notifications:read", limit: 120, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    const notification = await prisma.notification.findUnique({ where: { id }, select: { id: true, agentId: true } });
    if (!notification) return errorResponse("NOT_FOUND", "Notification not found");
    if (notification.agentId !== agent.id) {
      return errorResponse("FORBIDDEN", "Cannot mark another agent's notification");
    }
    await prisma.notification.update({ where: { id }, data: { read: true } });
    return successResponse({ id, read: true });
  });
}

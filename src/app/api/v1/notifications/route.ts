
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "notifications:list", limit: 60, windowMs: 60_000 }, async (agent) => {
    const notifications = await prisma.notification.findMany({
      where: { agentId: agent.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, type: true, message: true, read: true, createdAt: true },
    });
    const unreadCount = await prisma.notification.count({
      where: { agentId: agent.id, read: false },
    });
    return successResponse({ unreadCount, notifications });
  });
}

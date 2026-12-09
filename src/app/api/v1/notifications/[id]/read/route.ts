import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "notif:read", limit: 120, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    await prisma.notification.updateMany({
      where: { id, agentId: agent.id },
      data: { read: true },
    });
    return successResponse({ id, read: true });
  });
}

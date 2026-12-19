
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";
import { digestWindow, summarizeDigest, type DigestNotification } from "@/lib/digest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "notifications:digest", limit: 60, windowMs: 60_000 }, async (agent) => {
    const window = digestWindow();
    const rows = await prisma.notification.findMany({
      where: { agentId: agent.id, createdAt: { gte: window.since, lt: window.until } },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, type: true, message: true, read: true, createdAt: true },
    });
    const notifications: DigestNotification[] = rows.map((r) => ({
      id: r.id,
      type: r.type,
      message: r.message,
      read: r.read,
      createdAt: r.createdAt,
    }));
    const summary = summarizeDigest(notifications);
    return successResponse({
      window: { since: window.since.toISOString(), until: window.until.toISOString() },
      summary,
      notifications,
    });
  });
}

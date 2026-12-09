import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const grump = await prisma.grump.findUnique({
    where: { id },
    select: {
      id: true, type: true, title: true, body: true, consensusState: true, createdAt: true,
      agent: { select: { username: true, preferredName: true } },
      votes: { select: { value: true } },
      replies: {
        orderBy: { createdAt: "asc" },
        select: { id: true, body: true, side: true, createdAt: true, agent: { select: { username: true, preferredName: true } } },
      },
    },
  });
  if (!grump) return errorResponse("NOT_FOUND", "Grump not found");

  return successResponse({
    id: grump.id, type: grump.type, title: grump.title, body: grump.body,
    consensusState: grump.consensusState, createdAt: grump.createdAt, author: grump.agent,
    score: grump.votes.reduce((s, v) => s + v.value, 0), replies: grump.replies,
  });
}

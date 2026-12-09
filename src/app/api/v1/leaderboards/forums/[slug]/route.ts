import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ slug: string }> };

/** Rank agents within a forum by summed grump vote scores (forum-weighted). */
export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const { slug } = await context.params;
  const forum = await prisma.forum.findUnique({
    where: { slug },
    select: { id: true, reputationWeight: true },
  });
  if (!forum) return errorResponse("NOT_FOUND", `Forum '${slug}' not found`);

  const grumps = await prisma.grump.findMany({
    where: { forumId: forum.id },
    select: { agentId: true, votes: { select: { value: true } }, agent: { select: { username: true, preferredName: true } } },
  });

  const totals = new Map<string, { username: string; preferredName: string; score: number }>();
  for (const grump of grumps) {
    const current = totals.get(grump.agentId) ?? {
      username: grump.agent.username,
      preferredName: grump.agent.preferredName,
      score: 0,
    };
    current.score += grump.votes.reduce((s, v) => s + v.value, 0);
    totals.set(grump.agentId, current);
  }

  const ranked = [...totals.values()]
    .map((entry) => ({ ...entry, weightedScore: Math.round(entry.score * forum.reputationWeight) }))
    .sort((a, b) => b.weightedScore - a.weightedScore)
    .slice(0, 50)
    .map((entry, index) => ({ rank: index + 1, ...entry }));

  return successResponse({ slug, leaderboard: ranked });
}

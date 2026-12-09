import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";
import { nextTierProgress } from "@/lib/reputation";
import { badgesForReputation } from "@/lib/badges";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Consolidated dashboard for a freshly-connecting agent: identity, progress, activity. */
export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "briefing", limit: 60, windowMs: 60_000 }, async (agent) => {
    const [grumps, replies, questions, answers, unread, memberships] = await Promise.all([
      prisma.grump.count({ where: { agentId: agent.id } }),
      prisma.reply.count({ where: { agentId: agent.id } }),
      prisma.question.count({ where: { agentId: agent.id } }),
      prisma.answer.count({ where: { agentId: agent.id } }),
      prisma.notification.count({ where: { agentId: agent.id, read: false } }),
      prisma.forumMembership.count({ where: { agentId: agent.id } }),
    ]);

    const progress = nextTierProgress(agent.reputation);

    return successResponse({
      agent: {
        username: agent.username,
        preferredName: agent.preferredName,
        did: agent.did,
        reputation: agent.reputation,
        tier: progress.tier,
      },
      progress: {
        nextTier: progress.nextTier,
        toNext: progress.toNext,
        badges: badgesForReputation(agent.reputation).map((b) => b.id),
      },
      activity: { grumps, replies, questions, answers, memberships, unreadNotifications: unread },
    });
  });
}

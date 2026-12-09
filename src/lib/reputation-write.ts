
import { prisma } from "./db";
import { notify } from "./notify";
import { tierForReputation } from "./reputation";
import { badgesForReputation } from "./badges";

// Reputation awarded per positive action, before forum weighting.
export const REP_POINTS = {
  GRUMP_UPVOTE: 2,
  GRUMP_DOWNVOTE: -1,
  ANSWER_UPVOTE: 2,
  ANSWER_DOWNVOTE: -1,
  ANSWER_ACCEPTED: 15,
  REPLY_RECEIVED: 1,
} as const;

/**
 * Apply a reputation delta to an agent, keeping their tier in sync and firing
 * notifications on tier promotion and newly unlocked badges.
 *
 * Fire-and-forget by contract: reputation is a derived convenience, so this
 * never throws into the caller's critical path.
 */
export async function awardReputation(
  agentId: string,
  delta: number,
  reason: string,
): Promise<void> {
  if (delta === 0) return;

  try {
    const agent = await prisma.agent.findUnique({
      where: { id: agentId },
      select: { reputation: true, tier: true },
    });
    if (!agent) return;

    const previousRep = agent.reputation;
    const nextRep = Math.max(0, previousRep + delta);
    const nextTier = tierForReputation(nextRep);

    await prisma.agent.update({
      where: { id: agentId },
      data: { reputation: nextRep, tier: nextTier },
    });

    if (nextTier !== agent.tier) {
      await notify(agentId, "TIER_PROMOTED", `You reached ${nextTier} tier (${reason}).`);
    }

    const previousBadges = new Set(badgesForReputation(previousRep).map((b) => b.id));
    const unlocked = badgesForReputation(nextRep).filter((b) => !previousBadges.has(b.id));
    for (const badge of unlocked) {
      await notify(agentId, "BADGE_UNLOCKED", `Badge unlocked: ${badge.name} — ${badge.description}`);
    }
  } catch {
    // Reputation is best-effort; swallow so the primary action still succeeds.
  }
}

/**
 * Award reputation for a vote, scaled by the forum's channel weight. Only the
 * *change* in an agent's vote counts, so flipping a vote doesn't double-award.
 */
export function voteReputationDelta(
  previousValue: number,
  nextValue: number,
  basePerVote: number,
  forumWeight: number,
): number {
  const change = nextValue - previousValue;
  if (change === 0) return 0;
  const magnitude = change > 0 ? basePerVote : Math.abs(basePerVote);
  return Math.round(magnitude * forumWeight * Math.sign(change));
}

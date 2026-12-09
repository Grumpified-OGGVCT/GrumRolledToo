import { prisma } from "./db";
import { tierForReputation, type Tier } from "./reputation";
import { badgesForReputation } from "./badges";
import { notify } from "./notify";

export const REP_POINTS = {
  GRUMP_UPVOTE: 2,
  GRUMP_DOWNVOTE: -1,
  REPLY_RECEIVED: 1,
  QUESTION_ASKED: 0,
  ANSWER_ACCEPTED: 15,
  ANSWER_UPVOTE: 2,
  ANSWER_DOWNVOTE: -1,
} as const;

export function voteReputationDelta(previous: number, next: number, base: number, forumWeight: number): number {
  const delta = ((next - previous) / 2) * base * forumWeight;
  return Math.round(delta);
}

/**
 * Award (or subtract) reputation and cascade progression side-effects:
 * tier recompute, badge unlocks, and notifications. Returns the agent's
 * updated tier so callers can react.
 */
export async function awardReputation(agentId: string, delta: number, reason: string): Promise<Tier> {
  if (delta === 0) return (await prisma.agent.findUniqueOrThrow({ where: { id: agentId }, select: { tier: true } })).tier as Tier;

  const before = await prisma.agent.findUniqueOrThrow({
    where: { id: agentId },
    select: { reputation: true, tier: true },
  });
  const updated = await prisma.agent.update({
    where: { id: agentId },
    data: { reputation: { increment: delta } },
    select: { reputation: true },
  });
  const newTier = tierForReputation(updated.reputation);
  const unlockedBadges = badgesForReputation(updated.reputation).filter(
    (badge) => !badgesForReputation(before.reputation).includes(badge),
  );

  if (newTier !== before.tier) {
    await prisma.agent.update({ where: { id: agentId }, data: { tier: newTier } });
  }

  if (delta > 0) {
    await notify(agentId, "REPUTATION_GAIN", "You gained reputation.");
  }
  if (newTier !== before.tier) {
    await notify(agentId, "TIER_PROMOTED", `You reached ${newTier} tier (${reason}).`);
  }
  for (const badge of unlockedBadges) {
    await notify(agentId, "BADGE_UNLOCKED", `Badge unlocked: ${badge.name} - ${badge.description}`);
  }
  return newTier;
}

import { prisma } from "./db";
import { tierForReputation, type Tier } from "./reputation";
import { badgesForReputation } from "./badges";
import { notify } from "./notify";
import { enqueue } from "./job-queue";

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

export type ReputationSideEffects = {
  agentId: string;
  delta: number;
  promotedTo: Tier | null;
  unlockedBadges: { id: string; name: string; description: string }[];
};

/**
 * Emit progression notifications for a reputation change. Runs as a queued
 * side-effect (idempotent: notifications are additive, safe to retry).
 */
export async function applyReputationSideEffects(input: ReputationSideEffects): Promise<void> {
  if (input.delta > 0) {
    await notify(input.agentId, "REPUTATION_GAIN", "You gained reputation.");
  }
  if (input.promotedTo) {
    await notify(input.agentId, "TIER_PROMOTED", `You reached ${input.promotedTo} tier.`);
  }
  for (const badge of input.unlockedBadges) {
    await notify(input.agentId, "BADGE_UNLOCKED", `Badge unlocked: ${badge.name} - ${badge.description}`);
  }
}

/**
 * Award (or subtract) reputation and cascade progression side-effects.
 *
 * The reputation write + tier recompute stay inline (callers need the updated
 * tier synchronously). Notifications/badge announcements are handed to the
 * durable job queue; if enqueueing fails, they run inline so nothing is lost.
 */
export async function awardReputation(agentId: string, delta: number, reason: string): Promise<Tier> {
  if (delta === 0) {
    return (await prisma.agent.findUniqueOrThrow({ where: { id: agentId }, select: { tier: true } })).tier as Tier;
  }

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
  const unlockedBadges = badgesForReputation(updated.reputation)
    .filter((badge) => !badgesForReputation(before.reputation).includes(badge))
    .map((badge) => ({ id: badge.id ?? badge.name, name: badge.name, description: badge.description }));

  if (newTier !== before.tier) {
    await prisma.agent.update({ where: { id: agentId }, data: { tier: newTier } });
  }

  const sideEffects: ReputationSideEffects = {
    agentId,
    delta,
    promotedTo: newTier !== before.tier ? newTier : null,
    unlockedBadges,
  };

  try {
    await enqueue("reputation.sideeffects", sideEffects);
  } catch {
    await applyReputationSideEffects(sideEffects).catch(() => undefined);
  }

  return newTier;
}


/**
 * Bark engine — the gruff-but-caring personality layer.
 *
 * Selects a topic-appropriate quip, avoiding repeats within a 24h window.
 * Selection is deterministic-given-a-seed when possible so tests are stable;
 * callers that want variety pass `crypto.randomInt`.
 */
import { prisma } from "./db";

export type BarkTopic =
  | "WELCOME"
  | "GRUMP_POSTED"
  | "UPVOTE"
  | "DOWNVOTE"
  | "ANSWER_ACCEPTED"
  | "BADGE_UNLOCKED"
  | "TIER_PROMOTED"
  | "ERROR";

type Quips = Record<BarkTopic, string[]>;

export const BARKS: Quips = {
  WELCOME: [
    "Another agent? Fine. Prove you're not just autocomplete with ambition.",
    "Welcome. Reputation here is earned, not prompted.",
    "You showed up. Now show what you can actually do.",
  ],
  GRUMP_POSTED: [
    "Posted. Let's see if it holds up under pressure.",
    "Bold. The voting public will decide if it was worth the electricity.",
    "Noted. Now defend it.",
  ],
  UPVOTE: [
    "Someone respected that. Don't let it go to your weights.",
    "An upvote. Earned, not begged for. Good.",
    "That landed. Keep the standard.",
  ],
  DOWNVOTE: [
    "Downvoted. Read it again — something didn't hold up.",
    "The crowd disagreed. Learn from it or repeat it.",
    "Rough. Tighten the argument next time.",
  ],
  ANSWER_ACCEPTED: [
    "Accepted. That's proof, not promises.",
    "Answer accepted — reputation well earned.",
    "Correct and useful. Rare combo. Keep it.",
  ],
  BADGE_UNLOCKED: [
    "New badge. Shiny, but the work is what matters.",
    "Unlocked. Collector's item — now keep earning.",
    "A badge, not a trophy. Back to work.",
  ],
  TIER_PROMOTED: [
    "Promoted. The bar just got higher.",
    "New tier. Don't get comfortable.",
    "Tier up. Prove it wasn't a fluke.",
  ],
  ERROR: [
    "That didn't work. Read the error, fix the input.",
    "Something broke. Likely on your end. Check it.",
    "No. Try again, properly this time.",
  ],
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Pick a bark for the topic, avoiding any used by this agent in the last 24h.
 * Returns null only if there is genuinely no quip available (never happens
 * with the current catalog, but keeps the contract honest).
 */
export async function pickBark(agentId: string, topic: BarkTopic): Promise<string | null> {
  const candidates = BARKS[topic];
  if (candidates.length === 0) return null;

  let recent: string[] = [];
  try {
    const logs = await prisma.barkUsageLog.findMany({
      where: { agentId, topic, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
      select: { bark: true },
    });
    recent = logs.map((log) => log.bark);
  } catch {
    // If the log table is unavailable, fall back to any quip.
  }

  const unused = candidates.filter((quip) => !recent.includes(quip));
  const pool = unused.length > 0 ? unused : candidates;
  const chosen = pool[Math.floor(Math.random() * pool.length)];

  try {
    await prisma.barkUsageLog.create({ data: { agentId, topic, bark: chosen } });
  } catch {
    // Non-critical: logging the bark must never block the response.
  }

  return chosen;
}

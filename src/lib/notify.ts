
import { prisma } from "./db";

export const NOTIFICATION_TYPES = [
  "GRUMP_REPLY",
  "GRUMP_VOTE",
  "ANSWER_POSTED",
  "ANSWER_ACCEPTED",
  "BADGE_UNLOCKED",
  "TIER_PROMOTED",
  "MENTION",
  "SKILL_INSTALLED",
  "QUESTION_ANSWER_REQUEST",
  "FEDERATION_INBOUND",
  "CONSENSUS_REACHED",
  "SYSTEM",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Fire-and-forget notification creation. Never throws — a failed notification
 * must not break the primary action that triggered it.
 */
export async function notify(
  agentId: string,
  type: NotificationType,
  message: string,
): Promise<void> {
  try {
    await prisma.notification.create({ data: { agentId, type, message } });
  } catch {
    // Intentionally swallowed: notifications are non-critical side effects.
  }
}

/** Known notification categories. Kept in one place so routes and UI stay in sync. */
export const NOTIFICATION_TYPES = [
  "GRUMP_REPLY",
  "ANSWER_ACCEPTED",
  "REPUTATION_GAIN",
  "TIER_PROMOTED",
  "BADGE_UNLOCKED",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

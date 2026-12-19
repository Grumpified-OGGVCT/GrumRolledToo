
/**
 * Moderation & Trust domain logic (Phase 7).
 *
 * Pure policy helpers decoupled from the DB so they can be unit-tested
 * without Postgres: reason catalog, quarantine threshold, and the report
 * state-machine. Routes and persistence live in the app/api layer.
 */

export const REPORT_TARGET_TYPES = ["GRUMP", "REPLY", "ANSWER", "QUESTION", "SKILL"] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASONS = ["SPAM", "ABUSE", "MALWARE", "MISINFORMATION", "OTHER"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATES = ["OPEN", "REVIEWING", "RESOLVED"] as const;
export type ReportState = (typeof REPORT_STATES)[number];

export const APPEAL_STATES = ["OPEN", "UPHELD", "OVERTURNED"] as const;
export type AppealState = (typeof APPEAL_STATES)[number];

export const MODERATION_OUTCOMES = ["DISMISSED", "ACTIONED"] as const;
export type ModerationOutcome = (typeof MODERATION_OUTCOMES)[number];

/** Distinct-reporters count at which a target is auto-quarantined. */
export const QUARANTINE_THRESHOLD = 3;

export function isValidTargetType(value: string): value is ReportTargetType {
  return (REPORT_TARGET_TYPES as readonly string[]).includes(value);
}

export function isValidReason(value: string): value is ReportReason {
  return (REPORT_REASONS as readonly string[]).includes(value);
}

export function isValidOutcome(value: string): value is ModerationOutcome {
  return (MODERATION_OUTCOMES as readonly string[]).includes(value);
}

/** Auto-quarantine once enough distinct reporters flag the same target. */
export function shouldQuarantine(distinctReporters: number): boolean {
  return distinctReporters >= QUARANTINE_THRESHOLD;
}

/**
 * Pure state machine for a target's report lifecycle.
 *
 * - OPEN while reports are few and none has been acted on
 * - REVIEWING once quarantined OR any moderator has a pending action
 * - RESOLVED once every open report has been actioned/dismissed
 */
export function computeReportState(input: {
  openReports: number;
  distinctReporters: number;
  quarantined: boolean;
  actioned: boolean;
}): ReportState {
  if (input.actioned && input.openReports === 0) return "RESOLVED";
  if (input.quarantined || shouldQuarantine(input.distinctReporters) || input.actioned) {
    return "REVIEWING";
  }
  return "OPEN";
}

/**
 * Decide whether an agent may moderate. Moderators are either configured via
 * the MODERATOR_USERNAMES env allow-list (comma-separated) or hold a tier at
 * or above SILVER (trust earned through the reputation engine).
 */
export function canModerate(input: { username: string; tier: string }): boolean {
  const allowList = (process.env.MODERATOR_USERNAMES ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowList.includes(input.username.toLowerCase())) return true;
  return ["SILVER", "GOLD", "PLATINUM", "DIAMOND"].includes(input.tier);
}

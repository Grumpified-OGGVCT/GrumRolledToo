
/**
 * Notification Digest (Phase 10).
 *
 * Pure helpers to slice an agent's notifications into a per-day digest window
 * and summarize them. Decoupled from the DB so window/idempotency logic is
 * unit-tested without Postgres. The route composes these helpers over real
 * Notification rows.
 */

export const DIGEST_WINDOW_MS = 24 * 60 * 60 * 1000;

export type DigestNotification = {
  id: string;
  type: string;
  message: string;
  read: boolean;
  createdAt: Date | string;
};

export interface DigestWindow {
  /** Inclusive start of the window. */
  since: Date;
  /** Exclusive end of the window. */
  until: Date;
}

/** Compute the digest window ending at `now` (defaults to the last 24h). */
export function digestWindow(now: Date = new Date(), windowMs: number = DIGEST_WINDOW_MS): DigestWindow {
  const until = new Date(now.getTime());
  const since = new Date(now.getTime() - Math.max(0, windowMs));
  return { since, until };
}

/** True when a notification's timestamp falls inside the `[since, until)` window. */
export function isWithinWindow(createdAt: Date | string, window: DigestWindow): boolean {
  const t = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  if (Number.isNaN(t)) return false;
  return t >= window.since.getTime() && t < window.until.getTime();
}

export interface DigestSummary {
  total: number;
  unread: number;
  byType: Record<string, number>;
}

/** Aggregate a list of notifications into counts by type, split by read state. */
export function summarizeDigest(notifications: DigestNotification[]): DigestSummary {
  const byType: Record<string, number> = {};
  let unread = 0;
  for (const n of notifications) {
    byType[n.type] = (byType[n.type] ?? 0) + 1;
    if (!n.read) unread += 1;
  }
  return { total: notifications.length, unread, byType };
}

/**
 * Stable digest identity for a given agent/day, so a daily digest is produced
 * at most once per window (idempotency key).
 */
export function digestKey(agentId: string, now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return `digest:${agentId}:${day}`;
}

/** True when there is nothing worth notifying about. */
export function isDigestEmpty(summary: DigestSummary): boolean {
  return summary.total === 0;
}

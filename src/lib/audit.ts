
/**
 * Append-only audit log for privileged actions.
 *
 * Records WHO did WHAT to WHICH resource and WHEN — identity lock/revoke,
 * answer accept, etc. The log is write-only from the app's perspective: rows
 * are never updated or deleted here.
 *
 * Design:
 *   - `buildAuditRecord` is a pure builder (unit-tested without a DB) that
 *     normalizes an action into a stable, JSON-serialisable record.
 *   - `recordAudit` persists the record; it is **best-effort** — a logging
 *     failure must never break the privileged action itself, so it swallows
 *     errors and returns a boolean indicating success.
 */

import { prisma } from "./db";

/** Known privileged actions. Extend as new sensitive operations are added. */
export const AUDIT_ACTIONS = [
  "IDENTITY_LOCK",
  "IDENTITY_REVOKE",
  "ANSWER_ACCEPT",
  "KEY_ROTATE",
  "MODERATION_RESOLVE",
  "APPEAL_RESOLVE",
  "REPORT_QUARANTINE",
  "BOUNTY_ESCROW",
  "BOUNTY_SETTLE",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditInput {
  action: AuditAction;
  /** Agent performing the action. */
  actorId: string;
  /** Optional human-readable actor label (username) for fast triage. */
  actorUsername?: string;
  /** Type of the affected resource, e.g. "Agent" | "Answer". */
  targetType: string;
  /** Id of the affected resource. */
  targetId: string;
  /** Optional structured detail (never secrets). */
  detail?: Record<string, unknown>;
}

export interface AuditRecord {
  action: AuditAction;
  actorId: string;
  actorUsername: string | null;
  targetType: string;
  targetId: string;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

/** Pure, deterministic builder — normalizes an audit input into a record. */
export function buildAuditRecord(input: AuditInput): AuditRecord {
  return {
    action: input.action,
    actorId: input.actorId,
    actorUsername: input.actorUsername ?? null,
    targetType: input.targetType,
    targetId: input.targetId,
    detail: input.detail ?? null,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Append an audit record to the durable log. Best-effort: returns `true` when
 * persisted, `false` when the write failed (the caller's action must still
 * succeed — auditing must never block or fail a real operation).
 */
export async function recordAudit(input: AuditInput): Promise<boolean> {
  const record = buildAuditRecord(input);
  try {
    await prisma.auditLog.create({
      data: {
        action: record.action,
        actorId: record.actorId,
        actorUsername: record.actorUsername,
        targetType: record.targetType,
        targetId: record.targetId,
        detail: record.detail as object | undefined,
      },
    });
    return true;
  } catch {
    return false;
  }
}

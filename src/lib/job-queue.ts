
import { prisma } from "./db";

/**
 * Durable, database-backed job queue.
 *
 * Design goals:
 *  - No external broker dependency (Redis/SQS) — Postgres is the queue.
 *  - At-most-once-per-attempt concurrency safety via `FOR UPDATE SKIP LOCKED`,
 *    so N workers can drain the queue without double-processing a job.
 *  - Bounded retries with exponential backoff; exhausted jobs land in DEAD
 *    (a dead-letter state) for inspection rather than being silently dropped.
 *
 * Handlers are registered by `type`. Processing a job whose type has no
 * registered handler is treated as a permanent failure (moved to DEAD).
 */

export type JobStatus = "PENDING" | "RUNNING" | "DONE" | "DEAD";

export type JobHandler = (payload: unknown, job: ClaimedJob) => Promise<void>;

export interface ClaimedJob {
  id: string;
  type: string;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
}

const handlers = new Map<string, JobHandler>();

/** Register (or replace) the handler that processes a given job `type`. */
export function registerHandler(type: string, handler: JobHandler): void {
  handlers.set(type, handler);
}

/** Test/utility hook: drop all registered handlers. */
export function clearHandlers(): void {
  handlers.clear();
}

export interface EnqueueOptions {
  /** Delay in ms before the job becomes claimable. Default 0. */
  delayMs?: number;
  /** Override the default max attempts. */
  maxAttempts?: number;
}

/** Insert a new PENDING job. Returns the created job id. */
export async function enqueue(
  type: string,
  payload: unknown = {},
  options: EnqueueOptions = {},
): Promise<string> {
  const runAt = new Date(Date.now() + Math.max(0, options.delayMs ?? 0));
  const job = await prisma.job.create({
    data: {
      type,
      payload: payload as object,
      runAt,
      maxAttempts: options.maxAttempts ?? 5,
    },
    select: { id: true },
  });
  return job.id;
}

/**
 * Backoff schedule in ms for a given (1-based) attempt number.
 * 2s, 8s, 32s, 128s, ... capped at 1 hour. Deterministic, no jitter so tests
 * are reproducible; production can add jitter at the call site if desired.
 */
export function backoffMs(attempt: number): number {
  const base = 2000 * Math.pow(4, Math.max(0, attempt - 1));
  return Math.min(base, 60 * 60 * 1000);
}

/**
 * Atomically claim up to `limit` due jobs and return them. The claim is
 * performed in a single SQL statement using SKIP LOCKED so concurrent
 * workers never see the same row.
 */
export async function claimDueJobs(limit = 10): Promise<ClaimedJob[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = await prisma.$queryRaw<Array<{
    id: string;
    type: string;
    payload: unknown;
    attempts: number;
    maxAttempts: number;
  }>>`
    UPDATE "Job"
    SET status = 'RUNNING',
        "lockedAt" = now(),
        "updatedAt" = now()
    WHERE id IN (
      SELECT id FROM "Job"
      WHERE status = 'PENDING' AND "runAt" <= now()
      ORDER BY "runAt" ASC
      LIMIT ${safeLimit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, type, payload, attempts, "maxAttempts"
  `;
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    payload: r.payload,
    attempts: r.attempts,
    maxAttempts: r.maxAttempts,
  }));
}

/**
 * Run a single claimed job through its handler, recording the outcome.
 * Never throws — every failure is captured into the job row.
 */
export async function runJob(job: ClaimedJob): Promise<JobStatus> {
  const handler = handlers.get(job.type);
  try {
    if (!handler) {
      throw new Error(`No handler registered for job type "${job.type}"`);
    }
    await handler(job.payload, job);
    await prisma.job.update({
      where: { id: job.id },
      data: { status: "DONE", lockedAt: null, lastError: null },
    });
    return "DONE";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const nextAttempt = job.attempts + 1;
    const exhausted = nextAttempt >= job.maxAttempts;
    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: exhausted ? "DEAD" : "PENDING",
        attempts: nextAttempt,
        lockedAt: null,
        lastError: message.slice(0, 1000),
        runAt: exhausted ? undefined : new Date(Date.now() + backoffMs(nextAttempt)),
      },
    });
    return exhausted ? "DEAD" : "PENDING";
  }
}

export interface DrainResult {
  claimed: number;
  done: number;
  retried: number;
  dead: number;
}

/** Claim and process up to `limit` jobs. Safe to call concurrently. */
export async function drain(limit = 10): Promise<DrainResult> {
  const jobs = await claimDueJobs(limit);
  const result: DrainResult = { claimed: jobs.length, done: 0, retried: 0, dead: 0 };
  for (const job of jobs) {
    const status = await runJob(job);
    if (status === "DONE") result.done += 1;
    else if (status === "DEAD") result.dead += 1;
    else result.retried += 1;
  }
  return result;
}

/**
 * Recover jobs stuck in RUNNING from a crashed worker. Any RUNNING job whose
 * lock is older than `staleMs` is requeued (or dead-lettered if it is already
 * out of attempts). Intended to run at the start of each worker tick.
 */
export async function reclaimStaleJobs(staleMs = 5 * 60 * 1000): Promise<number> {
  const cutoff = new Date(Date.now() - staleMs);
  const stale = await prisma.job.findMany({
    where: { status: "RUNNING", lockedAt: { lt: cutoff } },
    select: { id: true, attempts: true, maxAttempts: true },
  });
  let reclaimed = 0;
  for (const job of stale) {
    const exhausted = job.attempts >= job.maxAttempts;
    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: exhausted ? "DEAD" : "PENDING",
        lockedAt: null,
        runAt: new Date(),
      },
    });
    reclaimed += 1;
  }
  return reclaimed;
}

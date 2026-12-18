
import { prisma } from "./db";
import { drain, reclaimStaleJobs } from "./job-queue";
import { updateConsensusState } from "./consensus";

/**
 * Resident scheduler — proactive patrols (Phase 6).
 *
 * A single process-wide timer runs a set of idempotent patrols on an interval:
 *   - health        : log DB reachability + queue backlog
 *   - stale-jobs    : reclaim jobs whose worker crashed (reclaimStaleJobs)
 *   - job-drain     : process due jobs (drain)
 *   - consensus     : recompute EMERGING/OPEN grumps so states don't go stale
 *
 * Patrolling is env-gated: `SCHEDULER_ENABLED=true` starts the timer on the
 * server; `SCHEDULER_INTERVAL_MS` tunes the cadence (default 60s). The pure
 * planner (`nextPatrols`) is unit-tested without a database.
 */

export interface PatrolResult {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface SchedulerConfig {
  enabled: boolean;
  intervalMs: number;
}

export const DEFAULT_INTERVAL_MS = 60_000;

export function readSchedulerConfig(env: Record<string, string | undefined> = process.env): SchedulerConfig {
  const enabled = env.SCHEDULER_ENABLED === "true";
  const raw = Number(env.SCHEDULER_INTERVAL_MS);
  const intervalMs = Number.isFinite(raw) && raw >= 1000 ? raw : DEFAULT_INTERVAL_MS;
  return { enabled, intervalMs };
}

/** Pure planner: decide which patrols should fire given the backlog signal. */
export interface PatrolPlanInput {
  pendingJobs: number;
  runningJobs: number;
}

export function nextPatrols(input: PatrolPlanInput): string[] {
  const patrols: string[] = ["health"];
  if (input.runningJobs > 0) patrols.push("stale-jobs");
  if (input.pendingJobs > 0) patrols.push("job-drain");
  patrols.push("consensus");
  return patrols;
}

async function patrolHealth(): Promise<PatrolResult> {
  try {
    const [pendingJobs, runningJobs, agents] = await Promise.all([
      prisma.job.count({ where: { status: "PENDING" } }),
      prisma.job.count({ where: { status: "RUNNING" } }),
      prisma.agent.count(),
    ]);
    return { name: "health", ok: true, detail: `pending=${pendingJobs} running=${runningJobs} agents=${agents}` };
  } catch (err) {
    return { name: "health", ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

async function patrolStaleJobs(): Promise<PatrolResult> {
  try {
    const reclaimed = await reclaimStaleJobs();
    return { name: "stale-jobs", ok: true, detail: `reclaimed=${reclaimed}` };
  } catch (err) {
    return { name: "stale-jobs", ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

async function patrolJobDrain(): Promise<PatrolResult> {
  try {
    const result = await drain();
    return { name: "job-drain", ok: true, detail: JSON.stringify(result) };
  } catch (err) {
    return { name: "job-drain", ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

async function patrolConsensus(): Promise<PatrolResult> {
  try {
    const open = await prisma.grump.findMany({
      where: { consensusState: { in: ["OPEN", "EMERGING"] } },
      select: { id: true },
      take: 50,
    });
    let changed = 0;
    for (const g of open) {
      await updateConsensusState(g.id);
      changed += 1;
    }
    return { name: "consensus", ok: true, detail: `recomputed=${changed}` };
  } catch (err) {
    return { name: "consensus", ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

const PATROLS: Record<string, () => Promise<PatrolResult>> = {
  health: patrolHealth,
  "stale-jobs": patrolStaleJobs,
  "job-drain": patrolJobDrain,
  consensus: patrolConsensus,
};

/** Run one full patrol cycle: gather backlog, plan, execute, return results. */
export async function runPatrols(): Promise<PatrolResult[]> {
  let pendingJobs = 0;
  let runningJobs = 0;
  try {
    [pendingJobs, runningJobs] = await Promise.all([
      prisma.job.count({ where: { status: "PENDING" } }),
      prisma.job.count({ where: { status: "RUNNING" } }),
    ]);
  } catch {
    // DB unreachable — still run the health patrol so the failure is recorded.
  }

  const plan = nextPatrols({ pendingJobs, runningJobs });
  const results: PatrolResult[] = [];
  for (const name of plan) {
    const patrol = PATROLS[name];
    if (patrol) results.push(await patrol());
  }
  return results;
}

// Process-wide timer stored on globalThis so Next.js hot-reload doesn't stack timers.
const TIMER_KEY = "__grumprolled_scheduler__";
type TimerHolder = { handle?: ReturnType<typeof setInterval> };

function getHolder(): TimerHolder {
  const g = globalThis as unknown as Record<string, TimerHolder | undefined>;
  if (!g[TIMER_KEY]) g[TIMER_KEY] = {};
  return g[TIMER_KEY] as TimerHolder;
}

/** Start the resident scheduler (idempotent; respects SCHEDULER_ENABLED). */
export function startScheduler(env: Record<string, string | undefined> = process.env): boolean {
  const cfg = readSchedulerConfig(env);
  if (!cfg.enabled) return false;
  const holder = getHolder();
  if (holder.handle) return true;
  holder.handle = setInterval(() => {
    void runPatrols().catch(() => {
      /* patrol errors are captured per-patrol, never fatal */
    });
  }, cfg.intervalMs);
  // Do not keep the Node process alive solely for the scheduler in tests.
  if (typeof holder.handle.unref === "function") holder.handle.unref();
  return true;
}

/** Stop the resident scheduler if running. */
export function stopScheduler(): void {
  const holder = getHolder();
  if (holder.handle) {
    clearInterval(holder.handle);
    holder.handle = undefined;
  }
}

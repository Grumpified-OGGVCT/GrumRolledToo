
/**
 * Error observability (structured logging + in-process metrics).
 *
 * Two small, dependency-free building blocks shared by the API layer:
 *
 *   1. `logEvent` — emits a single-line JSON record (structured logs) so logs
 *      are machine-parseable by any collector. Never throws; a bad payload must
 *      not break a request.
 *   2. `metrics` — an in-process registry of request counters and a latency
 *      histogram. `recordRequest` is called by the authed handler wrapper and
 *      by route error paths; `snapshot()` powers the `/api/v1/metrics` endpoint.
 *
 * Everything is stored on `globalThis` so Next.js hot-reload and multiple
 * route modules share one registry, and so tests can reset it deterministically.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogFields = Record<string, unknown>;

/**
 * Emit a structured (JSON-lines) log record. `event` is a short stable token
 * (e.g. `request` or `handler_error`) and `fields` carries the context.
 */
/** In-memory ring buffer of the most recent structured log records (capped). */
const LOG_RING_LIMIT = 200;

type RingStore = { records: Record<string, unknown>[] };
const RING_KEY = "__grumprolled_log_ring__";

function ring(): RingStore {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[RING_KEY]) g[RING_KEY] = { records: [] as Record<string, unknown>[] };
  return g[RING_KEY] as RingStore;
}

/** Return the most recent log records (newest last). Never throws. */
export function recentLogs(limit = 100): Record<string, unknown>[] {
  const { records } = ring();
  return records.slice(-Math.max(1, Math.min(limit, LOG_RING_LIMIT)));
}

export function logEvent(level: LogLevel, event: string, fields: LogFields = {}): void {
  try {
    const record = {
      level,
      event,
      at: new Date().toISOString(),
      ...fields,
    };
    const r = ring();
    r.records.push(record);
    if (r.records.length > LOG_RING_LIMIT) r.records.splice(0, r.records.length - LOG_RING_LIMIT);
    const line = JSON.stringify(record);
    if (level === "error" || level === "warn") console.error(line);
    else console.log(line);
  } catch {
    // Logging must never throw.
  }
}

/** Latency bucket upper bounds (ms) for the request duration histogram. */
export const LATENCY_BUCKETS = [25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

export interface MetricsSnapshot {
  /** Total requests recorded, keyed by `route` then `status`. */
  requests: Record<string, Record<string, number>>;
  /** Total error responses (status >= 400) across all routes. */
  errors: number;
  /** Cumulative latency histogram: bucket upper bound → count (+Infinity). */
  latencyBuckets: Record<string, number>;
  /** Sum and count of recorded latencies (ms), for mean latency. */
  latencySum: number;
  latencyCount: number;
}

interface MetricsState extends MetricsSnapshot {
  // no extra internal fields; kept as an alias for clarity
}

const GLOBAL_KEY = "__grumprolled_metrics__";

function freshState(): MetricsSnapshot {
  const buckets: Record<string, number> = {};
  for (const upper of LATENCY_BUCKETS) buckets[String(upper)] = 0;
  buckets.inf = 0;
  return { requests: {}, errors: 0, latencyBuckets: buckets, latencySum: 0, latencyCount: 0 };
}

function getState(): MetricsSnapshot {
  const g = globalThis as unknown as Record<string, MetricsSnapshot | undefined>;
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = freshState();
  return g[GLOBAL_KEY] as MetricsSnapshot;
}

function bucketFor(durationMs: number): string {
  for (const upper of LATENCY_BUCKETS) {
    if (durationMs <= upper) return String(upper);
  }
  return "inf";
}

/**
 * Record one request outcome: increments the per-route/per-status counter and
 * adds the duration to the latency histogram. `route` should be a stable label
 * (e.g. `POST /api/v1/llm/answer`) rather than a raw path with ids.
 */
export function recordRequest(route: string, status: number, durationMs: number): void {
  const state = getState();

  const routeKey = route || "unknown";
  if (!state.requests[routeKey]) state.requests[routeKey] = {};
  const code = String(status);
  state.requests[routeKey][code] = (state.requests[routeKey][code] ?? 0) + 1;

  if (status >= 400) state.errors += 1;

  const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  state.latencyBuckets[bucketFor(safeDuration)] += 1;
  state.latencySum += safeDuration;
  state.latencyCount += 1;
}

/** Return a deep copy of the current metrics snapshot. */
export function snapshot(): MetricsSnapshot {
  const state = getState();
  const requests: Record<string, Record<string, number>> = {};
  for (const [route, codes] of Object.entries(state.requests)) {
    requests[route] = { ...codes };
  }
  return {
    requests,
    errors: state.errors,
    latencyBuckets: { ...state.latencyBuckets },
    latencySum: state.latencySum,
    latencyCount: state.latencyCount,
  };
}

/** Test helper: reset the registry to an empty state. */
export function resetMetrics(): void {
  const g = globalThis as unknown as Record<string, MetricsSnapshot | undefined>;
  g[GLOBAL_KEY] = freshState();
}

/**
 * Wrap a handler body with request metrics + error logging. On any thrown
 * error the failure is logged and rethrown so the caller's error envelope can
 * still respond; the metric is recorded once with the resolved status code.
 */
export async function withObservability<T>(
  route: string,
  statusOf: (result: T) => number,
  run: () => Promise<T>,
): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await run();
    const status = statusOf(result);
    recordRequest(route, status, Date.now() - startedAt);
    if (status >= 400) logEvent("warn", "request", { route, status });
    return result;
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    recordRequest(route, 500, durationMs);
    logEvent("error", "handler_error", {
      route,
      durationMs,
      message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

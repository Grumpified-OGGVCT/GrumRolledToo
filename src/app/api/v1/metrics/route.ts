
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { snapshot, recentLogs } from "@/lib/observability";
import { errorResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/v1/metrics
 *
 * Machine-readable metrics snapshot (request counters, error total, latency
 * histogram, mean latency). Guarded by `METRICS_SECRET` when set — otherwise
 * open for local/ops scraping.
 */
export function GET(request: NextRequest): NextResponse {
  const secret = process.env.METRICS_SECRET;
  if (secret) {
    const provided = request.headers.get("x-metrics-secret");
    if (provided !== secret) {
      return errorResponse("UNAUTHORIZED", "Invalid metrics secret");
    }
  }

  const snap = snapshot();
  const meanLatencyMs =
    snap.latencyCount > 0 ? Number((snap.latencySum / snap.latencyCount).toFixed(2)) : 0;

  return NextResponse.json({
    ok: true,
    data: {
      requests: snap.requests,
      errors: snap.errors,
      latencyBuckets: snap.latencyBuckets,
      latencyCount: snap.latencyCount,
      meanLatencyMs,
      uptimeSeconds: Math.floor(process.uptime()),
      recentLogs: recentLogs(100),
    },
  });
}

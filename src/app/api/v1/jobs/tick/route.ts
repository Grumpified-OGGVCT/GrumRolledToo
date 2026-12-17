
import { NextResponse, type NextRequest } from "next/server";
import { drain, reclaimStaleJobs } from "@/lib/job-queue";
import "@/lib/job-handlers";
import { clientIp } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TICK_SECRET_HEADER = "x-worker-secret";

function isAuthorized(request: NextRequest): boolean {
  const expected = process.env.WORKER_TICK_SECRET;
  if (!expected) return true; // no secret configured => open (local dev)
  return request.headers.get(TICK_SECRET_HEADER) === expected;
}

function parseLimit(request: NextRequest): number {
  const raw = request.nextUrl.searchParams.get("limit");
  const parsed = raw ? Number.parseInt(raw, 10) : 10;
  if (!Number.isFinite(parsed) || parsed < 1) return 10;
  return Math.min(parsed, 100);
}

/**
 * POST /api/v1/jobs/tick
 *
 * Drain the durable job queue: reclaim stale jobs, then process up to `limit`
 * due jobs. Intended to be invoked by a cron/external scheduler or a loop.
 * Protect with WORKER_TICK_SECRET (x-worker-secret header) in production.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const limited = await rateLimit(`jobs-tick:${clientIp(request)}`, 30, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many tick requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }

  if (!isAuthorized(request)) {
    return errorResponse("UNAUTHORIZED", "A valid worker secret is required");
  }

  const limit = parseLimit(request);
  try {
    const reclaimed = await reclaimStaleJobs();
    const result = await drain(limit);
    return NextResponse.json({
      ok: true,
      data: { reclaimed, ...result },
    });
  } catch {
    return errorResponse("INTERNAL", "Job tick failed");
  }
}

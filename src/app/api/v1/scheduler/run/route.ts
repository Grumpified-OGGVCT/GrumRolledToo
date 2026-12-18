
import type { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/lib/errors";
import { runPatrols } from "@/lib/scheduler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Manual patrol trigger (Phase 6). Runs one scheduler patrol cycle and returns
 * the per-patrol results. Guarded by SCHEDULER_TICK_SECRET when set; otherwise
 * open for local/ops use.
 *   POST /api/v1/scheduler/run
 */
export async function POST(request: NextRequest): Promise<Response> {
  const secret = process.env.SCHEDULER_TICK_SECRET;
  if (secret) {
    const provided = request.headers.get("x-scheduler-secret");
    if (provided !== secret) {
      return errorResponse("UNAUTHORIZED", "Invalid scheduler secret");
    }
  }
  const results = await runPatrols();
  return successResponse({ results });
}

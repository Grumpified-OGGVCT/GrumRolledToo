
import type { NextRequest } from "next/server";
import { requireBuilderAccess } from "@/lib/sim-builder-gate";
import { errorResponse, successResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/v1/sim-assets/access — probe whether the caller may use the builder. */
export async function GET(request: NextRequest): Promise<Response> {
  const gate = await requireBuilderAccess(request);
  if (!gate.ok) {
    return errorResponse(gate.reason === "unauthenticated" ? "UNAUTHORIZED" : "FORBIDDEN", gate.message);
  }
  return successResponse({ allowed: true, actor: gate.actor });
}

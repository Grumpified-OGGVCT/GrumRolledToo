import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getSimulationState } from "@/lib/simulation";
import { getWarState } from "@/lib/war";
import { normalizeSimConfig } from "@/lib/sim-config";
import { errorResponse, successResponse } from "@/lib/errors";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/v1/simulations/[id] â€” full city state for the simulation page. */
export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const limited = await rateLimit("sim:get:" + clientIp(request), 120, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }
  const { id } = await context.params;
  const row = await prisma.simulation.findUnique({ where: { id }, select: { config: true } });
  if (!row) return errorResponse("NOT_FOUND", "Simulation not found");
  const kind = normalizeSimConfig(row.config).kind;
  if (kind === "WAR") {
    const war = await getWarState(id);
    if (!war) return errorResponse("NOT_FOUND", "Simulation not found");
    return successResponse({
      simulation: war.simulation,
      agents: war.state.nations,
      warState: war.state,
      events: war.events,
      ledger: war.ledger,
      kind: "WAR",
    });
  }
  const simulation = await getSimulationState(id);
  if (!simulation) return errorResponse("NOT_FOUND", "Simulation not found");
  return successResponse({ simulation });
}

/** DELETE /api/v1/simulations/[id] â€” tear down a sandbox city (children cascade). */
export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response> {
  const limited = await rateLimit("sim:delete:" + clientIp(request), 20, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }
  const { id } = await context.params;
  const existing = await prisma.simulation.findUnique({ where: { id }, select: { id: true } });
  if (!existing) return errorResponse("NOT_FOUND", "Simulation not found");
  await prisma.simulation.delete({ where: { id } });
  return successResponse({ deleted: id });
}
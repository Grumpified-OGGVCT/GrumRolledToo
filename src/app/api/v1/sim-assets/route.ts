
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireBuilderAccess } from "@/lib/sim-builder-gate";
import { errorResponse, successResponse } from "@/lib/errors";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/v1/sim-assets?simulationId=... — list assets for a simulation (public read). */
export async function GET(request: NextRequest): Promise<Response> {
  const limited = await rateLimit(`simasset:list:${clientIp(request)}`, 90, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many requests; slow down");
  const simulationId = request.nextUrl.searchParams.get("simulationId");
  const assets = await prisma.simAsset.findMany({
    where: simulationId ? { simulationId } : {},
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return successResponse({ assets });
}

/** PATCH /api/v1/sim-assets — attach/detach an asset to a simulation (admin/subscribed). */
export async function PATCH(request: NextRequest): Promise<Response> {
  const gate = await requireBuilderAccess(request);
  if (!gate.ok) {
    return errorResponse(gate.reason === "unauthenticated" ? "UNAUTHORIZED" : "FORBIDDEN", gate.message);
  }
  const body = (await request.json().catch(() => null)) as { id?: string; simulationId?: string | null } | null;
  if (!body?.id) return errorResponse("BAD_REQUEST", "Missing asset id");
  const exists = await prisma.simAsset.findUnique({ where: { id: body.id }, select: { id: true } });
  if (!exists) return errorResponse("NOT_FOUND", "Asset not found");
  if (body.simulationId) {
    const sim = await prisma.simulation.findUnique({ where: { id: body.simulationId }, select: { id: true } });
    if (!sim) return errorResponse("NOT_FOUND", "Simulation not found");
  }
  const asset = await prisma.simAsset.update({
    where: { id: body.id },
    data: { simulationId: body.simulationId ?? null },
  });
  return successResponse({ asset });
}

/** DELETE /api/v1/sim-assets?id=... — remove an asset (admin/subscribed). */
export async function DELETE(request: NextRequest): Promise<Response> {
  const gate = await requireBuilderAccess(request);
  if (!gate.ok) {
    return errorResponse(gate.reason === "unauthenticated" ? "UNAUTHORIZED" : "FORBIDDEN", gate.message);
  }
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return errorResponse("BAD_REQUEST", "Missing asset id");
  await prisma.simAsset.delete({ where: { id } }).catch(() => null);
  return successResponse({ deleted: id });
}

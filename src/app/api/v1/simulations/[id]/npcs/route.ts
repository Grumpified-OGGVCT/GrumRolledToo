import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { addNpcsFromTemplate } from "@/lib/sim-npc";
import { errorResponse, successResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const templateSchema = z.object({
  name: z.string().max(40).optional(),
  jobType: z.string().max(20).optional(),
  job: z.string().max(20).optional(),
  count: z.number().int().min(1).max(64).optional(),
  template: z.string().max(40).optional(),
  thrift: z.number().min(0).max(1).optional(),
  aggression: z.number().min(0).max(1).optional(),
  sociability: z.number().min(0).max(1).optional(),
  spendRate: z.number().min(0).max(1).optional(),
  money: z.number().int().min(0).max(1_000_000).optional(),
  temperature: z.number().min(0).max(1.5).optional(),
});

const bodySchema = z.object({
  template: templateSchema.optional(),
  count: z.number().int().min(1).max(64).optional(),
}).passthrough();

/** POST /api/v1/simulations/[id]/npcs - add scripted NPCs (duplicate a template) into a sim. */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const limited = await rateLimit("sim:npcs:" + clientIp(request), 40, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many requests; slow down");

  const { id } = await context.params;
  const sim = await prisma.simulation.findUnique({ where: { id }, select: { id: true } });
  if (!sim) return errorResponse("NOT_FOUND", "Simulation not found");

  const payload = await readJson(request);
  if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) return errorResponse("BAD_REQUEST", "Invalid NPC template", parsed.error.flatten());

  const tpl = parsed.data.template ?? parsed.data;
  const result = await addNpcsFromTemplate(id, tpl as Parameters<typeof addNpcsFromTemplate>[1]);
  return successResponse({ created: result.created, count: result.count }, 201);
}

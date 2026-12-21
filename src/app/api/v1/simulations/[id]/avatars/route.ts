import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateAnimatedAvatar } from "@/lib/sim-assets";
import { errorResponse, successResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({ force: z.boolean().optional() }).partial();

/**
 * POST /api/v1/simulations/[id]/avatars - generate optional LLM animated SVG
 * avatars for a simulation's agents at build time. Each avatar is stored as a
 * data URL on the agent; agents that already have one are skipped unless
 * `force` is set. Offline, the deterministic animated avatar is used.
 */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const limited = await rateLimit("sim:avatars:" + clientIp(request), 20, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many requests; slow down");

  const { id } = await context.params;
  const sim = await prisma.simulation.findUnique({ where: { id }, select: { id: true } });
  if (!sim) return errorResponse("NOT_FOUND", "Simulation not found");

  const payload = (await readJson(request)) ?? {};
  const parsed = bodySchema.safeParse(payload);
  const force = parsed.success ? parsed.data.force === true : false;

  const agents = await prisma.simAgent.findMany({ where: { simulationId: id } });
  let generated = 0;
  for (const a of agents) {
    if (!force && a.avatarSvg) continue;
    const svg = await generateAnimatedAvatar(a.name, a.persona, a.jobType);
    await prisma.simAgent.update({ where: { id: a.id }, data: { avatarSvg: svg } });
    generated += 1;
  }
  return successResponse({ generated, total: agents.length }, 201);
}

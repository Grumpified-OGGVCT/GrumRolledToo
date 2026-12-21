import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSimulationState, type AgentDecision } from "@/lib/simulation";
import { tickAnySimulation } from "@/lib/sim-scenarios";
import { errorResponse, successResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { logEvent } from "@/lib/observability";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const decisionSchema = z.object({
  action: z.string().min(1).max(24),
  targetId: z.string().optional(),
  thought: z.string().max(280).optional(),
  say: z.string().max(240).optional(),
});

const tickBodySchema = z.object({
  decisions: z.record(z.string(), decisionSchema).optional(),
});

/**
 * POST /api/v1/simulations/[id]/tick â€” advance the simulation one tick.
 *
 * Optional JSON body: `{ decisions: { <agentId>: { action, targetId?, thought? } } }`
 * lets an external LLM driver (e.g. the Python `lollms_client` example) supply
 * each citizen's choice; agents without a supplied decision fall back to the
 * heuristic.
 */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const limited = await rateLimit("sim:tick:" + clientIp(request), 300, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }

  const { id } = await context.params;
  let decisions: Record<string, AgentDecision> | undefined;

  // Body is optional; only parse when something was sent.
  const rawText = await request.text().catch(() => "");
  if (rawText.trim().length > 0) {
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    }
    const parsed = tickBodySchema.safeParse(parsedBody);
    if (!parsed.success) {
      return errorResponse("BAD_REQUEST", "Invalid decisions payload", parsed.error.flatten());
    }
    if (parsed.data.decisions) {
      decisions = parsed.data.decisions as Record<string, AgentDecision>;
    }
  }

  logEvent("info", "simulations.tick", { sim: id });
  const result = await tickAnySimulation(id, decisions ? { decisions } : {});
  if (!result) return errorResponse("NOT_FOUND", "Simulation not found");
  const simulation = await getSimulationState(id);
  return successResponse({ tick: result.tick, simulation });
}
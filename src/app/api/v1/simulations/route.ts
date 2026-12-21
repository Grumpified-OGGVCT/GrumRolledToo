
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { MAX_AGENTS } from "@/lib/simulation";
import { createAnySimulation } from "@/lib/sim-scenarios";
import { iconFromConfig } from "@/lib/sim-icon";
import { errorResponse, successResponse } from "@/lib/errors";
import { requireBuilderAccess } from "@/lib/sim-builder-gate";
import { readJson } from "@/lib/api-handler";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { logEvent } from "@/lib/observability";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const foundingAgentSchema = z.object({
  name: z.string().max(40).optional(),
  persona: z.string().max(240).optional(),
  temperature: z.number().min(0).max(1.5).optional(),
  jobType: z.string().max(20).optional(),
});

const createSchema = z.object({
  name: z.string().max(80).optional(),
  agentCount: z.number().int().min(2).max(MAX_AGENTS).optional(),
  treasury: z.number().int().min(0).max(1_000_000).optional(),
  seed: z.number().int().optional(),
  agents: z.array(foundingAgentSchema).max(MAX_AGENTS).optional(),
  /** Optional YAML config string (programmable simulation). */
  configYaml: z.string().max(20_000).optional(),
  /** Optional JSON config object. */
  config: z.record(z.string(), z.unknown()).optional(),
});

/** GET /api/v1/simulations â€” list recent simulations (public sandbox). */
export async function GET(request: NextRequest): Promise<Response> {
  const limited = await rateLimit(`sim:list:${clientIp(request)}`, 60, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }
  logEvent("info", "simulations.list", { count: 20, route: "GET /api/v1/simulations" });
  const rows = await prisma.simulation.findMany({
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { _count: { select: { agents: true, events: true } } },
  });
  const simulations = rows.map((row) => {
    const cfg = row.config && typeof row.config === "object" ? (row.config as Record<string, unknown>) : {};
    const kind = typeof cfg.kind === "string" ? cfg.kind : "CITY";
    return {
      id: row.id,
      name: row.name,
      tick: row.tick,
      status: row.status,
      createdAt: row.createdAt,
      kind,
      icon: iconFromConfig(row.config, row.name),
      agentCount: row._count.agents,
      eventCount: row._count.events,
    };
  });
  return successResponse({ simulations });
}

/** POST /api/v1/simulations â€” found a new city and insert its citizens. */
export async function POST(request: NextRequest): Promise<Response> {
  // Authorized connected users only: creating/build simulation requires the builder capability.
  const gate = await requireBuilderAccess(request);
  if (!gate.ok) {
    return errorResponse(gate.reason === "unauthenticated" ? "UNAUTHORIZED" : "FORBIDDEN", gate.message);
  }
  const limited = await rateLimit(`sim:create:${clientIp(request)}`, 20, 60_000);
  if (!limited.allowed) {
    return errorResponse("RATE_LIMITED", "Too many requests; slow down", {
      resetAt: new Date(limited.resetAt).toISOString(),
    });
  }
  const payload = await readJson(request);
  if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  const parsed = createSchema.safeParse(payload);
  if (!parsed.success) return errorResponse("BAD_REQUEST", "Invalid simulation config", parsed.error.flatten());

  const input = parsed.data;
  // A config (YAML or object) may define agentCount itself; require one source.
  if (!input.config && !input.configYaml && input.agentCount === undefined) {
    return errorResponse("BAD_REQUEST", "Provide agentCount or a config/configYaml");
  }
  logEvent("info", "simulations.create", {});
  const created = await createAnySimulation({
    name: input.name,
    agentCount: input.agentCount,
    treasury: input.treasury,
    seed: input.seed,
    agents: input.agents,
    config: input.config,
    configYaml: input.configYaml,
  });
  return successResponse({ simulation: created.simulation, agents: created.agents, kind: created.kind }, 201);
}

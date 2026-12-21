
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireBuilderAccess } from "@/lib/sim-builder-gate";
import { generateTextAsset, makeAvatarSvg } from "@/lib/sim-assets";
import { errorResponse, successResponse } from "@/lib/errors";
import { readJson } from "@/lib/api-handler";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  /** IMAGE → deterministic SVG avatar; TEXT → LLM persona/backstory. */
  kind: z.enum(["IMAGE", "TEXT"]),
  name: z.string().min(1).max(80),
  prompt: z.string().max(400).optional(),
  simulationId: z.string().optional(),
  agentName: z.string().max(40).optional(),
});

/** POST /api/v1/sim-assets/generate — AI-generate an asset (admin/subscribed only). */
export async function POST(request: NextRequest): Promise<Response> {
  const limited = await rateLimit(`simasset:gen:${clientIp(request)}`, 30, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many requests; slow down");
  const gate = await requireBuilderAccess(request);
  if (!gate.ok) {
    return errorResponse(gate.reason === "unauthenticated" ? "UNAUTHORIZED" : "FORBIDDEN", gate.message);
  }
  const payload = await readJson(request);
  if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return errorResponse("BAD_REQUEST", "Invalid asset request", parsed.error.flatten());
  const { kind, name, prompt, simulationId, agentName } = parsed.data;

  if (simulationId) {
    const exists = await prisma.simulation.findUnique({ where: { id: simulationId }, select: { id: true } });
    if (!exists) return errorResponse("NOT_FOUND", "Simulation not found");
  }

  let dataUrl: string;
  let mime: string;
  if (kind === "IMAGE") {
    dataUrl = makeAvatarSvg(name, prompt);
    mime = "image/svg+xml";
  } else {
    const text = await generateTextAsset(prompt ?? "", name);
    dataUrl = `data:text/plain;base64,${Buffer.from(text, "utf8").toString("base64")}`;
    mime = "text/plain";
  }

  const asset = await prisma.simAsset.create({
    data: {
      simulationId: simulationId ?? null,
      kind,
      name,
      prompt: prompt ?? null,
      source: "AI",
      mime,
      dataUrl,
      sizeBytes: Math.floor((dataUrl.split(",")[1]?.length ?? 0) * 0.75),
      agentName: agentName ?? null,
    },
  });
  return successResponse({ asset }, 201);
}

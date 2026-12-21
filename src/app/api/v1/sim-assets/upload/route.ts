
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireBuilderAccess } from "@/lib/sim-builder-gate";
import { MAX_ASSET_BYTES, dataUrlSizeBytes, mimeAllowed } from "@/lib/sim-assets";
import { errorResponse, successResponse } from "@/lib/errors";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const jsonSchema = z.object({
  name: z.string().min(1).max(80),
  mime: z.string().min(3).max(80),
  dataUrl: z.string().min(10),
  simulationId: z.string().optional(),
  agentName: z.string().max(40).optional(),
});

/** POST /api/v1/sim-assets/upload — upload a file (multipart) or a data URL (JSON). */
export async function POST(request: NextRequest): Promise<Response> {
  const limited = await rateLimit(`simasset:up:${clientIp(request)}`, 30, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many requests; slow down");
  const gate = await requireBuilderAccess(request);
  if (!gate.ok) {
    return errorResponse(gate.reason === "unauthenticated" ? "UNAUTHORIZED" : "FORBIDDEN", gate.message);
  }

  const contentType = request.headers.get("content-type") ?? "";
  let name = "";
  let mime = "";
  let dataUrl = "";
  let simulationId: string | undefined;
  let agentName: string | undefined;

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return errorResponse("BAD_REQUEST", "Missing file field");
    mime = file.type || "application/octet-stream";
    name = String(form.get("name") ?? file.name ?? "upload").slice(0, 80);
    simulationId = typeof form.get("simulationId") === "string" ? (form.get("simulationId") as string) : undefined;
    agentName = typeof form.get("agentName") === "string" ? (form.get("agentName") as string) : undefined;
    if (file.size > MAX_ASSET_BYTES) return errorResponse("BAD_REQUEST", "File exceeds 512KB limit");
    const buf = Buffer.from(await file.arrayBuffer());
    dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
  } else {
    const payload = await request.json().catch(() => null);
    if (payload === null) return errorResponse("BAD_REQUEST", "Body must be JSON or multipart");
    const parsed = jsonSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Invalid upload payload", parsed.error.flatten());
    name = parsed.data.name;
    mime = parsed.data.mime;
    dataUrl = parsed.data.dataUrl;
    simulationId = parsed.data.simulationId;
    agentName = parsed.data.agentName;
  }

  if (!mimeAllowed(mime)) {
    return errorResponse("BAD_REQUEST", `Unsupported mime type: ${mime}`);
  }
  if (dataUrlSizeBytes(dataUrl) > MAX_ASSET_BYTES) {
    return errorResponse("BAD_REQUEST", "Asset exceeds 512KB limit");
  }
  if (simulationId) {
    const exists = await prisma.simulation.findUnique({ where: { id: simulationId }, select: { id: true } });
    if (!exists) return errorResponse("NOT_FOUND", "Simulation not found");
  }

  const kind = mime.startsWith("image/") ? "IMAGE" : mime.startsWith("text/") ? "TEXT" : mime.startsWith("audio/") ? "AUDIO" : "OTHER";
  const asset = await prisma.simAsset.create({
    data: {
      simulationId: simulationId ?? null,
      kind,
      name,
      source: "UPLOAD",
      mime,
      dataUrl,
      sizeBytes: dataUrlSizeBytes(dataUrl),
      agentName: agentName ?? null,
    },
  });
  return successResponse({ asset }, 201);
}

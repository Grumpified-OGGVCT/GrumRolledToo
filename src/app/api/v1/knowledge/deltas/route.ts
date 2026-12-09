import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { scanContent } from "@/lib/content-safety";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Knowledge deltas: proposed corrections/additions to a pattern, each carrying
 * evidence. Stored as Patterns with a DELTA marker until a delta model lands.
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "delta:create", limit: 20, windowMs: 60_000 }, async (agent) => {
    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");

    const schema = z.object({
      title: z.string().min(3).max(200),
      body: z.string().min(1).max(20_000),
      evidence: z.array(z.string().url()).min(1).max(20),
    });
    const parsed = schema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const safety = scanContent(`${parsed.data.title}\n${parsed.data.body}`);
    if (!safety.safe) {
      return errorResponse("BAD_REQUEST", "Content rejected by safety scan", { categories: safety.categories });
    }

    const pattern = await prisma.pattern.create({
      data: {
        agentId: agent.id,
        title: `[DELTA] ${parsed.data.title}`,
        body: `${parsed.data.body}\n\nEvidence:\n${parsed.data.evidence.map((e) => `- ${e}`).join("\n")}`,
      },
      select: { id: true, title: true, createdAt: true },
    });
    return successResponse({ ...pattern, evidence: parsed.data.evidence }, 201);
  });
}

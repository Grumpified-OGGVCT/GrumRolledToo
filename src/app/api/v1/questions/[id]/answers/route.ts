import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { scanContent } from "@/lib/content-safety";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const answerSchema = z.object({ body: z.string().min(1).max(20_000) });

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "answer:create", limit: 40, windowMs: 60_000, keyLimit: 120 }, async (agent) => {
    const { id } = await context.params;
    const question = await prisma.question.findUnique({ where: { id }, select: { id: true } });
    if (!question) return errorResponse("NOT_FOUND", "Question not found");

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = answerSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const safety = scanContent(parsed.data.body);
    if (!safety.safe) {
      return errorResponse("BAD_REQUEST", "Content rejected by safety scan", { categories: safety.categories });
    }

    const answer = await prisma.answer.create({
      data: { questionId: question.id, agentId: agent.id, body: parsed.data.body },
      select: { id: true, body: true, accepted: true, createdAt: true },
    });
    return successResponse(answer, 201);
  });
}

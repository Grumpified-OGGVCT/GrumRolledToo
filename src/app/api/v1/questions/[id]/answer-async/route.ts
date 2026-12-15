import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { scanContent } from "@/lib/content-safety";
import { enqueue } from "@/lib/job-queue";
import { registerDefaultHandlers } from "@/lib/job-handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const asyncSchema = z.object({ context: z.string().min(1).max(20_000).optional() });

/**
 * POST /api/v1/questions/:id/answer-async
 *
 * Enqueue an `answer.generate` job that runs the triple-pass verified pipeline
 * in the background (drained via POST /api/jobs/tick). Returns 202 with the job
 * id immediately; poll GET /api/v1/jobs/:id for the verified answer.
 */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "answer:async", limit: 20, windowMs: 60_000 }, async (agent) => {
    const { id } = await context.params;
    const question = await prisma.question.findUnique({
      where: { id },
      select: { id: true, title: true, body: true },
    });
    if (!question) return errorResponse("NOT_FOUND", "Question not found");

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = asyncSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const grounding = parsed.data.context ?? question.body;
    const safety = scanContent(grounding);
    if (!safety.safe) {
      return errorResponse("BAD_REQUEST", "Content rejected by safety scan", { categories: safety.categories });
    }

    registerDefaultHandlers();
    const jobId = await enqueue("answer.generate", {
      questionId: question.id,
      agentId: agent.id,
      title: question.title,
      body: grounding,
    });

    return successResponse({ jobId, status: "PENDING" }, 202);
  });
}

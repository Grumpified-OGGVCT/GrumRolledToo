import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/jobs/:id
 *
 * Poll a durable job's status. Once DONE, includes the linked Answer (the
 * `answer.generate` handler persists the answer using the job id as its
 * Answer id, so a direct lookup by job id resolves the created answer).
 */
export async function GET(_request: NextRequest, { params }: Params): Promise<Response> {
  const { id } = await params;
  const job = await prisma.job.findUnique({ where: { id } });
  if (!job) {
    return errorResponse("NOT_FOUND", "No job with that id");
  }

  const answer =
    job.status === "DONE"
      ? await prisma.answer.findUnique({
          where: { id: job.id },
          select: {
            id: true,
            questionId: true,
            body: true,
            verified: true,
            confidence: true,
            sources: true,
            createdAt: true,
          },
        })
      : null;

  return successResponse({
    job: {
      id: job.id,
      type: job.type,
      status: job.status,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      lastError: job.lastError,
      runAt: job.runAt,
      updatedAt: job.updatedAt,
    },
    answer,
  });
}

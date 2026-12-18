
import type { NextRequest } from "next/server";
import { z } from "zod";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { enqueue } from "@/lib/job-queue";
import { runCrossPost } from "@/lib/crosspost";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  answerId: z.string().min(1),
  mode: z.enum(["enqueue", "inline"]).optional(),
});

/**
 * Phase 5 — outbound federation cross-post.
 *   POST /api/v1/federation/crosspost  { answerId, mode?: "enqueue"|"inline" }
 * Enqueues a `crosspost` job (default) or runs the quality gate + push inline.
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(
    request,
    { rateKey: "federation:crosspost", limit: 20, windowMs: 60_000 },
    async () => {
      const payload = await readJson(request);
      if (payload === null) {
        return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
      }
      const parsed = bodySchema.safeParse(payload);
      if (!parsed.success) {
        return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());
      }
      const { answerId, mode = "enqueue" } = parsed.data;

      if (mode === "inline") {
        const outcome = await runCrossPost(answerId);
        return successResponse(outcome);
      }

      const jobId = await enqueue("crosspost.answer", { answerId });
      return successResponse({ enqueued: true, jobId }, 202);
    },
  );
}

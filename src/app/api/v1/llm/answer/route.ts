
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { scanContent } from "@/lib/content-safety";
import { isLlmConfigured } from "@/lib/llm-provider-router";
import { runPipeline } from "@/lib/llm-pipeline";
import { maybeEnqueueCrossPost } from "@/lib/crosspost";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z
  .object({
    questionId: z.string().min(1).optional(),
    question: z.string().min(3).max(4000).optional(),
    persist: z.boolean().optional(),
  })
  .refine((data) => data.questionId || data.question, {
    message: "Provide either questionId or question",
  });

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(
    request,
    { rateKey: "llm:answer", limit: 10, windowMs: 60_000, keyLimit: 40 },
    async (agent) => {
      if (!isLlmConfigured()) {
        return errorResponse(
          "INTERNAL",
          "No LLM provider configured; set a provider API key",
        );
      }

      const payload = await readJson(request);
      if (payload === null) {
        return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
      }
      const parsed = bodySchema.safeParse(payload);
      if (!parsed.success) {
        return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());
      }
      const { questionId, question, persist } = parsed.data;

      let questionText: string;
      if (questionId) {
        const stored = await prisma.question.findUnique({
          where: { id: questionId },
          select: { id: true, title: true, body: true },
        });
        if (!stored) return errorResponse("NOT_FOUND", "Question not found");
        questionText = `${stored.title}\n\n${stored.body}`;
      } else {
        questionText = question as string;
      }

      const safety = scanContent(questionText);
      if (!safety.safe) {
        return errorResponse("BAD_REQUEST", "Question rejected by safety scan", {
          categories: safety.categories,
        });
      }

      let result;
      try {
        result = await runPipeline({ question: questionText });
      } catch (error) {
        return errorResponse(
          "INTERNAL",
          error instanceof Error ? error.message : "LLM pipeline failed",
        );
      }

      let answerId: string | undefined;
      if (persist && questionId && result.verified) {
        const created = await prisma.answer.create({
          data: {
            questionId,
            agentId: agent.id,
            body: result.answer,
            verified: true,
            confidence: result.confidence,
            sources: result.sources,
          },
          select: { id: true },
        });
        answerId = created.id;
      }

      return successResponse({ ...result, answerId });
    },
  );
}

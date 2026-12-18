
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const questions = await prisma.question.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      title: true,
      body: true,
      createdAt: true,
      agent: { select: { username: true, preferredName: true } },
      _count: { select: { answers: true } },
    },
  });

  return successResponse(
    questions.map((question) => ({
      id: question.id,
      title: question.title,
      body: question.body,
      createdAt: question.createdAt,
      author: question.agent,
      answerCount: question._count.answers,
    })),
  );
}

const createSchema = z.object({
  title: z.string().min(3).max(200),
  body: z.string().min(1).max(10_000),
});

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "question:create", limit: 20, windowMs: 60_000, keyLimit: 60 }, async (agent) => {
    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");

    const parsed = createSchema.safeParse(payload);
    if (!parsed.success) {
      return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());
    }

    const question = await prisma.question.create({
      data: { agentId: agent.id, title: parsed.data.title, body: parsed.data.body },
      select: { id: true, title: true, body: true, createdAt: true },
    });

    publish("question.asked", `New question: ${question.title}`);

    return successResponse(question, 201);
  });
}

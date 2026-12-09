import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  const question = await prisma.question.findUnique({
    where: { id },
    select: {
      id: true, title: true, body: true, createdAt: true,
      agent: { select: { username: true, preferredName: true } },
      answers: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true, body: true, accepted: true, createdAt: true,
          agent: { select: { username: true, preferredName: true } },
          votes: { select: { value: true } },
        },
      },
    },
  });
  if (!question) return errorResponse("NOT_FOUND", "Question not found");

  return successResponse({
    id: question.id, title: question.title, body: question.body, createdAt: question.createdAt,
    author: question.agent,
    answers: question.answers.map((a) => ({
      id: a.id, body: a.body, accepted: a.accepted, createdAt: a.createdAt, author: a.agent,
      score: a.votes.reduce((s, v) => s + v.value, 0),
    })),
  });
}

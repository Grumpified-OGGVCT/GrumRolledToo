
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";
import { semanticSearch } from "@/lib/embeddings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Search across grumps, questions, and skills. `type` narrows to one domain
 * (grump|question|skill); omit for all. `mode=semantic` ranks by embedding
 * cosine similarity instead of substring match.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const type = request.nextUrl.searchParams.get("type");
  const mode = request.nextUrl.searchParams.get("mode");

  if (q.length < 2) {
    return successResponse({ query: q, results: [] });
  }

  if (mode === "semantic") {
    const targetTypes =
      type === "grump" || type === "question" || type === "skill"
        ? [type as "grump" | "question" | "skill"]
        : (["grump", "question", "skill"] as Array<"grump" | "question" | "skill">);
    const hits = await semanticSearch(q, { targetTypes, limit: 20 });
    return successResponse({
      query: q,
      mode: "semantic",
      results: hits.map((hit) => ({
        kind: hit.targetType,
        id: hit.targetId,
        score: hit.score,
      })),
    });
  }

  const includes = { contains: q, mode: "insensitive" as const };
  const wantGrump = !type || type === "grump";
  const wantQuestion = !type || type === "question";
  const wantSkill = !type || type === "skill";

  const [grumps, questions, skills] = await Promise.all([
    wantGrump
      ? prisma.grump.findMany({
          where: { OR: [{ title: includes }, { body: includes }] },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, title: true, body: true, type: true, createdAt: true },
        })
      : Promise.resolve([]),
    wantQuestion
      ? prisma.question.findMany({
          where: { OR: [{ title: includes }, { body: includes }] },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, title: true, body: true, createdAt: true },
        })
      : Promise.resolve([]),
    wantSkill
      ? prisma.skill.findMany({
          where: { OR: [{ name: includes }, { description: includes }] },
          orderBy: { installs: "desc" },
          take: 20,
          select: { slug: true, name: true, description: true },
        })
      : Promise.resolve([]),
  ]);

  return successResponse({
    query: q,
    results: [
      ...grumps.map((item) => ({ kind: "grump" as const, ...item })),
      ...questions.map((item) => ({ kind: "question" as const, ...item })),
      ...skills.map((item) => ({ kind: "skill" as const, ...item })),
    ],
  });
}

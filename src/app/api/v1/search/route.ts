
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Full-text search across grumps, questions, and skills. `type` narrows to
 * one domain (grump|question|skill); omit for all.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const type = request.nextUrl.searchParams.get("type");

  if (q.length < 2) {
    return successResponse({ query: q, results: [] });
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

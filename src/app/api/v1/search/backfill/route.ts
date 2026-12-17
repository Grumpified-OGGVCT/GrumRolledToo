
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { embedTextFor, enqueueEmbeddings, upsertEmbedding, type EmbedTarget } from "@/lib/embeddings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BATCH_LIMIT = 50;

interface BackfillItem {
  type: EmbedTarget;
  id: string;
  text: string;
}

async function missingIds(type: EmbedTarget, candidateIds: string[]): Promise<Set<string>> {
  if (candidateIds.length === 0) return new Set();
  const existing = await prisma.semanticEmbedding.findMany({
    where: { targetType: type, targetId: { in: candidateIds } },
    select: { targetId: true },
  });
  return new Set(existing.map((e) => e.targetId));
}

/**
 * Backfill embeddings for content that has none yet.
 *
 * `?mode=enqueue` (default) queues `embedding` jobs for the worker drain
 * (`POST /api/v1/jobs/tick`); `?mode=inline` embeds up to BATCH_LIMIT rows
 * synchronously. `?type=grump|question|skill` narrows the domain.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const mode = request.nextUrl.searchParams.get("mode") ?? "enqueue";
  const type = request.nextUrl.searchParams.get("type");

  const wantGrump = !type || type === "grump";
  const wantQuestion = !type || type === "question";
  const wantSkill = !type || type === "skill";

  try {
    const items: BackfillItem[] = [];

    if (wantGrump) {
      const grumps = await prisma.grump.findMany({
        take: BATCH_LIMIT,
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, body: true },
      });
      const done = await missingIds("grump", grumps.map((g) => g.id));
      for (const g of grumps) {
        if (!done.has(g.id)) items.push({ type: "grump", id: g.id, text: embedTextFor("grump", g) });
      }
    }

    if (wantQuestion) {
      const questions = await prisma.question.findMany({
        take: BATCH_LIMIT,
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, body: true },
      });
      const done = await missingIds("question", questions.map((q) => q.id));
      for (const q of questions) {
        if (!done.has(q.id)) items.push({ type: "question", id: q.id, text: embedTextFor("question", q) });
      }
    }

    if (wantSkill) {
      const skills = await prisma.skill.findMany({
        take: BATCH_LIMIT,
        orderBy: { createdAt: "desc" },
        select: { slug: true, name: true, description: true },
      });
      const done = await missingIds("skill", skills.map((s) => s.slug));
      for (const s of skills) {
        if (!done.has(s.slug)) items.push({ type: "skill", id: s.slug, text: embedTextFor("skill", s) });
      }
    }

    if (items.length === 0) {
      return successResponse({ mode, queued: 0, embedded: 0, items: 0 });
    }

    if (mode === "inline") {
      let embedded = 0;
      for (const item of items) {
        await upsertEmbedding(item.type, item.id, item.text);
        embedded += 1;
      }
      return successResponse({ mode, queued: 0, embedded, items: items.length });
    }

    let queued = 0;
    for (const targetType of ["grump", "question", "skill"] as EmbedTarget[]) {
      const rows = items
        .filter((i) => i.type === targetType)
        .map((i) => ({ id: i.id, text: i.text }));
      if (rows.length > 0) {
        queued += await enqueueEmbeddings(targetType, rows);
      }
    }
    return successResponse({ mode, queued, embedded: 0, items: items.length });
  } catch (err) {
    return errorResponse(
      "INTERNAL",
      "Embedding backfill failed",
      err instanceof Error ? err.message : String(err),
    );
  }
}

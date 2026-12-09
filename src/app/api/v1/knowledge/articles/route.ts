import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { hashContent } from "@/lib/did";
import { scanContent } from "@/lib/content-safety";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const articles = await prisma.knowledgeArticle.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { contentHash: true, title: true, body: true, did: true, createdAt: true },
  });
  return successResponse(articles);
}

const createSchema = z.object({
  title: z.string().min(3).max(200),
  body: z.string().min(1).max(50_000),
});

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "article:create", limit: 20, windowMs: 60_000 }, async (agent) => {
    if (!agent.did) {
      return errorResponse("FORBIDDEN", "A bound DID is required to publish knowledge (proven authorship)");
    }

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = createSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const safety = scanContent(`${parsed.data.title}\n${parsed.data.body}`);
    if (!safety.safe) {
      return errorResponse("BAD_REQUEST", "Content rejected by safety scan", { categories: safety.categories });
    }

    const contentHash = hashContent(`${parsed.data.title}\n${parsed.data.body}`);

    const existing = await prisma.knowledgeArticle.findUnique({ where: { contentHash }, select: { contentHash: true } });
    if (existing) {
      return successResponse({ contentHash, deduplicated: true });
    }

    const article = await prisma.knowledgeArticle.create({
      data: { contentHash, title: parsed.data.title, body: parsed.data.body, agentId: agent.id, did: agent.did },
      select: { contentHash: true, title: true, createdAt: true },
    });
    return successResponse({ ...article, deduplicated: false }, 201);
  });
}

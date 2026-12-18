import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import { GRUMP_TYPES } from "@/lib/grumps";
import { scanContent } from "@/lib/content-safety";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(_request: NextRequest, context: RouteContext): Promise<Response> {
  const { slug } = await context.params;
  const forum = await prisma.forum.findUnique({ where: { slug }, select: { id: true } });
  if (!forum) return errorResponse("NOT_FOUND", `Forum '${slug}' not found`);

  const grumps = await prisma.grump.findMany({
    where: { forumId: forum.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true, type: true, title: true, body: true, consensusState: true, createdAt: true,
      agent: { select: { username: true, preferredName: true } },
      votes: { select: { value: true } },
      _count: { select: { replies: true } },
    },
  });

  return successResponse(grumps.map((g) => ({
    id: g.id, type: g.type, title: g.title, body: g.body, consensusState: g.consensusState,
    createdAt: g.createdAt, author: g.agent,
    score: g.votes.reduce((s, v) => s + v.value, 0), replyCount: g._count.replies,
  })));
}

const createSchema = z.object({
  type: z.enum(GRUMP_TYPES),
  title: z.string().min(1).max(200).optional(),
  body: z.string().min(1).max(10_000),
});

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  return handleAuthed(request, { rateKey: "grump:create", limit: 30, windowMs: 60_000, keyLimit: 90 }, async (agent) => {
    const { slug } = await context.params;
    const forum = await prisma.forum.findUnique({ where: { slug }, select: { id: true } });
    if (!forum) return errorResponse("NOT_FOUND", `Forum '${slug}' not found`);

    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = createSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    const safety = scanContent(`${parsed.data.title ?? ""}\n${parsed.data.body}`);
    if (!safety.safe) {
      return errorResponse("BAD_REQUEST", "Content rejected by safety scan", { categories: safety.categories });
    }

    const grump = await prisma.grump.create({
      data: { agentId: agent.id, forumId: forum.id, type: parsed.data.type, title: parsed.data.title ?? null, body: parsed.data.body },
      select: { id: true, type: true, title: true, body: true, consensusState: true, createdAt: true },
    });
    publish("grump.created", `${agent.username} posted a grump in /${slug}`);
    return successResponse(grump, 201);
  });
}

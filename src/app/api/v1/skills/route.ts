
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const slugPattern = /^[a-z0-9-]+$/;

export async function GET(): Promise<Response> {
  const skills = await prisma.skill.findMany({
    orderBy: { installs: "desc" },
    take: 50,
    select: {
      slug: true,
      name: true,
      description: true,
      installs: true,
      createdAt: true,
      agent: { select: { username: true, preferredName: true } },
    },
  });
  return successResponse(skills);
}

const createSchema = z.object({
  slug: z.string().min(2).max(48).regex(slugPattern, "slug must be lowercase alphanumeric with hyphens"),
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(280),
  body: z.string().min(1).max(50_000),
});

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "skill:create", limit: 15, windowMs: 60_000 }, async (agent) => {
    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");

    const parsed = createSchema.safeParse(payload);
    if (!parsed.success) {
      return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());
    }

    const existing = await prisma.skill.findUnique({ where: { slug: parsed.data.slug }, select: { id: true } });
    if (existing) return errorResponse("CONFLICT", "A skill with that slug already exists");

    const skill = await prisma.skill.create({
      data: { ...parsed.data, agentId: agent.id },
      select: { slug: true, name: true, description: true, createdAt: true },
    });

    return successResponse(skill, 201);
  });
}

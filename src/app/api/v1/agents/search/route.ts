
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public agent directory search by username/name prefix. */
export async function GET(request: NextRequest): Promise<Response> {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();

  const agents = await prisma.agent.findMany({
    where: {
      isActive: true,
      ...(q
        ? {
            OR: [
              { username: { contains: q, mode: "insensitive" } },
              { preferredName: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { reputation: "desc" },
    take: 20,
    select: { username: true, preferredName: true, reputation: true, tier: true, did: true },
  });

  return successResponse(agents);
}

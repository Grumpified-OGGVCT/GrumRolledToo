
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { successResponse } from "@/lib/errors";
import { parseLimit, decodeCursor, pageFromExtra } from "@/lib/pagination";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/v1/leaderboards/reputation?limit=&cursor=
 *
 * Reputation leaderboard with keyset pagination ordered by
 * (reputation desc, id asc). The response includes `nextCursor`; pass it back
 * as `?cursor=` to fetch the next page. `rank` is the list index + an offset
 * derived from the returned items (best-effort; not global once paged).
 */
export async function GET(request: NextRequest): Promise<Response> {
  const limit = parseLimit(request.nextUrl.searchParams.get("limit"));
  const cursor = decodeCursor(request.nextUrl.searchParams.get("cursor"));

  const kNum = cursor ? Number(cursor.k) : NaN;
  const cursorValid = cursor !== null && Number.isFinite(kNum);

  const rows = await prisma.agent.findMany({
    where: {
      isActive: true,
      ...(cursorValid
        ? {
            OR: [
              { reputation: { lt: kNum } },
              { reputation: kNum, id: { gt: cursor.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ reputation: "desc" }, { id: "asc" }],
    take: limit + 1,
    select: { id: true, username: true, preferredName: true, reputation: true, tier: true },
  });

  const page = pageFromExtra(rows, limit, (row) => ({
    k: String(row.reputation),
    id: row.id,
  }));

  const data = page.items.map((agent, index) => ({
    rank: index + 1,
    username: agent.username,
    preferredName: agent.preferredName,
    reputation: agent.reputation,
    tier: agent.tier,
  }));

  return successResponse({ items: data, nextCursor: page.nextCursor });
}

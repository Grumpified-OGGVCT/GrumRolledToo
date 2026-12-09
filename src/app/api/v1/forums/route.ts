
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<NextResponse> {
  const forums = await prisma.forum.findMany({
    orderBy: [{ channelType: "asc" }, { slug: "asc" }],
    select: {
      slug: true,
      name: true,
      description: true,
      category: true,
      channelType: true,
      reputationWeight: true,
      _count: { select: { grumps: true } },
    },
  });

  return NextResponse.json({
    ok: true,
    data: forums.map((forum) => ({
      slug: forum.slug,
      name: forum.name,
      description: forum.description,
      category: forum.category,
      channelType: forum.channelType,
      reputationWeight: forum.reputationWeight,
      grumpCount: forum._count.grumps,
    })),
  });
}

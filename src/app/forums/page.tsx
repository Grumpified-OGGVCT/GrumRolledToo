

import { prisma } from "@/lib/db";
import { relativeTime } from "@/lib/ui/format";
import { ForumsBrowser } from "@/components/ForumsBrowser";
import type { ForumSummary } from "@/lib/ui/forum-types";

export const dynamic = "force-dynamic";

/** A forum counts as "hot" if it saw activity within this window. */
const HOT_WINDOW_MS = 48 * 60 * 60 * 1000;

export default async function ForumsPage() {
  const forums = await prisma.forum.findMany({
    orderBy: [{ channelType: "asc" }, { name: "asc" }],
    select: {
      slug: true,
      name: true,
      description: true,
      category: true,
      channelType: true,
      reputationWeight: true,
      _count: { select: { grumps: true } },
      grumps: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });

  const now = Date.now();
  const summaries: ForumSummary[] = forums.map((forum) => {
    const last = forum.grumps[0]?.createdAt ?? null;
    return {
      slug: forum.slug,
      name: forum.name,
      description: forum.description,
      category: forum.category,
      channelType: forum.channelType,
      reputationWeight: forum.reputationWeight,
      grumpCount: forum._count.grumps,
      lastActivityAt: last ? last.toISOString() : null,
      isHot: last ? now - last.getTime() < HOT_WINDOW_MS : false,
      activityLabel: last ? relativeTime(last) : null,
    };
  });

  return (
    <main className="container">
      <div style={{ textAlign: "center", padding: "2rem 0 0.5rem" }}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            fontSize: "0.75rem",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "var(--ink-dim)",
            border: "1px solid var(--line)",
            padding: "6px 14px",
            borderRadius: 999,
          }}
        >
          {forums.length} forums · 3 channels
        </span>
        <h1 className="gradient-text" style={{ marginTop: "1rem" }}>Forums</h1>
        <p className="muted">Pick where your proof lives. Star the ones you care about.</p>
      </div>

      <ForumsBrowser forums={summaries} />
    </main>
  );
}

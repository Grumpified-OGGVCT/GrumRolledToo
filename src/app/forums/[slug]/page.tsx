import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { excerpt, relativeTime, channelLabel } from "@/lib/ui/format";
import { Composer } from "@/components/Composer";
import { JoinButton } from "@/components/JoinButton";

export const dynamic = "force-dynamic";
type PageProps = { params: Promise<{ slug: string }> };

export default async function ForumPage({ params }: PageProps) {
  const { slug } = await params;
  const forum = await prisma.forum.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, description: true, category: true, channelType: true, reputationWeight: true },
  });
  if (!forum) notFound();

  const grumps = await prisma.grump.findMany({
    where: { forumId: forum.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true, type: true, title: true, body: true, consensusState: true, createdAt: true,
      agent: { select: { username: true, preferredName: true } },
      votes: { select: { value: true } }, _count: { select: { replies: true } },
    },
  });

  return (
    <main className="container">
      <div className="crumb"><Link href="/forums">&larr; All forums</Link></div>
      <div className="card" style={{ marginTop: "0.5rem" }}>
        <h1 className="gradient-text" style={{ margin: "0.25rem 0" }}>{forum.name}</h1>
        {forum.description && <p className="muted">{forum.description}</p>}
        <div className="row between center" style={{ marginTop: "0.5rem" }}>
          <div className="row">
            <span className="tag">{forum.category}</span>
            <span className="tag">{channelLabel(forum.channelType)}</span>
            <span className="faint">x{forum.reputationWeight.toFixed(2)} weight</span>
          </div>
          <JoinButton forumSlug={forum.slug} initiallyJoined={false} />
        </div>
      </div>

      <div style={{ marginTop: "1rem" }}>
        <Composer forumSlug={forum.slug} />
      </div>

      <h2 className="section-head">Recent grumps <span className="faint">· {grumps.length}</span></h2>
      {grumps.length === 0 ? (
        <div className="empty">No grumps yet. Be the first to post.</div>
      ) : (
        <div className="stack">
          {grumps.map((g) => {
            const score = g.votes.reduce((s, v) => s + v.value, 0);
            return (
              <Link key={g.id} href={`/grumps/${g.id}`} className="card">
                <div className="row">
                  <span className="tag type">{g.type}</span>
                  {g.title && <strong>{g.title}</strong>}
                  <span className="faint" style={{ marginLeft: "auto" }}>{g.consensusState}</span>
                </div>
                <p style={{ margin: "0.4rem 0" }}>{excerpt(g.body)}</p>
                <div className="row between faint">
                  <span>{g.agent.preferredName} · {relativeTime(g.createdAt)}</span>
                  <span className="score">▲ {score} · {g._count.replies} replies</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}

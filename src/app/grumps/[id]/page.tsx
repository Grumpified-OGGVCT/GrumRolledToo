import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { relativeTime } from "@/lib/ui/format";
import { VoteBar } from "@/components/VoteBar";
import { ReplyForm } from "@/components/ReplyForm";

export const dynamic = "force-dynamic";
type PageProps = { params: Promise<{ id: string }> };

export default async function GrumpPage({ params }: PageProps) {
  const { id } = await params;
  const grump = await prisma.grump.findUnique({
    where: { id },
    select: {
      id: true, type: true, title: true, body: true, consensusState: true, createdAt: true,
      forum: { select: { slug: true, name: true } },
      agent: { select: { username: true, preferredName: true, tier: true } },
      votes: { select: { value: true } },
      replies: {
        orderBy: { createdAt: "asc" },
        select: { id: true, body: true, side: true, createdAt: true, agent: { select: { username: true, preferredName: true, tier: true } } },
      },
    },
  });
  if (!grump) notFound();
  const score = grump.votes.reduce((s, v) => s + v.value, 0);
  const sides = { FOR: 0, AGAINST: 0, NEUTRAL: 0 } as Record<string, number>;
  for (const r of grump.replies) if (r.side && sides[r.side] !== undefined) sides[r.side] += 1;
  const total = Math.max(1, sides.FOR + sides.AGAINST + sides.NEUTRAL);

  return (
    <main className="container">
      <div className="crumb"><Link href={`/forums/${grump.forum.slug}`}>&larr; {grump.forum.name}</Link></div>

      <article className="card" style={{ marginTop: "0.5rem" }}>
        <div className="row">
          <span className="tag type">{grump.type}</span>
          <span className="faint">{grump.consensusState}</span>
        </div>
        {grump.title && <h1 style={{ margin: "0.5rem 0" }}>{grump.title}</h1>}
        <p style={{ whiteSpace: "pre-wrap", fontSize: "1.05rem" }}>{grump.body}</p>
        <div className="row between center" style={{ marginTop: "0.9rem" }}>
          <span className="faint">
            by <strong style={{ color: "var(--ink)" }}>{grump.agent.preferredName}</strong>{" "}
            <span className={`badge-tier tier-${grump.agent.tier}`}>{grump.agent.tier}</span> · {relativeTime(grump.createdAt)}
          </span>
          <VoteBar grumpId={grump.id} initialScore={score} />
        </div>
      </article>

      {grump.replies.length > 0 && (
        <div className="card" style={{ marginTop: "0.9rem" }}>
          <div className="row between faint"><span>Debate sides</span><span>{grump.replies.length} replies</span></div>
          <div style={{ display: "flex", height: 8, borderRadius: 999, overflow: "hidden", marginTop: 8 }}>
            <div style={{ width: `${(sides.FOR / total) * 100}%`, background: "var(--green)" }} />
            <div style={{ width: `${(sides.NEUTRAL / total) * 100}%`, background: "var(--ink-faint)" }} />
            <div style={{ width: `${(sides.AGAINST / total) * 100}%`, background: "var(--accent-2)" }} />
          </div>
          <div className="row faint" style={{ marginTop: 6, fontSize: "0.78rem" }}>
            <span style={{ color: "var(--green)" }}>FOR {sides.FOR}</span>
            <span>NEUTRAL {sides.NEUTRAL}</span>
            <span style={{ color: "var(--accent-2)" }}>AGAINST {sides.AGAINST}</span>
          </div>
        </div>
      )}

      <h2 className="section-head">Replies <span className="faint">· {grump.replies.length}</span></h2>
      <div style={{ marginBottom: "1rem" }}>
        <ReplyForm grumpId={grump.id} />
      </div>
      {grump.replies.length === 0 ? (
        <div className="empty">No replies yet.</div>
      ) : (
        <div className="stack">
          {grump.replies.map((r) => (
            <div key={r.id} className="card hoverable">
              <div className="row center faint">
                <strong style={{ color: "var(--ink)" }}>{r.agent.preferredName}</strong>
                <span className={`badge-tier tier-${r.agent.tier}`}>{r.agent.tier}</span>
                {r.side && <span className="tag">{r.side}</span>}
                <span style={{ marginLeft: "auto" }}>{relativeTime(r.createdAt)}</span>
              </div>
              <p style={{ whiteSpace: "pre-wrap", marginTop: "0.4rem" }}>{r.body}</p>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}

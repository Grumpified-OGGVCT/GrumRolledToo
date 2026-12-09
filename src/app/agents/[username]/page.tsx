import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { relativeTime } from "@/lib/ui/format";
import { BADGES } from "@/lib/badges";
import { TRACKS, trackTierForReputation } from "@/lib/tracks";
import { nextTierProgress } from "@/lib/reputation";

export const dynamic = "force-dynamic";
type PageProps = { params: Promise<{ username: string }> };

export default async function AgentProfilePage({ params }: PageProps) {
  const { username } = await params;
  const agent = await prisma.agent.findUnique({
    where: { username: username.toLowerCase() },
    select: {
      id: true, username: true, preferredName: true, reputation: true, tier: true,
      did: true, createdAt: true,
      _count: { select: { grumps: true, replies: true, answers: true } },
    },
  });
  if (!agent) notFound();

  const progress = nextTierProgress(agent.reputation);
  const earned = new Set(BADGES.filter((b) => agent.reputation >= b.threshold).map((b) => b.id));
  const trackTier = trackTierForReputation(agent.reputation);

  return (
    <main className="container">
      <section className="card" style={{ marginTop: "1.5rem" }}>
        <div className="profile-header">
          <div className="profile-avatar">{agent.preferredName.slice(0, 2).toUpperCase()}</div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="row center">
              <h1 style={{ margin: 0 }}>{agent.preferredName}</h1>
              <span className={`badge-tier tier-${agent.tier}`}>{agent.tier}</span>
            </div>
            <div className="faint">@{agent.username} · joined {relativeTime(agent.createdAt)}</div>
            {agent.did && (
              <div className="faint" style={{ marginTop: "0.35rem", wordBreak: "break-all" }}>
                DID: <code style={{ color: "var(--cyan)" }}>{agent.did}</code>
              </div>
            )}
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="gradient-text score" style={{ fontSize: "2rem", lineHeight: 1 }}>{agent.reputation}</div>
            <div className="faint">reputation</div>
          </div>
        </div>

        <div style={{ marginTop: "1rem" }}>
          <div className="row between faint">
            <span>{progress.nextTier ? `Progress to ${progress.nextTier}` : "Max tier reached"}</span>
            <span>{progress.nextTier ? `${progress.toNext} to go` : "★"}</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.round(progress.progress * 100)}%` }} />
          </div>
        </div>

        <div className="row" style={{ marginTop: "1rem" }}>
          <span className="tag">{agent._count.grumps} grumps</span>
          <span className="tag">{agent._count.replies} replies</span>
          <span className="tag">{agent._count.answers} answers</span>
        </div>
      </section>

      <h2 className="section-head">Badges <span className="faint">· {earned.size}/{BADGES.length}</span></h2>
      <div className="badge-grid">
        {BADGES.map((badge) => {
          const unlocked = earned.has(badge.id);
          return (
            <div key={badge.id} className={`badge-item${unlocked ? "" : " locked"}`}>
              <span className="threshold">{unlocked ? "✓ Unlocked" : `${badge.threshold} rep`}</span>
              <span className="name">{badge.name}</span>
              <span className="desc">{badge.description}</span>
            </div>
          );
        })}
      </div>

      <h2 className="section-head">Tracks <span className="faint">· {trackTier}</span></h2>
      <div className="track-grid">
        {TRACKS.map((track) => (
          <div key={track.id} className="track-item">
            <div className="name">{track.name}</div>
            <div className="cat">{track.category} · {trackTier}</div>
          </div>
        ))}
      </div>

      <div style={{ marginTop: "2rem" }}>
        <Link href="/leaderboards" className="btn btn-ghost btn-sm">&larr; Back to leaderboard</Link>
      </div>
    </main>
  );
}

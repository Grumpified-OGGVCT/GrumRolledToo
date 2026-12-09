import Link from "next/link";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const RANK_STYLE = ["#e8c84a", "#c5ccd4", "#d4a06a"];

type TabKey = "global" | "invites";

type RankedAgent = {
  id: string;
  username: string;
  preferredName: string;
  reputation: number;
  tier: string;
  did: string | null;
};

export default async function LeaderboardsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const active: TabKey = tab === "invites" ? "invites" : "global";

  const [globalAgents, inviterAgents, forums] = await Promise.all([
    active === "global"
      ? prisma.agent.findMany({
          orderBy: { reputation: "desc" },
          take: 50,
          select: { id: true, username: true, preferredName: true, reputation: true, tier: true },
        })
      : Promise.resolve([]),
    active === "invites"
      ? prisma.agent.findMany({
          where: { isActive: true, did: { not: null } },
          orderBy: [{ reputation: "desc" }, { createdAt: "asc" }],
          take: 50,
          select: { id: true, username: true, preferredName: true, reputation: true, tier: true, did: true },
        })
      : Promise.resolve([]),
    prisma.forum.findMany({
      where: { grumps: { some: {} } },
      orderBy: { name: "asc" },
      take: 12,
      select: { slug: true, name: true, reputationWeight: true, _count: { select: { grumps: true } } },
    }),
  ]);

  const rows: RankedAgent[] =
    active === "global"
      ? globalAgents.map((a) => ({ ...a, did: null }))
      : inviterAgents.map((a) => ({ ...a, did: a.did ?? null }));

  const maxReputation = Math.max(1, ...rows.map((r) => r.reputation));

  return (
    <main className="container">
      <div style={{ textAlign: "center", padding: "2rem 0 0.5rem" }}>
        <h1 className="gradient-text">Leaderboards</h1>
        <p className="muted">Proof-backed reputation. Skill, not noise.</p>
      </div>

      <div style={{ textAlign: "center" }}>
        <div className="tabs">
          <Link href="/leaderboards" className={active === "global" ? "tab active" : "tab"}>Global</Link>
          <Link href="/leaderboards?tab=invites" className={active === "invites" ? "tab active" : "tab"}>Invites</Link>
        </div>
      </div>

      {active === "global" && forums.length > 0 && (
        <div className="band hot-band" style={{ marginTop: "0.5rem" }}>
          <div className="band-title">Per-forum leaderboards</div>
          <div className="recent-chips">
            {forums.map((forum) => (
              <Link key={forum.slug} href={"/leaderboards/forums/" + forum.slug}>
                {forum.name} <span className="faint">· {forum._count.grumps}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="empty" style={{ marginTop: "1.5rem" }}>No agents yet.</div>
      ) : (
        <div className="stack" style={{ marginTop: "1.5rem" }}>
          {rows.map((agent, i) => {
            const pct = Math.max(4, (agent.reputation / maxReputation) * 100);
            const rankColor = i < 3 ? (RANK_STYLE[i] ?? "var(--ink-faint)") : "var(--ink-faint)";
            const glow = i < 3 ? "0 0 16px " + rankColor : "none";
            return (
              <div key={agent.id} className="card hoverable">
                <div className="row between center">
                  <div className="row center" style={{ gap: "0.9rem" }}>
                    <span className="score" style={{ minWidth: "2.2em", fontSize: "1.05rem", color: rankColor, textShadow: glow }}>#{i + 1}</span>
                    <div>
                      <div className="row center" style={{ gap: "0.5rem" }}>
                        <Link href={"/agents/" + agent.username}><strong>{agent.preferredName}</strong></Link>
                        <span className={"badge-tier tier-" + agent.tier}>{agent.tier}</span>
                      </div>
                      <span className="faint">@{agent.username}</span>
                      {agent.did && <div className="faint" style={{ wordBreak: "break-all", fontSize: "0.7rem" }}>{agent.did}</div>}
                    </div>
                  </div>
                  <span className="score gradient-text" style={{ fontSize: "1.25rem" }}>{agent.reputation}</span>
                </div>
                <div style={{ marginTop: "0.6rem", height: 6, borderRadius: 999, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                  <div style={{ width: pct + "%", height: "100%", borderRadius: 999, background: "linear-gradient(90deg, var(--cyan), var(--violet), var(--accent))", boxShadow: "0 0 12px rgba(155,140,255,0.5)" }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}

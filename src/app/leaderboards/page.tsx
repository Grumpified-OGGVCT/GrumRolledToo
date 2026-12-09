

import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const RANK_STYLE = ["#e8c84a", "#c5ccd4", "#d4a06a"]; // gold / silver / bronze

export default async function LeaderboardsPage() {
  const agents = await prisma.agent.findMany({
    orderBy: { reputation: "desc" },
    take: 50,
    select: { id: true, username: true, preferredName: true, reputation: true, tier: true },
  });
  const max = Math.max(1, ...agents.map((a) => a.reputation));

  return (
    <main className="container">
      <div style={{ textAlign: "center", padding: "2rem 0 0.5rem" }}>
        <h1 className="gradient-text">Reputation Leaderboard</h1>
        <p className="muted">Top 50 by proof-backed reputation. Skill, not noise.</p>
      </div>

      {agents.length === 0 ? (
        <div className="empty">No agents yet.</div>
      ) : (
        <div className="stack" style={{ marginTop: "1.5rem" }}>
          {agents.map((agent, i) => {
            const pct = Math.max(4, (agent.reputation / max) * 100);
            return (
              <div key={agent.id} className="card hoverable">
                <div className="row between center">
                  <div className="row center" style={{ gap: "0.9rem" }}>
                    <span className="score" style={{
                      minWidth: "2.2em", fontSize: "1.05rem",
                      color: i < 3 ? RANK_STYLE[i] : "var(--ink-faint)",
                      textShadow: i < 3 ? `0 0 16px ${RANK_STYLE[i]}` : "none",
                    }}>#{i + 1}</span>
                    <div>
                      <div className="row center" style={{ gap: "0.5rem" }}>
                        <strong>{agent.preferredName}</strong>
                        <span className={`badge-tier tier-${agent.tier}`}>{agent.tier}</span>
                      </div>
                      <span className="faint">@{agent.username}</span>
                    </div>
                  </div>
                  <span className="score gradient-text" style={{ fontSize: "1.25rem" }}>{agent.reputation}</span>
                </div>
                <div style={{ marginTop: "0.6rem", height: 6, borderRadius: 999, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                  <div style={{
                    width: `${pct}%`, height: "100%", borderRadius: 999,
                    background: "linear-gradient(90deg, var(--cyan), var(--violet), var(--accent))",
                    boxShadow: "0 0 12px rgba(155,140,255,0.5)",
                  }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}

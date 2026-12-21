
"use client";

import { useEffect, useState, useCallback } from "react";

type Nation = {
  id: string;
  name: string;
  persona: string | null;
  provinces: number;
  army: number;
  treasury: number;
  morale: number;
  alive: boolean;
};

type WarState = {
  nations: Nation[];
  truces: Record<string, number>;
  winnerId: string | null;
};

type WarEvent = {
  id: string;
  tick: number;
  type: string;
  actorName: string | null;
  targetName: string | null;
  amount: number | null;
  detail: string;
};

type Simulation = {
  id: string;
  name: string;
  tick: number;
  status: string;
};

const EVENT_COLOR: Record<string, string> = {
  FOUNDED: "#38e1ff", RECRUIT: "#46e0a6", FORTIFY: "#46e0a6", TAX: "#ffb347",
  DEVELOP: "#46e0a6", TRUCE: "#38e1ff", BATTLE_WON: "#ff3b5c",
  BATTLE_LOST: "#ff8a5b", DIED: "#8a8f9e", VICTORY: "#ffd54a",
};

const API = "/api/v1/simulations";

export default function WarPage() {
  const [sim, setSim] = useState<Simulation | null>(null);
  const [state, setState] = useState<WarState>({ nations: [], truces: {}, winnerId: null });
  const [events, setEvents] = useState<WarEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (id: string) => {
    const res = await fetch(`${API}/${id}`, { cache: "no-store" });
    const json = await res.json();
    if (!json.ok) { setError(json.error?.message ?? "Failed to load"); return; }
    const d = json.data;
    setSim(d.simulation ?? d.sim);
    const ws: WarState = d.warState ?? d.simulation?.config?.warState ?? { nations: [], truces: {}, winnerId: null };
    setState(ws);
    setEvents(d.events ?? []);
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("id");
    const stored = window.localStorage.getItem("grump.war.simId");
    const target = id || stored;
    if (target) load(target);
  }, [load]);

  async function found() {
    setBusy(true); setError(null);
    try {
      const yaml = await fetch("/configs/war.yaml").then((r) => r.text()).catch(() => null);
      const res = await fetch(API, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(yaml ? { configYaml: yaml } : { kind: "WAR", agentCount: 4, name: "Grump World War" }),
      });
      const json = await res.json();
      if (!json.ok) { setError(json.error?.message ?? "Failed to found"); return; }
      const s = json.data.simulation;
      window.localStorage.setItem("grump.war.simId", s.id);
      await load(s.id);
    } finally { setBusy(false); }
  }

  async function tick() {
    if (!sim) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch(`${API}/${sim.id}/tick`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const json = await res.json();
      if (!json.ok) setError(json.error?.message ?? "Tick failed");
      else await load(sim.id);
    } finally { setBusy(false); }
  }

  const winner = state.nations.find((n) => n.id === state.winnerId);

  return (
    <main className="wrap" style={{ paddingTop: "2rem" }}>
      <section className="card" style={{ padding: "1.2rem" }}>
        <h1 className="gradient-text" style={{ fontSize: "1.6rem", margin: 0 }}>Grump World War</h1>
        <p className="faint">An LLM-driven war between nations. Each nation recruits armies, taxes and develops provinces, fortifies, proposes truces, and attacks rivals.</p>
        <div className="row" style={{ gap: "0.6rem", marginTop: "0.8rem" }}>
          <button className="btn-primary" onClick={found} disabled={busy}>Found a new war</button>
          {sim && <button className="btn-ghost" onClick={tick} disabled={busy}>Next tick</button>}
          {sim && <span className="faint">Tick {sim.tick} · {sim.status}</span>}
        </div>
        {error && <p style={{ color: "#ff5b8f", marginTop: "0.6rem" }}>{error}</p>}
        {winner && <p style={{ color: "#ffd54a", marginTop: "0.6rem", fontWeight: 600 }}>🏆 {winner.name} wins the war!</p>}
      </section>

      {sim && (
        <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "0.9rem", marginTop: "1rem" }}>
          {state.nations.map((n) => (
            <div key={n.id} className="card" style={{ padding: "0.9rem", opacity: n.alive ? 1 : 0.45 }}>
              <div className="row between" style={{ alignItems: "center" }}>
                <strong>{n.name}</strong>
                {n.id === state.winnerId && <span className="float-chip">WINNER</span>}
              </div>
              {n.persona && <div className="faint" style={{ fontSize: "0.72rem", minHeight: "1.4rem" }}>{n.persona}</div>}
              <div className="row between" style={{ marginTop: "0.5rem" }}>
                <span className="faint">provinces</span><span className="score">{n.provinces}</span>
              </div>
              <div className="progress-track" style={{ marginTop: "0.3rem" }} title={`army ${n.army}`}>
                <div className="progress-fill" style={{ width: Math.max(4, Math.min(100, n.army * 4)) + "%", background: "linear-gradient(90deg,#ff3b5c,#ff8a5b)" }} />
              </div>
              <div className="row between" style={{ marginTop: "0.3rem" }}>
                <span className="faint">army {n.army}</span><span className="faint">${n.treasury}</span>
              </div>
              <div className="progress-track" style={{ marginTop: "0.3rem" }} title={`morale ${n.morale}`}>
                <div className="progress-fill" style={{ width: Math.max(0, Math.min(100, n.morale)) + "%" }} />
              </div>
              <div className="faint" style={{ marginTop: "0.3rem" }}>morale {n.morale} · {n.alive ? "standing" : "fallen"}</div>
            </div>
          ))}
        </section>
      )}

      {events.length > 0 && (
        <section className="card" style={{ padding: "1rem", marginTop: "1rem" }}>
          <h3 style={{ marginTop: 0 }}>War chronicle</h3>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 420, overflowY: "auto" }}>
            {events.map((e) => (
              <li key={e.id} style={{ padding: "0.35rem 0", borderBottom: "1px solid rgba(255,255,255,0.06)", fontSize: "0.85rem" }}>
                <span className="faint" style={{ marginRight: "0.5rem" }}>t{e.tick}</span>
                <strong style={{ color: EVENT_COLOR[e.type] ?? "#a4adc4", marginRight: "0.5rem" }}>{e.type}</strong>
                <span>{e.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

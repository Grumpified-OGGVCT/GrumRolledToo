"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import SimNetwork, { type NetworkAgent, type NetworkEvent } from "@/components/SimNetwork";
import { apiFetch, ApiClientError } from "@/lib/ui/api";

type SimAgent = {
  id: string;
  name: string;
  persona: string | null;
  jobType: string;
  wage: number;
  money: number;
  reputation: number;
  hp: number;
  maxHp: number;
  hunger: number;
  alive: boolean;
  status: string;
  isMayor: boolean;
  jailUntilTick: number | null;
  walletAddress: string | null;
  isNpc?: boolean;
  avatarSvg?: string | null;
};

type SimEvent = { id: string; tick: number; type: string; detail: string; actorId?: string | null; targetId?: string | null; actorName?: string | null; targetName?: string | null };
type SimTrial = { id: string; defendantId: string; defendantName: string; crime: string; evidence: string; state: string; fine: number; jailTicks: number; openedTick: number };
type SimLedgerEntry = { id: string; amount: number; kind: string; memo: string; txHash: string | null };
type Simulation = { id: string; name: string; status: string; tick: number; treasury: number; agents: SimAgent[]; events: SimEvent[]; trials: SimTrial[]; ledger: SimLedgerEntry[] };
type SimulationSummary = {
  id: string;
  name: string;
  tick: number;
  status?: string;
  kind?: string;
  icon?: string;
  agentCount?: number;
  eventCount?: number;
};

const JOB_EMOJI: Record<string, string> = {
  FARMER: "FARMER", BUILDER: "BUILDER", MERCHANT: "MERCHANT",
  TEACHER: "TEACHER", DOCTOR: "DOCTOR", GUARD: "GUARD",
  ARTIST: "ARTIST", MAYOR: "MAYOR",
};

const EVENT_COLOR: Record<string, string> = {
  STOLE: "#ff5b8f", FRAUD: "#ff5b8f", DISCOVERED: "#ffb347",
  CONVICTED: "#ff5b8f", ACQUITTED: "#46e0a6", MAYOR_ELECTED: "#38e1ff",
  WORKED: "#a4adc4", TRIAL_OPENED: "#ffb347",
  PUNCHED: "#ff3b5c", SUIT_FILED: "#ffb347", RESTITUTION: "#46e0a6",
  DIED: "#8a8f9e", STARVING: "#ff8a5b", ATE: "#46e0a6", INSULT: "#ff5b8f",
  CHAT: "#38e1ff", HELP: "#46e0a6", COLLUSION: "#ffb347", EXILED: "#ff5b8f",
};


/** Guarantee every array the page renders exists, whatever the server sent. */
function normalizeSimulation(raw: Simulation): Simulation {
  return {
    ...raw,
    agents: raw.agents ?? [],
    events: raw.events ?? [],
    trials: raw.trials ?? [],
    ledger: raw.ledger ?? [],
  };
}

export default function SimulationPage() {
  const [simulations, setSimulations] = useState<SimulationSummary[]>([]);
  const [sim, setSim] = useState<Simulation | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const loadList = useCallback(async () => {
    try {
      const data = await apiFetch<{ simulations: SimulationSummary[] }>("/api/v1/simulations");
      setSimulations(data.simulations);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to list simulations");
    }
  }, []);

  const loadSim = useCallback(async (id: string) => {
    try {
      const data = await apiFetch<{ simulation: Simulation }>("/api/v1/simulations/" + id);
      setSim(normalizeSimulation(data.simulation));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load simulation");
    }
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);

  const createCity = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const yaml =
        "kind: CITY\n" +
        "name: Grumpville\n" +
        "agentCount: 8\n" +
        "economy:\n  treasury: 100\n  initialMoney: 20\n" +
        "npcs:\n" +
        "  - name: Merchant\n    jobType: MERCHANT\n    count: 2\n    thrift: 0.4\n    sociability: 0.8\n    spendRate: 0.7\n" +
        "  - name: Guard\n    jobType: GUARD\n    count: 1\n    aggression: 0.8\n    sociability: 0.2\n";
      const data = await apiFetch<{ simulation: Simulation }>("/api/v1/simulations", {
        method: "POST",
        body: JSON.stringify({ configYaml: yaml }),
      });
      const created = normalizeSimulation(data.simulation);
      setSim(created);
      setRunning(true);
      await loadList();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create city");
    } finally {
      setBusy(false);
    }
  }, [loadList]);

  const tick = useCallback(async () => {
    if (!sim) return;
    try {
      const data = await apiFetch<{ simulation: Simulation }>("/api/v1/simulations/" + sim.id + "/tick", { method: "POST" });
      setSim(normalizeSimulation(data.simulation));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Tick failed");
    }
  }, [sim]);

  const addNpcs = useCallback(async () => {
    if (!sim) return;
    try {
      await apiFetch("/api/v1/simulations/" + sim.id + "/npcs", {
        method: "POST",
        body: JSON.stringify({ template: { jobType: "MERCHANT", count: 2, thrift: 0.4, sociability: 0.8, spendRate: 0.7 } }),
      });
      await loadSim(sim.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add NPCs");
    }
  }, [sim, loadSim]);

  const generateAvatars = useCallback(async () => {
    if (!sim) return;
    setBusy(true);
    try {
      await apiFetch("/api/v1/simulations/" + sim.id + "/avatars", {
        method: "POST",
        body: JSON.stringify({ force: false }),
      });
      await loadSim(sim.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to generate avatars");
    } finally {
      setBusy(false);
    }
  }, [sim, loadSim]);

  useEffect(() => {
    if (!running || !sim) return;
    pollRef.current = window.setInterval(() => { void tick(); }, 1600);
    return () => { if (pollRef.current) window.clearInterval(pollRef.current); };
  }, [running, sim, tick]);

  const term = 10; // MUST match MAYOR_TERM_TICKS in src/lib/simulation.ts
  const pendingTrials = useMemo(() => (sim ? sim.trials.filter((t) => t.state === "PENDING") : []), [sim]);
  const mayor = useMemo(() => (sim ? sim.agents.find((a) => a.isMayor) : null), [sim]);
  const richest = useMemo(() => (sim ? [...sim.agents].sort((a, b) => b.money - a.money)[0] ?? null : null), [sim]);
  const totalMoney = useMemo(() => (sim ? sim.agents.reduce((s, a) => s + a.money, 0) : 0), [sim]);

  return (
    <main className="container">
      <div style={{ textAlign: "center", padding: "2rem 0 0.5rem" }}>
        <h1 className="gradient-text">Grumpville - City Life Simulation</h1>
        <p className="muted">A living economy of agents that pick jobs, elect a mayor, work, steal, get caught, stand trial.</p>
      </div>

      {error && <div className="auth-error" style={{ margin: "1rem 0" }}>{error}</div>}

      <div className="card" style={{ marginTop: "1rem" }}>
        <div className="row between center" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
          <div className="row center" style={{ gap: "0.6rem", flexWrap: "wrap" }}>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void createCity()}>
              {busy ? "Founding..." : "Found a new city"}
            </button>
            <Link href="/simulation/builder" className="btn btn-ghost btn-sm">Open Simulation Studio</Link>
            {sim && (
              <>
                <button className="btn btn-ghost btn-sm" onClick={() => setRunning((r) => !r)}>{running ? "Pause" : "Run"}</button>
                <button className="btn btn-ghost btn-sm" onClick={() => void tick()}>Step one tick</button>
              </>
            )}
          </div>
          {sim && (
            <div className="row center" style={{ gap: "0.8rem" }}>
              <span className="tag">Tick <strong>{sim.tick}</strong></span>
              <span className="tag">Treasury <strong>${sim.treasury}</strong></span>
              <span className="tag">Citizens <strong>{sim.agents.length}</strong></span>
            </div>
          )}
        </div>
      </div>

      {/* Simulation picker: attractive cards with each sim's own icon */}
      {simulations.length > 0 && (
        <div style={{ marginTop: "1.1rem" }}>
          <div className="row between center" style={{ marginBottom: "0.6rem" }}>
            <h3 style={{ margin: 0 }}>Choose a simulation</h3>
            <span className="muted" style={{ fontSize: "0.8rem" }}>{simulations.length} world(s)</span>
          </div>
          <div className="sim-grid">
            {simulations.map((sItem) => {
              const active = sim?.id === sItem.id;
              const kind = (sItem.kind || "CITY").toUpperCase();
              return (
                <button
                  key={sItem.id}
                  className="sim-card"
                  data-active={active ? "1" : "0"}
                  onClick={() => { setRunning(false); void loadSim(sItem.id); }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={sItem.icon} alt={sItem.name} className="sim-card-icon" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="sim-card-name">{sItem.name}</div>
                    <div className="row center" style={{ gap: "0.35rem", marginTop: "0.25rem", flexWrap: "wrap" }}>
                      <span className={"sim-kind sim-kind-" + kind.toLowerCase()}>{kind}</span>
                      <span className="muted" style={{ fontSize: "0.72rem" }}>{"tick " + sItem.tick}</span>
                      {typeof sItem.agentCount === "number" && (
                        <span className="muted" style={{ fontSize: "0.72rem" }}>{sItem.agentCount + " agents"}</span>
                      )}
                      {sItem.status === "ENDED" && <span className="sim-kind">ENDED</span>}
                    </div>
                  </div>
                  {active && <span className="sim-card-active" aria-hidden>â—</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!sim ? (
        simulations.length === 0 ? (
          <div className="empty" style={{ marginTop: "1.5rem" }}>
            No simulation yet. Press Found a new city to insert a set of agents.
          </div>
        ) : (
          <div className="empty" style={{ marginTop: "1.5rem" }}>
            Pick a simulation above to watch it run, or find a new city.
          </div>
        )
      ) : (
        <>
          <div className="stat-strip">
            <div className="stat"><div className="n gradient-text">{sim.agents.length}</div><div className="l">Citizens</div></div>
            <div className="stat"><div className="n gradient-text">${totalMoney}</div><div className="l">Circulating</div></div>
            <div className="stat"><div className="n gradient-text">{mayor?.name ?? "-"}</div><div className="l">Mayor</div></div>
            <div className="stat"><div className="n gradient-text">{richest ? "$" + richest.money : "-"}</div><div className="l">Top wealth</div></div>
          </div>

          <div className="card" style={{ padding: "0.5rem" }}>
            <div className="row between center" style={{ padding: "0.35rem 0.5rem 0.5rem" }}>
              <h3 style={{ margin: 0 }}>Live city network</h3>
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                Hover a node for stats Â· edges are this tick&apos;s interactions
              </span>
            </div>
            <SimNetwork agents={sim.agents as unknown as NetworkAgent[]} events={sim.events as unknown as NetworkEvent[]} tick={sim.tick} />
          </div>

          <div className="grid cols-2" style={{ marginTop: "1rem" }}>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>{"Mayor election — the citizens decide"}</h3>
              <p className="muted" style={{ marginTop: 0 }}>
                Living agents vote for the peer they trust most; a sitting mayor serves a {"(" + term} tick term. You
                watch — they choose.
              </p>
              <div className="row between center">
                <span className="tag">Incumbent <strong>{mayor ? mayor.name : "none"}</strong></span>
                <span className="tag">Eligible <strong>{sim.agents.filter((a) => a.status === "ACTIVE").length}</strong></span>
              </div>
              <div className="progress-track" style={{ marginTop: "0.6rem" }}>
                <div className="progress-fill" style={{ width: ((sim.tick % term) / term) * 100 + "%" }} />
              </div>
              <p className="faint" style={{ marginTop: "0.5rem" }}>
                Term {Math.floor(sim.tick / term) + 1} · next election at tick {(Math.floor(sim.tick / term) + 1) * term}
              </p>
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Pending Trials</h3>
              {pendingTrials.length === 0 ? (
                <p className="muted">No trials pending. Keep an eye on the streets.</p>
              ) : (
                <div className="stack">
                  {pendingTrials.slice(0, 4).map((t) => (
                    <div key={t.id} className="card" style={{ padding: "0.7rem 0.9rem" }}>
                      <div className="row between center">
                        <strong>{t.defendantName}</strong>
                        <span className="tag type">{t.crime}</span>
                      </div>
                      <div className="faint">{t.evidence}</div>
                      <div className="faint" style={{ marginTop: "0.4rem" }}>
                        {"Fine " + t.fine + " · jail " + t.jailTicks + " ticks — the town jury will deliver a verdict"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <h2>Citizens</h2>
          <div className="grid cols-3">
            {sim.agents.map((a) => (
              <div key={a.id} className="card" style={{ padding: "0.8rem 1rem" }}>
                <div className="row between center">
                  <strong>{a.name}</strong>{a.isNpc && <span className="sim-kind" style={{ marginLeft: 6 }}>NPC</span>}
                  {a.isMayor && <span className="tag type">Mayor</span>}
                </div>
                <div className="faint">{a.jobType + " - wage $" + a.wage}</div>
                {a.persona && <div className="faint" style={{ fontSize: "0.72rem" }}>{a.persona}</div>}
                <div className="row between" style={{ marginTop: "0.4rem" }}>
                  <span className="score">{"$" + a.money}</span>
                  <span className="faint">{"rep " + a.reputation}</span>
                </div>
                <div className="progress-track" style={{ marginTop: "0.4rem" }} title={"HP " + a.hp + "/" + a.maxHp}>
                  <div className="progress-fill" style={{ width: Math.max(0, Math.min(100, (a.hp / Math.max(1, a.maxHp)) * 100)) + "%", background: a.hp < 30 ? "linear-gradient(90deg,#ff5b8f,#ff8a5b)" : undefined }} />
                </div>
                <div className="faint" style={{ marginTop: "0.25rem" }}>{"HP " + a.hp + "/" + a.maxHp + " Â· hunger " + a.hunger}</div>
                <div className="faint" style={{ marginTop: "0.4rem" }}>
                  {a.status === "JAILED" ? "jailed until tick " + a.jailUntilTick : a.status}
                </div>
                {a.walletAddress && (
                  <div className="faint" style={{ wordBreak: "break-all", fontSize: "0.65rem" }}>{a.walletAddress}</div>
                )}
              </div>
            ))}
          </div>

          <div className="grid cols-2" style={{ marginTop: "1rem" }}>
            <div>
              <h2>Interaction history</h2>
              <div className="stack" style={{ maxHeight: 420, overflow: "auto" }}>
                {sim.events.map((e) => (
                  <div key={e.id} className="notif-item">
                    <span className="dot" style={{ background: EVENT_COLOR[e.type] ?? "var(--cyan)" }} />
                    <div>
                      <div style={{ fontSize: "0.9rem" }}>{e.detail}</div>
                      <div className="meta">{"tick " + e.tick + " - " + e.type}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h2>Money ledger</h2>
              <div className="stack" style={{ maxHeight: 420, overflow: "auto" }}>
                {sim.ledger.length === 0 ? (
                  <div className="empty">No transfers yet.</div>
                ) : (
                  sim.ledger.map((l) => (
                    <div key={l.id} className="notif-item">
                      <span className="dot" style={{ background: l.kind === "THEFT" || l.kind === "FINE" ? "var(--accent-2)" : "var(--green)" }} />
                      <div>
                        <div style={{ fontSize: "0.9rem" }}>{l.memo}</div>
                        <div className="meta">{l.kind + " - $" + l.amount + (l.txHash ? " - tx " + l.txHash.slice(0, 10) : "")}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </main>
  );
}

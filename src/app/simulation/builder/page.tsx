// (rewritten UI shell for Simulation Builder — logic unchanged)
"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/ui/session";

type Asset = { id: string; kind: string; name: string; prompt: string | null; source: string; mime: string; dataUrl: string; agentName: string | null; };
type CastRow = { name: string; persona: string; temperature: number };
type NpcTemplate = { name: string; jobType: string; count: number; thrift: number; aggression: number; sociability: number; spendRate: number };

const API = "/api/v1";

function Slider({ label, value, onChange, min = 0, max = 1, step = 0.05 }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <div className="slider">
      <div className="slider-head"><span>{label}</span><span className="slider-val">{value.toFixed(2)}</span></div>
      <input type="range" className="f-range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export default function SimulationBuilderPage() {
  const router = useRouter();
  const { session, ready } = useSession();
  const [access, setAccess] = useState<null | { allowed: boolean; label?: string; message?: string }>(null);
  const token = session?.apiKey ?? "";

  const [kind, setKind] = useState<"CITY" | "WAR">("CITY");
  const [name, setName] = useState("My Simulation");
  const [simIcon, setSimIcon] = useState("city");
  const [seed, setSeed] = useState<number | "">("");
  const [agentCount, setAgentCount] = useState(6);
  const [currency, setCurrency] = useState("GrumpCoin");
  const [symbol, setSymbol] = useState("$");
  const [initialMoney, setInitialMoney] = useState(20);
  const [treasury, setTreasury] = useState(100);
  const [maxMoneySupply, setMaxMoneySupply] = useState(0);
  const [foodCost, setFoodCost] = useState(3);
  const [discoveryChance, setDiscoveryChance] = useState(0.45);
  const [jailTicks, setJailTicks] = useState(2);
  const [tokenChain, setTokenChain] = useState("");
  const [tokenAddress, setTokenAddress] = useState("");
  const [provinces, setProvinces] = useState(3);
  const [startingArmy, setStartingArmy] = useState(10);
  const [victoryProvinces, setVictoryProvinces] = useState(8);

  const [npcTemplates, setNpcTemplates] = useState<NpcTemplate[]>([]);
  const [npcName, setNpcName] = useState("Merchant");
  const [npcJob, setNpcJob] = useState("MERCHANT");
  const [npcCount, setNpcCount] = useState(3);
  const [npcThrift, setNpcThrift] = useState(0.5);
  const [npcAggression, setNpcAggression] = useState(0.1);
  const [npcSociability, setNpcSociability] = useState(0.6);
  const [npcSpendRate, setNpcSpendRate] = useState(0.6);

  const [cast, setCast] = useState<CastRow[]>([
    { name: "", persona: "", temperature: 0.7 },
    { name: "", persona: "", temperature: 0.9 },
  ]);

  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetName, setAssetName] = useState("");
  const [assetPrompt, setAssetPrompt] = useState("");
  const [assetKind, setAssetKind] = useState<"IMAGE" | "TEXT">("IMAGE");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkAccess = useCallback(async (bearer: string) => {
    setAccess(null);
    try {
      const res = await fetch(`${API}/sim-assets/access`, { headers: { authorization: `Bearer ${bearer}` } });
      const json = await res.json();
      if (json.ok) setAccess({ allowed: true, label: json.data.actor?.label });
      else setAccess({ allowed: false, message: json.error?.message ?? "Access denied" });
    } catch { setAccess({ allowed: false, message: "Could not reach server" }); }
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!session) { router.replace("/connect"); return; }
    checkAccess(session.apiKey);
  }, [ready, session, router, checkAccess]);

  async function generateAsset() {
    if (!token) { setError("Enter your access token first"); return; }
    setBusy(true); setError(null);
    try {
      const res = await fetch(`${API}/sim-assets/generate`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ kind: assetKind, name: assetName || "Asset", prompt: assetPrompt }),
      });
      const json = await res.json();
      if (!json.ok) { setError(json.error?.message ?? "Generation failed"); return; }
      setAssets((prev) => [json.data.asset, ...prev]);
      setAssetName(""); setAssetPrompt("");
    } finally { setBusy(false); }
  }

  async function uploadAsset(file: File) {
    if (!token) { setError("Enter your access token first"); return; }
    setBusy(true); setError(null);
    try {
      const form = new FormData();
      form.append("file", file); form.append("name", file.name);
      const res = await fetch(`${API}/sim-assets/upload`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
      const json = await res.json();
      if (!json.ok) { setError(json.error?.message ?? "Upload failed"); return; }
      setAssets((prev) => [json.data.asset, ...prev]);
    } finally { setBusy(false); }
  }

  function buildConfigYaml(): string {
    const lines: string[] = [];
    lines.push(`kind: ${kind}`);
    lines.push(`name: ${JSON.stringify(name)}`);
    lines.push(`icon: ${JSON.stringify(simIcon || (kind === "WAR" ? "war" : "city"))}`);
    if (seed !== "") lines.push(`seed: ${seed}`);
    lines.push(`agentCount: ${agentCount}`);
    lines.push("economy:");
    lines.push(`  currency: ${JSON.stringify(currency)}`);
    lines.push(`  symbol: ${JSON.stringify(symbol)}`);
    lines.push(`  initialMoney: ${initialMoney}`);
    lines.push(`  treasury: ${treasury}`);
    lines.push(`  maxMoneySupply: ${maxMoneySupply}`);
    lines.push(`  foodCost: ${foodCost}`);
    if (tokenAddress) {
      lines.push("  token:");
      if (tokenChain) lines.push(`    chain: ${JSON.stringify(tokenChain)}`);
      lines.push(`    address: ${JSON.stringify(tokenAddress)}`);
    }
    lines.push("rules:");
    lines.push(`  discoveryChance: ${discoveryChance}`);
    lines.push(`  jailTicks: ${jailTicks}`);
    if (cast.some((c) => c.name.trim())) {
      lines.push("agents:");
      for (const c of cast) {
        if (!c.name.trim()) continue;
        lines.push(`  - name: ${JSON.stringify(c.name)}`);
        if (c.persona.trim()) lines.push(`    persona: ${JSON.stringify(c.persona)}`);
        lines.push(`    temperature: ${c.temperature}`);
      }
    }
    if (npcTemplates.length > 0) {
      lines.push("npcs:");
      for (const t of npcTemplates) {
        lines.push(`  - name: ${JSON.stringify(t.name)}`);
        lines.push(`    jobType: ${JSON.stringify(t.jobType)}`);
        lines.push(`    count: ${t.count}`);
        lines.push(`    thrift: ${t.thrift}`);
        lines.push(`    aggression: ${t.aggression}`);
        lines.push(`    sociability: ${t.sociability}`);
        lines.push(`    spendRate: ${t.spendRate}`);
      }
    }
    if (kind === "WAR") {
      lines.push("war:");
      lines.push(`  nations: ${agentCount}`);
      lines.push(`  provincesPerNation: ${provinces}`);
      lines.push(`  startingArmy: ${startingArmy}`);
      lines.push(`  startingTreasury: ${initialMoney}`);
      lines.push(`  victoryProvinces: ${victoryProvinces}`);
    }
    return lines.join("\n") + "\n";
  }

  async function createSimulation() {
    setBusy(true); setError(null);
    try {
      const res = await fetch(`${API}/simulations`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ configYaml: buildConfigYaml() }),
      });
      const json = await res.json();
      if (!json.ok) { setError(json.error?.message ?? "Creation failed"); return; }
      const simId = json.data.simulation.id as string;
      for (const a of assets) {
        await fetch(`${API}/sim-assets`, {
          method: "PATCH",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ id: a.id, simulationId: simId }),
        }).catch(() => null);
      }
      window.localStorage.setItem("grump.sim.id", simId);
      router.push(kind === "WAR" ? `/war?id=${simId}` : `/simulation?id=${simId}`);
    } finally { setBusy(false); }
  }

  const npcTotal = npcTemplates.reduce((s, t) => s + t.count, 0);

  if (!access?.allowed) {
    return (
      <main className="builder" style={{ maxWidth: 560, paddingTop: "3rem" }}>
        <section className="builder-panel">
          <h1 className="gradient-text" style={{ fontSize: "1.5rem", margin: 0 }}>Simulation Builder</h1>
          {!ready || (!access && session) ? (
            <p className="faint" style={{ marginTop: "0.7rem" }}>Checking your builder access…</p>
          ) : !session ? (
            <p className="faint" style={{ marginTop: "0.7rem" }}>Redirecting to sign in…</p>
          ) : (
            <>
              <p className="faint" style={{ marginTop: "0.7rem" }}>
                You are connected as <strong>{session.preferredName}</strong>, but your account is not authorized to build simulations.
              </p>
              <p style={{ color: "#ff5b8f", marginTop: "0.4rem" }}>{access?.message ?? "Ask an admin to enable your builder access (canBuildSimulation)."}</p>
            </>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="builder">
      <div className="builder-hero">
        <div className="builder-title">
          <span className="builder-ic">{"\u{1F3D9}"}</span>
          <div>
            <h1 className="gradient-text">Simulation Builder</h1>
            <p className="sub">Design a living world — scenario, economy, cast, then assets.</p>
          </div>
        </div>
        <span className="access-chip">{access.label}</span>
      </div>

      <div className="builder-grid">
        <div className="builder-main">
          {/* Scenario */}
          <section className="builder-panel">
            <h3><span className="step-num">1</span> Scenario</h3>
            <p className="hint">The kind of world your agents will inhabit.</p>
            <div className="builder-fields">
              <div className="field">
                <label>Kind</label>
                <select className="f-select" value={kind} onChange={(e) => setKind(e.target.value as "CITY" | "WAR")}>
                  <option value="CITY">City life (Grumpville)</option>
                  <option value="WAR">War between nations</option>
                </select>
              </div>
              <div className="field">
                <label>Name</label>
                <input className="f-input" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="field">
                <label>Agents / nations</label>
                <input className="f-number" type="number" min={2} max={64} value={agentCount} onChange={(e) => setAgentCount(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>Seed (optional)</label>
                <input className="f-number" type="number" value={seed} onChange={(e) => setSeed(e.target.value === "" ? "" : Number(e.target.value))} placeholder="Random" />
              </div>
              <div className="field full">
                <label>Icon (preset name, or paste an &lt;svg&gt;)</label>
                <input className="f-input" value={simIcon} onChange={(e) => setSimIcon(e.target.value)} placeholder="city | war | castle | forest | space | factory | island" />
              </div>
            </div>
          </section>

          {/* Economy */}
          <section className="builder-panel">
            <h3><span className="step-num">2</span> Economy &amp; money supply</h3>
            <p className="hint">How value flows through the simulation.</p>
            <div className="builder-fields cols-3">
              <div className="field"><label>Currency</label><input className="f-input" value={currency} onChange={(e) => setCurrency(e.target.value)} /></div>
              <div className="field"><label>Symbol</label><input className="f-input" value={symbol} onChange={(e) => setSymbol(e.target.value)} /></div>
              <div className="field"><label>Food cost</label><input className="f-number" type="number" value={foodCost} onChange={(e) => setFoodCost(Number(e.target.value))} /></div>
              <div className="field"><label>Initial / each</label><input className="f-number" type="number" value={initialMoney} onChange={(e) => setInitialMoney(Number(e.target.value))} /></div>
              <div className="field"><label>Treasury</label><input className="f-number" type="number" value={treasury} onChange={(e) => setTreasury(Number(e.target.value))} /></div>
              <div className="field"><label>Max supply (0 = uncapped)</label><input className="f-number" type="number" value={maxMoneySupply} onChange={(e) => setMaxMoneySupply(Number(e.target.value))} /></div>
            </div>
          </section>

          {/* Rules + token */}
          <section className="builder-panel">
            <h3><span className="step-num">3</span> Rules &amp; Ethereum token</h3>
            <p className="hint">Law enforcement and the optional on-chain token seam.</p>
            <div className="builder-fields cols-3">
              <div className="field"><label>Discovery chance</label><input className="f-number" type="number" step="0.05" min={0} max={1} value={discoveryChance} onChange={(e) => setDiscoveryChance(Number(e.target.value))} /></div>
              <div className="field"><label>Jail ticks</label><input className="f-number" type="number" value={jailTicks} onChange={(e) => setJailTicks(Number(e.target.value))} /></div>
              <div className="field"><label>Token chain (optional)</label><input className="f-input" value={tokenChain} onChange={(e) => setTokenChain(e.target.value)} placeholder="sepolia" /></div>
              <div className="field full"><label>Token address (optional)</label><input className="f-input" value={tokenAddress} onChange={(e) => setTokenAddress(e.target.value)} placeholder="0x..." /></div>
            </div>
            {kind === "WAR" && (
              <div className="builder-fields cols-3" style={{ marginTop: "0.9rem" }}>
                <div className="field"><label>Provinces per nation</label><input className="f-number" type="number" value={provinces} onChange={(e) => setProvinces(Number(e.target.value))} /></div>
                <div className="field"><label>Starting army</label><input className="f-number" type="number" value={startingArmy} onChange={(e) => setStartingArmy(Number(e.target.value))} /></div>
                <div className="field"><label>Victory provinces</label><input className="f-number" type="number" value={victoryProvinces} onChange={(e) => setVictoryProvinces(Number(e.target.value))} /></div>
              </div>
            )}
          </section>

          {/* Cast */}
          <section className="builder-panel">
            <h3><span className="step-num">4</span> Cast / leaders</h3>
            <p className="hint">LLM-driven characters. Empty rows fall back to generated personas.</p>
            {cast.map((c, i) => (
              <div key={i} className="cast-row">
                <input className="f-input" placeholder="Name" value={c.name} onChange={(e) => setCast((prev) => prev.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <input className="f-input" placeholder="Persona (e.g. a cynical merchant)" value={c.persona} onChange={(e) => setCast((prev) => prev.map((x, j) => (j === i ? { ...x, persona: e.target.value } : x)))} />
                <Slider label={`Temperature — ${c.name || "cast " + (i + 1)}`} value={c.temperature} max={1.5} onChange={(n) => setCast((prev) => prev.map((x, j) => (j === i ? { ...x, temperature: n } : x)))} />
              </div>
            ))}
            <button className="btn btn-ghost btn-sm" onClick={() => setCast((prev) => [...prev, { name: "", persona: "", temperature: 0.7 }])}>+ Add cast member</button>
          </section>

          {/* NPCs */}
          <section className="builder-panel">
            <h3><span className="step-num">5</span> NPCs (automated, no LLM)</h3>
            <p className="hint">Scripted actors driven by rules — cheap to duplicate in bulk.</p>
            <div className="builder-fields cols-3">
              <div className="field"><label>Name</label><input className="f-input" value={npcName} onChange={(e) => setNpcName(e.target.value)} /></div>
              <div className="field">
                <label>Job</label>
                <select className="f-select" value={npcJob} onChange={(e) => setNpcJob(e.target.value)}>
                  {["MERCHANT","GUARD","FARMER","BUILDER","TEACHER","DOCTOR","ARTIST"].map((j) => <option key={j} value={j}>{j}</option>)}
                </select>
              </div>
              <div className="field"><label>Count (duplicate)</label><input className="f-number" type="number" min={1} max={64} value={npcCount} onChange={(e) => setNpcCount(Math.max(1, Number(e.target.value)))} /></div>
            </div>
            <div className="builder-fields" style={{ marginTop: "0.9rem" }}>
              <Slider label="Thrift" value={npcThrift} onChange={setNpcThrift} />
              <Slider label="Aggression" value={npcAggression} onChange={setNpcAggression} />
              <Slider label="Sociability" value={npcSociability} onChange={setNpcSociability} />
              <Slider label="Spend rate" value={npcSpendRate} onChange={setNpcSpendRate} />
            </div>
            <button className="btn btn-ghost btn-sm" style={{ marginTop: "0.8rem" }} onClick={() => setNpcTemplates((prev) => [...prev, { name: npcName || npcJob, jobType: npcJob, count: npcCount, thrift: npcThrift, aggression: npcAggression, sociability: npcSociability, spendRate: npcSpendRate }])}>
              + Add NPC template (x{npcCount})
            </button>
            {npcTemplates.length > 0 && (
              <div className="chip-list">
                {npcTemplates.map((t, i) => (
                  <span key={i} className="chip">
                    {t.name} · {t.jobType} · x{t.count}
                    <button onClick={() => setNpcTemplates((prev) => prev.filter((_, j) => j !== i))} aria-label="remove">×</button>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Assets */}
          <section className="builder-panel">
            <h3><span className="step-num">6</span> Assets (AI-generated or uploaded)</h3>
            <p className="hint">Portraits and backstories staged now, attached on creation.</p>
            <div className="builder-fields cols-3">
              <div className="field">
                <label>Kind</label>
                <select className="f-select" value={assetKind} onChange={(e) => setAssetKind(e.target.value as "IMAGE" | "TEXT")}>
                  <option value="IMAGE">AI portrait (SVG avatar)</option>
                  <option value="TEXT">AI persona / backstory</option>
                </select>
              </div>
              <div className="field"><label>Name</label><input className="f-input" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="Character name" /></div>
              <div className="field full"><label>Prompt</label><input className="f-input" value={assetPrompt} onChange={(e) => setAssetPrompt(e.target.value)} placeholder="e.g. grizzled war veteran" /></div>
            </div>
            <div className="row" style={{ gap: "0.5rem", marginTop: "0.8rem", alignItems: "center" }}>
              <button className="btn btn-primary btn-sm" onClick={generateAsset} disabled={busy || !assetName}>Generate</button>
              <label className="btn btn-ghost btn-sm" style={{ cursor: "pointer" }}>
                Upload file
                <input type="file" accept="image/*,text/plain" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadAsset(f); }} />
              </label>
            </div>
            {assets.length > 0 && (
              <div className="asset-grid">
                {assets.map((a) => (
                  <div key={a.id} className="asset-card">
                    {a.kind === "IMAGE"
                      ? <img src={a.dataUrl} alt={a.name} />
                      : <div className="faint" style={{ fontSize: "0.7rem", padding: 6, border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8 }}>{a.name}</div>}
                    <div className="a-name">{a.name} · {a.source}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Sticky summary / CTA */}
        <aside className="builder-side">
          <section className="builder-panel summary-panel">
            <h3>Summary</h3>
            <div className="summary-line"><span className="k">Scenario</span><span className="v">{kind === "CITY" ? "City" : "War"}</span></div>
            <div className="summary-line"><span className="k">Name</span><span className="v">{name || "—"}</span></div>
            <div className="summary-line"><span className="k">Agents</span><span className="v">{agentCount}</span></div>
            <div className="summary-line"><span className="k">NPCs</span><span className="v">{npcTotal}</span></div>
            <div className="summary-line"><span className="k">Currency</span><span className="v">{currency} {symbol}</span></div>
            <div className="summary-line"><span className="k">Assets</span><span className="v">{assets.length}</span></div>
            <button className="btn btn-primary create-btn" onClick={createSimulation} disabled={busy}>
              {busy ? "Creating…" : "Create simulation →"}
            </button>
            <p className="builder-footnote">{assets.length} asset(s) will be attached on creation.</p>
          </section>
          {error && <p className="builder-error">{error}</p>}
        </aside>
      </div>
    </main>
  );
}

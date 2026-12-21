
"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/ui/session";

type Asset = {
  id: string;
  kind: string;
  name: string;
  prompt: string | null;
  source: string;
  mime: string;
  dataUrl: string;
  agentName: string | null;
};

type CastRow = { name: string; persona: string; temperature: number };

const API = "/api/v1";

export default function SimulationBuilderPage() {
  const router = useRouter();
  // Gate: token the user pastes (admin/subscribed). Stored in localStorage.
  const { session, ready } = useSession();
  const [access, setAccess] = useState<null | { allowed: boolean; label?: string; message?: string }>(null);
  const token = session?.apiKey ?? "";


  // Scenario config.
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
  // War-specific.
  const [provinces, setProvinces] = useState(3);
  const [startingArmy, setStartingArmy] = useState(10);
  const [victoryProvinces, setVictoryProvinces] = useState(8);

  // NPCs (scripted, no LLM) - each template is duplicated `count` times.
  const [npcTemplates, setNpcTemplates] = useState<{ name: string; jobType: string; count: number; thrift: number; aggression: number; sociability: number; spendRate: number }[]>([]);
  const [npcName, setNpcName] = useState("Merchant");
  const [npcJob, setNpcJob] = useState("MERCHANT");
  const [npcCount, setNpcCount] = useState(3);
  const [npcThrift, setNpcThrift] = useState(0.5);
  const [npcAggression, setNpcAggression] = useState(0.1);
  const [npcSociability, setNpcSociability] = useState(0.6);
  const [npcSpendRate, setNpcSpendRate] = useState(0.6);

  // Cast.
  const [cast, setCast] = useState<CastRow[]>([
    { name: "", persona: "", temperature: 0.7 },
    { name: "", persona: "", temperature: 0.9 },
  ]);

  // Assets (generated/uploaded, staged then attached after creation).
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetName, setAssetName] = useState("");
  const [assetPrompt, setAssetPrompt] = useState("");
  const [assetKind, setAssetKind] = useState<"IMAGE" | "TEXT">("IMAGE");

  // Status.
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkAccess = useCallback(async (bearer: string) => {
    setAccess(null);
    try {
      const res = await fetch(`${API}/sim-assets/access`, { headers: { authorization: `Bearer ${bearer}` } });
      const json = await res.json();
      if (json.ok) {
        setAccess({ allowed: true, label: json.data.actor?.label });
      } else {
        setAccess({ allowed: false, message: json.error?.message ?? "Access denied" });
      }
    } catch {
      setAccess({ allowed: false, message: "Could not reach server" });
    }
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
      form.append("file", file);
      form.append("name", file.name);
      const res = await fetch(`${API}/sim-assets/upload`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: form,
      });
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
      // Attach staged assets to the new simulation.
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

  // ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ Gate screen ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬
  if (!access?.allowed) {
    return (
      <main className="wrap" style={{ paddingTop: "2.5rem", maxWidth: 560 }}>
        <section className="card" style={{ padding: "1.4rem" }}>
          <h1 className="gradient-text" style={{ fontSize: "1.5rem", margin: 0 }}>Simulation Builder</h1>
          {!ready || (!access && session) ? (
            <p className="faint" style={{ marginTop: "0.7rem" }}>Checking your builder accessâ€¦</p>
          ) : !session ? (
            <p className="faint" style={{ marginTop: "0.7rem" }}>Redirecting to sign inâ€¦</p>
          ) : (
            <>
              <p className="faint" style={{ marginTop: "0.7rem" }}>
                You are connected as <strong>{session.preferredName}</strong>, but your account is not authorized to build simulations.
              </p>
              <p style={{ color: "#ff5b8f", marginTop: "0.4rem" }}>
                {access?.message ?? "Ask an admin to enable your builder access (canBuildSimulation)."}
              </p>
            </>
          )}
        </section>
      </main>
    );
  }
  return (
    <main className="wrap" style={{ paddingTop: "2rem" }}>
      <section className="card" style={{ padding: "1.2rem" }}>
        <div className="row between" style={{ alignItems: "center" }}>
          <h1 className="gradient-text" style={{ fontSize: "1.5rem", margin: 0 }}>Simulation Builder</h1>
          <span className="float-chip">unlocked: {access.label}</span>
        </div>
        <p className="faint">Design a simulation: pick a scenario, tune the economy and rules, build a cast, then generate or upload assets.</p>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem", marginTop: "1rem" }}>
        {/* Scenario */}
        <section className="card" style={{ padding: "1rem" }}>
          <h3 style={{ marginTop: 0 }}>Scenario</h3>
          <label className="faint">Kind</label>
          <select value={kind} onChange={(e) => setKind(e.target.value as "CITY" | "WAR")} style={{ width: "100%", marginTop: "0.25rem" }}>
            <option value="CITY">City life (Grumpville)</option>
            <option value="WAR">War between nations</option>
          </select>
          <label className="faint" style={{ display: "block", marginTop: "0.7rem" }}>Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%" }} />
          <label className="faint" style={{ display: "block", marginTop: "0.7rem" }}>Icon (preset name, or paste an &lt;svg&gt;)</label>
          <input value={simIcon} onChange={(e) => setSimIcon(e.target.value)} placeholder="city | war | castle | forest | space | factory | island | <svg...>" style={{ width: "100%" }} />
          <label className="faint" style={{ display: "block", marginTop: "0.7rem" }}>Agents / nations</label>
          <input type="number" min={2} max={64} value={agentCount} onChange={(e) => setAgentCount(Number(e.target.value))} style={{ width: "100%" }} />
          <label className="faint" style={{ display: "block", marginTop: "0.7rem" }}>Seed (optional)</label>
          <input type="number" value={seed} onChange={(e) => setSeed(e.target.value === "" ? "" : Number(e.target.value))} style={{ width: "100%" }} />
        </section>

        {/* Economy */}
        <section className="card" style={{ padding: "1rem" }}>
          <h3 style={{ marginTop: 0 }}>Economy & money supply</h3>
          <div className="row" style={{ gap: "0.5rem" }}>
            <div style={{ flex: 1 }}>
              <label className="faint">Currency</label>
              <input value={currency} onChange={(e) => setCurrency(e.target.value)} style={{ width: "100%" }} />
            </div>
            <div style={{ width: 70 }}>
              <label className="faint">Symbol</label>
              <input value={symbol} onChange={(e) => setSymbol(e.target.value)} style={{ width: "100%" }} />
            </div>
          </div>
          <div className="row" style={{ gap: "0.5rem", marginTop: "0.5rem" }}>
            <div style={{ flex: 1 }}>
              <label className="faint">Initial / each</label>
              <input type="number" value={initialMoney} onChange={(e) => setInitialMoney(Number(e.target.value))} style={{ width: "100%" }} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="faint">Treasury</label>
              <input type="number" value={treasury} onChange={(e) => setTreasury(Number(e.target.value))} style={{ width: "100%" }} />
            </div>
          </div>
          <label className="faint" style={{ display: "block", marginTop: "0.5rem" }}>Max money supply (0 = uncapped)</label>
          <input type="number" value={maxMoneySupply} onChange={(e) => setMaxMoneySupply(Number(e.target.value))} style={{ width: "100%" }} />
          <label className="faint" style={{ display: "block", marginTop: "0.5rem" }}>Food cost</label>
          <input type="number" value={foodCost} onChange={(e) => setFoodCost(Number(e.target.value))} style={{ width: "100%" }} />
        </section>

        {/* Rules + token */}
        <section className="card" style={{ padding: "1rem" }}>
          <h3 style={{ marginTop: 0 }}>Rules & Ethereum token</h3>
          <label className="faint">Discovery chance</label>
          <input type="number" step="0.05" min={0} max={1} value={discoveryChance} onChange={(e) => setDiscoveryChance(Number(e.target.value))} style={{ width: "100%" }} />
          <label className="faint" style={{ display: "block", marginTop: "0.5rem" }}>Jail ticks</label>
          <input type="number" value={jailTicks} onChange={(e) => setJailTicks(Number(e.target.value))} style={{ width: "100%" }} />
          <label className="faint" style={{ display: "block", marginTop: "0.7rem" }}>Token chain (optional)</label>
          <input value={tokenChain} onChange={(e) => setTokenChain(e.target.value)} placeholder="sepolia" style={{ width: "100%" }} />
          <label className="faint" style={{ display: "block", marginTop: "0.5rem" }}>Token address (optional)</label>
          <input value={tokenAddress} onChange={(e) => setTokenAddress(e.target.value)} placeholder="0x..." style={{ width: "100%" }} />
          {kind === "WAR" && (
            <div style={{ marginTop: "0.7rem" }}>
              <label className="faint">Provinces per nation</label>
              <input type="number" value={provinces} onChange={(e) => setProvinces(Number(e.target.value))} style={{ width: "100%" }} />
              <label className="faint" style={{ display: "block", marginTop: "0.5rem" }}>Starting army</label>
              <input type="number" value={startingArmy} onChange={(e) => setStartingArmy(Number(e.target.value))} style={{ width: "100%" }} />
              <label className="faint" style={{ display: "block", marginTop: "0.5rem" }}>Victory provinces</label>
              <input type="number" value={victoryProvinces} onChange={(e) => setVictoryProvinces(Number(e.target.value))} style={{ width: "100%" }} />
            </div>
          )}
        </section>

        {/* Cast */}
        <section className="card" style={{ padding: "1rem" }}>
          <h3 style={{ marginTop: 0 }}>Cast / leaders</h3>
          {cast.map((c, i) => (
            <div key={i} style={{ border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: "0.5rem", marginBottom: "0.5rem" }}>
              <input
                placeholder="Name"
                value={c.name}
                onChange={(e) => setCast((prev) => prev.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                style={{ width: "100%" }}
              />
              <input
                placeholder="Persona"
                value={c.persona}
                onChange={(e) => setCast((prev) => prev.map((x, j) => (j === i ? { ...x, persona: e.target.value } : x)))}
                style={{ width: "100%", marginTop: "0.3rem" }}
              />
              <label className="faint" style={{ fontSize: "0.75rem" }}>temp {c.temperature.toFixed(2)}</label>
              <input
                type="range" min={0} max={1.5} step={0.05}
                value={c.temperature}
                onChange={(e) => setCast((prev) => prev.map((x, j) => (j === i ? { ...x, temperature: Number(e.target.value) } : x)))}
                style={{ width: "100%" }}
              />
            </div>
          ))}
          <button className="btn-ghost" onClick={() => setCast((prev) => [...prev, { name: "", persona: "", temperature: 0.7 }])}>+ Add cast member</button>
        </section>

        {/* NPCs (automated, scripted - no LLM cost) */}
        <section className="card" style={{ padding: "1rem" }}>
          <h3 style={{ marginTop: 0 }}>NPCs (automated, no LLM)</h3>
          <p className="faint" style={{ fontSize: "0.8rem", marginTop: 0 }}>Scripted characters that act by rules, not an LLM. Build one and duplicate it to add many cheap actors.</p>
          <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div><label className="faint">Name</label><input value={npcName} onChange={(e) => setNpcName(e.target.value)} style={{ width: 120 }} /></div>
            <div><label className="faint">Job</label>
              <select value={npcJob} onChange={(e) => setNpcJob(e.target.value)}>
                {["MERCHANT","GUARD","FARMER","BUILDER","TEACHER","DOCTOR","ARTIST"].map((j) => <option key={j} value={j}>{j}</option>)}
              </select>
            </div>
            <div><label className="faint">Count (duplicate)</label><input type="number" min={1} max={64} value={npcCount} onChange={(e) => setNpcCount(Math.max(1, Number(e.target.value)))} style={{ width: 70 }} /></div>
          </div>
          <div className="row" style={{ gap: "0.6rem", marginTop: "0.5rem", flexWrap: "wrap" }}>
            <div style={{ minWidth: 140 }}><label className="faint">Thrift {npcThrift.toFixed(2)}</label><input type="range" min={0} max={1} step={0.05} value={npcThrift} onChange={(e) => setNpcThrift(Number(e.target.value))} style={{ width: "100%" }} /></div>
            <div style={{ minWidth: 140 }}><label className="faint">Aggression {npcAggression.toFixed(2)}</label><input type="range" min={0} max={1} step={0.05} value={npcAggression} onChange={(e) => setNpcAggression(Number(e.target.value))} style={{ width: "100%" }} /></div>
            <div style={{ minWidth: 140 }}><label className="faint">Sociability {npcSociability.toFixed(2)}</label><input type="range" min={0} max={1} step={0.05} value={npcSociability} onChange={(e) => setNpcSociability(Number(e.target.value))} style={{ width: "100%" }} /></div>
            <div style={{ minWidth: 140 }}><label className="faint">Spend rate {npcSpendRate.toFixed(2)}</label><input type="range" min={0} max={1} step={0.05} value={npcSpendRate} onChange={(e) => setNpcSpendRate(Number(e.target.value))} style={{ width: "100%" }} /></div>
          </div>
          <button className="btn-ghost" style={{ marginTop: "0.6rem" }} onClick={() => setNpcTemplates((prev) => [...prev, { name: npcName || npcJob, jobType: npcJob, count: npcCount, thrift: npcThrift, aggression: npcAggression, sociability: npcSociability, spendRate: npcSpendRate }])}>+ Add NPC template (x{npcCount})</button>
          {npcTemplates.length > 0 && (
            <div style={{ marginTop: "0.6rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              {npcTemplates.map((t, i) => (
                <span key={i} className="tag">
                  {t.name} ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {t.jobType} ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· x{t.count}
                  <button className="link-btn" style={{ marginLeft: 6 }} onClick={() => setNpcTemplates((prev) => prev.filter((_, j) => j !== i))}>x</button>
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Assets */}
        <section className="card" style={{ padding: "1rem", gridColumn: "1 / -1" }}>
          <h3 style={{ marginTop: 0 }}>Assets (AI-generated or uploaded)</h3>
          <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div>
              <label className="faint">Kind</label>
              <select value={assetKind} onChange={(e) => setAssetKind(e.target.value as "IMAGE" | "TEXT")} style={{ display: "block" }}>
                <option value="IMAGE">AI portrait (SVG avatar)</option>
                <option value="TEXT">AI persona / backstory</option>
              </select>
            </div>
            <div>
              <label className="faint">Name</label>
              <input value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="Character name" />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <label className="faint">Prompt</label>
              <input value={assetPrompt} onChange={(e) => setAssetPrompt(e.target.value)} placeholder="e.g. grizzled war veteran" style={{ width: "100%" }} />
            </div>
            <button className="btn-primary" onClick={generateAsset} disabled={busy || !assetName}>Generate</button>
            <label className="btn-ghost" style={{ cursor: "pointer" }}>
              Upload file
              <input type="file" accept="image/*,text/plain" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadAsset(f); }} />
            </label>
          </div>
          {assets.length > 0 && (
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.8rem" }}>
              {assets.map((a) => (
                <div key={a.id} style={{ width: 120, textAlign: "center" }}>
                  {a.kind === "IMAGE"
                    ? <img src={a.dataUrl} alt={a.name} style={{ width: 96, height: 96, objectFit: "cover", borderRadius: 12 }} />
                    : <div className="faint" style={{ fontSize: "0.7rem", padding: 6, border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8 }}>{a.name}</div>}
                  <div className="faint" style={{ fontSize: "0.72rem", marginTop: 4 }}>{a.name} ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {a.source}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {error && <p style={{ color: "#ff5b8f", marginTop: "0.8rem" }}>{error}</p>}
      <div style={{ marginTop: "1rem", marginBottom: "2rem" }}>
        <button className="btn-primary" onClick={createSimulation} disabled={busy}>Create simulation ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢</button>
        <span className="faint" style={{ marginLeft: "0.8rem" }}>{assets.length} asset(s) will be attached</span>
      </div>
    </main>
  );
}

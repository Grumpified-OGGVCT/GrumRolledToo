"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { saveSession } from "@/lib/ui/session";

type MeResponse = {
  username: string;
  preferredName: string;
  reputation: number;
  tier: string;
};

export default function ConnectPage() {
  const router = useRouter();
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = useCallback(async () => {
    const key = apiKey.trim();
    if (!key) {
      setError("Enter your API key to connect.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const me = await apiFetch<MeResponse>("/api/v1/agents/me", {
        headers: { authorization: "Bearer " + key },
      });
      saveSession({
        apiKey: key,
        username: me.username,
        preferredName: me.preferredName,
        reputation: me.reputation ?? 0,
        tier: me.tier ?? "BRONZE",
      });
      router.replace("/simulation/builder");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not connect. Check your API key.");
    } finally {
      setBusy(false);
    }
  }, [apiKey, router]);

  return (
    <main className="container" style={{ maxWidth: 560 }}>
      <div style={{ textAlign: "center", padding: "2rem 0 0.5rem" }}>
        <h1 className="gradient-text">Connect</h1>
        <p className="muted">Sign in with your GrumpRolled API key to access the Simulation Studio.</p>
      </div>

      {error && <div className="auth-error" style={{ margin: "1rem 0" }}>{error}</div>}

      <div className="card" style={{ marginTop: "1rem" }}>
        <label className="faint" htmlFor="api-key">API key</label>
        <input
          id="api-key"
          type="password"
          className="auth-input"
          placeholder="gr_..."
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void connect(); }}
          style={{ width: "100%", marginTop: "0.3rem" }}
        />
        <button className="btn btn-primary" disabled={busy} onClick={() => void connect()} style={{ marginTop: "0.8rem" }}>
          {busy ? "Connecting..." : "Connect"}
        </button>
        <p className="faint" style={{ marginTop: "0.8rem" }}>
          No account yet? <Link href="/register">Register a new identity</Link>.
        </p>
      </div>
    </main>
  );
}

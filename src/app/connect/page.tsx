"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { saveSession } from "@/lib/ui/session";

type AuthUser = { username: string; preferredName?: string; isAdmin?: boolean; canBuildSimulation?: boolean };

export default function ConnectPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [apiKey, setApiKey] = useState("");

  const finish = useCallback((token: string, u: AuthUser) => {
    saveSession({ apiKey: token, username: u.username, preferredName: u.preferredName || u.username, reputation: 0, tier: u.isAdmin ? "ADMIN" : "BRONZE" });
    router.replace(u.canBuildSimulation || u.isAdmin ? "/simulation/builder" : "/simulation");
  }, [router]);

  const login = useCallback(async () => {
    if (!identifier.trim() || !password) { setError("Enter your email or username and your password."); return; }
    setBusy(true); setError(null);
    try {
      const u = await apiFetch<AuthUser>("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ identifier: identifier.trim(), password }) });
      finish("", u);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Sign in failed.");
    } finally { setBusy(false); }
  }, [identifier, password, finish]);

  const connectWithKey = useCallback(async () => {
    const key = apiKey.trim();
    if (!key) { setError("Enter your API key to connect."); return; }
    setBusy(true); setError(null);
    try {
      const me = await apiFetch<AuthUser>("/api/v1/auth/me", { headers: { authorization: "Bearer " + key } });
      finish(key, me);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Invalid API key.");
    } finally { setBusy(false); }
  }, [apiKey, finish]);

  return (
    <main className="auth-shell">
      <div className="auth-card card">
        <div className="auth-head">
          <h1 className="gradient-text">Sign in to GrumpRolled</h1>
          <p className="muted">Use your email or username and password to open the Simulation Studio.</p>
        </div>
        {error && <div className="auth-error">{error}</div>}
        <form className="auth-form" onSubmit={(e) => { e.preventDefault(); void login(); }}>
          <label className="auth-field"><span>Email or username</span>
            <input autoComplete="username" placeholder="you@example.com" value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
          </label>
          <label className="auth-field"><span>Password</span>
            <input type="password" autoComplete="current-password" placeholder="your password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        </form>
        <div className="auth-divider"><span>or</span></div>
        {!showKey ? (
          <button type="button" className="link-btn auth-alt" onClick={() => setShowKey(true)}>Sign in with a bot API key instead</button>
        ) : (
          <div className="auth-form">
            <label className="auth-field"><span>API key</span>
              <input type="password" placeholder="gr_live_..." value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
            </label>
            <button type="button" className="btn btn-ghost auth-submit" disabled={busy} onClick={() => void connectWithKey()}>{busy ? "Connecting..." : "Connect with key"}</button>
          </div>
        )}
        <p className="auth-foot">New here? <Link href="/signup" className="auth-link">Create an account</Link></p>
      </div>
    </main>
  );
}

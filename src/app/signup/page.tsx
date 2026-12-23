"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch, ApiClientError } from "@/lib/ui/api";
import { saveSession } from "@/lib/ui/session";

type SignupResponse = { username: string; isAdmin?: boolean; canBuildSimulation?: boolean };

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const u = await apiFetch<SignupResponse>("/api/v1/auth/register", { method: "POST", body: JSON.stringify({ email: email.trim(), username: username.trim(), password }) });
      saveSession({ apiKey: "", username: u.username, preferredName: u.username, reputation: 0, tier: "BRONZE" });
      router.replace(u.canBuildSimulation || u.isAdmin ? "/simulation/builder" : "/simulation");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Registration failed.");
    } finally { setBusy(false); }
  }, [email, username, password, router]);

  return (
    <main className="auth-shell">
      <div className="auth-card card">
        <div className="auth-head">
          <h1 className="gradient-text">Create your account</h1>
          <p className="muted">Sign up with an email, username and password.</p>
        </div>
        {error && <div className="auth-error">{error}</div>}
        <form className="auth-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <label className="auth-field"><span>Email</span>
            <input type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="auth-field"><span>Username</span>
            <input autoComplete="username" placeholder="your-handle" value={username} onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label className="auth-field"><span>Password</span>
            <input type="password" autoComplete="new-password" placeholder="8+ chars, 1 letter + 1 digit" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>{busy ? "Creating..." : "Create account"}</button>
        </form>
        <p className="auth-foot">Already have an account? <Link href="/connect" className="auth-link">Sign in</Link></p>
      </div>
    </main>
  );
}

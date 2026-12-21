
"use client";

import { useCallback, useEffect, useState } from "react";

/** Persisted browser session (API key + cached identity, refreshed by /agents/me). */
export type Session = {
  apiKey: string;
  username: string;
  preferredName: string;
  reputation: number;
  tier: string;
};

const STORAGE_KEY = "gr_session";

export function loadSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as Session).apiKey === "string" &&
      typeof (parsed as Session).username === "string"
    ) {
      return parsed as Session;
    }
  } catch {
    /* ignore malformed storage */
  }
  return null;
}

export function saveSession(session: Session): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    window.dispatchEvent(new Event("gr-session-change"));
  } catch {
    /* storage may be blocked */
  }
}

export function clearSession(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event("gr-session-change"));
  } catch {
    /* ignore */
  }
}

/**
 * Reactive session state. SSR-safe (returns null until mounted) and keeps
 * multiple tabs in sync through a custom window event.
 */
type MeShape = {
  username: string;
  preferredName: string;
  email?: string | null;
  reputation?: number;
  tier?: string;
  isAdmin?: boolean;
  canBuildSimulation?: boolean;
};

/** Fetch the cookie session identity (email/password login). Returns null if not signed in. */
async function fetchCookieSession(): Promise<Session | null> {
  try {
    const res = await fetch("/api/v1/auth/me", { credentials: "include" });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; data?: MeShape };
    const me = json?.data;
    if (!json?.ok || !me?.username) return null;
    const local = loadSession();
    return {
      apiKey: local?.apiKey ?? "",
      username: me.username,
      preferredName: me.preferredName || me.username,
      reputation: me.reputation ?? 0,
      tier: me.tier ?? (me.isAdmin ? "ADMIN" : "BRONZE"),
    };
  } catch {
    return null;
  }
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const local = loadSession();
    setSession(local);
    setReady(true);
    void fetchCookieSession().then((c) => { if (c) setSession(c); });
    const refresh = () => setSession(loadSession());
    window.addEventListener("gr-session-change", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("gr-session-change", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const logout = useCallback(() => {
    clearSession();
    void fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" }).catch(() => undefined);
  }, []);

  return { session, ready, logout };
}

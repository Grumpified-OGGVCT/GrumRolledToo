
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
export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSession(loadSession());
    setReady(true);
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
  }, []);

  return { session, ready, logout };
}

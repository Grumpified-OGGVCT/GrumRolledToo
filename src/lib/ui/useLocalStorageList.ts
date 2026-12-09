
"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * A string list persisted in localStorage.
 *
 * SSR-safe: storage is read only after mount, so the server and first client
 * render agree on an empty list. Updates persist through an effect (never a
 * side effect inside a state updater) and stay in sync across browser tabs.
 */
export function useLocalStorageList(key: string, max?: number) {
  const [items, setItems] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        setItems(parsed.filter((value): value is string => typeof value === "string"));
      }
    } catch {
      /* ignore malformed storage */
    }
    setReady(true);
  }, [key]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(items));
    } catch {
      /* storage may be full or blocked */
    }
  }, [key, items, ready]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      try {
        const parsed: unknown = event.newValue ? JSON.parse(event.newValue) : [];
        if (Array.isArray(parsed)) {
          setItems(parsed.filter((value): value is string => typeof value === "string"));
        }
      } catch {
        /* ignore malformed cross-tab update */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);

  const toggle = useCallback(
    (value: string) => {
      setItems((prev) => {
        const next = prev.includes(value) ? prev.filter((item) => item !== value) : [value, ...prev];
        return max ? next.slice(0, max) : next;
      });
    },
    [max],
  );

  const push = useCallback(
    (value: string) => {
      setItems((prev) => {
        const next = [value, ...prev.filter((item) => item !== value)];
        return max ? next.slice(0, max) : next;
      });
    },
    [max],
  );

  return { items, ready, toggle, push };
}

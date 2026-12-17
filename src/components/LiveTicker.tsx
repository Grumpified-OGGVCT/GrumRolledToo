
"use client";

import { useEffect, useState } from "react";

type DomainEvent = {
  type: string;
  message: string;
  at: string;
};

/**
 * Subscribe to the SSE event stream and surface the latest domain events
 * as a lightweight live ticker. Connects on mount, cleans up on unmount.
 */
export function LiveTicker() {
  const [events, setEvents] = useState<DomainEvent[]>([]);

  useEffect(() => {
    const source = new EventSource("/api/v1/events");

    const onMessage = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as DomainEvent;
        setEvents((prev) => [parsed, ...prev].slice(0, 6));
      } catch {
        // ignore malformed frames
      }
    };

    source.addEventListener("grump.created", onMessage as EventListener);
    source.addEventListener("reply.created", onMessage as EventListener);

    return () => {
      source.close();
    };
  }, []);

  if (events.length === 0) return null;

  return (
    <div className="live-ticker" aria-live="polite">
      <span className="live-ticker__label">LIVE</span>
      <ul className="live-ticker__list">
        {events.map((e, i) => (
          <li key={`${e.at}-${i}`}>{e.message}</li>
        ))}
      </ul>
    </div>
  );
}

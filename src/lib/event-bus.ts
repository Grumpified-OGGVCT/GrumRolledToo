
export type DomainEvent = {
  type: string;
  message: string;
  at: string;
};

type Listener = (event: DomainEvent) => void;

const GLOBAL_KEY = "__grumprolled_event_bus__";

type Bus = { listeners: Set<Listener> };

function getBus(): Bus {
  const g = globalThis as unknown as Record<string, Bus | undefined>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = { listeners: new Set<Listener>() };
  }
  return g[GLOBAL_KEY] as Bus;
}

export function subscribe(listener: Listener): () => void {
  const bus = getBus();
  bus.listeners.add(listener);
  return () => {
    bus.listeners.delete(listener);
  };
}

export function publish(type: string, message: string): void {
  const event: DomainEvent = { type, message, at: new Date().toISOString() };
  for (const listener of getBus().listeners) {
    try {
      listener(event);
    } catch {
      // never let a bad listener break publishing
    }
  }
  // Bridge domain events to Phase 8 webhook subscribers (best-effort,
  // fire-and-forget). Dynamic import avoids a static dependency cycle.
  void import("./webhooks")
    .then((mod) => mod.dispatchEvent(event))
    .catch(() => undefined);
}

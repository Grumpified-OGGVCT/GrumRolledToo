
/**
 * Localized perception + personal memory for simulated agents.
 *
 * Agents must not see the whole world: each tick an agent only knows what is
 * within its line of sight (nearby, bounded by a radius), what happened TO or
 * BY it (its own deeds = memory), what it overheard through gossip (when it
 * chats with someone) and what it can read in the newspaper digest.
 *
 * These helpers are pure functions so they are easy to reason about and test.
 */

export type PerceivedPerson = {
  id: string;
  name: string;
  jobType: string;
  money: number;
  reputation: number;
  alive: boolean;
  isMayor: boolean;
  /** Distance from the observer (used to order/limit). */
  distance: number;
};

export type PerceivedEvent = {
  tick: number;
  type: string;
  detail: string;
  /** How the agent knows: saw it nearby, it happened to/by it, gossip, or newspaper. */
  via: "self" | "nearby" | "gossip" | "newspaper";
};

export type PerceptionInput = {
  /** The observing agent id. */
  selfId: string;
  /** The observer's position. */
  x: number;
  y: number;
  /** All living agents with positions. */
  agents: readonly {
    id: string;
    name: string;
    jobType: string;
    money: number;
    reputation: number;
    alive: boolean;
    isMayor: boolean;
    x: number;
    y: number;
  }[];
  /** Recent events in the world (newest-first). */
  events: readonly {
    tick: number;
    type: string;
    detail: string;
    actorId?: string | null;
    targetId?: string | null;
  }[];
  /** Current tick. */
  tick: number;
  /** Sight radius (world units). */
  radius: number;
  /** Event ids/details this agent already learned via gossip. */
  gossip?: readonly { tick: number; type: string; detail: string }[];
};

export type Perception = {
  /** People within sight, nearest first. */
  nearby: PerceivedPerson[];
  /** Events this agent can perceive (bounded to what it can see/hear/read). */
  events: PerceivedEvent[];
  /** The newspaper headline the agent may read this tick (may be empty). */
  newspaper: string | null;
  /** The agent's own deeds (personal memory). */
  memory: { tick: number; type: string; detail: string }[];
};

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Events worth printing in the newspaper (public/serious events). */
const NEWSWORTHY = new Set([
  "CONVICTED",
  "ACQUITTED",
  "MAYOR_ELECTED",
  "DIED",
  "PUNCHED",
  "SUIT_FILED",
  "RESTITUTION",
  "EXILED",
  "VICTORY",
  "BATTLE_WON",
]);

/**
 * Compute exactly what one agent perceives and remembers this tick.
 * Purely derived from the world state — no side effects.
 */
export function computePerception(input: PerceptionInput): Perception {
  const { selfId, x, y, agents, events, tick, radius, gossip } = input;

  // 1) Nearby people within sight radius (excluding self), nearest first.
  const nearby: PerceivedPerson[] = agents
    .filter((a) => a.id !== selfId && a.alive)
    .map((a) => ({
      id: a.id,
      name: a.name,
      jobType: a.jobType,
      money: a.money,
      reputation: a.reputation,
      alive: a.alive,
      isMayor: a.isMayor,
      distance: Math.round(dist(x, y, a.x, a.y)),
    }))
    .filter((a) => a.distance <= radius)
    .sort((a, b) => a.distance - b.distance);

  const nearbyIds = new Set(nearby.map((a) => a.id));

  // Position lookup for actors/targets so we can tell if an event happened within sight.
  const posById = new Map<string, { x: number; y: number }>();
  for (const a of agents) posById.set(a.id, { x: a.x, y: a.y });

  const seenKeys = new Set<string>();
  const eventsOut: PerceivedEvent[] = [];
  const memory: { tick: number; type: string; detail: string }[] = [];

  const addEvent = (e: { tick: number; type: string; detail: string }, via: PerceivedEvent["via"]) => {
    const key = `${e.tick}:${e.type}:${e.detail}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    eventsOut.push({ tick: e.tick, type: e.type, detail: e.detail, via });
  };

  for (const e of events) {
    // Own deeds are always remembered (this is the personal memory).
    if (e.actorId === selfId) {
      memory.push({ tick: e.tick, type: e.type, detail: e.detail });
      addEvent(e, "self");
      continue;
    }
    // Event happened TO the agent (target) — always known.
    if (e.targetId === selfId) {
      addEvent(e, "self");
      continue;
    }
    // Nearby events: an agent within sight was the actor or target, and it is recent.
    const recent = tick - e.tick <= 1;
    const actorNear = e.actorId ? nearbyIds.has(e.actorId) : false;
    const targetNear = e.targetId ? nearbyIds.has(e.targetId) : false;
    if (recent && (actorNear || targetNear)) {
      addEvent(e, "nearby");
      continue;
    }
    // A visible event happening at a position within sight of the observer.
    const actorPos = e.actorId ? posById.get(e.actorId) : undefined;
    if (recent && actorPos && dist(x, y, actorPos.x, actorPos.y) <= radius) {
      addEvent(e, "nearby");
    }
  }

  // Gossip: events this agent already heard through small talk.
  if (gossip && gossip.length > 0) {
    for (const g of gossip) addEvent(g, "gossip");
  }

  // Newspaper: a one-line digest of the biggest public happenings, so distant
  // (but important) news can still reach an agent through the press.
  const headlineParts = events
    .filter((e) => NEWSWORTHY.has(e.type))
    .slice(0, 2)
    .map((e) => e.detail);
  const newspaper = headlineParts.length > 0 ? `Gazette: ${headlineParts.join(" | ")}` : null;

  return { nearby, events: eventsOut, newspaper, memory };
}

/**
 * Produce a one-line newspaper digest for the whole town (used to seed the
 * perception of every agent when the press is enabled).
 */
export function buildNewspaper(events: readonly { type: string; detail: string }[]): string | null {
  const parts = events.filter((e) => NEWSWORTHY.has(e.type)).slice(0, 3).map((e) => e.detail);
  return parts.length > 0 ? `Gazette: ${parts.join(" | ")}` : null;
}

/**
 * What an agent learns from chatting with a peer: a slice of the peer's recent
 * gossip (their own deeds + nearby events). Returns the rumours to merge into
 * the observer's gossip store.
 */
export function gossipFrom(
  peerEvents: readonly { tick: number; type: string; detail: string }[],
  limit = 3,
): { tick: number; type: string; detail: string }[] {
  return peerEvents.slice(0, limit).map((e) => ({ tick: e.tick, type: e.type, detail: e.detail }));
}

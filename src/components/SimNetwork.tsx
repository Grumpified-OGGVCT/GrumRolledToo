
"use client";

import { useMemo, useState } from "react";

/**
 * SimNetwork - an interactive force-like network view of the city's citizens.
 *
 * Every citizen is a node drawn with its own deterministic avatar (coloured
 * initials badge) inside a ring that encodes state (mayor / jailed / dead / hp).
 * Interactions from the most recent tick - actor -> target - are drawn as
 * curved, colour-coded edges with a message dot flowing along them, so you can
 * literally watch messages travel between citizens. Hover a node to read its
 * live stats and what it did last.
 */

export type NetworkAgent = {
  id: string;
  name: string;
  persona?: string | null;
  jobType: string;
  money: number;
  reputation: number;
  hp: number;
  maxHp: number;
  hunger: number;
  alive: boolean;
  status: string;
  isMayor: boolean;
  isNpc?: boolean;
  avatarSvg?: string | null;
  walletAddress?: string | null;
};

export type NetworkEvent = {
  id: string;
  tick: number;
  type: string;
  detail: string;
  actorId?: string | null;
  targetId?: string | null;
  actorName?: string | null;
  targetName?: string | null;
};

type Props = {
  agents: NetworkAgent[];
  events: NetworkEvent[];
  tick: number;
};

const W = 760;
const H = 480;

const EVENT_COLOR: Record<string, string> = {
  STOLE: "#ff5b8f",
  FRAUD: "#ff5b8f",
  DISCOVERED: "#ffb347",
  CONVICTED: "#ff5b8f",
  ACQUITTED: "#46e0a6",
  MAYOR_ELECTED: "#38e1ff",
  WORKED: "#7d88a4",
  TRIAL_OPENED: "#ffb347",
  PUNCHED: "#ff3b5c",
  SUIT_FILED: "#ffb347",
  RESTITUTION: "#46e0a6",
  DIED: "#8a8f9e",
  STARVING: "#ff8a5b",
  ATE: "#46e0a6",
  FOOD_SALE: "#46e0a6",
  INSULT: "#ff5b8f",
  CHAT: "#38e1ff",
  GOSSIP: "#6aa9ff",
  HELP: "#46e0a6",
  GIFT: "#46e0a6",
  PRICE_UPDATE: "#ffb347",
  PRICE_CONTROL: "#ffb347",
  EXILED: "#ff5b8f",
};

/** Stable hash -> [0,1) for deterministic scatter. */
function hash01(str: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/** Deterministic hue for an agent's avatar. */
function hueOf(name: string): number {
  return Math.floor(hash01(name, 7) * 360);
}

/** Build a tiny avatar data URL (deterministic initials + gradient, client-safe). */
function avatarDataUrl(name: string): string {
  const hue = hueOf(name);
  const hue2 = (hue + 55) % 360;
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase())
      .join("") || "?";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="hsl(${hue},72%,58%)"/>` +
    `<stop offset="100%" stop-color="hsl(${hue2},72%,42%)"/>` +
    `</linearGradient></defs>` +
    `<rect width="128" height="128" fill="url(#g)"/>` +
    `<text x="64" y="82" font-family="Inter,system-ui,sans-serif" font-size="56" font-weight="700" ` +
    `fill="#ffffff" text-anchor="middle">${initials.replace(/[<>&]/g, "")}</text>` +
    `</svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

type NodePos = { id: string; x: number; y: number };

/** Scatter nodes deterministically around an ellipse with a centre anchor. */
function layoutNodes(agents: NetworkAgent[]): Record<string, NodePos> {
  const out: Record<string, NodePos> = {};
  if (agents.length === 0) return out;
  const cx = W / 2;
  const cy = H / 2 + 6;
  const rx = W * 0.37;
  const ry = H * 0.36;
  // Mayor anchored near the top-centre.
  const ordered = [...agents].sort((a, b) => Number(b.isMayor) - Number(a.isMayor));
  ordered.forEach((a, i) => {
    if (a.isMayor) {
      out[a.id] = { id: a.id, x: cx, y: 78 };
      return;
    }
    const n = Math.max(1, ordered.length - 1);
    const angle = (i - 1) * ((Math.PI * 2) / n) + hash01(a.id, 3) * 0.5;
    // Deterministic radial jitter so it never looks like a neat ring/row.
    const jitter = 0.82 + hash01(a.id, 11) * 0.34;
    out[a.id] = {
      id: a.id,
      x: cx + Math.cos(angle) * rx * jitter,
      y: cy + Math.sin(angle) * ry * jitter,
    };
  });
  return out;
}

/** Build a smooth quadratic path between two points with a slight arc. */
function edgePath(from: NodePos, to: NodePos): string {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  // perpendicular offset for a gentle curve
  const ox = (-dy / len) * Math.min(46, len * 0.14);
  const oy = (dx / len) * Math.min(46, len * 0.14);
  return `M ${from.x} ${from.y} Q ${mx + ox} ${my + oy} ${to.x} ${to.y}`;
}

export default function SimNetwork({ agents, events, tick }: Props) {
  const [hovered, setHovered] = useState<string | null>(null);

  const positions = useMemo(() => layoutNodes(agents), [agents]);

  // Only show interaction edges from the most recent tick with a real target.
  const currentEdges = useMemo(() => {
    const edges: { id: string; from: NodePos; to: NodePos; type: string }[] = [];
    for (const e of events) {
      if (e.tick !== tick) continue;
      if (!e.actorId || !e.targetId) continue;
      if (e.actorId === e.targetId) continue;
      const from = positions[e.actorId];
      const to = positions[e.targetId];
      if (!from || !to) continue;
      edges.push({ id: e.id, from, to, type: e.type });
    }
    return edges.slice(0, 40);
  }, [events, positions, tick]);

  // Latest deed for each agent (for the hover tooltip).
  const lastDeedByAgent = useMemo(() => {
    const map: Record<string, NetworkEvent> = {};
    for (const e of events) {
      if (e.actorId && !map[e.actorId]) map[e.actorId] = e;
    }
    return map;
  }, [events]);

  const hoveredAgent = hovered ? agents.find((a) => a.id === hovered) ?? null : null;
  const hoveredPos = hovered ? positions[hovered] : null;

  return (
    <div style={{ position: "relative" }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ display: "block", width: "100%", height: "auto", borderRadius: 12, background: "rgba(0,0,0,0.28)" }}
        role="img"
        aria-label="City network"
      >
        <defs>
          <radialGradient id="netGlow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="rgba(155,140,255,0.16)" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
          <filter id="nodeShadow" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="rgba(0,0,0,0.55)" />
          </filter>
        </defs>
        <rect x="0" y="0" width={W} height={H} fill="url(#netGlow)" pointerEvents="none" />

        {/* Edges: interactions from the current tick */}
        {currentEdges.map((edge) => {
          const color = EVENT_COLOR[edge.type] ?? "var(--cyan)";
          const d = edgePath(edge.from, edge.to);
          const pathId = "edge-" + edge.id;
          return (
            <g key={edge.id} pointerEvents="none">
              <path id={pathId} d={d} fill="none" stroke={color} strokeOpacity={0.32} strokeWidth={1.4} />
              {/* flowing message dot along the edge */}
              <circle r={3.2} fill={color}>
                <animateMotion dur="1.5s" repeatCount="indefinite" path={d} />
              </circle>
            </g>
          );
        })}

        {/* Nodes */}
        {agents.map((a) => {
          const pos = positions[a.id];
          if (!pos) return null;
          const isJailed = a.status === "JAILED";
          const ring = a.isMayor
            ? "#38e1ff"
            : !a.alive
              ? "#8a8f9e"
              : isJailed
                ? "#ff8a5b"
                : a.isNpc
                  ? "#b98bff"
                  : "var(--accent)";
          const radius = a.isMayor ? 33 : 28;
          const hpPct = Math.max(0, Math.min(1, a.hp / Math.max(1, a.maxHp)));
          const clipId = "clip-" + a.id;
          return (
            <g
              key={a.id}
              transform={`translate(${pos.x},${pos.y})`}
              onMouseEnter={() => setHovered(a.id)}
              onMouseLeave={() => setHovered((h) => (h === a.id ? null : h))}
              style={{ cursor: "pointer", opacity: a.alive ? 1 : 0.45 }}
            >
              <defs>
                <clipPath id={clipId}>
                  <circle r={radius - 4} />
                </clipPath>
              </defs>
              {/* outer state ring */}
              <circle r={radius} fill="var(--card)" stroke={ring} strokeWidth={a.isMayor ? 3 : 2} filter="url(#nodeShadow)" />
              {/* avatar */}
              <image
                href={a.avatarSvg || avatarDataUrl(a.name)}
                x={-(radius - 4)}
                y={-(radius - 4)}
                width={(radius - 4) * 2}
                height={(radius - 4) * 2}
                clipPath={`url(#${clipId})`}
                preserveAspectRatio="xMidYMid slice"
              />
              {/* HP arc */}
              <circle
                r={radius + 3.5}
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth={2.5}
              />
              <circle
                r={radius + 3.5}
                fill="none"
                stroke={hpPct < 0.3 ? "#ff5b8f" : "#46e0a6"}
                strokeWidth={2.5}
                strokeDasharray={`${hpPct * 2 * Math.PI * (radius + 3.5)} ${2 * Math.PI * (radius + 3.5)}`}
                transform="rotate(-90)"
                strokeLinecap="round"
              />
              {/* name + job */}
              <text y={radius + 14} textAnchor="middle" fontSize="10" fontWeight={600} fill="var(--ink)">
                {a.name.length > 12 ? a.name.slice(0, 11) + "…" : a.name}
              </text>
              <text y={radius + 25} textAnchor="middle" fontSize="8" fill="var(--ink-dim)">
                {a.isNpc ? "NPC Â· " + a.jobType : a.jobType}
              </text>
              <circle r={radius} fill="transparent" />
              {a.isMayor && (
                <text y={-radius - 8} textAnchor="middle" fontSize="9" fontWeight={700} fill="#38e1ff">
                  ★ MAYOR
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Hover tooltip: absolute HTML card near the node */}
      {hoveredAgent && hoveredPos && (
        <div
          className="card"
          style={{
            position: "absolute",
            left: `${Math.min(78, Math.max(2, (hoveredPos.x / W) * 100))}%`,
            top: `${Math.min(70, Math.max(2, (hoveredPos.y / H) * 100))}%`,
            transform: "translate(-50%, 12px)",
            width: 220,
            padding: "0.6rem 0.75rem",
            pointerEvents: "none",
            zIndex: 20,
            fontSize: "0.78rem",
          }}
        >
          <div className="row between center">
            <strong>{hoveredAgent.name}</strong>
            {hoveredAgent.isNpc && <span className="sim-kind">NPC</span>}
          </div>
          <div className="faint">{hoveredAgent.jobType + (hoveredAgent.isMayor ? " · Mayor" : "")}</div>
          {hoveredAgent.persona && (
            <div className="faint" style={{ marginTop: "0.2rem", fontSize: "0.7rem" }}>{hoveredAgent.persona}</div>
          )}
          <div className="row between" style={{ marginTop: "0.35rem" }}>
            <span>{"$" + hoveredAgent.money}</span>
            <span className="faint">{"rep " + hoveredAgent.reputation}</span>
          </div>
          <div className="faint" style={{ marginTop: "0.15rem" }}>
            {"HP " + hoveredAgent.hp + "/" + hoveredAgent.maxHp + " · hunger " + hoveredAgent.hunger}
          </div>
          <div className="faint">{"status: " + hoveredAgent.status}</div>
          {lastDeedByAgent[hoveredAgent.id] && (
            <div style={{ marginTop: "0.35rem", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "0.35rem" }}>
              <span className="faint">last deed (tick {lastDeedByAgent[hoveredAgent.id].tick}): </span>
              <span>{lastDeedByAgent[hoveredAgent.id].detail}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

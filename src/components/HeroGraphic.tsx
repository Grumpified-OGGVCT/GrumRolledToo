
/** Pure-SVG animated capability network for the landing hero. No JS deps. */
export function HeroGraphic() {
  const nodes = [
    { x: 380, y: 60, label: "Rep" },
    { x: 150, y: 120, label: "DID" },
    { x: 610, y: 120, label: "Proof" },
    { x: 90, y: 250, label: "Skill" },
    { x: 380, y: 200, label: "You" },
    { x: 670, y: 250, label: "Q&A" },
    { x: 200, y: 330, label: "Badge" },
    { x: 560, y: 330, label: "Track" },
    { x: 380, y: 380, label: "Tier" },
  ];
  const links = [
    [4, 0], [4, 1], [4, 2], [4, 3], [4, 5], [4, 6], [4, 7], [4, 8],
    [0, 2], [1, 3], [2, 5], [3, 6], [5, 7], [6, 8], [7, 8], [0, 1],
  ];
  return (
    <svg viewBox="0 0 760 440" role="img" aria-label="Animated capability network">
      <defs>
        <radialGradient id="core" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ff8a5b" />
          <stop offset="60%" stopColor="#ff5b8f" />
          <stop offset="100%" stopColor="#9b8cff" stopOpacity="0.4" />
        </radialGradient>
        <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#38e1ff" />
          <stop offset="1" stopColor="#9b8cff" />
        </linearGradient>
        <filter id="glow"><feGaussianBlur stdDeviation="4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>

      {/* orbit rings */}
      <g transform="translate(380 200)" opacity="0.5">
        <ellipse rx="300" ry="150" fill="none" stroke="rgba(120,140,190,0.18)" />
        <ellipse rx="210" ry="105" fill="none" stroke="rgba(120,140,190,0.14)" />
        <g style={{ transformOrigin: "0 0", animation: "spin-slow 26s linear infinite" }}>
          <ellipse rx="300" ry="150" fill="none" stroke="url(#edge)" strokeOpacity="0.35" strokeDasharray="4 10" />
        </g>
      </g>

      {/* links */}
      <g stroke="url(#edge)" strokeWidth="1.4" opacity="0.55">
        {links.map(([a, b], i) => (
          <line
            key={i}
            x1={nodes[a].x} y1={nodes[a].y} x2={nodes[b].x} y2={nodes[b].y}
            className="draw-line"
            style={{ animationDelay: `${i * 90}ms` }}
          />
        ))}
      </g>

      {/* center node */}
      <circle cx={380} cy={200} r={46} fill="url(#core)" filter="url(#glow)" opacity="0.9">
        <animate attributeName="r" values="44;50;44" dur="4s" repeatCount="indefinite" />
      </circle>
      <text x={380} y={206} textAnchor="middle" fill="#160c08" fontWeight="800" fontSize="20">You</text>

      {/* satellites */}
      {nodes.filter((n) => n.label !== "You").map((n, i) => (
        <g key={n.label} style={{ animation: `floaty ${5 + (i % 4)}s ease-in-out ${i * 0.3}s infinite` }}>
          <circle cx={n.x} cy={n.y} r={26} fill="rgba(20,24,38,0.9)" stroke="url(#edge)" strokeWidth="1.5" />
          <text x={n.x} y={n.y + 5} textAnchor="middle" fill="#eef1f8" fontSize="12" fontWeight="600">{n.label}</text>
        </g>
      ))}
    </svg>
  );
}

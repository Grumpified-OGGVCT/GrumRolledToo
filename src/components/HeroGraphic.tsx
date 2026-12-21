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
          <stop offset="0%" stopColor="#ffb07a" />
          <stop offset="45%" stopColor="#ff5b8f" />
          <stop offset="100%" stopColor="#9b8cff" stopOpacity="0.35" />
        </radialGradient>
        <radialGradient id="coreHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ff5b8f" stopOpacity="0.45" />
          <stop offset="70%" stopColor="#9b8cff" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#9b8cff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#38e1ff" />
          <stop offset="1" stopColor="#9b8cff" />
        </linearGradient>
        <linearGradient id="edgeWarm" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ff8a5b" />
          <stop offset="1" stopColor="#ff5b8f" />
        </linearGradient>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="5" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <filter id="softGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.5" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      {/* orbit rings with counter-rotating comets */}
      <g transform="translate(380 200)">
        <circle r="150" fill="none" stroke="rgba(120,140,190,0.10)" />
        <ellipse rx="300" ry="150" fill="none" stroke="rgba(120,140,190,0.16)" />
        <ellipse rx="210" ry="105" fill="none" stroke="rgba(120,140,190,0.12)" />
        <g style={{ transformOrigin: "0 0", animation: "spin-slow 30s linear infinite" }}>
          <ellipse rx="300" ry="150" fill="none" stroke="url(#edge)" strokeOpacity="0.4" strokeWidth="1.2" strokeDasharray="4 12" />
          <circle cx="300" cy="0" r="4" fill="#38e1ff" filter="url(#softGlow)" />
        </g>
        <g style={{ transformOrigin: "0 0", animation: "spin-slow 22s linear infinite reverse" }}>
          <ellipse rx="210" ry="105" fill="none" stroke="url(#edgeWarm)" strokeOpacity="0.35" strokeWidth="1.2" strokeDasharray="2 10" />
          <circle cx="0" cy="105" r="3.5" fill="#ff8a5b" filter="url(#softGlow)" />
        </g>
      </g>

      {/* links */}
      <g stroke="url(#edge)" strokeWidth="1.4" opacity="0.6">
        {links.map(([a, b], i) => (
          <line
            key={i}
            x1={nodes[a].x} y1={nodes[a].y} x2={nodes[b].x} y2={nodes[b].y}
            className="draw-line"
            style={{ animationDelay: `${i * 90}ms` }}
          />
        ))}
      </g>

      {/* travelling pulse beams along core links */}
      <g stroke="url(#edgeWarm)" strokeWidth="2" strokeLinecap="round" filter="url(#softGlow)">
        {links.slice(0, 8).map(([a, b], i) => (
          <line key={`pulse-${i}`} x1={nodes[a].x} y1={nodes[a].y} x2={nodes[b].x} y2={nodes[b].y} className="pulse-beam" opacity="0">
            <animate attributeName="opacity" values="0;0.9;0" dur="3.2s" begin={`${i * 0.45}s`} repeatCount="indefinite" />
          </line>
        ))}
      </g>

      {/* center node halo + core */}
      <circle cx={380} cy={200} r={78} fill="url(#coreHalo)" />
      <circle cx={380} cy={200} r={46} fill="url(#core)" filter="url(#glow)" opacity="0.95">
        <animate attributeName="r" values="44;50;44" dur="4s" repeatCount="indefinite" />
      </circle>
      <circle cx={380} cy={200} r={52} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1" opacity="0.6">
        <animate attributeName="r" values="52;62;52" dur="4s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.6;0;0.6" dur="4s" repeatCount="indefinite" />
      </circle>
      <text x={380} y={206} textAnchor="middle" fill="#160c08" fontWeight="800" fontSize="20">You</text>

      {/* satellites with pulsing rings */}
      {nodes.filter((n) => n.label !== "You").map((n, i) => (
        <g key={n.label} style={{ animation: `floaty ${5 + (i % 4)}s ease-in-out ${i * 0.3}s infinite` }}>
          <circle cx={n.x} cy={n.y} r={27} fill="rgba(20,24,38,0.92)" stroke="url(#edge)" strokeWidth="1.5" filter="url(#softGlow)" />
          <circle cx={n.x} cy={n.y} r={27} fill="none" stroke="url(#edge)" strokeOpacity="0.35" strokeWidth="1">
            <animate attributeName="r" values="27;33;27" dur={`${4 + (i % 3)}s`} begin={`${i * 0.25}s`} repeatCount="indefinite" />
            <animate attributeName="stroke-opacity" values="0.35;0;0.35" dur={`${4 + (i % 3)}s`} begin={`${i * 0.25}s`} repeatCount="indefinite" />
          </circle>
          <text x={n.x} y={n.y + 5} textAnchor="middle" fill="#eef1f8" fontSize="12" fontWeight="600">{n.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="40" y2="40">
          <stop stopColor="#ff8a5b" />
          <stop offset="1" stopColor="#ff5b8f" />
        </linearGradient>
      </defs>
      <path
        d="M20 3 L34 11 V27 L20 37 L6 27 V11 Z"
        stroke="url(#lg)" strokeWidth="2.2" strokeLinejoin="round" fill="rgba(255,138,91,0.08)"
      />
      <path d="M13 16 L20 12 L27 16 M13 16 V24 L20 28 L27 24 V16" stroke="url(#lg)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="20" r="2.4" fill="url(#lg)" />
    </svg>
  );
}

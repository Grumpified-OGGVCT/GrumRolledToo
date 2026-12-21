
/**
 * Simulation icons.
 *
 * A simulation can declare its own icon in its YAML config:
 *   icon: city                 # a named preset
 *   icon: "<svg ...>...</svg>"  # an inline SVG
 *   icon: "data:image/png;..."  # a data URL
 *
 * `resolveSimIcon` turns any of those into a usable image `src` (data URL),
 * falling back to a deterministic generated badge when nothing is set.
 */

const PRESETS: Record<string, { bg: [string, string]; svg: string }> = {
  city: {
    bg: ["#38e1ff", "#7b5cff"],
    svg: `<path d="M8 24V14h4v10M14 24V9h5v15M21 24V13h4v11M27 24V7h5v17" stroke="#fff" stroke-width="1.6" fill="none" stroke-linejoin="round"/><rect x="7" y="24" width="26" height="2.4" rx="1" fill="#fff"/>`,
  },
  war: {
    bg: ["#ff3b5c", "#ff8a5b"],
    svg: `<path d="M11 8l13 16M29 8L16 24" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M9 9l4-2M31 9l-4-2M13 26l-3 3M27 26l3 3" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>`,
  },
  castle: {
    bg: ["#a074ff", "#f55c9a"],
    svg: `<path d="M9 25V13h3v3h3v-3h3v3h4v-3h3v3h3v-3h3v12" stroke="#fff" stroke-width="1.6" fill="none" stroke-linejoin="round"/><path d="M17 25v-5a3 3 0 0 1 6 0v5" stroke="#fff" stroke-width="1.6" fill="none"/>`,
  },
  forest: {
    bg: ["#2ecc71", "#1aa3a3"],
    svg: `<path d="M20 7l7 11h-4l5 8H12l5-8h-4z" stroke="#fff" stroke-width="1.6" fill="none" stroke-linejoin="round"/><rect x="18.6" y="26" width="2.8" height="5" rx="1" fill="#fff"/>`,
  },
  space: {
    bg: ["#1e2a78", "#7b5cff"],
    svg: `<circle cx="20" cy="20" r="9" stroke="#fff" stroke-width="1.6" fill="none"/><ellipse cx="20" cy="20" rx="15" ry="5" stroke="#fff" stroke-width="1.4" fill="none" transform="rotate(-25 20 20)"/><circle cx="20" cy="20" r="2.4" fill="#fff"/>`,
  },
  factory: {
    bg: ["#ffb347", "#ff5b8f"],
    svg: `<path d="M8 25V12l7 5v-5l7 5v-5l8 6v7z" stroke="#fff" stroke-width="1.6" fill="none" stroke-linejoin="round"/><rect x="12" y="20" width="3" height="3" fill="#fff"/>`,
  },
  island: {
    bg: ["#38e1ff", "#2ecc71"],
    svg: `<path d="M8 26c4-3 8-3 12-1s8 2 12-1" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M20 24V10" stroke="#fff" stroke-width="1.6"/><path d="M20 11c3 0 5 2 5 4-2 1-4 0-5-1M20 13c-3 0-5 2-5 4 2 1 4 0 5-1" stroke="#fff" stroke-width="1.5" fill="none"/>`,
  },
};

export const ICON_PRESETS = Object.keys(PRESETS);

function hashHue(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) h = (h * 31 + input.charCodeAt(i)) % 360;
  return Math.abs(h);
}

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/** Turn a preset/bg pair into a badge-style SVG data URL with the glyph centred. */
function badge(presetName: string, name: string): string {
  const preset = PRESETS[presetName.toLowerCase()] ?? PRESETS[hashHue(name) % 2 === 0 ? "city" : "war"];
  const bg = preset?.bg ?? ["#38e1ff", "#7b5cff"];
  const glyph = preset?.svg ?? "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="80" height="80">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="${bg[0]}"/><stop offset="100%" stop-color="${bg[1]}"/>
  </linearGradient></defs>
  <rect width="40" height="40" rx="10" fill="url(#g)"/>
  <g transform="translate(0,0)">${glyph}</g>
</svg>`;
  return svgDataUrl(svg);
}

/**
 * Resolve a simulation's icon to an image `src` (data URL or passthrough).
 * Accepts a preset name, an inline `<svg>...</svg>`, or a `data:` URL.
 */
export function resolveSimIcon(icon: string | undefined | null, fallbackName: string, kind?: string): string {
  const raw = (icon ?? "").trim();
  if (raw.startsWith("data:image/")) return raw;
  if (raw.startsWith("<svg")) return svgDataUrl(raw);
  if (raw) return badge(raw, fallbackName);
  // No explicit icon: pick a sensible preset by scenario kind, else hash the name.
  if (kind === "WAR") return badge("war", fallbackName);
  return badge(fallbackName ? ICON_PRESETS[hashHue(fallbackName) % ICON_PRESETS.length] ?? "city" : "city", fallbackName);
}

/** Read the icon + kind out of an arbitrary simulation config object. */
export function iconFromConfig(config: unknown, name: string): string {
  const rec = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const icon = typeof rec.icon === "string" ? rec.icon : undefined;
  const kind = typeof rec.kind === "string" ? rec.kind : undefined;
  return resolveSimIcon(icon, name, kind);
}

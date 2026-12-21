
/**
 * Simulation asset helpers: AI generation (via the platform LLM router) and
 * deterministic SVG avatar generation (works offline, no keys), plus size/mime
 * validation shared by the upload and generate endpoints.
 */

import { chatComplete } from "@/lib/llm-provider-router";

export const MAX_ASSET_BYTES = 512 * 1024; // 512 KB
const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "text/plain",
]);

export type AssetKind = "IMAGE" | "TEXT" | "AUDIO" | "OTHER";

export function mimeAllowed(mime: string): boolean {
  return ALLOWED_MIME.has(mime.toLowerCase());
}

/** Estimate decoded size of a base64 data URL. */
export function dataUrlSizeBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(",");
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  return Math.floor((b64.length * 3) / 4);
}

/** Deterministic colour from a string (simple hash → HSL). */
function hashHue(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) % 360;
  }
  return Math.abs(h);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Deterministic SVG avatar for an agent/nation name. Looks decent and needs
 * no external image model, so AI "portrait" generation never fails offline.
 */
export function makeAvatarSvg(name: string, seedLabel?: string): string {
  const seed = seedLabel ? `${name}-${seedLabel}` : name;
  const hue = hashHue(seed);
  const hue2 = (hue + 60) % 360;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("") || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="hsl(${hue},70%,55%)"/>
      <stop offset="100%" stop-color="hsl(${hue2},70%,40%)"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="24" fill="url(#g)"/>
  <text x="64" y="78" font-family="Inter, system-ui, sans-serif" font-size="52" font-weight="700" fill="#ffffff" text-anchor="middle">${escapeXml(initials)}</text>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/**
 * Ask the LLM router for a short persona/backstory asset. Returns the text (or
 * a graceful fallback when no LLM is configured). Never throws.
 */
export async function generateTextAsset(prompt: string, subject: string): Promise<string> {
  const system =
    "You are a creative character designer for a simulation game. " +
    "Reply with a vivid, concise description (max 3 sentences, plain text).";
  const user = `Subject: ${subject}\nRequest: ${prompt}`;
  try {
    const result = await chatComplete([
      { role: "system", content: system },
      { role: "user", content: user },
    ]);
    const text = (result?.text ?? "").trim();
    if (text) return text.slice(0, 800);
  } catch {
    // fall through to fallback
  }
  return `${subject} is a mysterious figure of the simulation, shaped by ${prompt || "fate"}. Its story is still being written.`;
}

/**
 * Deterministic ANIMATED SVG avatar (SMIL animations, no JS). A gentle bob +
 * a sheen sweep, so every persona looks alive even without an LLM.
 */
export function makeAnimatedAvatarSvg(name: string, seedLabel?: string): string {
  const seed = seedLabel ? `${name}-${seedLabel}` : name;
  const hue = hashHue(seed);
  const hue2 = (hue + 60) % 360;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("") || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="hsl(${hue},72%,58%)"/>
      <stop offset="100%" stop-color="hsl(${hue2},72%,42%)"/>
    </linearGradient>
  </defs>
  <g>
    <animateTransform attributeName="transform" type="translate" values="0 0; 0 -3; 0 0; 0 3; 0 0" dur="3.2s" repeatCount="indefinite"/>
    <rect width="128" height="128" rx="20" fill="url(#g)"/>
    <rect x="-40" y="0" width="40" height="128" fill="rgba(255,255,255,0.18)" transform="skewX(-18)">
      <animate attributeName="x" values="-40;160;160" dur="3.6s" repeatCount="indefinite"/>
    </rect>
    <text x="64" y="82" font-family="Inter,system-ui,sans-serif" font-size="56" font-weight="700" fill="#ffffff" text-anchor="middle">${escapeXml(initials)}</text>
  </g>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/** Validate an LLM-produced SVG string (no scripts/handlers, must be an <svg>). */
function sanitizeSvg(raw: string): string | null {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return null;
  let svg = m[0];
  if (/<script|javascript:|on\w+\s*=/i.test(svg)) return null;
  if (svg.length > 6000) return null;
  // Ensure it scales: strip fixed width/height so the node clipPath controls size.
  svg = svg.replace(/\s(width|height)="[^"]*"/gi, "");
  if (!/viewBox=/i.test(svg)) svg = svg.replace("<svg", '<svg viewBox="0 0 128 128"');
  return svg;
}

/**
 * Ask the LLM for a compact ANIMATED SVG avatar for a persona; returns a data
 * URL. Falls back to the deterministic animated avatar when no LLM is available.
 */
export async function generateAnimatedAvatar(name: string, persona?: string | null, job?: string | null): Promise<string> {
  const system =
    "You are an SVG artist for a city simulation. Reply ONLY with a compact <svg> " +
    "(viewBox 0 0 128 128) that depicts a simple character avatar. You MAY include " +
    "SMIL animations (<animate>/<animateTransform>). No <script>, no external refs.";
  const user =
    `Create an animated SVG avatar for ${name}${job ? `, a ${job}` : ""}.` +
    (persona ? ` Persona: ${persona}.` : "") +
    " Keep it under 4KB, bold shapes, one or two simple animations.";
  try {
    const result = await chatComplete([
      { role: "system", content: system },
      { role: "user", content: user },
    ]);
    const svg = sanitizeSvg(result?.text ?? "");
    if (svg) return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
  } catch {
    // fall through to deterministic fallback
  }
  return makeAnimatedAvatarSvg(name, job ?? undefined);
}

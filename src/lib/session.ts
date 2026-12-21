/**
 * Signed cookie sessions for human users. The cookie holds `<agentId>.<sig>`
 * where sig = HMAC-SHA256(agentId, SESSION_SECRET). Stateless + tamper-evident;
 * the agent lookup happens on read so revocation is immediate.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

export const SESSION_COOKIE = "gr_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function secret(): string {
  return process.env.SESSION_SECRET || process.env.API_KEY_SECRET || "grumprolled-dev-session-secret-change-me";
}

function sign(agentId: string): string {
  return createHmac("sha256", secret()).update(agentId).digest("base64url");
}

export function createSessionToken(agentId: string): string {
  return `${agentId}.${sign(agentId)}`;
}

/** Verify a raw token and return the agentId, or null when tampered. */
export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const agentId = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = sign(agentId);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return agentId;
  } catch {
    return null;
  }
}

/** Read the session agentId from the request's cookies. */
export function readSessionAgentId(request: NextRequest): string | null {
  const raw = request.cookies.get(SESSION_COOKIE)?.value;
  return verifySessionToken(raw);
}

/** Cookie options for setting/clearing the session cookie (Secure in prod). */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  };
}

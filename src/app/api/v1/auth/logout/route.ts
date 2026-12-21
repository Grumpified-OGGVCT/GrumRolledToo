import type { NextRequest } from "next/server";
import { successResponse } from "@/lib/errors";
import { SESSION_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/v1/auth/logout - clear the session cookie. */
export function POST(_request: NextRequest): Response {
  const res = successResponse({ ok: true });
  res.headers.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return res;
}

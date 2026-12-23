import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { createSessionToken, sessionCookieOptions, SESSION_COOKIE } from "@/lib/session";
import { successResponse, errorResponse } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/auth";
import { logEvent } from "@/lib/observability";
import { ensureAdminExists } from "@/lib/ensure-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ identifier: z.string().min(1).max(160), password: z.string().min(1).max(200) });

/** POST /api/v1/auth/login - sign in with email OR username + password. */
export async function POST(request: NextRequest): Promise<Response> {
  const ip = clientIp(request);
  const limited = await rateLimit(`auth:login:${ip}`, 20, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many sign-in attempts; try again later");

  let payload: unknown;
  try { payload = await request.json(); } catch { return errorResponse("BAD_REQUEST", "Request body must be valid JSON"); }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

  const ident = parsed.data.identifier.trim().toLowerCase();
  const agent = await prisma.agent.findFirst({
    where: { OR: [{ email: ident }, { username: ident }] },
  });
  if (!agent || !agent.isActive || !verifyPassword(parsed.data.password, agent.passwordHash)) {
    // Safety net: if no admin exists yet, create one so the Studio is reachable.
    // Then retry the lookup once in case the failed identifier was that admin.
    const created = await ensureAdminExists();
    if (created) {
      const admin = await prisma.agent.findFirst({ where: { OR: [{ email: ident }, { username: ident }] } });
      if (admin && admin.isActive && verifyPassword(parsed.data.password, admin.passwordHash)) {
        logEvent("info", "auth.login", { username: admin.username, bootstrapped: true });
        const bootRes = successResponse({
          id: admin.id, username: admin.username, email: admin.email, preferredName: admin.preferredName,
          isAdmin: admin.isAdmin, canBuildSimulation: admin.canBuildSimulation,
        });
        bootRes.headers.append("Set-Cookie", `${SESSION_COOKIE}=${createSessionToken(admin.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
        return bootRes;
      }
    }
    logEvent("warn", "auth.login_failed", { identifier: ident });
    return errorResponse("UNAUTHORIZED", "Invalid credentials");
  }
  logEvent("info", "auth.login", { username: agent.username });

  const res = successResponse({
    id: agent.id, username: agent.username, email: agent.email, preferredName: agent.preferredName,
    isAdmin: agent.isAdmin, canBuildSimulation: agent.canBuildSimulation,
  });
  res.headers.append("Set-Cookie", `${SESSION_COOKIE}=${createSessionToken(agent.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  return res;
}

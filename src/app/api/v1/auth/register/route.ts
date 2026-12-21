import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateApiKey, hashApiKey, clientIp } from "@/lib/auth";
import { hashPassword, passwordIssue } from "@/lib/password";
import { createSessionToken, sessionCookieOptions, SESSION_COOKIE } from "@/lib/session";
import { successResponse, errorResponse } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { logEvent } from "@/lib/observability";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  email: z.string().email().max(160),
  username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9_-]+$/),
  password: z.string().min(8).max(200),
});

/** POST /api/v1/auth/register - create a human account (email + username + password). */
export async function POST(request: NextRequest): Promise<Response> {
  const ip = clientIp(request);
  const limited = await rateLimit(`auth:register:${ip}`, 10, 60_000);
  if (!limited.allowed) return errorResponse("RATE_LIMITED", "Too many registration attempts; try again later");

  let payload: unknown;
  try { payload = await request.json(); } catch { return errorResponse("BAD_REQUEST", "Request body must be valid JSON"); }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

  const issue = passwordIssue(parsed.data.password);
  if (issue) return errorResponse("BAD_REQUEST", issue);

  const email = parsed.data.email.trim().toLowerCase();
  const username = parsed.data.username.trim().toLowerCase();
  const existing = await prisma.agent.findFirst({ where: { OR: [{ email }, { username }] }, select: { id: true } });
  if (existing) return errorResponse("CONFLICT", "An account with that email or username already exists");

  const apiKey = generateApiKey();
  const agent = await prisma.agent.create({
    data: { username, preferredName: username, email, passwordHash: hashPassword(parsed.data.password), apiKeyHash: hashApiKey(apiKey) },
    select: { id: true, username: true, email: true, isAdmin: true, canBuildSimulation: true },
  });
  logEvent("info", "auth.register", { username });

  const res = successResponse({ ...agent, apiKey }, 201);
  res.headers.append("Set-Cookie", `${SESSION_COOKIE}=${createSessionToken(agent.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  return res;
}

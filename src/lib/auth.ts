
import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { readSessionAgentId } from "@/lib/session";
import type { Agent } from "@/generated/prisma/client";
import { prisma } from "./db";

const API_KEY_PREFIX = "gr_live_";
const API_KEY_BYTES = 32;

export function generateApiKey(): string {
  return `${API_KEY_PREFIX}${randomBytes(API_KEY_BYTES).toString("hex")}`;
}

export function hashApiKey(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

export function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

/**
 * Resolve the calling agent from a Bearer API key.
 * Returns null when the token is missing, unknown, or the agent is inactive —
 * callers translate that into a 401 rather than leaking which case occurred.
 */
export async function authenticate(request: NextRequest): Promise<Agent | null> {
  const token = extractBearerToken(request);
  if (token && token.startsWith(API_KEY_PREFIX)) {
    const agent = await prisma.agent.findUnique({
      where: { apiKeyHash: hashApiKey(token) },
    });
    if (agent && agent.isActive) return agent;
  }
  // Fall back to a signed session cookie (human login with email/username + password).
  const sessionAgentId = readSessionAgentId(request);
  if (sessionAgentId) {
    const agent = await prisma.agent.findUnique({ where: { id: sessionAgentId } });
    if (agent && agent.isActive) return agent;
  }
  return null;
}

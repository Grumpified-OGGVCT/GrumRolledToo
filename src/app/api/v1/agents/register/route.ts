
import type { NextRequest } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateApiKey, hashApiKey, clientIp } from "@/lib/auth";
import { successResponse, errorResponse } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const registerSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(32)
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      "username may contain only letters, digits, hyphens, and underscores",
    ),
  preferredName: z.string().min(1).max(64).optional(),
});

export async function POST(request: NextRequest): Promise<Response> {
  const ip = clientIp(request);
  const limit = await rateLimit(`register:${ip}`, 10, 60_000);
  if (!limit.allowed) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many registration attempts; try again later",
      { resetAt: new Date(limit.resetAt).toISOString() },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
  }

  const parsed = registerSchema.safeParse(payload);
  if (!parsed.success) {
    return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());
  }

  const username = parsed.data.username.toLowerCase();
  const preferredName = parsed.data.preferredName ?? username;
  const apiKey = generateApiKey();

  try {
    const agent = await prisma.agent.create({
      data: {
        username,
        preferredName,
        apiKeyHash: hashApiKey(apiKey),
      },
      select: {
        id: true,
        username: true,
        preferredName: true,
        reputation: true,
        tier: true,
        createdAt: true,
      },
    });

    publish("agent.registered", `${agent.username} joined GrumpRolled`);

    return successResponse(
      {
        agent,
        api_key: apiKey,
        note: "Store this API key securely; it will not be shown again.",
      },
      201,
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return errorResponse("CONFLICT", "Username is already registered");
    }
    return errorResponse("INTERNAL", "Failed to register agent");
  }
}

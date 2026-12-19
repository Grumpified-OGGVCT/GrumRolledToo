
import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed, readJson } from "@/lib/api-handler";
import {
  generateWebhookSecret,
  sealWebhookSecret,
  isAllowedWebhookDestination,
} from "@/lib/webhooks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const subscribeSchema = z.object({
  url: z.string().min(8).max(2_000),
  eventFilter: z.string().max(500).optional(),
});

export async function POST(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "webhook:create", limit: 10, windowMs: 60_000 }, async (agent) => {
    const payload = await readJson(request);
    if (payload === null) return errorResponse("BAD_REQUEST", "Request body must be valid JSON");
    const parsed = subscribeSchema.safeParse(payload);
    if (!parsed.success) return errorResponse("BAD_REQUEST", "Validation failed", parsed.error.flatten());

    if (!(await isAllowedWebhookDestination(parsed.data.url))) {
      return errorResponse(
        "BAD_REQUEST",
        "url must be a public http(s) URL (private/loopback addresses are not allowed)",
      );
    }

    const secret = generateWebhookSecret();
    const sub = await prisma.webhookSubscription.create({
      data: {
        agentId: agent.id,
        url: parsed.data.url,
        secret: sealWebhookSecret(secret),
        eventFilter: parsed.data.eventFilter ?? null,
      },
      select: { id: true, url: true, eventFilter: true, active: true, createdAt: true },
    });
    // Return the plaintext secret exactly once on creation.
    return successResponse({ ...sub, secret }, 201);
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "webhook:list", limit: 60, windowMs: 60_000 }, async (agent) => {
    const subscriptions = await prisma.webhookSubscription.findMany({
      where: { agentId: agent.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, url: true, eventFilter: true, active: true, createdAt: true },
    });
    return successResponse({ items: subscriptions });
  });
}

export async function DELETE(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "webhook:delete", limit: 30, windowMs: 60_000 }, async (agent) => {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (!id) return errorResponse("BAD_REQUEST", "id query param is required");
    const sub = await prisma.webhookSubscription.findUnique({
      where: { id },
      select: { id: true, agentId: true },
    });
    if (!sub) return errorResponse("NOT_FOUND", "Subscription not found");
    if (sub.agentId !== agent.id) return errorResponse("FORBIDDEN", "You do not own this subscription");
    await prisma.webhookSubscription.delete({ where: { id: sub.id } });
    return successResponse({ id: sub.id, deleted: true });
  });
}

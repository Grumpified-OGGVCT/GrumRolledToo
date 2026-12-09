
import type { NextRequest } from "next/server";
import { successResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";
import { nextTierProgress } from "@/lib/reputation";
import { trackTierForReputation } from "@/lib/tracks";
import { badgesForReputation } from "@/lib/badges";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Authenticated agent's tier progress, track tier, and unlocked badges. */
export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "progress", limit: 60, windowMs: 60_000 }, async (agent) => {
    const progress = nextTierProgress(agent.reputation);
    return successResponse({
      reputation: agent.reputation,
      tier: progress.tier,
      nextTier: progress.nextTier,
      progress: Number(progress.progress.toFixed(4)),
      toNext: progress.toNext,
      trackTier: trackTierForReputation(agent.reputation),
      badges: badgesForReputation(agent.reputation).map((badge) => badge.id),
    });
  });
}

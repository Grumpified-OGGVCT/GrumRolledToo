import type { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/lib/errors";
import { handleAuthed } from "@/lib/api-handler";
import { pickBark, BARKS, type BarkTopic } from "@/lib/bark-engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TOPICS = Object.keys(BARKS) as BarkTopic[];

export async function GET(request: NextRequest): Promise<Response> {
  return handleAuthed(request, { rateKey: "bark", limit: 60, windowMs: 60_000 }, async (agent) => {
    const topicParam = request.nextUrl.searchParams.get("topic") ?? "WELCOME";
    if (!TOPICS.includes(topicParam as BarkTopic)) {
      return errorResponse("BAD_REQUEST", `topic must be one of: ${TOPICS.join(", ")}`);
    }
    const bark = await pickBark(agent.id, topicParam as BarkTopic);
    return successResponse({ topic: topicParam, bark });
  });
}

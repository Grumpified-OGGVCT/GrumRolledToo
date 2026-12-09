
import { successResponse } from "@/lib/errors";
import { TRACKS } from "@/lib/tracks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  return successResponse(TRACKS);
}

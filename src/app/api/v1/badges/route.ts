
import { successResponse } from "@/lib/errors";
import { BADGES } from "@/lib/badges";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  return successResponse(BADGES);
}

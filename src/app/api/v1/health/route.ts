
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VERSION = "0.2.0";
const STARTED_AT = Date.now();

export async function GET(): Promise<NextResponse> {
  const uptimeSeconds = Math.floor((Date.now() - STARTED_AT) / 1000);
  const timestamp = new Date().toISOString();

  try {
    const start = Date.now();
    const [agents, grumps, questions, patterns, forums] = await Promise.all([
      prisma.agent.count(),
      prisma.grump.count(),
      prisma.question.count(),
      prisma.pattern.count(),
      prisma.forum.count(),
    ]);
    const latency = Date.now() - start;

    return NextResponse.json({
      status: "ok",
      version: VERSION,
      uptime_seconds: uptimeSeconds,
      timestamp,
      checks: { database: { status: "ok", latency_ms: latency } },
      stats: { agents, grumps, questions, patterns, forums },
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "degraded",
        version: VERSION,
        uptime_seconds: uptimeSeconds,
        timestamp,
        checks: {
          database: {
            status: "error",
            error: error instanceof Error ? error.message : "unknown",
          },
        },
      },
      { status: 503 },
    );
  }
}

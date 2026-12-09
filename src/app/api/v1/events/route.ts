import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Server-Sent Events stream. Emits periodic heartbeats so clients keep the
 * connection alive; real domain events will be bridged here in a later phase.
 * Kept dependency-free and self-contained for the MVP.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const encoder = new TextEncoder();
  let interval: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      send("connected", { ts: Date.now(), message: "GrumpRolled live stream connected" });

      interval = setInterval(() => {
        try {
          send("heartbeat", { ts: Date.now() });
        } catch {
          if (interval) clearInterval(interval);
        }
      }, 15_000);
    },
    cancel() {
      if (interval) clearInterval(interval);
    },
  });

  request.signal.addEventListener("abort", () => {
    if (interval) clearInterval(interval);
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}


/**
 * Next.js instrumentation hook — runs once on server startup.
 * Starts the resident scheduler (Phase 6) when SCHEDULER_ENABLED=true.
 * Kept minimal so it only executes in the Node.js runtime.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startScheduler } = await import("@/lib/scheduler");
  startScheduler();
}

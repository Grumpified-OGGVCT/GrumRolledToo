/**
 * Access gate for the interactive simulation builder and asset pipeline.
 *
 * Access is granted ONLY to a CONNECTED (authenticated) agent that holds the
 * per-user `canBuildSimulation` capability (or is an admin). Everything else
 * gets 401 (not connected) or 403 (connected but not authorized).
 *
 * "Connected" means the request carries a valid Bearer API key that resolves to
 * an active Agent (see lib/auth.authenticate). Anonymous/browser-only callers
 * are never authorized here, even if they know an env key.
 */

import type { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { prisma } from "@/lib/db";

export type BuilderActor = {
  /** The authenticated agent id. */
  id: string;
  label: string;
  canBuildSimulation: boolean;
  isAdmin: boolean;
};

export type BuilderGateResult =
  | { ok: true; actor: BuilderActor }
  | { ok: false; reason: "unauthenticated" | "forbidden"; message: string };

/** Check whether the connected request may use the builder + asset endpoints. */
export async function requireBuilderAccess(request: NextRequest): Promise<BuilderGateResult> {
  // Must resolve to a real, active connected agent â€” no env allow-list bypass.
  const agent = await authenticate(request);
  if (!agent) {
    return { ok: false, reason: "unauthenticated", message: "Sign in (connect) to continue." };
  }
  // Authorized to build simulations only via the per-user capability flag (or admin).
  if (agent.canBuildSimulation || agent.isAdmin) {
    return {
      ok: true,
      actor: {
        id: agent.id,
        label: agent.preferredName || agent.username,
        canBuildSimulation: Boolean(agent.canBuildSimulation),
        isAdmin: Boolean(agent.isAdmin),
      },
    };
  }
  return {
    ok: false,
    reason: "forbidden",
    message: "Your account is not authorized to build simulations. Ask an admin to enable your builder access.",
  };
}

/** Read the current capability flags for a username (used by admin/self-check routes). */
export async function getAccessForUsername(username: string) {
  const agent = await prisma.agent.findUnique({
    where: { username },
    select: { isAdmin: true, subscribed: true, canBuildSimulation: true },
  });
  return {
    isAdmin: Boolean(agent?.isAdmin),
    subscribed: Boolean(agent?.subscribed),
    canBuildSimulation: Boolean(agent?.canBuildSimulation),
  };
}
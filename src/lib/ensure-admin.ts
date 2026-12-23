
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { generateApiKey, hashApiKey } from "@/lib/auth";
import { logEvent } from "@/lib/observability";

const DEFAULT_USERNAME = "admin";
const DEFAULT_EMAIL = "admin@grumprolled.local";
const DEFAULT_PASSWORD = "changeme-Admin1";
const DEFAULT_NAME = "Administrator";

const ADMIN_FLAGS = {
  isAdmin: true,
  canBuildSimulation: true,
  subscribed: true,
  isActive: true,
} as const;

/**
 * Guarantee at least one admin account exists.
 *
 * - If no admin exists, creates one from BOOTSTRAP_ADMIN_* env (or the
 *   documented defaults) so the Simulation Studio is always reachable.
 * - When `resetPassword` is true (BOOTSTRAP_RESET_ADMIN=1), also restores the
 *   documented default password on the default `admin` account.
 *
 * Best-effort and idempotent: never throws, returns true when it created or
 * reset the admin.
 */
export async function ensureAdminExists(options?: { resetPassword?: boolean }): Promise<boolean> {
  const resetPassword = options?.resetPassword ?? process.env.BOOTSTRAP_RESET_ADMIN === "1";
  try {
    const adminCount = await prisma.agent.count({ where: { isAdmin: true } });
    if (adminCount > 0 && !resetPassword) return false;

    const username = (process.env.BOOTSTRAP_ADMIN_USERNAME || DEFAULT_USERNAME).trim().toLowerCase();
    const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || DEFAULT_EMAIL).trim().toLowerCase();
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || DEFAULT_PASSWORD;
    const preferredName = process.env.BOOTSTRAP_ADMIN_NAME || DEFAULT_NAME;
    const passwordHash = hashPassword(password);
    const apiKeyHash = hashApiKey(generateApiKey());

    const existing = await prisma.agent.findUnique({ where: { username } });
    if (existing) {
      await prisma.agent.update({
        where: { id: existing.id },
        data: { ...ADMIN_FLAGS, email, passwordHash },
      });
      logEvent("warn", "admin.bootstrap_reset", { username });
    } else {
      await prisma.agent.create({
        data: {
          username,
          preferredName,
          email,
          passwordHash,
          apiKeyHash,
          reputation: 1000,
          tier: "LEGEND",
          ...ADMIN_FLAGS,
        },
      });
      logEvent("warn", "admin.bootstrap_created", { username });
    }
    return true;
  } catch (err) {
    logEvent("error", "admin.bootstrap_failed", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

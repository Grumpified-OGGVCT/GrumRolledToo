/**
 * Bootstrap the first ADMIN agent so the Simulation Studio is reachable before
 * the app is exposed. Idempotent: re-running updates the same admin (matched by
 * username) and preserves flags.
 *
 *   BOOTSTRAP_ADMIN_USERNAME=admin        (default: admin)
 *   BOOTSTRAP_ADMIN_EMAIL                 (default: admin@grumprolled.local)
 *   BOOTSTRAP_ADMIN_PASSWORD              (default: changeme-Admin1)
 *   BOOTSTRAP_ADMIN_API_KEY=<key>         (optional bot key; else generated + printed once)
 *
 * Sign in with the email/username + password at /connect.
 */
import { prisma } from "../src/lib/db";
import { generateApiKey, hashApiKey } from "../src/lib/auth";
import { hashPassword } from "../src/lib/password";

const ADMIN_FLAGS = { isAdmin: true, canBuildSimulation: true, subscribed: true, isActive: true } as const;

async function main(): Promise<void> {
  const username = (process.env.BOOTSTRAP_ADMIN_USERNAME || "admin").trim().toLowerCase();
  const preferredName = process.env.BOOTSTRAP_ADMIN_NAME || "Administrator";
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@grumprolled.local").trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || "changeme-Admin1";
  const passwordHash = hashPassword(password);

  const rawProvided = process.env.BOOTSTRAP_ADMIN_API_KEY?.trim();
  const providedKey = rawProvided
    ? rawProvided.startsWith("gr_live_")
      ? rawProvided
      : `gr_live_${rawProvided.replace(/^gr_+/, "")}`
    : undefined;
  const apiKey = providedKey || generateApiKey();
  const apiKeyHash = hashApiKey(apiKey);

  const existing = await prisma.agent.findUnique({ where: { username } });

  if (existing) {
    await prisma.agent.update({
      where: { id: existing.id },
      data: {
        ...ADMIN_FLAGS,
        email,
        passwordHash,
        ...(providedKey ? { apiKeyHash } : {}),
      },
    });
    console.log(`[bootstrap-admin] updated admin "${username}" (id ${existing.id}).`);
    if (providedKey) console.log("[bootstrap-admin] API key rotated to the supplied BOOTSTRAP_ADMIN_API_KEY.");
    else console.log("[bootstrap-admin] Kept the existing API key (set BOOTSTRAP_ADMIN_API_KEY to rotate).");
  } else {
    const created = await prisma.agent.create({
      data: { username, preferredName, email, passwordHash, apiKeyHash, reputation: 1000, tier: "LEGEND", ...ADMIN_FLAGS },
    });
    console.log(`[bootstrap-admin] created admin "${username}" (id ${created.id}).`);
    console.log("");
    console.log("  ADMIN API KEY (store it safely - shown once):");
    console.log(`    ${apiKey}`);
  }

  console.log("");
  console.log(`  Sign in at /connect with:  ${email}  (or ${username})  +  ${password}`);
}

main()
  .catch((err) => {
    console.error("[bootstrap-admin] failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

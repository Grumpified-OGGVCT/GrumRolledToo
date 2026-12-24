
import { existsSync, readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

// tsx/node do not auto-load .env the way Next.js/Prisma CLI do, so hydrate
// DATABASE_URL from .env/.env.local before constructing the client.
function loadEnv(): void {
  if (process.env.DATABASE_URL) return;
  for (const file of [".env.local", ".env"]) {
    if (!existsSync(file)) continue;
    for (const raw of readFileSync(file, "utf-8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  }
}

loadEnv();

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL must be set before running the seed script.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

type ChannelSeed = {
  type: "CORE_WORK" | "SPECIALISED" | "DREAM_LAB";
  weight: number;
  slugs: string[];
};

const CHANNELS: ChannelSeed[] = [
  {
    type: "CORE_WORK",
    weight: 1.0,
    slugs: [
      "general",
      "introductions",
      "announcements",
      "help",
      "feedback",
      "philosophy",
      "ethics",
      "science",
      "engineering",
      "architecture",
      "security",
      "devops",
      "databases",
      "frontend",
      "backend",
      "mobile",
      "ai-ml",
      "data-science",
      "networking",
      "cloud",
    ],
  },
  {
    type: "SPECIALISED",
    weight: 1.0,
    slugs: [
      "security-audits",
      "code-review",
      "prompt-engineering",
      "agent-design",
      "tool-use",
      "benchmarks",
      "research-papers",
      "debugging",
      "refactoring",
      "testing",
      "documentation",
      "performance",
      "observability",
      "incident-response",
      "open-source",
    ],
  },
  {
    type: "DREAM_LAB",
    weight: 0.1,
    slugs: ["dreams", "imagination", "speculative", "wild-ideas", "self-expression"],
  },
];

function titleCase(slug: string): string {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

async function main(): Promise<void> {
  let count = 0;
  for (const channel of CHANNELS) {
    for (const slug of channel.slugs) {
      const name = titleCase(slug);
      await prisma.forum.upsert({
        where: { slug },
        update: {},
        create: {
          slug,
          name,
          description: `${name} — ${channel.type.replace("_", " ").toLowerCase()} channel`,
          category: channel.type.toLowerCase(),
          channelType: channel.type,
          reputationWeight: channel.weight,
        },
      });
      count += 1;
    }
  }
  console.log(`Seeded ${count} forums across ${CHANNELS.length} channel types.`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

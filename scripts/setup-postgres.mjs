/**
 * One-command PostgreSQL setup for GrumpRolled.
 *
 * Verifies the Docker daemon is reachable, starts Postgres+pgvector, then
 * applies the Prisma schema and runs both seeds. Fails fast with actionable
 * guidance when the daemon is down (the most common first-run blocker).
 */
import { spawnSync } from "node:child_process";
import { existsSync, copyFileSync } from "node:fs";

const COMPOSE = "docker-compose.postgres.yml";
const WIN = process.platform === "win32";

/**
 * Prisma CLI reads `.env` (NOT `.env.local`), so ensure it exists before
 * running any migrate/push. Bootstrap from `.env.example` when absent; the
 * example's credentials already match docker-compose.postgres.yml.
 */
function ensureEnvFile() {
  if (!existsSync(".env")) {
    if (existsSync(".env.example")) {
      copyFileSync(".env.example", ".env");
      console.log("-> Bootstrapped .env from .env.example");
    } else {
      console.error("X No .env or .env.example found; cannot configure the database.");
      process.exit(1);
    }
  }
}

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: "inherit", shell: WIN });
  return result.status ?? 1;
}

function dockerDaemonUp() {
  const result = spawnSync("docker", ["info"], { shell: WIN, encoding: "utf-8" });
  return result.status === 0;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function main() {
  ensureEnvFile();

  if (!dockerDaemonUp()) {
    console.error("X Docker daemon is not running.");
    console.error("  Start Docker Desktop (or the docker service), wait until ready, then retry.");
    console.error("  Verify with: docker info");
    process.exit(1);
  }

  console.log("-> Starting Postgres + pgvector ...");
  if (run("docker", ["compose", "-f", COMPOSE, "up", "-d"]) !== 0) {
    console.error("X Failed to start the database container.");
    process.exit(1);
  }

  console.log("-> Waiting for Postgres to accept connections ...");
  let ready = false;
  for (let i = 0; i < 30; i += 1) {
    const probe = spawnSync(
      "docker",
      ["compose", "-f", COMPOSE, "exec", "-T", "postgres", "pg_isready", "-U", "grumprolled_user", "-d", "grumprolled"],
      { shell: WIN, encoding: "utf-8" },
    );
    if (probe.status === 0) { ready = true; break; }
    sleepSync(2000);
  }

  if (!ready) {
    console.error("X Postgres did not become ready in time. Check: npm run db:pg:logs");
    process.exit(1);
  }

  console.log("-> Applying Prisma schema ...");
  if (run("npm", ["run", "db:push"]) !== 0) process.exit(1);

  console.log("-> Seeding forums, tracks, and badges ...");
  if (run("npm", ["run", "seed"]) !== 0) process.exit(1);

  console.log("-> Validating bark catalog ...");
  if (run("npm", ["run", "seed:barks"]) !== 0) process.exit(1);

  console.log("-> Bootstrapping the first admin account ...");
  if (run("npm", ["run", "db:bootstrap-admin"]) !== 0) process.exit(1);

  console.log("");
  console.log("OK Database ready. Start the app with: npm run dev");
}

main();

/**
 * Docker-free Postgres launcher using embedded-postgres (real Windows/Linux x64
 * binaries, no daemon, no admin). Ideal when Docker isn't available.
 *
 *   node scripts/pg-embedded.cjs          # initialize (once) + start on :5432
 *   node scripts/pg-embedded.cjs --reset  # wipe the data dir first
 *
 * Credentials match .env/.env.example and docker-compose.postgres.yml:
 *   user=grumprolled_user  password=change_me  db=grumprolled  port=5432
 *
 * Leave running in its own terminal, then in another: npm run db:push && npm run seed
 */
const fs = require("fs");
const path = require("path");

let EmbeddedPostgres;
try {
  EmbeddedPostgres = require("embedded-postgres").default;
} catch (_e) {
  console.error("X embedded-postgres is not installed. Run: npm install --save-dev embedded-postgres @embedded-postgres/windows-x64");
  process.exit(1);
}

const DATA_DIR = path.resolve("./.pgdata");
const PORT = 5432;

(async () => {
  if (process.argv.includes("--reset") && fs.existsSync(DATA_DIR)) {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    console.log("-> Wiped", DATA_DIR);
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: "grumprolled_user",
    password: "change_me",
    port: PORT,
    persistent: true,
  });

  if (!fs.existsSync(path.join(DATA_DIR, "PG_VERSION"))) {
    console.log("-> Initializing Postgres cluster (first run only)...");
    await pg.initialise();
  }

  await pg.start();
  console.log(`-> Postgres listening on :${PORT}`);

  try {
    await pg.createDatabase("grumprolled");
    console.log("-> Created database 'grumprolled'");
  } catch (_e) {
    console.log("-> Database 'grumprolled' already exists");
  }

  console.log("OK Ready. In another terminal: npm run db:push && npm run seed && npm run dev");
  console.log("   Press Ctrl+C to stop.");
  setInterval(() => {}, 1 << 30);
})().catch((err) => {
  console.error("PG_ERROR:", err.message);
  process.exit(1);
});

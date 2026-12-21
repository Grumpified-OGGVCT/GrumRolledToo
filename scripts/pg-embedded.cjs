/**
 * Docker-free Postgres launcher using embedded-postgres (real Windows/Linux x64
 * binaries, no daemon, no admin). Ideal when Docker isn't available.
 *
 *   node scripts/pg-embedded.cjs          # initialize (once) + start on :5432
 *   node scripts/pg-embedded.cjs --reset  # wipe the data dir first
 *
 * Idempotent: if a Postgres is already listening on :5432 this exits 0 with a
 * notice instead of failing on the cluster lock. A stale postmaster.pid (its
 * PID no longer alive and nothing listening) is cleaned up automatically.
 *
 * Credentials match .env/.env.example and docker-compose.postgres.yml:
 *   user=grumprolled_user  password=change_me  db=grumprolled  port=5432
 *
 * Leave running in its own terminal, then in another: npm run db:push && npm run seed
 */
const fs = require("fs");
const net = require("net");
const path = require("path");

let EmbeddedPostgres;
try {
  EmbeddedPostgres = require("embedded-postgres").default;
} catch (_e) {
  console.error("X embedded-postgres is not installed. Run: npm install --save-dev embedded-postgres @embedded-postgres/windows-x64");
  process.exit(1);
}

const DATA_DIR = path.resolve("./.pgdata");
const PID_FILE = path.join(DATA_DIR, "postmaster.pid");
const PORT = 5432;

/** True when a TCP listener already owns the Postgres port. */
function isPortInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (inUse) => {
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(1200);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

/** True when the PID recorded in postmaster.pid points at a live process. */
function pidIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0); // signal 0 = existence probe
    return true;
  } catch (_err) {
    return false;
  }
}

/**
 * If a postmaster.pid exists but its PID is dead AND nothing listens on the
 * port, the lock is stale  remove it (plus postmaster.opts) so a fresh start
 * can proceed. Returns true when a stale lock was cleaned.
 */
function cleanStaleLock() {
  if (!fs.existsSync(PID_FILE)) return false;
  let pid = NaN;
  try {
    const firstLine = fs.readFileSync(PID_FILE, "utf8").split(/\r?\n/)[0];
    pid = Number((firstLine || "").trim());
  } catch (_err) {
    /* unreadable pid file treat as stale below */
  }
  if (Number.isFinite(pid) && pidIsAlive(pid)) return false; // real live instance
  for (const stale of [PID_FILE, path.join(DATA_DIR, "postmaster.opts")]) {
    try {
      if (fs.existsSync(stale)) fs.rmSync(stale, { force: true });
    } catch (_err) {
      /* best effort */
    }
  }
  return true;
}

(async () => {
  if (await isPortInUse(PORT)) {
    console.log("-> Postgres is already running on :" + PORT + "  nothing to start.");
    console.log("   Just run: npm run db:push && npm run seed && npm run dev");
    return;
  }

  if (process.argv.includes("--reset") && fs.existsSync(DATA_DIR)) {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    console.log("-> Wiped", DATA_DIR);
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });

  if (cleanStaleLock()) {
    console.log("-> Removed a stale postmaster.pid (previous instance is gone).");
  }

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
  console.log("-> Postgres listening on :" + PORT);

  try {
    await pg.createDatabase("grumprolled");
    console.log("-> Created database 'grumprolled'");
  } catch (_e) {
    console.log("-> Database 'grumprolled' already exists");
  }

  const shutdown = async () => {
    try {
      await pg.stop();
    } catch (_err) {
      /* ignore */
    }
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  console.log("OK Ready. In another terminal: npm run db:push && npm run seed && npm run dev");
  console.log("   Press Ctrl+C to stop.");
  setInterval(() => {}, 1 << 30);
})().catch((err) => {
  const message = err && err.message ? err.message : String(err);
  console.error("PG_ERROR:", message);
  process.exit(1);
});
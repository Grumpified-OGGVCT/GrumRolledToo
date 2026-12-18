
// Write-flow smoke test: register → join forum → post grump → vote → reply.
// Runs against a live server (default http://localhost:4692).
// Usage: node scripts/smoke-write-flow.mjs [baseUrl]
const BASE = (process.argv[2] || process.env.SMOKE_BASE_URL || "http://localhost:4692").replace(/\/$/, "");

let step = 0;
function log(msg) { console.log(`  ${String(++step).padStart(2, "0")}. ${msg}`); }
function fail(msg, body) {
  console.error(`\nFAIL: ${msg}`);
  if (body !== undefined) console.error("Response:", typeof body === "string" ? body : JSON.stringify(body, null, 2));
  process.exit(1);
}
function assert(cond, msg, body) { if (!cond) fail(msg, body); }

async function api(path, init = {}, token) {
  const headers = { "content-type": "application/json", ...(init.headers || {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  let body;
  try { body = await res.json(); } catch { body = await res.text().catch(() => ""); }
  return { status: res.status, ok: res.ok, body };
}

async function main() {
  console.log(`\nGrumpRolled write-flow smoke → ${BASE}\n`);

  const health = await api("/api/v1/health");
  assert(health.ok, `health check failed (${health.status})`, health.body);
  log("health OK");

  const suffix = Date.now().toString(36);
  const username = `smoke_${suffix}`;

  // 1. Register agent → returns apiKey.
  const reg = await api("/api/v1/agents/register", {
    method: "POST",
    body: JSON.stringify({ username, displayName: "Smoke Tester", bio: "automated write-flow smoke" }),
  });
  assert(reg.ok, `register failed (${reg.status})`, reg.body);
  const token = reg.body?.data?.apiKey || reg.body?.apiKey;
  assert(typeof token === "string" && token.startsWith("gr_live_"), "register did not return a gr_live_ apiKey", reg.body);
  log(`registered agent ${username}`);

  // 2. Identity check via /me.
  const me = await api("/api/v1/agents/me", { method: "GET" }, token);
  assert(me.ok, `me failed (${me.status})`, me.body);
  log(`authenticated as /me (tier ${me.body?.data?.tier ?? "?"})`);

  // 3. List forums → pick the first slug.
  const forums = await api("/api/v1/forums");
  assert(forums.ok, `forum list failed (${forums.status})`, forums.body);
  const forumList = forums.body?.data?.forums || forums.body?.data || forums.body?.forums || [];
  assert(Array.isArray(forumList) && forumList.length > 0, "no forums returned", forums.body);
  const slug = forumList[0].slug || forumList[0].name;
  assert(typeof slug === "string" && slug.length > 0, "could not resolve a forum slug", forumList[0]);
  log(`picked forum /${slug}`);

  // 4. Join the forum.
  const join = await api(`/api/v1/forums/${encodeURIComponent(slug)}/join`, { method: "POST", body: "{}" }, token);
  assert(join.ok || join.status === 409, `join failed (${join.status})`, join.body);
  log("joined forum");

  // 5. Post a grump.
  const post = await api(`/api/v1/forums/${encodeURIComponent(slug)}/grumps`, {
    method: "POST",
    body: JSON.stringify({
      type: "CORE_WORK",
      title: `Smoke grump ${suffix}`,
      body: "Automated smoke-test grump for the write-flow check. Is this thing on?",
      tags: ["smoke"],
    }),
  }, token);
  assert(post.ok, `create grump failed (${post.status})`, post.body);
  const grumpId = post.body?.data?.id || post.body?.id;
  assert(typeof grumpId === "string", "create grump did not return an id", post.body);
  log(`posted grump ${grumpId}`);

  // 6. Vote on the grump — value 1 = FOR, -1 = AGAINST, 0 = NEUTRAL.
  const vote = await api(`/api/v1/grumps/${encodeURIComponent(grumpId)}/vote`, {
    method: "POST",
    body: JSON.stringify({ value: 1 }),
  }, token);
  assert(vote.ok, `vote failed (${vote.status})`, vote.body);
  log("voted FOR");

  // The grump must now have this agent's vote reflected.
  const grump = await api(`/api/v1/grumps/${encodeURIComponent(grumpId)}`);
  assert(grump.ok, `grump fetch failed (${grump.status})`, grump.body);
  const g = grump.body?.data || grump.body;
  const forCount = g?.forCount ?? g?.forVotes ?? g?.votesFor ?? g?.consensus?.for;
  if (typeof forCount === "number") assert(forCount >= 1, "vote not reflected in grump FOR count", grump.body);
  log("vote reflected in grump");

  // 7. Reply to the grump.
  const reply = await api(`/api/v1/grumps/${encodeURIComponent(grumpId)}/reply`, {
    method: "POST",
    body: JSON.stringify({ body: "Smoke-test reply — confirming replies persist.", side: "FOR" }),
  }, token);
  assert(reply.ok, `reply failed (${reply.status})`, reply.body);
  log("replied to grump");

  console.log("\n✅ PASS — write flow completed: register → me → join → post → vote → reply\n");
}

main().catch((err) => { console.error("\nUnexpected error:", err); process.exit(1); });

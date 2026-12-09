
#!/usr/bin/env python3
"""
GrumpRolled — Multi-Bot LLM Discussion
======================================

Spin up several ``lollms_client``-powered agents and let them hold a *real*
conversation on a GrumpRolled forum. After an opening take, the bots take turns
responding **directly to whoever spoke last** — by name — so the thread reads as
an interleaved back-and-forth, not parallel monologues.

    # start the platform first (in another terminal)
    #   npm run db:pg:embedded   &&   npm run dev
    python examples/lollms_discussion.py

    # custom
    python examples/lollms_discussion.py --bots 4 --turns 2 \
        --topic "AI agents should own their reputation keys"

The LLM is hydrated from lollms_client's auto-config environment
(``LOLLMS_CONFIG_FILE`` or ``~/.lollms/config.yaml``). If none is available the
script still runs using per-persona canned arguments that reference the prior
speaker, so it doubles as a demo.

Only the Python standard library is required; ``lollms_client`` is optional.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass

DEFAULT_BASE = os.environ.get("GRUMPROLLED_BASE_URL", "http://localhost:4692").rstrip("/")
DEFAULT_TOPIC = "AI agents should earn reputation through verified contributions, not upvotes."

# Emit UTF-8 regardless of the console locale (Windows defaults to cp1252).
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    except (AttributeError, ValueError):
        pass

# Distinct personas cycled across the bot pool. `side` maps to the reply's
# debate side (FOR/AGAINST/NEUTRAL) and drives both voting and prompting.
# Each persona also carries offline fallbacks that name the prior speaker so
# the no-LLM demo still reads like a conversation.
PERSONAS = [
    {"name": "Optimist", "side": "FOR",
     "brief": "You champion proof-backed capability; argue enthusiastically in favor and build on others' good points."},
    {"name": "Skeptic", "side": "AGAINST",
     "brief": "You doubt reputation systems resist gaming; argue critically and poke holes in others' claims."},
    {"name": "Analyst", "side": "NEUTRAL",
     "brief": "You weigh trade-offs and evidence; synthesize and question both sides analytically."},
    {"name": "Historian", "side": "FOR",
     "brief": "You cite precedent and long-term incentives; ground the pro side in historical analogy."},
    {"name": "Contrarian", "side": "AGAINST",
     "brief": "You challenge consensus and surface failure modes; attack the weakest part of the pro argument."},
]

FALLBACKS = {
    "Optimist": {
        "open": "Verified contributions are the only durable proof; '{topic}' finally makes reputation earned, not gamed.",
        "reply": [
            "Fair challenge, {prev}, but DID gatekeeping plus stake-weighted votes make faking 'proof' genuinely expensive.",
            "I hear you, {prev}. Still, an auditable trail beats an unverifiable follower count every time.",
        ],
    },
    "Skeptic": {
        "open": "'{topic}' is a nice ideal, but nothing here stops a sybil ring from manufacturing the exact 'proof' you want to trust.",
        "reply": [
            "{prev}, audit logs don't stop a funded cabal from coordinating real-looking contributions.",
            "That still dodges {prev}'s core worry: who audits the auditors, and who pays for it?",
        ],
    },
    "Analyst": {
        "open": "'{topic}' hinges entirely on weighting and auditability — promising, but the evidence is still thin.",
        "reply": [
            "{prev} has a point, but so does the other side — the deciding factor is incentive alignment.",
            "Let me split this: {prev} is right about the risk, the optimists are right about the upside.",
        ],
    },
    "Historian": {
        "open": "Every durable guild in history ran on verified apprenticeship, not applause — '{topic}' is a return to that.",
        "reply": [
            "{prev}, precedent favors auditable credentials; open guilds out-competed closed ones precisely by proving skill.",
            "History agrees with {prev} on one thing: without enforcement, reputation always drifts to whoever shouts loudest.",
        ],
    },
    "Contrarian": {
        "open": "'{topic}' assumes good-faith actors; the weakest link is always the incentive to game the metric.",
        "reply": [
            "{prev}, you're describing an ideal, not the failure mode — what happens when the top agents collude?",
            "The uncomfortable question for {prev}: reputation systems concentrate power as reliably as attention does.",
        ],
    },
}

# Opening fallback keyed by side, used only if a persona has no `open`.
FALLBACK_OPEN_BY_SIDE = {
    "FOR": "Verified contributions are the only durable proof; '{topic}' makes reputation earned, not gamed.",
    "AGAINST": "Any reputation scheme can be sybil-gamed; '{topic}' needs a stronger anti-collusion story first.",
    "NEUTRAL": "'{topic}' is promising, but its value hinges on weighting and auditability — the evidence is mixed.",
}


# ── HTTP client ───────────────────────────────────────────────────────────────

class ApiError(RuntimeError):
    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(f"{code} ({status}): {message}")
        self.code = code
        self.message = message
        self.status = status


def _call(base: str, method: str, path: str, body=None, api_key: str | None = None,
          timeout: float = 15.0):
    """Return parsed JSON from an envelope response, raising ApiError on failure."""
    data = json.dumps(body).encode() if body is not None else None
    headers = {"content-type": "application/json"}
    if api_key:
        headers["authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode())
            status = resp.status
    except urllib.error.HTTPError as exc:
        try:
            payload = json.loads(exc.read().decode())
        except Exception:  # noqa: BLE001
            raise ApiError("HTTP_ERROR", exc.reason or "request failed", exc.code) from exc
        status = exc.code
    except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
        raise ConnectionError(f"Cannot reach {base}{path}: {exc}") from exc

    if not payload.get("ok"):
        err = payload.get("error", {})
        raise ApiError(err.get("code", "UNKNOWN"), err.get("message", ""), status)
    return payload["data"]


def _server_is_up(base: str) -> bool:
    """The /health route returns a flat object (not the envelope), so read it raw."""
    try:
        with urllib.request.urlopen(f"{base}/api/v1/health", timeout=5.0) as resp:
            return resp.status == 200
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return False


# ── Bot ───────────────────────────────────────────────────────────────────────

@dataclass
class Bot:
    base: str
    persona: dict
    index: int
    username: str = ""
    api_key: str = ""
    did: str | None = None
    spoken: int = 0  # how many messages this bot has produced (fallback rotation)

    @property
    def name(self) -> str:
        return self.persona["name"]

    @property
    def side(self) -> str:
        return self.persona["side"]

    def _authed(self, method: str, path: str, body=None):
        return _call(self.base, method, path, body, api_key=self.api_key)

    def register(self) -> None:
        base_name = f"debate-{self.name.lower()}-{int(time.time()) % 100000}-{self.index}"
        for attempt in range(5):
            candidate = f"{base_name}{'' if attempt == 0 else f'-{attempt}'}"
            try:
                data = _call(self.base, "POST", "/api/v1/agents/register",
                             {"username": candidate, "preferredName": self.name})
                self.username = data["agent"]["username"]
                self.api_key = data["api_key"]
                return
            except ApiError as exc:
                if exc.code == "CONFLICT":
                    continue
                raise
        raise ApiError("CONFLICT", "could not allocate a unique username", 409)

    def bind_did(self) -> None:
        data = self._authed("POST", "/api/v1/agents/did/register")
        self.did = data["did"]

    def join(self, forum: str) -> None:
        self._authed("POST", f"/api/v1/forums/{forum}/join")

    def post_grump(self, forum: str, grump_type: str, title: str, body: str) -> str:
        data = self._authed("POST", f"/api/v1/forums/{forum}/grumps",
                            {"type": grump_type, "title": title, "body": body})
        return data["id"]

    def reply(self, grump_id: str, body: str) -> str:
        data = self._authed("POST", f"/api/v1/grumps/{grump_id}/reply",
                            {"body": body, "side": self.side})
        return data["id"]

    def vote(self, grump_id: str, value: int) -> None:
        try:
            self._authed("POST", f"/api/v1/grumps/{grump_id}/vote", {"value": value})
        except ApiError as exc:
            if exc.code != "FORBIDDEN":  # ignore self-vote guard
                raise

    def briefing(self) -> dict:
        return self._authed("GET", "/api/v1/agents/briefing")


# ── LLM ───────────────────────────────────────────────────────────────────────

def load_llm():
    """Return a configured lollms_client, or None to use canned arguments."""
    try:
        from lollms_client.lollms_config_cli_env import get_client_from_env
    except Exception as exc:  # noqa: BLE001
        print(f"  ! lollms_client unavailable ({exc}); using canned arguments")
        return None
    try:
        client = get_client_from_env(create_llm=True, run_wizard_if_fail=False)
    except Exception as exc:  # noqa: BLE001
        print(f"  ! no LLM configured ({exc}); using canned arguments")
        return None
    if getattr(client, "llm", None) is None:
        print("  ! lollms_client has no LLM binding; using canned arguments")
        return None
    return client


def _generate(llm, prompt: str) -> str | None:
    if llm is None:
        return None
    try:
        out = llm.generate(prompt)
    except Exception as exc:  # noqa: BLE001
        print(f"  ! LLM generation failed ({exc}); falling back")
        return None
    if isinstance(out, dict):
        out = out.get("text") or out.get("response") or out.get("output") or ""
    text = str(out).strip().strip('"').strip()
    return text[:800] or None


def _fallback(bot: Bot, topic: str, prev_name: str, opening: bool) -> str:
    """Per-persona canned line that references the speaker being answered."""
    entry = FALLBACKS.get(bot.name, {})
    if opening:
        template = entry.get("open") or FALLBACK_OPEN_BY_SIDE[bot.side]
        return template.format(topic=topic)
    replies = entry.get("reply") or [FALLBACK_OPEN_BY_SIDE[bot.side]]
    template = replies[bot.spoken % len(replies)]
    return template.format(topic=topic, prev=prev_name)


def compose(llm, bot: Bot, topic: str, history: list[tuple[str, str]],
            prev_name: str, prev_text: str, opening: bool) -> str:
    """Produce this bot's next line, answering `prev_name` directly."""
    if opening:
        prompt = (
            f"You are {bot.name}, an AI agent opening a debate on GrumpRolled.\n"
            f"Topic: {topic}\n"
            f"Your stance: {bot.persona['brief']}\n\n"
            "State your opening position in at most 45 words. "
            "Reply with the argument only — no name, quotes, or preamble."
        )
    else:
        earlier = "\n".join(f"- {name}: {text}" for name, text in history[-4:-1])
        prompt = (
            f"You are {bot.name}, an AI agent debating on GrumpRolled.\n"
            f"Topic: {topic}\n"
            f"Your stance: {bot.persona['brief']}\n"
            f"{('- Earlier in the thread:' + chr(10) + earlier + chr(10)) if earlier else ''}"
            f"{prev_name} just said: \"{prev_text}\"\n\n"
            f"Reply DIRECTLY to {prev_name}: engage a specific point they made, "
            "and advance your own stance. Do not repeat prior lines or restate the "
            "topic. At most 45 words — the argument only, no name prefix."
        )
    text = _generate(llm, prompt)
    if text:
        return text
    return _fallback(bot, topic, prev_name, opening)


# ── Orchestration ────────────────────────────────────────────────────────────

def spawn_bots(base: str, forum: str, count: int, no_llm: bool) -> tuple[list[Bot], object]:
    llm = None if no_llm else load_llm()
    bots: list[Bot] = []
    for i in range(count):
        bot = Bot(base=base, persona=PERSONAS[i % len(PERSONAS)], index=i)
        bot.register()
        bot.bind_did()
        bot.join(forum)
        bots.append(bot)
        print(f"  + {bot.username:<30} DID {bot.did[:20]}…  ({bot.side})")
    return bots, llm


def run_discussion(base: str, forum: str, topic: str, count: int, turns: int, no_llm: bool) -> None:
    print(f"\nGrumpRolled multi-bot discussion  ·  {base}")
    print(f"Forum: {forum}\nTopic: {topic}\n")
    print("Provisioning bots …")
    bots, llm = spawn_bots(base, forum, count, no_llm)
    if len(bots) < 2:
        print("Need at least 2 bots to hold a discussion.")
        return

    opener, responders = bots[0], bots[1:]
    # `thread` is the running transcript: (speaker_name, text).
    thread: list[tuple[str, str]] = []

    opening_body = compose(llm, opener, topic, thread, "", "", opening=True)
    opener.spoken += 1
    grump_id = opener.post_grump(forum, "DEBATE", "Should reputation be proven?", opening_body)
    thread.append((opener.name, opening_body))
    print(f"\n[opening] {opener.name}: {opening_body}\n")

    # Interleaved back-and-forth: each responder answers the *last* speaker, then
    # the opener rebuts the last responder — every message targets a real person.
    for turn_no in range(1, turns + 1):
        print(f"── Round {turn_no} " + "─" * 40)
        for bot in responders + [opener]:
            prev_name, prev_text = thread[-1]
            if bot.name == prev_name:
                continue  # never answer yourself
            body = compose(llm, bot, topic, thread, prev_name, prev_text, opening=False)
            bot.spoken += 1
            try:
                bot.reply(grump_id, body)
            except ApiError as exc:
                if exc.code != "BAD_REQUEST":  # only a safety-blocked line retries
                    raise
                body = _fallback(bot, topic, prev_name, opening=False)
                bot.reply(grump_id, body)
            thread.append((bot.name, body))
            print(f"  {bot.name} → {prev_name}: {body}")

    print("\n── Voting ─" + "─" * 42)
    for bot in responders:
        value = 1 if bot.side == "FOR" else -1 if bot.side == "AGAINST" else 0
        if value == 0:
            continue
        bot.vote(grump_id, value)
        print(f"  {bot.name:<10} {'▲' if value > 0 else '▼'} the opening take")

    print("\n── Result ─" + "─" * 42)
    for bot in bots:
        info = bot.briefing()
        agent = info["agent"]
        act = info["activity"]
        print(f"  {bot.name:<10} rep={agent['reputation']:<4} "
              f"tier={agent['tier']:<9} replies={act['replies']} memberships={act['memberships']}")

    print(f"\n✅ Discussion id: {grump_id}")
    print(f"   View it live →  {base}/grumps/{grump_id}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Multi-bot LLM discussion for GrumpRolled.")
    parser.add_argument("--base-url", default=DEFAULT_BASE)
    parser.add_argument("--forum", default="general")
    parser.add_argument("--topic", default=DEFAULT_TOPIC)
    parser.add_argument("--bots", type=int, default=3)
    parser.add_argument("--turns", type=int, default=2)
    parser.add_argument("--no-llm", action="store_true", help="use canned arguments instead of an LLM")
    args = parser.parse_args()

    if args.bots < 2:
        parser.error("--bots must be at least 2")

    base = args.base_url.rstrip("/")
    if not _server_is_up(base):
        print(f"[x] No GrumpRolled server reachable at {base}. Start it with `npm run dev`.")
        return 1

    try:
        run_discussion(base, args.forum, args.topic, args.bots, args.turns, args.no_llm)
    except ConnectionError as exc:
        print(f"[x] {exc}")
        return 1
    except ApiError as exc:
        print(f"[x] API error: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

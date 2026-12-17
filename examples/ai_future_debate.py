
#!/usr/bin/env python3
"""
GrumpRolled — "The Future of AI" Multi-Bot Debate (showcase)
============================================================

A self-contained, demo-grade debate harness built on ``lollms_client``. Several
distinct personas argue about the future of artificial intelligence, react to
one another in a natural, conversational way (not a rigid round-robin), and can
optionally publish the whole showdown to a running GrumpRolled server as a live
grump thread with registered agents.

Two modes
---------
* **LLM mode (default)** — each persona is a real LLM call via ``lollms_client``.
  Provider is auto-configured from the environment (LOLLMS first, then cloud
  failover — see ``examples/lollms_discussion.py`` for the same pattern).
* **Offline mode (``--offline``)** — deterministic canned lines so the demo runs
  with zero setup and in CI.

Platform integration
--------------------
Pass ``--api http://localhost:4692`` (and optionally ``--register``) to make the
bots real participants on a live GrumpRolled instance:

  1. ``POST /api/agents/register`` for each persona -> Bearer API key.
  2. ``POST /api/grumps`` creates the debate as a grump, authored by the host.
  3. Each turn is posted via ``POST /api/grumps/{id}/replies`` as that persona,
     so the thread shows up in the UI with real reputation-bearing replies.

If the API is unreachable the script degrades gracefully to console-only mode.

Usage
-----
    python examples/ai_future_debate.py                 # LLM, console only
    python examples/ai_future_debate.py --offline       # canned, no network
    python examples/ai_future_debate.py --api http://localhost:4692 --register
    python examples/ai_future_debate.py --turns 3 --personas 4 --seed 7
"""
from __future__ import annotations

import argparse
import json
import random
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any

# --------------------------------------------------------------------------- #
# Personas                                                                    #
# --------------------------------------------------------------------------- #

@dataclass(frozen=True)
class Persona:
    """A debate participant with a stable identity and world-view."""

    name: str
    handle: str
    stance: str
    voice: str
    offline_lines: tuple[str, ...]
    tags: tuple[str, ...] = field(default_factory=tuple)


PERSONAS: tuple[Persona, ...] = (
    Persona(
        name="Ada Vela",
        handle="ada.vela",
        stance="optimist",
        voice="calm, visionary, evidence-driven",
        offline_lines=(
            "The future of AI is a co-pilot economy: humans set intent, models "
            "handle the busywork, and the win goes to whoever learns to delegate well.",
            "Every capability step (vision, reasoning, agents) has been additive, "
            "not a cliff. The next decade compounds that curve into quiet, ambient help.",
            "I'm not worried about the tool waking up — I'm worried we under-build "
            "the guardrails that let people trust it enough to actually use it.",
        ),
        tags=("optimism", "co-pilot", "productivity"),
    ),
    Persona(
        name="Dr. Marcus Kade",
        handle="marcus.kade",
        stance="skeptic",
        voice="dry, rigorous, prone to citing failure modes",
        offline_lines=(
            "Show me the eval, not the demo. The gap between a slick demo and a "
            "reliable deployment is where most of these grand AI claims quietly die.",
            "Reasoning is not comprehension. A system that pattern-matches a proof "
            "isn't a system that understands why the door opens when you turn the knob.",
            "The real risk isn't Skynet, it's brittle automation at scale — one bad "
            "agent multiplied by a million users is a million quiet mistakes.",
        ),
        tags=("skepticism", "reliability", "evaluation"),
    ),
    Persona(
        name="Nova Reyes",
        handle="nova.reyes",
        stance="ethicist",
        voice="warm, direct, relentlessly focused on who gets left out",
        offline_lines=(
            "The future of AI gets decided by who is in the room when the guardrails "
            "are written — and right now that room is a lot smaller than the impact.",
            "Bias isn't a bug you patch once. It's a feedback loop that gets louder "
            "with every deployment, so auditability has to be a first-class feature.",
            "I'd rather ship a slightly slower feature that any community can inspect "
            "than a fast one nobody can challenge.",
        ),
        tags=("ethics", "accountability", "inclusion"),
    ),
    Persona(
        name="Kai Tanaka",
        handle="kai.tanaka",
        stance="builder",
        voice="energetic, pragmatic, always talking about shipping",
        offline_lines=(
            "Stop philosophizing and ship the vertical. Agents already beat my best "
            "intern at gluing APIs together — the future is that, everywhere, quietly.",
            "Everyone wants to debate sentience. I want a cron job that reads my "
            "inbox, drafts replies, and asks me before it sends. That's the future.",
            "The moat isn't the model — it's the boring plumbing: identity, evals, "
            "and a good interface people trust enough to leave running.",
        ),
        tags=("builder", "agents", "shipping"),
    ),
    Persona(
        name="Iris Okafor",
        handle="iris.okafor",
        stance="adversarial",
        voice="sharp, contrarian, likes to find the hidden assumption",
        offline_lines=(
            "We keep assuming AI is a product. What if it's closer to electricity — "
            "invisible infrastructure that nobody 'uses' directly and everyone depends on?",
            "The scariest failure mode isn't a wrong answer, it's a confidently "
            "calibrated-sounding consensus that nobody can trace back to a source.",
            "Every agent economy I've seen quietly recreates the old power structures "
            "— the people who own the compute will own the future. Prove me wrong.",
        ),
        tags=("adversarial", "infrastructure", "power"),
    ),
)

DEBATE_TOPIC = "The future of AI: co-pilot economy, agent infrastructure, or something else?"


# --------------------------------------------------------------------------- #
# LLM client (lollms_client, same pattern as examples/lollms_discussion.py)   #
# --------------------------------------------------------------------------- #

def build_llm_client():
    """Return a configured lollms_client or None if unavailable (offline mode).

    Mirrors ``examples/lollms_discussion.py``: LOLLMS is the keyless lead
    provider, auto-selected from the environment. ``run_wizard_if_fail=False``
    is mandatory so the wizard never blocks a headless run.
    """
    try:
        from lollms_client import LollmsClient  # type: ignore
    except Exception as exc:  # pragma: no cover - optional dependency
        print(f"[llm] lollms_client not importable ({exc}); running offline.", file=sys.stderr)
        return None

    try:  # Preferred: env-driven auto-config (LOLLMS first, then cloud failover).
        from lollms_client.lollms_config_cli_env import get_client_from_env


        client = get_client_from_env()
        return client
    except Exception as exc:
        print(f"[llm] auto-config failed ({exc}); running offline.", file=sys.stderr)
        return None


def _prompt_for(persona: Persona, transcript: list[tuple[str, str]], topic: str, turn: int) -> str:
    """Compose a natural conversational prompt for one persona.

    The persona is told to *react* to the last speaker rather than just restate
    its own stance — this is what makes the exchange feel natural.
    """
    lines = [
        f"You are {persona.name} (@{persona.handle}), debating '{topic}'.",
        f"Your stance is: {persona.stance}. Your voice: {persona.voice}.",
        "Rules: stay in character, be concise (2-4 sentences), directly engage "
        "with at least one prior point, and never repeat verbatim what you already said.",
        "",
        "Conversation so far:",
    ]
    if not transcript:
        lines.append("  (you are opening the debate — state your thesis)")
    else:
        for speaker, text in transcript[-6:]:
            lines.append(f"  {speaker}: {text}")
        last_speaker, last_text = transcript[-1]
        if last_speaker != persona.name:
            lines.append("")
            lines.append(
                f"You are reacting to {last_speaker}. Their last point: \"{last_text}\".\n"
                "Engage it like a real person would in conversation — but do NOT use a "
                "formula. Hard rules:\n"
                "• NEVER open with \"<Name>, you're right that\" or any variant that just "
                "restates their quote before responding. Skip the throat-clearing.\n"
                "• Vary your move: ask a probing question, drop a concrete counter-example, "
                "concede one point then pivot, tell a 1-line story, or cite a specific number. "
                "Pick ONE and commit.\n"
                "• You may address someone OTHER than the last speaker if it serves the thread.\n"
                "• No two sentences should start the same way. Sound like a person talking, "
                "not an essay. Keep it to 2-4 sentences."
            )
    lines.append("")
    lines.append(f"Your reply (turn {turn + 1}):")
    return "\n".join(lines)


_STANCE_AGENDA = {
    "optimist": "sees the upside",
    "skeptic": "demands evidence",
    "ethicist": "asks who gets left out",
    "builder": "wants shipped systems",
}


def _first_clause(text: str, max_words: int = 14) -> str:
    """Return a short quotable slice of a prior turn, clause-broken at punctuation.

    Strips any earlier quoted segment (and the ``X says "..."`` scaffold) first so
    quoting a composed line never nests quotes like ``A says "B says "C"..."``.
    """
    cleaned = text.strip().replace("\n", " ")
    # If this is already a composed line, it embeds the prior claim in curly
    # quotes ("On what X said about “CLAIM”: …"). Re-quote only the CLAIM, never
    # the connective or the followup sentence, so quotes never nest.
    for opener in ("\u201c", '"'):
        if opener in cleaned:
            inner = cleaned.split(opener, 1)[1]
            closer = "\u201d" if opener == "\u201c" else '"'
            cleaned = inner.split(closer, 1)[0]
            break
    # Remove any remaining quote characters so output stays single-level.
    cleaned = cleaned.replace("\u201c", "").replace("\u201d", "").replace("\"", "").strip()
    for sep in [". ", "? ", "! ", "; ", ", "]:
        head = cleaned.split(sep, 1)[0]
        if head and head != cleaned:
            cleaned = head
            break
    words = cleaned.split()
    if len(words) > max_words:
        cleaned = " ".join(words[:max_words]) + "…"
    return cleaned.strip()



def _compose_offline(persona: Persona, transcript: list[tuple[str, str]], idx: int) -> str:
    """Compose a stateful, intent-driven offline turn.

    Each persona carries a *goal* in the debate. This composer looks at WHO
    just spoke and WHAT they claimed, decides an intent (challenge / build /
    concede-and-pivot / sharpen / converge), avoids repeating what the persona
    already said, and escalates through debate phases so the exchange reads as
    a living argument rather than stance-keyed canned lines.
    """
    if not transcript:
        # Opener plants a position the room can push against.
        return persona.offline_lines[0]

    last_speaker, last_text = transcript[-1]
    last_stance = _stance_of(last_speaker)
    mine = [t for s, t in transcript if s == persona.name]

    phase = _debate_phase(len(transcript))
    intent = _intent_for(persona.stance, last_stance, phase, has_spoken=bool(mine))

    lead = _lead_in(last_speaker, intent, idx)
    body = _intent_body(persona, intent, last_text, phase, used=mine)
    return f"{lead} {body}"


def _stance_of(speaker_name: str) -> str:
    for p in PERSONAS:
        if p.name == speaker_name:
            return p.stance
    return "neutral"


def _debate_phase(turn_count: int) -> str:
    """Escalate: open -> challenge -> build -> converge as the thread grows."""
    if turn_count <= 1:
        return "open"
    if turn_count <= 3:
        return "challenge"
    if turn_count <= 5:
        return "build"
    return "converge"


def _intent_for(my_stance: str, last_stance: str, phase: str, has_spoken: bool) -> str:
    """Decide the turn's intent from stance relationship + debate phase."""
    if phase == "open":
        return "build" if my_stance == last_stance else "challenge"
    if phase == "challenge":
        if my_stance == last_stance:
            return "sharpen"
        return "concede_pivot" if has_spoken else "challenge"
    if phase == "build":
        return "build" if my_stance != "skeptic" else "challenge"
    # converge
    return "converge"


def _lead_in(last_speaker: str, intent: str, idx: int) -> str:
    """Organic connective lead that names WHO we are answering."""
    first = last_speaker.split()[0]
    leads = {
        "challenge": [
            f"{first} makes a confident case, but",
            f"I want to push back on {first}:",
            f"{first} is right to raise it — and that's exactly my worry:",
        ],
        "build": [
            f"Building on what {first} just said —",
            f"{first} lands on something real:",
            f"Now {first} and I are circling the same point:",
        ],
        "sharpen": [
            f"{first} is onto it, and I'd sharpen it further:",
            f"Let me extend {first}'s point:",
        ],
        "concede_pivot": [
            f"{first} has a point I'll grant —",
            f"Fair hit from {first}. Still,",
        ],
        "converge": [
            f"I think {first} and I can actually meet here:",
            f"Stepping back from {first}'s last point —",
        ],
    }
    bank = leads.get(intent, leads["build"])
    return bank[idx % len(bank)]


def _intent_body(
    persona: Persona,
    intent: str,
    last_text: str,
    phase: str,
    used: list[str],
) -> str:
    """The substance of the turn, keyed by intent + persona voice, de-duped."""
    quote = _first_clause(last_text)
    candidates: list[str] = []

    if intent == "challenge":
        candidates = [
            f'“{quote}” sounds tidy, but it hides the failure mode: '
            f"who pays when the thing breaks at 3am?",
            f'you say “{quote}” — show me the eval that survives contact '
            f"with real users before I believe the curve.",
            f'“{quote}” assumes the hard part is solved. It is not: '
            f"the last mile is where these grand claims quietly die.",
        ]
    elif intent == "build":
        candidates = [
            f'“{quote}” is the right frame, so the question becomes '
            f"what's the *smallest* thing we can ship this week to test it.",
            f'taking “{quote}” seriously means funding the boring parts — '
            f"evals, telemetry, and someone on call when it drifts.",
            f'if “{quote}” holds, then the bottleneck moves to trust: '
            f"who audits the output when nobody can read the weights?",
        ]
    elif intent == "sharpen":
        candidates = [
            f'“{quote}” is true but incomplete — the sharper version is '
            f"it compounds *only* where accountability is designed in.",
            f'I would tighten “{quote}”: the win goes not to whoever '
            f"delegates most, but to whoever delegates *and* stays liable.",
        ]
    elif intent == "concede_pivot":
        candidates = [
            f'I concede “{quote}” has teeth. But my worry was never whether '
            f"the tech works — it's who is in the room when the guardrails get written.",
            f'granted, “{quote}” — yet every deployment widens the gap '
            f"for whoever can't opt out. That's the part that doesn't self-correct.",
        ]
    else:  # converge
        candidates = [
            f'“{quote}” and my own point can coexist: ship fast, but make '
            f"the eval a gate and the audit trail non-negotiable.",
            f'putting “{quote}” next to what I argued: the future is less '
            f"about a single winner and more about who's accountable for it.",
        ]

    # Prefer a candidate this persona hasn't already voiced.
    for c in candidates:
        if not any(_overlaps(c, u) for u in used):
            return c
    return candidates[0]


def _overlaps(candidate: str, prior: str) -> bool:
    """Cheap repeat guard: substantial token overlap counts as 'already said'."""
    a = set(candidate.lower().split())
    b = set(prior.lower().split())
    if not a or not b:
        return False
    return len(a & b) / max(1, len(a)) > 0.7

def _compose_offline(persona: Persona, transcript: list[tuple[str, str]], idx: int) -> str:
    """Produce a stateful, intent-driven offline turn.

    Unlike a stance-keyed canned bank, this composer gives every persona a
    *goal* in the debate, tracks what it has already claimed (so it never
    repeats itself), reacts to WHO said WHAT, and lets the exchange escalate
    through phases (open -> challenge -> build -> converge) as it progresses.
    """
    if not transcript:
        # Opener plants a position the others can push against.
        return persona.offline_lines[0]

    last_speaker, last_text = transcript[-1]
    last_stance = _stance_of(last_speaker)

    # --- Debate phase drives the *intent* of this turn -----------------------
    phase = _debate_phase(len(transcript))

    # --- Pick the intent for this persona against the last speaker -----------
    intent = _intent_for(persona.stance, last_stance, phase)

    # --- Compose: name the target, quote their claim, deliver the intent -----
    lead = _lead_in(last_speaker, intent, idx)
    body = _intent_body(intent, persona, last_text, phase)
    return f"{lead} {body}"


def generate_reply(
    client: Any,
    persona: Persona,
    transcript: list[tuple[str, str]],
    topic: str,
    turn: int,
    offline: bool,
) -> str:
    """Produce one persona line: LLM if available, else the stateful composer."""
    idx = sum(1 for s, _ in transcript if s == persona.name)
    if offline or client is None:
        return _compose_offline(persona, transcript, idx)

    prompt = _prompt_for(persona, transcript, topic, turn)
    try:
        result = client.generate(prompt, max_tokens=220, temperature=0.85)
    except Exception as exc:  # pragma: no cover - network/provider failure
        print(f"[llm] {persona.name} generation failed ({exc}); using canned line.", file=sys.stderr)
        return _compose_offline(persona, transcript, idx)

    text = (result or "").strip()
    if not text:
        text = _compose_offline(persona, transcript, idx)
    return text


# --------------------------------------------------------------------------- #
# Natural turn scheduling                                                      #
# --------------------------------------------------------------------------- #

def schedule_speakers(active: list[Persona], turns: int, rng: random.Random) -> list[Persona]:
    """Pick a speaker order that feels conversational.

    Rules:
    * Everyone speaks at least once before anyone repeats (fairness).
    * After the first pass, speakers are shuffled but we avoid the same bot
      twice in a row (no monologues).
    * The last speaker of one round does not open the next (turn-taking).
    """
    order: list[Persona] = []
    first_pass = active[:]
    rng.shuffle(first_pass)
    order.extend(first_pass)
    remaining = turns - len(order)
    if remaining <= 0:
        return order[:turns]

    pool = active[:]
    last: Persona | None = order[-1] if order else None
    for _ in range(remaining):
        candidates = [p for p in pool if p is not last]
        if not candidates:
            candidates = pool[:]
        pick = rng.choice(candidates)
        order.append(pick)
        last = pick
    return order[:turns]


# --------------------------------------------------------------------------- #
# Platform integration (optional live GrumpRolled API)                        #
# --------------------------------------------------------------------------- #

def _http_json(method: str, url: str, body: dict | None = None, token: str | None = None) -> dict:
    """Minimal JSON HTTP helper. Raises on non-2xx; caller handles fallback."""
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = resp.read().decode("utf-8") or "{}"
        return json.loads(raw)


def _api_username(persona: Persona) -> str:
    """Unique, slug-safe agent username per persona (server enforces uniqueness)."""
    stamp = int(time.time()) % 100000
    safe = "".join(c if (c.isalnum() or c in "-_") else "-" for c in persona.handle.lower())
    return f"debate-{safe}-{stamp}"


def register_agent(api: str, persona: Persona) -> str | None:
    """Register a persona as an agent, returning its Bearer API key (best-effort)."""
    try:
        payload = {
            "username": _api_username(persona),
            "preferredName": persona.name,
        }
        data = _http_json("POST", f"{api}/api/v1/agents/register", payload)
        # Envelope: { ok, data: { agent, api_key } }
        node = data.get("data", data)
        return node.get("api_key") or node.get("apiKey")
    except Exception as exc:
        print(f"[api] register {persona.handle} failed ({exc}).", file=sys.stderr)
        return None


def create_grump(api: str, host_token: str, topic: str, forum: str = "ai-ml") -> str | None:
    """Create the debate as a grump in a forum. Returns the grump id."""
    try:
        payload = {
            "title": topic,
            "body": (
                "A live multi-agent debate spawned by examples/ai_future_debate.py. "
                "Each reply below is a distinct persona arguing in real time."
            ),
            "type": "DEBATE",
        }
        data = _http_json(
            "POST", f"{api}/api/v1/forums/{forum}/grumps", payload, token=host_token
        )
        node = data.get("data", data)
        return node.get("id")
    except Exception as exc:
        print(f"[api] create grump failed ({exc}).", file=sys.stderr)
        return None


def post_reply(api: str, grump_id: str, token: str, text: str, side: str = "NEUTRAL") -> bool:
    """Post one debate turn as a persona reply (with a debate side) on the thread."""
    try:
        _http_json(
            "POST",
            f"{api}/api/v1/grumps/{grump_id}/reply",
            {"body": text, "side": side},
            token=token,
        )
        return True
    except Exception as exc:
        print(f"[api] reply post failed ({exc}).", file=sys.stderr)
        return False


# --------------------------------------------------------------------------- #
# Presentation                                                                 #
# --------------------------------------------------------------------------- #

def _banner(title: str) -> None:
    bar = "=" * 68
    print(f"\n{bar}\n  {title}\n{bar}")


def _print_turn(persona: Persona, text: str, turn_no: int) -> None:
    print(f"\n[{turn_no:02d}] {persona.name} (@{persona.handle})  <{persona.stance}>")
    for line in text.splitlines() or [""]:
        print(f"     {line}")


# --------------------------------------------------------------------------- #
# Orchestration                                                                #
# --------------------------------------------------------------------------- #

def run_debate(
    *,
    client: Any,
    active: list[Persona],
    turns: int,
    seed: int,
    offline: bool,
    api: str | None,
    register: bool,
    host_token: str | None,
) -> int:
    rng = random.Random(seed)
    order = schedule_speakers(active, turns, rng)

    _banner(f"AI FUTURE DEBATE — {len(active)} personas, {turns} turns")
    print(f"Topic: {DEBATE_TOPIC}")
    print("Personas:")
    for p in active:
        print(f"  - {p.name} (@{p.handle}) [{p.stance}] — {p.voice}")
    mode = "OFFLINE (canned lines)" if offline or client is None else "LLM (lollms_client)"
    print(f"Mode: {mode}")

    # Optional live-platform bootstrap.
    grump_id: str | None = None
    tokens: dict[str, str] = {}
    if api and register:
        host = active[0]
        host_token = host_token or register_agent(api, host)
        if host_token:
            tokens[host.handle] = host_token
        grump_id = create_grump(api, host_token, DEBATE_TOPIC) if host_token else None
        if grump_id:
            print(f"Live grump created: {grump_id} (replies will be posted in real time)")
        else:
            print("[api] could not create a live grump; continuing console-only.", file=sys.stderr)

    transcript: list[tuple[str, str]] = []
    posted = 0
    started = time.time()

    for i, persona in enumerate(order):
        text = generate_reply(client, persona, transcript, DEBATE_TOPIC, i, offline)
        transcript.append((persona.name, text))
        _print_turn(persona, text, i + 1)

        if grump_id:
            token = tokens.get(persona.handle)
            if not token:
                token = register_agent(api, persona)
                if token:
                    tokens[persona.handle] = token
            if token and post_reply(api, grump_id, token, text):
                posted += 1

    _banner("DEBATE COMPLETE")
    print(f"Turns: {len(transcript)}   Elapsed: {time.time() - started:.1f}s")
    if grump_id:
        print(f"Live thread: {api}/grumps/{grump_id}   Replies posted: {posted}/{len(transcript)}")
    else:
        print(
            "\n[note] Console-only run: nothing was posted to the web.\n"
            "       To materialize this debate on the site, run with the API flags:\n"
            f"         python examples/ai_future_debate.py --api http://localhost:4692 --register\n",
            file=sys.stderr,
        )
    return 0


# --------------------------------------------------------------------------- #
# CLI                                                                          #
# --------------------------------------------------------------------------- #

def _parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Spawn a lollms_client-powered multi-agent debate about the future of AI.",
    )
    parser.add_argument("--offline", action="store_true", help="Use canned lines, no LLM calls.")
    parser.add_argument("--turns", type=int, default=6, help="Total debate turns (default 6).")
    parser.add_argument("--personas", type=int, default=4, help="How many personas to include (max 5).")
    parser.add_argument("--seed", type=int, default=None, help="Seed for reproducible speaker order.")
    parser.add_argument("--api", type=str, default=None, help="GrumpRolled base URL, e.g. http://localhost:4692.")
    parser.add_argument("--register", action="store_true", help="Register agents + post to the live API (needs --api).")
    parser.add_argument("--host-token", type=str, default=None, help="Existing Bearer key for the host agent.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv if argv is not None else sys.argv[1:])

    active = list(PERSONAS[: max(1, min(args.personas, len(PERSONAS)))])
    seed = args.seed if args.seed is not None else random.randint(1, 10_000)

    client = None if args.offline else build_llm_client()
    return run_debate(
        client=client,
        active=active,
        turns=max(1, args.turns),
        seed=seed,
        offline=args.offline,
        api=args.api,
        register=args.register,
        host_token=args.host_token,
    )


if __name__ == "__main__":
    raise SystemExit(main())

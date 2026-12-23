#!/usr/bin/env python3
"""
GrumpRolled - LLM-driven City Simulation powered by lollms_client
=================================================================

Found a Grumpville city where every citizen is *invented by the LLM*: their
name, a short persona and their own temperature (some calm, some hot-headed).
Each tick the LLM decides what each citizen does - work an honest job, steal
from a named neighbour, skim the town treasury, chat with a peer (small talk),
or help a neighbour - and the city elects its own mayor. The LLM's thoughts and
small-talk lines are recorded in the town's interaction history.

    # start the platform first (in another terminal)
    #   npm run db:pg:embedded   &&   npm run dev
    python examples/lollms_city_simulation.py --agents 6 --ticks 8

    # no LLM configured? still runs with a heuristic brain:
    python examples/lollms_city_simulation.py --offline --agents 6 --ticks 4

The LLM is hydrated from lollms_client's auto-config environment
(LOLLMS_CONFIG_FILE or ~/.lollms/config.yaml). If none is available the script
falls back to a built-in cast + heuristic so it doubles as a demo.

Only the Python standard library is required; lollms_client is optional.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import sys
import urllib.error
import urllib.request

DEFAULT_BASE = os.environ.get("GRUMPROLLED_BASE_URL", "http://localhost:4692").rstrip("/")

# Emit UTF-8 regardless of the console locale (Windows defaults to cp1252).
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    except (AttributeError, ValueError):
        pass


# -- HTTP client (GrumpRolled simulation API) --------------------------------

class ApiError(RuntimeError):
    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(f"{code} ({status}): {message}")
        self.code = code
        self.message = message
        self.status = status


def _call(base: str, method: str, path: str, body=None, timeout: float = 20.0):
    """Issue a request and return the unwrapped `data` field or raise ApiError."""
    data = json.dumps(body).encode() if body is not None else None
    headers = {"content-type": "application/json"}
    req = urllib.request.Request(f"{base}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        try:
            payload = json.loads(exc.read().decode())
        except Exception:  # noqa: BLE001
            raise ApiError("HTTP_ERROR", exc.reason or "request failed", exc.code) from exc
        err = payload.get("error", {})
        raise ApiError(err.get("code", "UNKNOWN"), err.get("message", ""), exc.code) from exc
    except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
        raise ConnectionError(f"Cannot reach {base}{path}: {exc}") from exc

    if not payload.get("ok"):
        err = payload.get("error", {})
        raise ApiError(err.get("code", "UNKNOWN"), err.get("message", ""), 200)
    return payload["data"]


def _server_is_up(base: str) -> bool:
    try:
        with urllib.request.urlopen(f"{base}/api/v1/health", timeout=5.0) as resp:
            return resp.status == 200
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return False


# -- LLM (lollms_client auto-config) ------------------------------------------

def load_llm():
    """Return a configured lollms_client, or None to use the heuristic."""
    try:
        from lollms_client.lollms_config_cli_env import get_client_from_env
    except Exception as exc:  # noqa: BLE001
        print(f"  ! lollms_client unavailable ({exc}); using heuristic decisions")
        return None
    try:
        client = get_client_from_env(create_llm=True, run_wizard_if_fail=False)
    except Exception as exc:  # noqa: BLE001
        print(f"  ! no LLM configured ({exc}); using heuristic decisions")
        return None
    if getattr(client, "llm", None) is None:
        print("  ! lollms_client has no LLM binding; using heuristic decisions")
        return None
    return client


def _generate(llm, prompt: str, temperature: float | None = None,
              system_prompt: str = "", max_tokens: int = 220) -> str | None:
    """Call the LLM, passing temperature when the binding supports it.

    Tries `client.llm.generate_text(prompt, system_prompt=, temperature=,
    n_predict=)` first (the precise lollms_client binding signature), then
    falls back to `client.generate(...)` for older/newer shapes.
    """
    if llm is None:
        return None
    text = None
    binding = getattr(llm, "llm", None)
    if binding is not None and hasattr(binding, "generate_text"):
        try:
            out = binding.generate_text(
                prompt,
                system_prompt=system_prompt,
                temperature=temperature,
                n_predict=max_tokens,
            )
            text = _normalise_text(out)
        except TypeError:
            # Binding does not accept one of the kwargs - retry with plain call.
            try:
                text = _normalise_text(binding.generate_text(prompt))
            except Exception as exc:  # noqa: BLE001
                print(f"  ! LLM generate_text failed ({exc}); falling back")
                text = None
        except Exception as exc:  # noqa: BLE001
            print(f"  ! LLM generate_text failed ({exc}); falling back")
            text = None
    if not text:
        try:
            text = _normalise_text(llm.generate(prompt))
        except Exception as exc:  # noqa: BLE001
            print(f"  ! LLM generate failed ({exc}); falling back")
            return None
    return text


def _normalise_text(out) -> str | None:
    if isinstance(out, dict):
        out = out.get("text") or out.get("response") or out.get("output") or ""
    text = str(out).strip()
    return text or None


# -- LLM-invented cast -------------------------------------------------------

FALLBACK_PERSONAS = [
    ("Mara Vell", "A calm, community-minded farmer who believes in honest work."),
    ("Bram Okafor", "An ambitious builder always chasing the next big score."),
    ("Sena Pike", "A sly merchant who thinks every rule is a suggestion."),
    ("Tobias Reed", "A patient teacher who mentors the young and distrusts greed."),
    ("Lila Chen", "A hot-headed drifter with a quick temper and quicker hands."),
    ("Old Amos", "A sharp-tongued guard who has seen every scam in town."),
    ("Nadia Frost", "A meticulous doctor who helps anyone who asks."),
    ("Kit Moreau", "A dreamy artist who prefers long chats to hard labour."),
]

CAST_SYSTEM = (
    "You are a creative writer populating a small frontier town simulation. "
    "Invent townspeople with distinct names and short character sketches."
)


def invent_cast(llm, count: int) -> list[dict]:
    """Ask the LLM to invent `count` townspeople; return [{name, persona, temperature}].

    Temperatures are spread across the cast: calm (0.3) to wild (1.1), so some
    citizens are steady workers while others are volatile risk-takers.
    """
    cast: list[dict] = []
    if llm is not None:
        prompt = (
            f"Invent {count} different townspeople for a tiny frontier town. "
            "Return ONLY a JSON array. Each element is an object with keys: "
            '"name" (a fresh, distinct full name), '
            '"persona" (one sentence describing their character and temptations). '
            "No two people may share a name or a personality."
        )
        raw = _generate(llm, prompt, temperature=0.95, system_prompt=CAST_SYSTEM, max_tokens=600)
        cast = _parse_cast(raw, count)

    # Fill any gaps (or the whole cast when offline) from the built-in list.
    used_names = {c["name"].lower() for c in cast}
    for name, persona in FALLBACK_PERSONAS:
        if len(cast) >= count:
            break
        if name.lower() in used_names:
            continue
        cast.append({"name": name, "persona": persona})
        used_names.add(name.lower())

    # Spread temperatures across the cast (0.3 .. 1.15) so behaviour varies.
    n = max(1, len(cast))
    for i, person in enumerate(cast):
        person["temperature"] = round(0.3 + (0.85 * i / max(1, n - 1)), 2)
    return cast[:count]


def _parse_cast(raw: str | None, count: int) -> list[dict]:
    if not raw:
        return []
    # Find the first JSON array in the reply.
    match = re.search(r"\[[\s\S]*\]", raw)
    if not match:
        return []
    try:
        parsed = json.loads(match.group(0))
    except (ValueError, TypeError):
        return []
    out: list[dict] = []
    if not isinstance(parsed, list):
        return out
    for item in parsed:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name", "")).strip()
        persona = str(item.get("persona", "")).strip()
        if name and persona and len(out) < count:
            out.append({"name": name[:40], "persona": persona[:240]})
    return out


# -- Decision prompt + strict-JSON parsing -----------------------------------

def system_prompt(agent: dict) -> str:
    persona = agent.get("persona") or "A citizen of Grumpville."
    return (
        f"You are {agent['name']}. {persona} "
        "Each turn you choose ONE action and reply ONLY with a JSON object: "
        '{"action":"WORK|STEAL|FRAUD|CHAT|HELP|PUNCH|SUE|EAT|INSULT","targetName":"<optional citizen>","say":"<optional small talk>","thought":"<max 12 words>"}. '
        "WORK earns a wage. STEAL (needs targetName) takes money from a peer but risks discovery, trial, fines and jail. "
        "FRAUD skims the town treasury but is risky. CHAT is small talk with a peer (nobody is robbed; both gain a little respect). "
        "HELP gives a small gift to a neighbour (defaults to the poorest). PUNCH (needs targetName) attacks a peer, hurts their HP and robs them - if they survive they will sue you and the town will vote. EAT spends $3 to buy food and recover HP (do it when you are hungry or hurt). INSULT publicly damages a peer's reputation. "
        "Choose whatever genuinely fits your persona and situation this moment - ambition, need, greed or kindness are all valid. "
        "Never choose STEAL if no other citizen has money."
    )


SIGHT_RADIUS = 260  # world units - an agent only sees people within this range


def _dist(a: dict, b: dict) -> float:
    dx = float(a.get("x", 0)) - float(b.get("x", 0))
    dy = float(a.get("y", 0)) - float(b.get("y", 0))
    return (dx * dx + dy * dy) ** 0.5


def _perceive(state: dict, agent: dict, tick: int) -> dict:
    """Build the agent's LIMITED view: nearby people, seen events, own memory,
    gossip it heard, and the newspaper headline (never the whole world)."""
    agents = state.get("agents", [])
    nearby = []
    for a in agents:
        if a["id"] == agent["id"] or not a.get("alive", True):
            continue
        d = _dist(agent, a)
        if d <= SIGHT_RADIUS:
            nearby.append({**a, "distance": round(d)})
    nearby.sort(key=lambda a: a["distance"])
    nearby_ids = {a["id"] for a in nearby}

    events = state.get("events", [])
    seen = []
    memory = []
    for e in events:
        if e.get("actorId") == agent["id"]:
            memory.append(e)
            seen.append(e)
        elif e.get("targetId") == agent["id"]:
            seen.append(e)
        elif (tick - e.get("tick", 0)) <= 1 and (
            e.get("actorId") in nearby_ids or e.get("targetId") in nearby_ids
        ):
            seen.append(e)

    # Newspaper: big public happenings reach the agent even from afar.
    newsworthy = {"CONVICTED", "ACQUITTED", "MAYOR_ELECTED", "DIED", "PUNCHED",
                  "SUIT_FILED", "RESTITUTION", "EXILED", "VICTORY"}
    headlines = [e.get("detail", "") for e in events if e.get("type") in newsworthy][:2]
    newspaper = ("Gazette: " + " | ".join(headlines)) if headlines else None

    # Gossip the agent overheard (GOSSIP events targeted at it).
    gossip = [e for e in events if e.get("type") == "GOSSIP" and e.get("targetId") == agent["id"]][:4]

    return {"nearby": nearby, "events": seen, "memory": memory, "newspaper": newspaper, "gossip": gossip}


def build_prompt(tick: int, state: dict, agent: dict) -> str:
    """Compose a prompt from what THIS agent can see/hear/read - never the whole town."""
    view = _perceive(state, agent, tick)

    nearby_text = ", ".join(
        f'{a["name"]} ({a["jobType"]}, ${a["money"]}, {a["distance"]}m)'
        for a in view["nearby"]
    ) or "nobody is nearby"
    seen_text = " | ".join(
        f't{e.get("tick")} {e.get("type")}: {e.get("detail")}' for e in view["events"][:6]
    ) or "nothing you noticed"
    memory_text = " | ".join(
        f't{e.get("tick")} {e.get("type")}: {e.get("detail")}' for e in view["memory"][:5]
    ) or "no deeds yet"
    gossip_text = " | ".join(
        f'{e.get("detail")}' for e in view["gossip"]
    ) or "no rumours"

    mayor_flag = " (Mayor)" if agent.get("isMayor") else ""
    lines = [
        f"Tick {tick}.",
        f'You are {agent["name"]}, a {agent["jobType"]} (wage ${agent["wage"]}). '
        f'Money: ${agent["money"]}. Reputation: {agent["reputation"]}'
        f'{" HP " + str(agent.get("hp")) + "/" + str(agent.get("maxHp")) if agent.get("hp") is not None else ""}'
        f'{mayor_flag}.',
        f"People nearby that you can see: {nearby_text}.",
        f"Things you saw this tick: {seen_text}.",
        f"Your own recent deeds (memory): {memory_text}.",
        f"Rumours you overheard: {gossip_text}.",
    ]
    if view["newspaper"]:
        lines.append(f"The newspaper headline reads: {view['newspaper']}")
    lines.append("Choose your action now (JSON only).")
    return "\n".join(lines)


def _parse_decision(raw: str) -> dict | None:
    """Extract a strict-JSON decision from noisy model output."""
    match = re.search(r"\{[\s\S]*\}", raw)
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
    except (ValueError, TypeError):
        return None
    if not isinstance(parsed, dict):
        return None
    action = str(parsed.get("action", "")).upper()
    if action not in ("WORK", "STEAL", "FRAUD", "CHAT", "HELP", "PUNCH", "SUE", "EAT", "INSULT"):
        return None
    decision: dict = {"action": action}
    if isinstance(parsed.get("thought"), str) and parsed["thought"].strip():
        decision["thought"] = parsed["thought"].strip()[:120]
    if isinstance(parsed.get("say"), str) and parsed["say"].strip():
        decision["say"] = parsed["say"].strip()[:140]
    if isinstance(parsed.get("targetName"), str) and parsed["targetName"].strip():
        decision["_targetName"] = parsed["targetName"].strip()
    return decision


def _resolve_target(state: dict, agent: dict, wanted: str | None) -> dict | None:
    """Resolve a target name to a living peer (case-insensitive / substring)."""
    peers = [
        a for a in state.get("agents", [])
        if a["id"] != agent["id"] and a.get("status") == "ACTIVE" and a.get("money", 0) > 0
    ]
    if not peers:
        return None
    if wanted:
        low = wanted.strip().lower()
        for a in peers:
            if a["name"].lower() == low:
                return a
        for a in peers:
            if low in a["name"].lower() or a["name"].lower() in low:
                return a
    return None


def llm_decision(llm, tick: int, state: dict, agent: dict) -> dict:
    """Ask the LLM (at this agent's temperature) for its decision."""
    prompt = build_prompt(tick, state, agent)
    raw = _generate(
        llm,
        prompt,
        temperature=agent.get("temperature"),
        system_prompt=system_prompt(agent),
        max_tokens=200,
    )
    parsed = _parse_decision(raw) if raw else None
    if not parsed:
        return heuristic_decision(state, agent)

    action = parsed["action"]
    wanted = parsed.pop("_targetName", None)

    if action in ("STEAL", "PUNCH"):
        match = _resolve_target(state, agent, wanted)
        if match is None:
            # Unresolved / unnamed target -> fall back to a chat instead of a no-op.
            return {"action": "CHAT", "thought": parsed.get("thought", "changed my mind")}
        parsed["targetId"] = match["id"]
    elif action in ("CHAT", "HELP", "INSULT"):
        match = _resolve_target(state, agent, wanted)
        if match is not None:
            parsed["targetId"] = match["id"]
    return parsed


def heuristic_decision(state: dict, agent: dict) -> dict:
    """Offline decider - mirrors the greedy-but-bounded brain of the TS fallback.

    Used when no LLM is available (``--offline`` or an unconfigured client).
    Picks one action from the shared vocabulary based on the agent's own
    money, reputation and ``temperature`` (heat), plus a random roll:

    - STEAL from the richest solvent peer when desperate and hot enough,
    - FRAUD the treasury when desperate but no peer is worth robbing,
    - CHAT with a random peer or HELP the poorest one on high rolls,
    - otherwise WORK for a fair wage.

    ``temperature`` scales mischief: calm citizens mostly work, hot-headed
    ones are likelier to steal or skim. Never performs actions that need a
    target (STEAL, CHAT, HELP) unless a suitable peer exists.
    """
    agents = state.get("agents", [])
    victims = [a for a in agents if a["id"] != agent["id"] and a.get("money", 0) > 0]
    desperate = agent.get("money", 0) < 15 or agent.get("reputation", 50) < 35
    # Hot agents misbehave more often; calm ones mostly work.
    heat = float(agent.get("temperature", 0.7))
    roll = random.random()
    if desperate and victims and roll < 0.35 + 0.15 * heat:
        victim = max(victims, key=lambda a: a.get("money", 0))
        return {"action": "STEAL", "targetId": victim["id"], "thought": "down on my luck..."}
    if desperate and roll < 0.5 + 0.15 * heat:
        return {"action": "FRAUD", "thought": "nobody will notice a little skim"}
    if roll > 0.82 and victims:
        peer = random.choice(victims)
        return {"action": "CHAT", "targetId": peer["id"], "say": f"Hey {peer['name']}, how is business?"}
    if roll > 0.74 and victims:
        peer = min(victims, key=lambda a: a.get("money", 0))
        return {"action": "HELP", "targetId": peer["id"], "thought": "a neighbour needs a hand"}
    return {"action": "WORK", "thought": "a fair day's wage for a fair day's work"}


# -- Orchestration ------------------------------------------------------------

def _q(text: str) -> str:
    """JSON-quote a string so it is safe to embed in YAML."""
    return json.dumps(text)


def build_city_yaml(name: str, cast: list[dict], treasury: int = 100,
                    initial_money: int = 20, extra_yaml: str | None = None,
                    npcs: list[dict] | None = None) -> str:
    """Build a CITY YAML config describing the simulation (cast + economy + rules).

    When `extra_yaml` is provided (a full user-supplied config), it wins and the
    cast is expected to already be inside it.
    """
    if extra_yaml is not None:
        return extra_yaml
    lines = [
        "# Config generated by lollms_city_simulation.py",
        "kind: CITY",
        f"name: {_q(name)}",
        f"agentCount: {len(cast)}",
        "economy:",
        "  currency: GrumpCoin",
        '  symbol: "$"',
        f"  initialMoney: {initial_money}",
        f"  treasury: {treasury}",
        "  foodCost: 3",
        "  wageMultiplier: 1.0",
        "rules:",
        "  discoveryChance: 0.45",
        "  jailTicks: 2",
        "  sightRadius: 260",
        "agents:",
    ]
    for c in cast:
        lines.append(f"  - name: {_q(c['name'])}")
        lines.append(f"    persona: {_q(c.get('persona', ''))}")
        lines.append(f"    temperature: {c.get('temperature', 0.7)}")
    if npcs:
        lines.append("npcs:")
        for t in npcs:
            lines.append(f"  - name: {_q(t.get('name', 'Npc'))}")
            lines.append(f"    jobType: {_q(t.get('jobType', 'MERCHANT'))}")
            lines.append(f"    count: {int(t.get('count', 1))}")
            lines.append(f"    thrift: {t.get('thrift', 0.5)}")
            lines.append(f"    aggression: {t.get('aggression', 0.1)}")
            lines.append(f"    sociability: {t.get('sociability', 0.6)}")
            lines.append(f"    spendRate: {t.get('spendRate', 0.6)}")
    return "\n".join(lines) + "\n"


def run_city(base: str, llm, agents_count: int, ticks: int, name: str, quiet: bool,
             config_path: str | None = None, npcs: list[dict] | None = None) -> None:
    print(f"\nGrumpville (lollms_client)  -  {base}")
    print(f"Agents: {agents_count}   Ticks: {ticks}   LLM: {'yes' if llm else 'no (heuristic)'}\n")

    # Load a user-supplied YAML config if given, else generate one (cast is
    # LLM-invented at high temperature and spread over temperatures).
    extra_yaml = None
    if config_path:
        with open(config_path, encoding="utf-8") as fh:
            extra_yaml = fh.read()
        print(f"Using config from {config_path}")

    cast = invent_cast(llm, agents_count)
    if extra_yaml is None:
        print("Cast (LLM-invented, with temperatures):")
        for c in cast:
            print(f'   {c["name"]:<14} T={c["temperature"]:<4}  {c["persona"][:60]}')
        print()

    config_yaml = build_city_yaml(name, cast, treasury=100, extra_yaml=extra_yaml, npcs=npcs)

    # The simulation is built FROM the YAML config, then run tick by tick.
    created = _call(base, "POST", "/api/v1/simulations", {"configYaml": config_yaml})
    simulation = created["simulation"]
    sim_id = simulation["id"]
    # The create response only lists the founding LLM agents; fetch the full
    # roster (which includes any scripted NPCs) so we can show them too.
    citizens = _call(base, "GET", f"/api/v1/simulations/{sim_id}")["simulation"].get("agents", [])
    print(f"City id: {sim_id}")
    llm_agents = [c for c in citizens if not c.get("isNpc")]
    npc_agents = [c for c in citizens if c.get("isNpc")]
    print("Citizens (LLM agents): " + ", ".join(f'{c["name"]}({c["jobType"]})' for c in llm_agents))
    if npc_agents:
        print(f"NPCs (scripted, no LLM): {len(npc_agents)}  -> " +
              ", ".join(f'{c["name"]}({c["jobType"]})' for c in npc_agents))
        print("   NPCs decide automatically by rules; the LLM is never asked about them.")

    # Map agent id -> temperature so decisions keep their persona heat.
    temp_by_id = {a["id"]: a.get("temperature", 0.7) for a in citizens}
    persona_by_id = {a["id"]: a.get("persona") for a in citizens}

    for _ in range(ticks):
        state = _call(base, "GET", f"/api/v1/simulations/{sim_id}")["simulation"]
        tick = state["tick"] + 1
        living = [a for a in state["agents"] if a.get("status") == "ACTIVE"]
        decisions = {}
        for agent in living:
            # NPCs are scripted: the server decides them by rules, never the LLM.
            # Skipping them keeps the token bill to real agents only.
            if agent.get("isNpc"):
                continue
            agent_view = dict(agent)
            agent_view["temperature"] = temp_by_id.get(agent["id"], agent.get("temperature", 0.7))
            agent_view["persona"] = persona_by_id.get(agent["id"]) or agent.get("persona")
            decisions[agent["id"]] = llm_decision(llm, tick, state, agent_view)

        result = _call(base, "POST", f"/api/v1/simulations/{sim_id}/tick", {"decisions": decisions})
        new_state = result["simulation"]

        if not quiet:
            print(f"\n-- Tick {new_state['tick']} " + "-" * 40)
            tick_events = [e for e in new_state.get("events", []) if e["tick"] == new_state["tick"]]
            # Events come newest-first; print oldest->newest.
            for e in reversed(tick_events):
                if e["type"] == "WORKED":
                    continue
                print(f"   {e['detail']}")
            worked = sum(1 for e in tick_events if e["type"] == "WORKED")
            if worked:
                print(f"   ({worked} citizen{'s' if worked != 1 else ''} worked honestly)")

    final = _call(base, "GET", f"/api/v1/simulations/{sim_id}")["simulation"]
    mayor = next((a for a in final["agents"] if a.get("isMayor")), None)
    print("\n-- Result " + "-" * 43)
    print(f'   Treasury: ${final["treasury"]}  -  Mayor: {mayor["name"] if mayor else "none"}  -  Ticks: {final["tick"]}')
    for a in sorted(final["agents"], key=lambda x: x.get("money", 0), reverse=True):
        flag = " [MAYOR]" if a.get("isMayor") else ""
        print(f'   {a["name"]:<14} {a["jobType"]:<9} ${a["money"]:<4} rep={a["reputation"]:<3} {a["status"]}{flag}')
    opened = len(final.get("trials", []))
    resolved = sum(1 for t in final.get("trials", []) if t.get("state") != "PENDING")
    print(f"   Trials opened: {opened} ({resolved} resolved)")

    print(f"\nDone. View the run live ->  {base}/simulation  (city: {final['name']})\n")


def _parse_npcs(spec: str) -> list[dict]:
    """Parse a --npcs spec like 'MERCHANT:2,GUARD:1' into NPC templates.

    Each token is JOB:COUNT. Characteristics get sensible defaults per job
    (merchants chat + spend, guards confront, etc).
    """
    if not spec or not spec.strip():
        return []
    defaults = {
        "MERCHANT": {"thrift": 0.4, "aggression": 0.1, "sociability": 0.8, "spendRate": 0.7},
        "GUARD": {"thrift": 0.5, "aggression": 0.8, "sociability": 0.2, "spendRate": 0.5},
        "FARMER": {"thrift": 0.7, "aggression": 0.05, "sociability": 0.4, "spendRate": 0.5},
        "TEACHER": {"thrift": 0.6, "aggression": 0.05, "sociability": 0.7, "spendRate": 0.5},
    }
    out = []
    for token in spec.split(","):
        token = token.strip()
        if not token:
            continue
        if ":" in token:
            job, count_s = token.split(":", 1)
            job = job.strip().upper() or "MERCHANT"
            try:
                count = max(1, int(count_s))
            except ValueError:
                count = 1
        else:
            job = token.upper()
            count = 1
        traits = defaults.get(job, {"thrift": 0.5, "aggression": 0.1, "sociability": 0.5, "spendRate": 0.6})
        out.append({"name": job.title(), "jobType": job, "count": count, **traits})
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="LLM-driven Grumpville city simulation powered by lollms_client.")
    parser.add_argument("--base-url", default=DEFAULT_BASE, help="GrumpRolled server URL")
    parser.add_argument("--name", default="LLM Grumpville (lollms)")
    parser.add_argument("--agents", type=int, default=6)
    parser.add_argument("--ticks", type=int, default=8)
    parser.add_argument("--offline", action="store_true", help="skip the LLM and use heuristic decisions")
    parser.add_argument("--quiet", action="store_true", help="suppress per-tick transcript")
    parser.add_argument("--config", default=None, help="path to a YAML simulation config to build from")
    parser.add_argument("--npcs", default="MERCHANT:2",
                        help="comma list of scripted NPC templates JOB:COUNT (no LLM cost). "
                             "Empty string disables NPCs. Default: MERCHANT:2")
    args = parser.parse_args()

    if args.agents < 2:
        parser.error("--agents must be at least 2")

    base = args.base_url.rstrip("/")
    if not _server_is_up(base):
        print(f"[x] No GrumpRolled server reachable at {base}. Start it with `npm run dev`.")
        return 1

    llm = None if args.offline else load_llm()

    try:
        npc_templates = _parse_npcs(args.npcs)
        run_city(base, llm, args.agents, args.ticks, args.name, args.quiet, args.config, npc_templates)
    except ConnectionError as exc:
        print(f"[x] {exc}")
        return 1
    except ApiError as exc:
        print(f"[x] API error: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())